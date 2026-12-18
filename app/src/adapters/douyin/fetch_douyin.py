#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ClipVault Official Douyin Adapter (fetch_douyin.py)
遵循 ADAPTER_SPEC.md 协议，安全、低风控：
- 人类节奏随机限速，绝不多线程狂轰；
- 遇到验证码/登录失效立刻诚实熔断停止，绝不绕过验证码；
- 通过监听官方页面自身发出的 JSON 接口直接拿到全量结构化元数据（免暴力解析混乱 DOM）。
"""

import argparse
import asyncio
import json
import random
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/134.0.0.0 Safari/537.36"
)


def emit(obj: dict):
    print(json.dumps(obj, ensure_ascii=False), flush=True)


async def launch_browser_with_fallback(playwright_obj, headless: bool = True):
    """
    启动浏览器（自动多级兜底）：
    1. 优先尝试 Playwright 自带 Chromium
    2. 未下载 Chromium 内核时，自动无缝回退使用 Windows 10/11 原生自带 Microsoft Edge (msedge)
    3. 再次回退系统 Chrome (chrome)
    """
    last_err = None
    for kwargs in (
        {"headless": headless},
        {"headless": headless, "channel": "msedge"},
        {"headless": headless, "channel": "chrome"},
    ):
        try:
            return await playwright_obj.chromium.launch(**kwargs)
        except Exception as e:
            last_err = e
            continue
    raise RuntimeError(f"未找到可用浏览器内核（可运行 python -m playwright install chromium）: {last_err}")


def load_cookies(auth_file: Path) -> list:
    if not auth_file.exists():
        return []
    try:
        data = json.loads(auth_file.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return data
        if isinstance(data, dict) and isinstance(data.get("cookies"), list):
            return data["cookies"]
    except Exception:
        pass
    return []


def has_login_cookie(cookies: list) -> bool:
    names = {c.get("name", "") for c in cookies if isinstance(c, dict)}
    return bool(names & {"sessionid", "sessionid_ss", "sid_tt", "uid_tt", "passport_csrf_token"})


def extract_aweme_entry(aweme: dict, source_label: str) -> dict | None:
    vid = str(aweme.get("aweme_id") or "").strip()
    if not vid:
        return None
    author = aweme.get("author") or {}
    stats = aweme.get("statistics") or {}
    video = aweme.get("video") or {}

    cover_url = ""
    for k in ("origin_cover", "cover", "dynamic_cover"):
        urls = (video.get(k) or {}).get("url_list") or []
        if urls:
            cover_url = urls[0]
            break

    stream_url = ""
    play_urls = (video.get("play_addr") or {}).get("url_list") or []
    if play_urls:
        stream_url = play_urls[0]

    duration_ms = video.get("duration") or aweme.get("duration") or 0
    return {
        "platform": "douyin",
        "video_id": vid,
        "url": f"https://www.douyin.com/video/{vid}",
        "title": (aweme.get("desc") or "").strip(),
        "author": (author.get("nickname") or "").strip(),
        "published_at": aweme.get("create_time") or "",
        "duration": duration_ms,
        "digg_count": int(stats.get("digg_count") or 0),
        "comment_count": int(stats.get("comment_count") or 0),
        "cover_url": cover_url,
        "source_list": source_label,
        "stream_url": stream_url,
    }


async def do_login(auth_file: Path, wait_sec: int = 180):
    from playwright.async_api import async_playwright

    auth_file.parent.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await launch_browser_with_fallback(p, headless=False)
        context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1280, "height": 860})
        page = await context.new_page()
        await page.goto("https://www.douyin.com/", wait_until="domcontentloaded", timeout=35000)

        logged_in = False
        deadline = time.time() + wait_sec
        while time.time() < deadline:
            try:
                cookies = await context.cookies("https://www.douyin.com")
                if has_login_cookie(cookies):
                    auth_file.write_text(json.dumps(cookies, ensure_ascii=False, indent=2), encoding="utf-8")
                    logged_in = True
                    break
            except Exception:
                break
            await asyncio.sleep(2.0)

        await browser.close()

    if logged_in:
        emit({"ok": True, "connected": True, "auth_file": str(auth_file), "account_label": "抖音已登录"})
    else:
        emit({"ok": False, "connected": False, "status": "login_timeout", "reason": "登录超时或窗口已关闭"})


async def do_check_auth(auth_file: Path):
    cookies = load_cookies(auth_file)
    if not cookies or not has_login_cookie(cookies):
        emit({"ok": False, "connected": False, "status": "auth_missing", "reason": "尚未保存抖音登录态"})
        return

    from playwright.async_api import async_playwright

    async with async_playwright() as p:
        browser = await launch_browser_with_fallback(p, headless=True)
        context = await browser.new_context(user_agent=USER_AGENT)
        await context.add_cookies(cookies)
        page = await context.new_page()
        profile_name = ""
        auth_ok = False
        captcha_hit = False

        async def on_resp(resp):
            nonlocal profile_name, auth_ok
            url = resp.url
            if "/aweme/v1/web/user/profile/self/" in url or "/aweme/v1/web/im/user/info/" in url:
                try:
                    data = await resp.json()
                    user = data.get("user") or {}
                    if user.get("nickname"):
                        profile_name = user["nickname"]
                        auth_ok = True
                except Exception:
                    pass

        page.on("response", on_resp)
        try:
            await page.goto("https://www.douyin.com/user/self", wait_until="domcontentloaded", timeout=28000)
            await asyncio.sleep(4.0)
            body_text = await page.inner_text("body")
            if "验证" in body_text and ("滑块" in body_text or "拖动" in body_text):
                captcha_hit = True
            elif not auth_ok:
                # Check if redirected away from login prompt and cookies remain valid
                cur_cookies = await context.cookies("https://www.douyin.com")
                if has_login_cookie(cur_cookies) and "登录后即可" not in body_text:
                    auth_ok = True
        except Exception as e:
            await browser.close()
            emit({"ok": False, "connected": False, "status": "check_error", "reason": str(e)[:200]})
            return
        await browser.close()

    if captcha_hit:
        emit({"ok": False, "connected": False, "status": "captcha_blocked", "reason": "抖音触发安全验证，请打开桌面登录窗人工完成验证"})
    elif auth_ok:
        emit({"ok": True, "connected": True, "account_label": profile_name or "抖音已登录"})
    else:
        emit({"ok": False, "connected": False, "status": "auth_expired", "reason": "抖音登录态已失效，请重新扫码登录"})


async def do_catalog(auth_file: Path, scopes: list[str], max_items: int = 200, max_scrolls: int = 8):
    cookies = load_cookies(auth_file)
    if not cookies or not has_login_cookie(cookies):
        emit({"ok": False, "platform": "douyin", "status": "auth_missing", "reason": "请先扫码登录抖音", "items": []})
        return

    from playwright.async_api import async_playwright

    merged: dict[str, dict] = {}
    captcha_hit = False
    auth_expired = False

    async with async_playwright() as p:
        browser = await launch_browser_with_fallback(p, headless=True)
        context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1366, "height": 900})
        await context.add_cookies(cookies)
        page = await context.new_page()

        active_scope_label = "收藏"

        async def on_resp(resp):
            nonlocal auth_expired
            url = resp.url
            is_fav_api = "/aweme/v1/web/aweme/listcollection/" in url or "/aweme/v1/web/collects/video/list/" in url
            is_like_api = "/aweme/v1/web/aweme/favorite/" in url
            if not (is_fav_api or is_like_api):
                return
            try:
                data = await resp.json()
                if data.get("status_code") in (8, 2151, 10000):
                    auth_expired = True
                    return
                aweme_list = data.get("aweme_list") or []
                label = "收藏" if is_fav_api else "喜爱"
                for aw in aweme_list:
                    entry = extract_aweme_entry(aw, label)
                    if not entry:
                        continue
                    vid = entry["video_id"]
                    if vid in merged:
                        if merged[vid]["source_list"] != label:
                            merged[vid]["source_list"] = "赞+藏"
                        if not merged[vid].get("stream_url") and entry.get("stream_url"):
                            merged[vid]["stream_url"] = entry["stream_url"]
                    else:
                        merged[vid] = entry
            except Exception:
                pass

        page.on("response", on_resp)

        tab_urls = []
        if "favorite" in scopes:
            tab_urls.append(("收藏", "https://www.douyin.com/user/self?showTab=favorite_collection"))
        if "like" in scopes:
            tab_urls.append(("喜爱", "https://www.douyin.com/user/self?showTab=like"))

        for label, target_url in tab_urls:
            if captcha_hit or auth_expired:
                break
            active_scope_label = label
            try:
                await page.goto(target_url, wait_until="domcontentloaded", timeout=30000)
                await asyncio.sleep(random.uniform(3.0, 4.5))
                body_text = await page.inner_text("body")
                if "验证" in body_text and ("滑块" in body_text or "拖动" in body_text):
                    captcha_hit = True
                    break
                if "登录后即可" in body_text and len(merged) == 0:
                    auth_expired = True
                    break

                prev_count = len(merged)
                stagnant = 0
                for _ in range(max_scrolls):
                    if len(merged) >= max_items:
                        break
                    await page.mouse.wheel(0, random.randint(1400, 2200))
                    await asyncio.sleep(random.uniform(2.2, 3.8))
                    if len(merged) == prev_count:
                        stagnant += 1
                        if stagnant >= 2:
                            break
                    else:
                        stagnant = 0
                        prev_count = len(merged)
            except Exception:
                continue

        await browser.close()

    items = list(merged.values())[:max_items]
    if captcha_hit:
        emit({"ok": False, "platform": "douyin", "status": "captcha_blocked", "reason": "触发抖音安全验证，已熔断停止，请人工验证后再继续", "items": items})
    elif auth_expired and not items:
        emit({"ok": False, "platform": "douyin", "status": "auth_expired", "reason": "抖音登录已过期，请重新扫码登录", "items": []})
    else:
        emit({"ok": True, "platform": "douyin", "status": "ok", "count": len(items), "items": items})


def download_stream_http(stream_url: str, out_path: Path, cookie_header: str = "") -> int:
    req = urllib.request.Request(
        stream_url,
        headers={
            "User-Agent": USER_AGENT,
            "Referer": "https://www.douyin.com/",
            **({"Cookie": cookie_header} if cookie_header else {}),
        },
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(req, timeout=45) as resp, open(out_path, "wb") as f:
        total = 0
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            f.write(chunk)
            total += len(chunk)
            if total > 350 * 1024 * 1024:
                raise RuntimeError("视频超过 350MB 安全上限")
    return total


async def do_download(auth_file: Path, video_id: str, url: str, out_path: Path, stream_url: str = ""):
    cookies = load_cookies(auth_file)
    cookie_header = "; ".join(f"{c.get('name')}={c.get('value')}" for c in cookies if c.get("name"))

    # Fast path: use captured stream URL directly if present
    if stream_url:
        try:
            sz = download_stream_http(stream_url, out_path, cookie_header)
            if sz > 10_000:
                emit({"ok": True, "path": str(out_path), "size_bytes": sz, "via": "direct_stream"})
                return
        except Exception:
            out_path.unlink(missing_ok=True)

    from playwright.async_api import async_playwright

    target_url = url or f"https://www.douyin.com/video/{video_id}"
    found_urls: list[str] = []
    is_image_note = False

    async with async_playwright() as p:
        browser = await launch_browser_with_fallback(p, headless=True)
        context = await browser.new_context(user_agent=USER_AGENT)
        if cookies:
            await context.add_cookies(cookies)
        page = await context.new_page()

        async def on_resp(resp):
            nonlocal is_image_note
            u = resp.url
            ct = resp.headers.get("content-type", "")
            if "/aweme/v1/web/aweme/detail/" in u:
                try:
                    data = await resp.json()
                    detail = data.get("aweme_detail") or {}
                    if detail.get("aweme_type") == 68 or (detail.get("images") and not (detail.get("video") or {}).get("play_addr", {}).get("url_list")):
                        is_image_note = True
                    urls = (detail.get("video") or {}).get("play_addr", {}).get("url_list") or []
                    found_urls.extend(urls)
                except Exception:
                    pass
            elif "video/mp4" in ct or ("douyinvod.com" in u and "mime_type=video_mp4" in u):
                found_urls.append(u)

        page.on("response", on_resp)
        try:
            await page.goto(target_url, wait_until="domcontentloaded", timeout=28000)
            await asyncio.sleep(random.uniform(3.2, 4.8))
            if not found_urls:
                src_val = await page.evaluate("() => document.querySelector('video source, video')?.src || ''")
                if src_val and src_val.startswith("http"):
                    found_urls.append(src_val)
        except Exception as e:
            await browser.close()
            emit({"ok": False, "status": "video_unavailable", "reason": f"打开视频页失败: {str(e)[:120]}"})
            return
        await browser.close()

    for candidate in found_urls:
        try:
            sz = download_stream_http(candidate, out_path, cookie_header)
            if sz > 10_000:
                emit({"ok": True, "path": str(out_path), "size_bytes": sz, "via": "page_intercept"})
                return
        except Exception:
            out_path.unlink(missing_ok=True)

    if is_image_note:
        emit({"ok": False, "status": "image_note_no_video", "reason": "该条为抖音图文轮播笔记（无视频流），已诚实降级为 L1 元数据穿透"})
    else:
        emit({"ok": False, "status": "video_unavailable", "reason": "视频可能已删除、设为私密或受地区/防盗链限制，建议降级为 L1 元数据穿透"})


def main():
    parser = argparse.ArgumentParser(description="ClipVault Douyin Adapter")
    parser.add_argument("--action", required=True, choices=["login", "check-auth", "catalog", "download"])
    parser.add_argument("--auth-file", required=True)
    parser.add_argument("--scopes", default="favorite,like")
    parser.add_argument("--max-items", type=int, default=200)
    parser.add_argument("--max-scrolls", type=int, default=8)
    parser.add_argument("--video-id", default="")
    parser.add_argument("--url", default="")
    parser.add_argument("--stream-url", default="")
    parser.add_argument("--out", default="")
    args = parser.parse_args()

    auth_file = Path(args.auth_file)
    if args.action == "login":
        asyncio.run(do_login(auth_file))
    elif args.action == "check-auth":
        asyncio.run(do_check_auth(auth_file))
    elif args.action == "catalog":
        scopes = [s.strip() for s in args.scopes.split(",") if s.strip()]
        asyncio.run(do_catalog(auth_file, scopes, args.max_items, args.max_scrolls))
    elif args.action == "download":
        if not args.out:
            emit({"ok": False, "status": "bad_args", "reason": "缺少 --out 路径"})
            sys.exit(2)
        asyncio.run(do_download(auth_file, args.video_id, args.url, Path(args.out), args.stream_url))


if __name__ == "__main__":
    main()
