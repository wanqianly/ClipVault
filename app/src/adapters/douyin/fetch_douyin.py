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
    launch_args = ["--disable-blink-features=AutomationControlled"]
    for kwargs in (
        {"headless": headless, "args": launch_args},
        {"headless": headless, "channel": "msedge", "args": launch_args},
        {"headless": headless, "channel": "chrome", "args": launch_args},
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
    if not cover_url:
        images = aweme.get("images") or []
        if images and isinstance(images[0], dict):
            urls = images[0].get("url_list") or []
            if urls:
                cover_url = urls[0]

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
            await page.goto("https://www.douyin.com/user/self", wait_until="commit", timeout=45000)
            body_text = ""
            for step in range(25):
                await asyncio.sleep(1.0)
                if auth_ok:
                    break
                if step % 3 == 2:
                    try:
                        body_text = await page.inner_text("body")
                    except Exception:
                        body_text = ""
                    if "验证" in body_text and ("滑块" in body_text or "拖动" in body_text):
                        captcha_hit = True
                        break
                    if "抖音号：" in body_text and "登录后即可" not in body_text:
                        cur_cookies = await context.cookies("https://www.douyin.com")
                        if has_login_cookie(cur_cookies):
                            auth_ok = True
                            break
            if not auth_ok and not captcha_hit:
                try:
                    body_text = await page.inner_text("body")
                except Exception:
                    body_text = ""
                cur_cookies = await context.cookies("https://www.douyin.com")
                if has_login_cookie(cur_cookies) and "登录后即可" not in body_text and len(body_text.strip()) > 30:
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


async def click_fav_video_subtab(page) -> bool:
    """当收藏页默认停留在「收藏夹」子标签且未自动拉取视频流时，精准点击与「收藏夹」同行的「视频」子标签。"""
    try:
        pos = await page.evaluate(
            """() => {
            const els = Array.from(document.querySelectorAll('*'));
            const folderEl = els.find(el => el.children.length === 0 && (el.innerText || '').trim() === '收藏夹');
            if (!folderEl) return null;
            const fRect = folderEl.getBoundingClientRect();
            const vidEl = els.find(el => {
                if (el.children.length > 0) return false;
                if ((el.innerText || '').trim() !== '视频') return false;
                const r = el.getBoundingClientRect();
                return Math.abs(r.y - fRect.y) < 35 && r.x > fRect.x && r.width > 0;
            });
            if (!vidEl) return null;
            const r = vidEl.getBoundingClientRect();
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }"""
        )
        if pos and pos.get("x") and pos.get("y"):
            await page.mouse.click(pos["x"], pos["y"])
            return True
    except Exception:
        pass
    return False


async def do_catalog(auth_file: Path, scopes: list[str], max_items: int = 300, max_scrolls: int = 20):
    cookies = load_cookies(auth_file)
    if not cookies or not has_login_cookie(cookies):
        emit({"ok": False, "platform": "douyin", "status": "auth_missing", "reason": "请先扫码登录抖音", "items": []})
        return

    from playwright.async_api import async_playwright

    want_fav = "favorite" in scopes
    want_like = "like" in scopes

    merged: dict[str, dict] = {}
    scope_ids: dict[str, set[str]] = {"favorite": set(), "like": set()}
    scope_api_hits: dict[str, int] = {"favorite": 0, "like": 0}
    scope_has_more: dict[str, bool] = {"favorite": True, "like": True}
    scope_warnings: list[str] = []
    captcha_hit = False
    auth_expired = False

    async with async_playwright() as p:
        browser = await launch_browser_with_fallback(p, headless=True)
        context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1366, "height": 900})
        await context.add_cookies(cookies)
        page = await context.new_page()

        async def on_resp(resp):
            nonlocal auth_expired
            url = resp.url
            is_fav_api = want_fav and (
                "/aweme/v1/web/aweme/listcollection/" in url
                or "/aweme/v1/web/collects/video/list/" in url
            )
            is_like_api = want_like and ("/aweme/v1/web/aweme/favorite/" in url)
            if not (is_fav_api or is_like_api):
                return
            scope_key = "favorite" if is_fav_api else "like"
            label = "收藏" if is_fav_api else "喜爱"
            try:
                data = await resp.json()
                if data.get("status_code") in (8, 2151, 10000):
                    auth_expired = True
                    return
                scope_api_hits[scope_key] += 1
                if data.get("status_code", 0) == 0 and "has_more" in data:
                    if data.get("has_more") in (0, False):
                        scope_has_more[scope_key] = False
                aweme_list = data.get("aweme_list") or []
                for aw in aweme_list:
                    entry = extract_aweme_entry(aw, label)
                    if not entry:
                        continue
                    vid = entry["video_id"]
                    scope_ids[scope_key].add(vid)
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

        tab_specs = []
        if want_fav:
            tab_specs.append(("favorite", "收藏", "https://www.douyin.com/user/self?showTab=favorite_collection"))
        if want_like:
            tab_specs.append(("like", "喜爱", "https://www.douyin.com/user/self?showTab=like"))

        for scope_key, label, target_url in tab_specs:
            if captcha_hit or auth_expired:
                break
            try:
                # 抖音冷启动需下载数十个前端分包，使用 commit + 事件轮询等待真实接口返回，避免 domcontentloaded 30s 误超时漏抓
                await page.goto(target_url, wait_until="commit", timeout=45000)

                clicked_subtab = False
                explicit_empty = False
                hits_before = scope_api_hits[scope_key]

                # 最多等待 45 秒让抖音前端水合并拉出首批数据；命中接口后立刻进入稳定缓冲
                for sec in range(45):
                    await asyncio.sleep(1.0)
                    if captcha_hit or auth_expired:
                        break
                    if scope_api_hits[scope_key] > hits_before:
                        # 抖音收藏页首批常在 1.5~2.5s 内连续分页预拉，多等 2.8s 收齐首批
                        await asyncio.sleep(2.8)
                        break
                    if sec == 18 and scope_key == "favorite" and not clicked_subtab:
                        clicked_subtab = await click_fav_video_subtab(page)
                    if sec % 3 == 2:
                        try:
                            body_text = await page.inner_text("body")
                        except Exception:
                            body_text = ""
                        if "验证" in body_text and ("滑块" in body_text or "拖动" in body_text):
                            captcha_hit = True
                            break
                        if sec >= 10 and "登录后即可" in body_text and len(merged) == 0:
                            auth_expired = True
                            break
                        if sec >= 15 and any(k in body_text for k in ("还没有收藏", "暂无收藏", "还没有喜欢的作品", "暂未点赞")):
                            explicit_empty = True
                            break

                if captcha_hit or auth_expired:
                    break

                if scope_api_hits[scope_key] == hits_before and not explicit_empty:
                    scope_warnings.append(f"抖音「{label}」列表等待超时未收到接口返回（可能网络较慢或风控限流）")
                    continue

                if not scope_has_more[scope_key]:
                    continue

                # 按单个 scope 独立翻页，防止「收藏」条数多时把「喜爱」截断（反之亦然）
                prev_scope_count = len(scope_ids[scope_key])
                stagnant = 0
                try:
                    await page.mouse.move(680, 520)
                except Exception:
                    pass
                for _ in range(max_scrolls):
                    if captcha_hit or auth_expired:
                        break
                    if len(scope_ids[scope_key]) >= max_items:
                        break
                    if not scope_has_more[scope_key]:
                        break
                    await page.mouse.wheel(0, random.randint(1500, 2300))
                    try:
                        await page.evaluate("window.scrollBy(0, 1800)")
                    except Exception:
                        pass
                    await asyncio.sleep(random.uniform(2.0, 3.2))
                    cur_scope_count = len(scope_ids[scope_key])
                    if cur_scope_count == prev_scope_count:
                        stagnant += 1
                        if stagnant >= 3:
                            break
                    else:
                        stagnant = 0
                        prev_scope_count = cur_scope_count
            except Exception as e:
                scope_warnings.append(f"抖音「{label}」列表抓取异常: {str(e)[:160]}")
                continue

        await browser.close()

    items = list(merged.values())
    scope_counts = {k: len(scope_ids[k]) for k in scopes if k in scope_ids}
    if captcha_hit:
        emit({
            "ok": False,
            "platform": "douyin",
            "status": "captcha_blocked",
            "reason": "触发抖音安全验证，已熔断停止，请人工验证后再继续",
            "scope_counts": scope_counts,
            "scope_warnings": scope_warnings,
            "items": items,
        })
    elif auth_expired and not items:
        emit({
            "ok": False,
            "platform": "douyin",
            "status": "auth_expired",
            "reason": "抖音登录已过期，请重新扫码登录",
            "scope_counts": scope_counts,
            "scope_warnings": scope_warnings,
            "items": [],
        })
    elif not items and scope_warnings:
        emit({
            "ok": False,
            "platform": "douyin",
            "status": "catalog_timeout",
            "reason": "；".join(scope_warnings),
            "scope_counts": scope_counts,
            "scope_warnings": scope_warnings,
            "items": [],
        })
    else:
        emit({
            "ok": True,
            "platform": "douyin",
            "status": "ok",
            "count": len(items),
            "scope_counts": scope_counts,
            "scope_api_hits": {k: scope_api_hits[k] for k in scopes if k in scope_api_hits},
            "scope_warnings": scope_warnings,
            "items": items,
        })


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
            await page.goto(target_url, wait_until="commit", timeout=40000)
            for _ in range(24):
                await asyncio.sleep(1.0)
                if found_urls or is_image_note:
                    await asyncio.sleep(1.0)
                    break
            if not found_urls and not is_image_note:
                try:
                    src_val = await page.evaluate("() => document.querySelector('video source, video')?.src || ''")
                    if src_val and src_val.startswith("http"):
                        found_urls.append(src_val)
                except Exception:
                    pass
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
    parser.add_argument("--max-items", type=int, default=300)
    parser.add_argument("--max-scrolls", type=int, default=20)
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
