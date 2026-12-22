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
import os
import random
import re
import shutil
import subprocess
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


def extract_article_text(aweme: dict) -> str:
    """解析抖音长文帖（aweme_type == 163）的 article_info.article_content 正文。"""
    art = aweme.get("article_info")
    if not isinstance(art, dict):
        return ""
    raw_content = art.get("article_content")
    texts: list[str] = []
    if isinstance(raw_content, str) and raw_content.strip():
        try:
            parsed = json.loads(raw_content)
            if isinstance(parsed, dict):
                for k in ("title", "article_title", "long_article_abstract", "abstract", "content", "body"):
                    val = parsed.get(k)
                    if isinstance(val, str) and val.strip():
                        texts.append(val.strip())
                for list_key in ("paragraphs", "blocks", "sections", "content_list"):
                    arr = parsed.get(list_key)
                    if isinstance(arr, list):
                        for blk in arr:
                            if isinstance(blk, str) and blk.strip():
                                texts.append(blk.strip())
                            elif isinstance(blk, dict):
                                t = blk.get("text") or blk.get("content") or ""
                                if isinstance(t, str) and t.strip():
                                    texts.append(t.strip())
        except Exception:
            texts.append(raw_content.strip())
    for k in ("title", "abstract", "desc"):
        v = art.get(k)
        if isinstance(v, str) and v.strip() and v.strip() not in texts:
            texts.append(v.strip())
    seen = set()
    uniq = []
    for t in texts:
        if t not in seen:
            seen.add(t)
            uniq.append(t)
    return "\n\n".join(uniq).strip()


def extract_image_urls(aweme: dict) -> list[str]:
    """提取图文轮播笔记（aweme_type == 68）或长文配图的高清图片地址列表。"""
    urls: list[str] = []
    for key in ("images", "image_infos", "image_list", "original_images"):
        arr = aweme.get(key)
        if not isinstance(arr, list):
            continue
        for item in arr:
            if not isinstance(item, dict):
                continue
            cand_list = (
                item.get("url_list")
                or (item.get("display_image") or {}).get("url_list")
                or item.get("download_url_list")
                or []
            )
            for u in cand_list:
                if isinstance(u, str) and u.startswith("http") and u not in urls:
                    urls.append(u)
                    break
    return urls[:15]


def extract_top_comments(raw_comments: list, author_sec_uid: str = "", limit: int = 15) -> list[dict]:
    """提炼高价值评论区信息：优先保留作者置顶、作者本人回复、以及高赞社区热评。"""
    if not isinstance(raw_comments, list):
        return []
    seen_ids = set()
    parsed = []
    for c in raw_comments:
        if not isinstance(c, dict):
            continue
        cid = str(c.get("cid") or "")
        if cid and cid in seen_ids:
            continue
        if cid:
            seen_ids.add(cid)
        text = (c.get("text") or "").strip()
        if not text:
            continue
        user_obj = c.get("user") or {}
        u_sec = str(user_obj.get("sec_uid") or "")
        is_author = bool(author_sec_uid and u_sec and u_sec == author_sec_uid)
        is_pinned = bool(c.get("stick_position") or c.get("is_top") or c.get("label_text") == "置顶")
        digg = int(c.get("digg_count") or 0)
        entry = {
            "user": (user_obj.get("nickname") or "匿名用户").strip()[:32],
            "text": text[:360],
            "digg_count": digg,
            "is_author": is_author,
            "is_pinned": is_pinned,
        }
        replies = c.get("reply_comment") or []
        if isinstance(replies, list):
            for rep in replies[:2]:
                if not isinstance(rep, dict):
                    continue
                r_txt = (rep.get("text") or "").strip()
                if not r_txt:
                    continue
                ru = rep.get("user") or {}
                r_is_author = bool(author_sec_uid and str(ru.get("sec_uid") or "") == author_sec_uid)
                if r_is_author or int(rep.get("digg_count") or 0) >= 10:
                    entry["author_reply"] = f"{(ru.get('nickname') or '作者').strip()}: {r_txt[:240]}"
                    break
        parsed.append(entry)

    parsed.sort(key=lambda x: (1 if x["is_pinned"] else 0, 1 if x["is_author"] else 0, x["digg_count"]), reverse=True)
    return parsed[:limit]


def extract_douyin_music(aweme: dict) -> dict | None:
    if not isinstance(aweme, dict):
        return None
    music = aweme.get("music")
    if not isinstance(music, dict) or not music:
        return None
    title = str(music.get("title") or "").strip()
    author = str(music.get("author") or music.get("owner_nickname") or "").strip()
    album = str(music.get("album") or "").strip()
    music_id = str(music.get("id_str") or music.get("id") or music.get("mid") or "").strip()
    if not title and not music_id:
        return None
    raw_dur = float(music.get("duration") or 0)
    dur_sec = round(raw_dur / 1000.0, 1) if raw_dur > 3600 else round(raw_dur, 1)
    is_orig = bool(music.get("is_original") or music.get("is_original_sound"))
    if not is_orig and "原声" in title and not album:
        is_orig = True
    cover_url = ""
    for k in ("cover_medium", "cover_thumb", "cover_large"):
        urls = (music.get(k) or {}).get("url_list") or []
        if urls and isinstance(urls[0], str) and urls[0].startswith("http"):
            cover_url = urls[0]
            break
    return {
        "title": title[:120],
        "author": author[:80],
        "album": album[:100],
        "music_id": music_id[:64],
        "platform": "douyin",
        "source_kind": "original_sound" if is_orig else "bgm",
        "is_original_sound": is_orig,
        "duration_sec": max(0.0, dur_sec),
        "cover_url": cover_url,
        "detected_via": "douyin_aweme_music",
    }


def extract_aweme_entry(aweme: dict, source_label: str) -> dict | None:
    vid = str(aweme.get("aweme_id") or "").strip()
    if not vid:
        return None
    author = aweme.get("author") or {}
    stats = aweme.get("statistics") or {}
    video = aweme.get("video") or {}
    aweme_type = int(aweme.get("aweme_type") or 0)

    cover_url = ""
    for k in ("origin_cover", "cover", "dynamic_cover"):
        urls = (video.get(k) or {}).get("url_list") or []
        if urls:
            cover_url = urls[0]
            break
    image_urls = extract_image_urls(aweme)
    if not cover_url and image_urls:
        cover_url = image_urls[0]

    article_text = extract_article_text(aweme)
    is_article = aweme_type == 163 or len(article_text) >= 30
    is_image_note = (aweme_type == 68 or (len(image_urls) > 0 and not (video.get("width") and video.get("height")))) and not is_article
    media_kind = "article" if is_article else ("image_note" if is_image_note else "video")

    # 绝不把图文/长文的背景音乐 MP3 误当作视频流！
    stream_url = ""
    if media_kind == "video":
        for addr_key in ("play_addr_h264", "play_addr"):
            play_urls = (video.get(addr_key) or {}).get("url_list") or []
            for u in play_urls:
                if isinstance(u, str) and u.startswith("http") and "tos-cn-ve-2774" not in u:
                    stream_url = u
                    break
            if stream_url:
                break

    avatar_urls = (author.get("avatar_thumb") or author.get("avatar_medium") or {}).get("url_list") or []
    author_avatar = avatar_urls[0] if avatar_urls else ""

    raw_desc = (aweme.get("desc") or "").strip()
    preview_title = (aweme.get("preview_title") or aweme.get("item_title") or "").strip()
    title = preview_title if (preview_title and len(re.sub(r"#[^\s#]+", "", raw_desc).strip()) < 6) else (raw_desc or preview_title)

    duration_ms = video.get("duration") or aweme.get("duration") or 0
    return {
        "platform": "douyin",
        "video_id": vid,
        "url": f"https://www.douyin.com/video/{vid}",
        "title": title,
        "author": (author.get("nickname") or "").strip(),
        "author_sec_uid": str(author.get("sec_uid") or "").strip(),
        "author_avatar": author_avatar,
        "aweme_type": aweme_type,
        "media_kind": media_kind,
        "published_at": aweme.get("create_time") or "",
        "duration": duration_ms if media_kind == "video" else 0,
        "digg_count": int(stats.get("digg_count") or 0),
        "comment_count": int(stats.get("comment_count") or 0),
        "cover_url": cover_url,
        "image_urls": image_urls,
        "article_text": article_text,
        "source_list": source_label,
        "stream_url": stream_url,
        "music_meta": extract_douyin_music(aweme),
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
    """当收藏页默认停留在「收藏夹」子标签且未自动拉取视频流时，精准点击「视频」子标签（兼容带数字如「视频 211」）。"""
    try:
        pos = await page.evaluate(
            """() => {
            const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
            const isLeafLike = (el) => el.children.length === 0 || (el.children.length <= 2 && norm(el.innerText).length <= 16);
            const els = Array.from(document.querySelectorAll('div, span, button, a, li, p'));
            const isVisibleTab = (el) => {
                const r = el.getBoundingClientRect();
                return r.width >= 20 && r.width <= 260 && r.height >= 16 && r.height <= 64 && r.y >= 130 && r.y <= 700 && r.x >= 120;
            };
            const folderEl = els.find(el => isLeafLike(el) && isVisibleTab(el) && /^收藏夹(?:\\s*\\d+)?$/.test(norm(el.innerText)));
            if (folderEl) {
                const fRect = folderEl.getBoundingClientRect();
                const vidEl = els.find(el => {
                    if (!isLeafLike(el) || !isVisibleTab(el)) return false;
                    const txt = norm(el.innerText);
                    if (!/^(?:全部)?视频(?:\\s*\\d+)?$/.test(txt)) return false;
                    const r = el.getBoundingClientRect();
                    return Math.abs(r.y - fRect.y) < 42 && r.x >= fRect.x - 10;
                });
                if (vidEl) {
                    const r = vidEl.getBoundingClientRect();
                    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
                }
            }
            // Fallback: locate subtab matching 视频 / 全部视频 inside main content header band
            const fallbackVid = els.find(el => {
                if (!isLeafLike(el) || !isVisibleTab(el)) return false;
                const txt = norm(el.innerText);
                return /^(?:全部)?视频(?:\\s*\\d+)?$/.test(txt);
            });
            if (fallbackVid) {
                const r = fallbackVid.getBoundingClientRect();
                return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
            }
            return null;
        }"""
        )
        if pos and pos.get("x") and pos.get("y"):
            await page.mouse.click(pos["x"], pos["y"])
            return True
    except Exception:
        pass
    return False


async def scroll_feed_down(page, step_px: int = 2000):
    """同时驱动鼠标滚轮与页面最大可滚动容器，防止抖音改用内层滚动容器导致翻页卡停。"""
    try:
        await page.mouse.move(720, 520)
        await page.mouse.wheel(0, step_px)
    except Exception:
        pass
    try:
        await page.evaluate(
            """(px) => {
            window.scrollBy(0, px);
            const se = document.scrollingElement;
            if (se) se.scrollTop += px;
            let best = null;
            let bestArea = 0;
            for (const el of document.querySelectorAll('div, main, section')) {
                const diff = el.scrollHeight - el.clientHeight;
                if (diff < 180) continue;
                const r = el.getBoundingClientRect();
                if (r.width < 320 || r.height < 260) continue;
                const st = window.getComputedStyle(el);
                if (!/(auto|scroll)/.test(st.overflowY || '')) continue;
                const area = r.width * r.height;
                if (area > bestArea) {
                    bestArea = area;
                    best = el;
                }
            }
            if (best) best.scrollTop += px;
        }""",
            step_px,
        )
    except Exception:
        pass


async def do_catalog(auth_file: Path, scopes: list[str], max_items: int = 500, max_scrolls: int = 35):
    cookies = load_cookies(auth_file)
    if not cookies or not has_login_cookie(cookies):
        emit({"ok": False, "platform": "douyin", "status": "auth_missing", "reason": "请先扫码登录抖音", "items": []})
        return

    from playwright.async_api import async_playwright

    want_fav = "favorite" in scopes
    want_like = "like" in scopes

    tab_specs = []
    if want_fav:
        tab_specs.append(("favorite", "收藏", "https://www.douyin.com/user/self?showTab=favorite_collection"))
    if want_like:
        tab_specs.append(("like", "喜爱", "https://www.douyin.com/user/self?showTab=like"))

    async def scan_scopes_in_browser(specs: list[tuple[str, str, str]], headless: bool) -> dict:
        scope_entries: dict[str, dict[str, dict]] = {k: {} for k, _, _ in specs}
        scope_hits: dict[str, int] = {k: 0 for k, _, _ in specs}
        scope_more: dict[str, bool] = {k: True for k, _, _ in specs}
        scope_status: dict[str, str] = {k: "pending" for k, _, _ in specs}
        scope_notes: dict[str, str] = {}
        active_scope = {"key": ""}
        captcha = False
        expired = False

        async with async_playwright() as p:
            browser = await launch_browser_with_fallback(p, headless=headless)
            context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1366, "height": 900})
            await context.add_cookies(cookies)
            page = await context.new_page()
            # Block heavy video/audio/font assets during metadata-only catalog scan to speed up SPA hydration
            await page.route(
                "**/*",
                lambda route: route.abort() if route.request.resource_type in ("media", "font") else route.continue_(),
            )

            async def on_resp(resp):
                nonlocal expired
                url = resp.url
                is_fav_api = want_fav and (
                    "/aweme/v1/web/aweme/listcollection/" in url
                    or "/aweme/v1/web/collects/video/list/" in url
                )
                is_like_api = want_like and ("/aweme/v1/web/aweme/favorite/" in url)
                if not (is_fav_api or is_like_api):
                    return
                scope_key = "favorite" if is_fav_api else "like"
                if scope_key not in scope_entries:
                    return
                label = "收藏" if is_fav_api else "喜爱"
                try:
                    data = await resp.json()
                    sc = int(data.get("status_code") or 0)
                    if sc in (8, 2151, 10000):
                        expired = True
                        return
                    if sc != 0:
                        msg = str(data.get("status_msg") or f"status_code={sc}")[:80]
                        scope_notes[scope_key] = f"抖音「{label}」接口返回异常（{msg}）"
                        return
                    scope_hits[scope_key] += 1
                    if "has_more" in data and data.get("has_more") in (0, False):
                        scope_more[scope_key] = False
                    aweme_list = data.get("aweme_list") or []
                    for aw in aweme_list:
                        entry = extract_aweme_entry(aw, label)
                        if not entry:
                            continue
                        vid = entry["video_id"]
                        if vid not in scope_entries[scope_key]:
                            scope_entries[scope_key][vid] = entry
                        elif not scope_entries[scope_key][vid].get("stream_url") and entry.get("stream_url"):
                            scope_entries[scope_key][vid]["stream_url"] = entry["stream_url"]
                except Exception:
                    pass

            page.on("response", on_resp)
            try:
                for scope_key, label, target_url in specs:
                    if captcha or expired:
                        scope_status[scope_key] = "captcha_blocked" if captcha else "auth_expired"
                        break
                    active_scope["key"] = scope_key
                    try:
                        await page.goto(target_url, wait_until="commit", timeout=45000)

                        explicit_empty = False
                        hits_before = scope_hits[scope_key]

                        # 最多等待 55 秒让抖音前端 110+ 个分包水合并拉出首批数据；收藏页在 12~44s 多次尝试点击「视频」子标签
                        for sec in range(55):
                            await asyncio.sleep(1.0)
                            if captcha or expired:
                                break
                            if scope_hits[scope_key] > hits_before:
                                await asyncio.sleep(2.8)
                                break
                            if scope_key == "favorite" and sec in (12, 20, 28, 36, 44):
                                await click_fav_video_subtab(page)
                            if sec % 3 == 2:
                                try:
                                    body_text = await page.inner_text("body")
                                except Exception:
                                    body_text = ""
                                if "验证" in body_text and ("滑块" in body_text or "拖动" in body_text):
                                    captcha = True
                                    break
                                if sec >= 10 and "登录后即可" in body_text and len(scope_entries[scope_key]) == 0:
                                    expired = True
                                    break
                                if sec >= 15 and any(k in body_text for k in ("还没有收藏", "暂无收藏", "还没有喜欢的作品", "暂未点赞")):
                                    explicit_empty = True
                                    break

                        if captcha:
                            scope_status[scope_key] = "captcha_blocked"
                            break
                        if expired:
                            scope_status[scope_key] = "auth_expired"
                            break

                        if scope_hits[scope_key] == hits_before:
                            if explicit_empty:
                                scope_status[scope_key] = "empty"
                                scope_more[scope_key] = False
                            else:
                                scope_status[scope_key] = "timeout"
                                scope_notes[scope_key] = f"抖音「{label}」列表等待超时未收到接口返回（可能无头风控空壳或网络较慢）"
                            continue

                        if not scope_more[scope_key]:
                            scope_status[scope_key] = "empty" if len(scope_entries[scope_key]) == 0 else "ok"
                            continue

                        prev_scope_count = len(scope_entries[scope_key])
                        stagnant = 0
                        hit_limit = False
                        stopped_by_stagnant = False
                        for _ in range(max_scrolls):
                            if captcha or expired:
                                break
                            if len(scope_entries[scope_key]) >= max_items:
                                hit_limit = scope_more[scope_key]
                                break
                            if not scope_more[scope_key]:
                                break
                            await scroll_feed_down(page, random.randint(1700, 2500))
                            await asyncio.sleep(random.uniform(2.0, 3.0))
                            cur_scope_count = len(scope_entries[scope_key])
                            if cur_scope_count == prev_scope_count:
                                stagnant += 1
                                if stagnant == 2:
                                    try:
                                        await page.keyboard.press("End")
                                    except Exception:
                                        pass
                                    await asyncio.sleep(2.4)
                                    cur_scope_count = len(scope_entries[scope_key])
                                    if cur_scope_count > prev_scope_count:
                                        stagnant = 0
                                        prev_scope_count = cur_scope_count
                                        continue
                                if stagnant >= 4:
                                    stopped_by_stagnant = scope_more[scope_key]
                                    break
                            else:
                                stagnant = 0
                                prev_scope_count = cur_scope_count

                        if captcha:
                            scope_status[scope_key] = "captcha_blocked"
                        elif expired:
                            scope_status[scope_key] = "auth_expired"
                        elif len(scope_entries[scope_key]) == 0 and not scope_more[scope_key]:
                            scope_status[scope_key] = "empty"
                        elif hit_limit or stopped_by_stagnant or scope_more[scope_key]:
                            scope_status[scope_key] = "truncated"
                            scope_notes[scope_key] = (
                                f"抖音「{label}」达到上限 {max_items} 条后停止"
                                if hit_limit
                                else (
                                    f"抖音「{label}」翻页后半段加载停滞（已拉取顶部最新 {len(scope_entries[scope_key])} 条）"
                                    if stopped_by_stagnant
                                    else f"抖音「{label}」达到最大翻页数 {max_scrolls} 后停止（已拉取顶部最新 {len(scope_entries[scope_key])} 条）"
                                )
                            )
                        else:
                            scope_status[scope_key] = "ok"
                    except Exception as e:
                        scope_status[scope_key] = "error"
                        scope_notes[scope_key] = f"抖音「{label}」列表抓取异常: {str(e)[:160]}"
                        continue
            finally:
                await browser.close()

        return {
            "scope_entries": scope_entries,
            "scope_hits": scope_hits,
            "scope_more": scope_more,
            "scope_status": scope_status,
            "scope_notes": scope_notes,
            "captcha": captcha,
            "expired": expired,
        }

    # Pass 1: fast headless scan
    res = await scan_scopes_in_browser(tab_specs, headless=True)

    # Pass 2: if any scope suffered Douyin's blank headless risk-control shell (timeout/error with 0 hits), auto-retry ONLY failed scopes with visible window!
    retry_specs = [
        spec for spec in tab_specs
        if res["scope_status"].get(spec[0]) in ("timeout", "error")
        and res["scope_hits"].get(spec[0], 0) == 0
        and not res["captcha"]
        and not res["expired"]
    ]
    visible_retried_scopes: list[str] = []
    if retry_specs:
        visible_retried_scopes = [s[0] for s in retry_specs]
        retry_res = await scan_scopes_in_browser(retry_specs, headless=False)
        if retry_res["captcha"]:
            res["captcha"] = True
        if retry_res["expired"]:
            res["expired"] = True
        for k, _, _ in retry_specs:
            # Always prefer visible retry result when it received API hits or resolved empty/captcha/expired
            if retry_res["scope_hits"].get(k, 0) > 0 or retry_res["scope_status"].get(k) in ("empty", "ok", "truncated", "captcha_blocked", "auth_expired"):
                res["scope_entries"][k] = retry_res["scope_entries"][k]
                res["scope_hits"][k] = retry_res["scope_hits"][k]
                res["scope_more"][k] = retry_res["scope_more"][k]
                res["scope_status"][k] = retry_res["scope_status"][k]
                if k in retry_res["scope_notes"]:
                    res["scope_notes"][k] = retry_res["scope_notes"][k]
                else:
                    res["scope_notes"].pop(k, None)

    # Merge across requested scopes preserving order (favorite first -> like second)
    merged: dict[str, dict] = {}
    for scope_key, label, _ in tab_specs:
        for vid, entry in res["scope_entries"].get(scope_key, {}).items():
            if vid in merged:
                if merged[vid]["source_list"] != label:
                    merged[vid]["source_list"] = "赞+藏"
                if not merged[vid].get("stream_url") and entry.get("stream_url"):
                    merged[vid]["stream_url"] = entry["stream_url"]
            else:
                merged[vid] = dict(entry)

    items = list(merged.values())
    scope_counts = {k: len(res["scope_entries"].get(k, {})) for k in scopes if k in ("favorite", "like")}
    scope_status = {k: res["scope_status"].get(k, "error") for k in scopes if k in ("favorite", "like")}
    scope_has_more = {k: bool(res["scope_more"].get(k, False)) for k in scopes if k in ("favorite", "like")}
    scope_api_hits = {k: int(res["scope_hits"].get(k, 0)) for k in scopes if k in ("favorite", "like")}
    scope_warnings = [res["scope_notes"][k] for k in scopes if k in res["scope_notes"] and res["scope_notes"][k]]
    incomplete_scopes = [k for k, st in scope_status.items() if st in ("timeout", "error", "captcha_blocked", "auth_expired")]
    truncated_scopes = [k for k, st in scope_status.items() if st == "truncated"]

    if res["captcha"]:
        emit({
            "ok": False,
            "platform": "douyin",
            "status": "captcha_blocked",
            "reason": "触发抖音安全验证，已熔断停止，请人工验证后再继续",
            "scope_counts": scope_counts,
            "scope_status": scope_status,
            "scope_has_more": scope_has_more,
            "scope_api_hits": scope_api_hits,
            "incomplete_scopes": incomplete_scopes,
            "truncated_scopes": truncated_scopes,
            "visible_retried_scopes": visible_retried_scopes,
            "scope_warnings": scope_warnings,
            "items": items,
        })
    elif res["expired"] and not items:
        emit({
            "ok": False,
            "platform": "douyin",
            "status": "auth_expired",
            "reason": "抖音登录已过期，请重新扫码登录",
            "scope_counts": scope_counts,
            "scope_status": scope_status,
            "scope_has_more": scope_has_more,
            "scope_api_hits": scope_api_hits,
            "incomplete_scopes": incomplete_scopes,
            "truncated_scopes": truncated_scopes,
            "visible_retried_scopes": visible_retried_scopes,
            "scope_warnings": scope_warnings,
            "items": [],
        })
    elif incomplete_scopes:
        lbl_map = {"favorite": "收藏", "like": "喜爱"}
        missing_lbls = "、".join(lbl_map.get(s, s) for s in incomplete_scopes)
        emit({
            "ok": False,
            "platform": "douyin",
            "status": "catalog_timeout" if not items else "partial_catalog_failure",
            "partial_ok": bool(items),
            "reason": f"抖音「{missing_lbls}」列表在无头与显式窗重试后仍未收到接口返回，已拦截以防漏抓（" + ("；".join(scope_warnings) or "请稍后重试或检查登录态") + "）",
            "scope_counts": scope_counts,
            "scope_status": scope_status,
            "scope_has_more": scope_has_more,
            "scope_api_hits": scope_api_hits,
            "incomplete_scopes": incomplete_scopes,
            "truncated_scopes": truncated_scopes,
            "visible_retried_scopes": visible_retried_scopes,
            "scope_warnings": scope_warnings,
            "items": items,
        })
    else:
        emit({
            "ok": True,
            "platform": "douyin",
            "status": "ok",
            "count": len(items),
            "scope_counts": scope_counts,
            "scope_status": scope_status,
            "scope_has_more": scope_has_more,
            "scope_api_hits": scope_api_hits,
            "incomplete_scopes": [],
            "truncated_scopes": truncated_scopes,
            "visible_retried_scopes": visible_retried_scopes,
            "scope_warnings": scope_warnings,
            "items": items,
        })


def find_ffprobe() -> str:
    env_p = os.environ.get("FFPROBE_PATH", "")
    if env_p and os.path.exists(env_p):
        return env_p
    found = shutil.which("ffprobe")
    if found:
        return found
    for common in (Path(r"C:\ffmpeg\bin\ffprobe.exe"), Path(r"C:\Program Files\ffmpeg\bin\ffprobe.exe")):
        if common.exists():
            return str(common)
    return ""


def probe_mp4_integrity(video_path: Path, expected_dur_sec: float = 0.0, from_sniffed_fallback: bool = False) -> tuple[bool, float, str]:
    """
    严格校验下载的 MP4 文件完整性与时长匹配：
    1. 拒绝 HTML/JSON 报错页与 <12KB 空壳
    2. ffprobe 核实真实视频流、分辨率 >=120px 与有效时长
    3. 严防错下 2 秒页面动效（如抖音小兔/引导片）或网络断流半截视频（如 69s 只下到 46s）
    """
    if not video_path.exists():
        return False, 0.0, "文件不存在"
    size = video_path.stat().st_size
    if size < 12_000:
        return False, 0.0, f"文件过小（{size} B）"
    try:
        head = video_path.read_bytes()[:64].lstrip().lower()
        if head.startswith((b"<html", b"<!doc", b"<?xml", b'{"status', b'{"code', b'{"error')):
            return False, 0.0, "返回内容为网页或接口错误文本而非视频流"
    except Exception:
        return False, 0.0, "无法读取文件头"

    ffprobe_bin = find_ffprobe()
    if not ffprobe_bin:
        return True, expected_dur_sec, ""

    try:
        res = subprocess.run(
            [ffprobe_bin, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(video_path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=20,
        )
        if res.returncode != 0:
            return False, 0.0, "ffprobe 无法解析该 MP4（文件损坏或格式非法）"
        data = json.loads(res.stdout or "{}")
        actual_dur = float((data.get("format") or {}).get("duration") or 0.0)
        has_vid = False
        w = h = 0
        for s in data.get("streams") or []:
            if s.get("codec_type") == "video":
                has_vid = True
                w = int(s.get("width") or 0)
                h = int(s.get("height") or 0)
                if actual_dur <= 0 and s.get("duration"):
                    actual_dur = float(s.get("duration") or 0.0)
                break
        if not has_vid or w < 120 or h < 120 or actual_dur <= 0.6:
            return False, actual_dur, f"缺少有效视频画面或时长异常（{w}x{h}, {actual_dur:.1f}s）"

        # Anti-mascot / anti-truncation duration verification!
        if expected_dur_sec >= 8.0:
            min_ok = max(3.8, expected_dur_sec * 0.70)
            max_ok = expected_dur_sec * 1.40 + 6.0
            if actual_dur < min_ok or actual_dur > max_ok:
                return (
                    False,
                    actual_dur,
                    f"下载时长严重不匹配（实际 {actual_dur:.1f}s，原片应为 {expected_dur_sec:.1f}s，疑似抓到页面装饰小动画或网络半截流）",
                )
        elif from_sniffed_fallback and actual_dur < 4.5:
            return False, actual_dur, f"页面嗅探到的短片段仅 {actual_dur:.1f}s，疑似非目标正片"

        return True, actual_dur, ""
    except Exception as e:
        return False, 0.0, f"视频完整性校验异常: {str(e)[:100]}"


def extract_detail_video_urls(vid_obj: dict) -> list[str]:
    """从 aweme_detail.video 提取高兼容性 MP4 候选地址（优先 H.264 + bit_rate 列表，过滤纯音频流）。"""
    out: list[str] = []
    if not isinstance(vid_obj, dict):
        return out

    def add_url(u: str):
        if isinstance(u, str) and u.startswith("http") and "tos-cn-ve-2774" not in u and u not in out:
            out.append(u)

    for addr_key in ("play_addr_h264", "play_addr", "download_addr"):
        for vu in (vid_obj.get(addr_key) or {}).get("url_list") or []:
            add_url(vu)

    bit_rates = vid_obj.get("bit_rate") or []
    if isinstance(bit_rates, list):
        # Prefer H.264 (is_h265 == 0) first for maximum compatibility
        sorted_br = sorted(
            [b for b in bit_rates if isinstance(b, dict)],
            key=lambda b: (1 if int(b.get("is_h265") or 0) == 0 else 0, int(b.get("bit_rate") or 0)),
            reverse=True,
        )
        for br in sorted_br:
            for vu in (br.get("play_addr") or {}).get("url_list") or []:
                add_url(vu)
    return out


def download_stream_http(stream_url: str, out_path: Path, cookie_header: str = "", retries: int = 2) -> int:
    last_err: Exception | None = None
    for attempt in range(max(1, retries)):
        try:
            req = urllib.request.Request(
                stream_url,
                headers={
                    "User-Agent": USER_AGENT,
                    "Referer": "https://www.douyin.com/",
                    **({"Cookie": cookie_header} if cookie_header else {}),
                },
            )
            out_path.parent.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(req, timeout=90) as resp:
                ct = (resp.headers.get("Content-Type") or "").lower()
                if any(bad in ct for bad in ("text/html", "application/json", "text/plain")):
                    raise RuntimeError(f"非媒体响应 Content-Type={ct}")
                expected_len = 0
                try:
                    expected_len = int(resp.headers.get("Content-Length") or 0)
                except Exception:
                    expected_len = 0

                total = 0
                with open(out_path, "wb") as f:
                    while True:
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        f.write(chunk)
                        total += len(chunk)
                        if total > 350 * 1024 * 1024:
                            raise RuntimeError("视频超过 350MB 安全上限")
                if expected_len > 10_000 and total < int(expected_len * 0.98):
                    raise RuntimeError(f"下载不完整（收到 {total} / {expected_len} B，疑似中途断流）")
                return total
        except Exception as e:
            last_err = e
            out_path.unlink(missing_ok=True)
            if attempt + 1 < retries:
                time.sleep(1.2)
    raise last_err or RuntimeError("下载流失败")


def download_image_slides(image_urls: list[str], slides_dir: Path, cookie_header: str = "") -> list[str]:
    slides_dir.mkdir(parents=True, exist_ok=True)
    saved: list[str] = []
    for idx, u in enumerate(image_urls[:15], start=1):
        out_img = slides_dir / f"slide_{idx:02d}.jpg"
        try:
            sz = download_stream_http(u, out_img, cookie_header)
            if sz > 1500:
                saved.append(str(out_img))
            else:
                out_img.unlink(missing_ok=True)
        except Exception:
            out_img.unlink(missing_ok=True)
    return saved


async def do_creator_catalog(auth_file: Path, creator_url: str = "", sec_uid: str = "", max_items: int = 120, max_scrolls: int = 12):
    """使用已登录抖音账号抓取重点关注博主的主页信息与历史/最新作品列表。"""
    cookies = load_cookies(auth_file)
    if not cookies or not has_login_cookie(cookies):
        emit({"ok": False, "platform": "douyin", "status": "auth_missing", "reason": "请先扫码登录抖音", "items": []})
        return

    target_url = creator_url.strip()
    if not target_url and sec_uid.strip():
        target_url = f"https://www.douyin.com/user/{sec_uid.strip()}"
    if not target_url:
        emit({"ok": False, "platform": "douyin", "status": "bad_args", "reason": "请提供 --creator-url 或 --sec-uid", "items": []})
        return

    from playwright.async_api import async_playwright

    api_hits = 0
    has_more = True
    captcha_hit = False
    auth_expired = False

    async def attempt(headless: bool):
        """Run one profile scan.

        Douyin frequently serves a blank shell (risk-control) to headless browsers, so the
        caller retries with a visible window before declaring the profile empty.
        """
        creator_info: dict = {"sec_uid": sec_uid.strip(), "nickname": "", "avatar_url": "", "signature": "", "follower_count": 0, "aweme_count": 0, "profile_url": target_url}
        merged: dict[str, dict] = {}
        hits = 0
        more = True
        captcha = False
        expired = False

        async with async_playwright() as p:
            browser = await launch_browser_with_fallback(p, headless=headless)
            context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1366, "height": 900})
            await context.add_cookies(cookies)
            page = await context.new_page()

            async def on_resp(resp):
                nonlocal hits, more, expired
                u = resp.url
                if "/aweme/v1/web/user/profile/other/" in u:
                    try:
                        d = await resp.json()
                        user = d.get("user") or {}
                        if user.get("sec_uid"):
                            creator_info["sec_uid"] = str(user.get("sec_uid") or "")
                            creator_info["profile_url"] = f"https://www.douyin.com/user/{creator_info['sec_uid']}"
                        if user.get("nickname"):
                            creator_info["nickname"] = str(user.get("nickname") or "").strip()
                        av = (user.get("avatar_larger") or user.get("avatar_medium") or user.get("avatar_thumb") or {}).get("url_list") or []
                        if av:
                            creator_info["avatar_url"] = av[0]
                        creator_info["signature"] = str(user.get("signature") or "").strip()[:200]
                        creator_info["follower_count"] = int(user.get("follower_count") or user.get("mplatform_followers_count") or 0)
                        creator_info["aweme_count"] = int(user.get("aweme_count") or 0)
                    except Exception:
                        pass
                elif "/aweme/v1/web/aweme/post/" in u:
                    try:
                        d = await resp.json()
                        if d.get("status_code") in (8, 2151, 10000):
                            expired = True
                            return
                        hits += 1
                        if d.get("status_code", 0) == 0 and "has_more" in d and d.get("has_more") in (0, False):
                            more = False
                        for aw in (d.get("aweme_list") or []):
                            entry = extract_aweme_entry(aw, "关注博主")
                            if not entry:
                                continue
                            if not creator_info["nickname"] and entry.get("author"):
                                creator_info["nickname"] = entry["author"]
                            if not creator_info["sec_uid"] and entry.get("author_sec_uid"):
                                creator_info["sec_uid"] = entry["author_sec_uid"]
                                creator_info["profile_url"] = f"https://www.douyin.com/user/{creator_info['sec_uid']}"
                            if not creator_info["avatar_url"] and entry.get("author_avatar"):
                                creator_info["avatar_url"] = entry["author_avatar"]
                            merged[entry["video_id"]] = entry
                    except Exception:
                        pass

            page.on("response", on_resp)
            try:
                await page.goto(target_url, wait_until="commit", timeout=45000)
                for sec in range(45):
                    await asyncio.sleep(1.0)
                    if captcha or expired:
                        break
                    if hits > 0:
                        await asyncio.sleep(2.4)
                        break
                    if sec % 3 == 2:
                        try:
                            body_text = await page.inner_text("body")
                        except Exception:
                            body_text = ""
                        if "验证" in body_text and ("滑块" in body_text or "拖动" in body_text):
                            captcha = True
                            break
                        if sec >= 15 and "私密账号" in body_text:
                            break

                if not captcha and not expired and hits > 0 and more:
                    prev_cnt = len(merged)
                    stagnant = 0
                    for _ in range(max_scrolls):
                        if captcha or expired or not more or len(merged) >= max_items:
                            break
                        await scroll_feed_down(page, random.randint(1700, 2500))
                        await asyncio.sleep(random.uniform(2.0, 3.0))
                        if len(merged) == prev_cnt:
                            stagnant += 1
                            if stagnant == 2:
                                try:
                                    await page.keyboard.press("End")
                                except Exception:
                                    pass
                                await asyncio.sleep(2.4)
                                if len(merged) > prev_cnt:
                                    stagnant = 0
                                    prev_cnt = len(merged)
                                    continue
                            if stagnant >= 4:
                                break
                        else:
                            stagnant = 0
                            prev_cnt = len(merged)
            finally:
                await browser.close()

        return {
            "creator_info": creator_info,
            "merged": merged,
            "hits": hits,
            "more": more,
            "captcha": captcha,
            "expired": expired,
        }

    results = []
    for headless_mode in (True, False):
        try:
            res = await attempt(headless_mode)
        except Exception as e:
            if headless_mode is False:
                emit({"ok": False, "platform": "douyin", "status": "creator_error", "reason": str(e)[:180], "creator": {}, "items": []})
                return
            continue
        results.append(res)
        if res["hits"] > 0 or res["captcha"] or res["expired"]:
            break

    final = results[-1] if results else {"creator_info": {"sec_uid": sec_uid.strip(), "nickname": "", "avatar_url": "", "signature": "", "follower_count": 0, "aweme_count": 0, "profile_url": target_url}, "merged": {}, "hits": 0, "more": True, "captcha": False, "expired": False}
    creator_info = final["creator_info"]
    merged = final["merged"]
    api_hits = final["hits"]
    captcha_hit = final["captcha"]
    auth_expired = final["expired"]

    items = list(merged.values())[:max_items]
    if captcha_hit:
        emit({"ok": False, "platform": "douyin", "status": "captcha_blocked", "reason": "访问博主主页触发安全验证，已熔断停止", "creator": creator_info, "items": items})
    elif auth_expired and not items:
        emit({"ok": False, "platform": "douyin", "status": "auth_expired", "reason": "抖音登录已过期，请重新扫码登录", "creator": creator_info, "items": []})
    elif not items and api_hits == 0:
        emit({"ok": False, "platform": "douyin", "status": "creator_empty", "reason": "未能拉取到该博主公开作品（可能为私密账号、链接无效或网络超时）", "creator": creator_info, "items": []})
    else:
        emit({"ok": True, "platform": "douyin", "status": "ok", "creator": creator_info, "count": len(items), "items": items})


async def do_download(
    auth_file: Path,
    video_id: str,
    url: str,
    out_path: Path,
    stream_url: str = "",
    with_comments: bool = True,
    slides_dir: Path | None = None,
    out_meta: Path | None = None,
    expected_duration: float = 0.0,
):
    cookies = load_cookies(auth_file)
    cookie_header = "; ".join(f"{c.get('name')}={c.get('value')}" for c in cookies if c.get("name"))

    def write_meta(meta: dict):
        if out_meta:
            out_meta.parent.mkdir(parents=True, exist_ok=True)
            out_meta.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    # Fast path only when comments are explicitly skipped AND stream_url passes strict MP4 + duration integrity verification!
    if stream_url and not with_comments and "tos-cn-ve-2774" not in stream_url:
        try:
            sz = download_stream_http(stream_url, out_path, cookie_header, retries=2)
            ok_vid, actual_dur, _ = probe_mp4_integrity(out_path, expected_dur_sec=expected_duration, from_sniffed_fallback=False)
            if sz > 12_000 and ok_vid:
                write_meta({
                    "media_kind": "video",
                    "comments": [],
                    "article_text": "",
                    "image_paths": [],
                    "actual_duration_sec": round(actual_dur, 1),
                    "expected_duration_sec": round(expected_duration, 1),
                })
                emit({
                    "ok": True,
                    "media_kind": "video",
                    "path": str(out_path),
                    "size_bytes": sz,
                    "actual_duration_sec": round(actual_dur, 1),
                    "via": "direct_stream",
                    "comments_count": 0,
                })
                return
            out_path.unlink(missing_ok=True)
        except Exception:
            out_path.unlink(missing_ok=True)

    from playwright.async_api import async_playwright

    target_url = url or f"https://www.douyin.com/video/{video_id}"

    async def probe_video_page(headless: bool) -> dict:
        detail_urls_local: list[str] = []
        found_urls_local: list[str] = []
        detail_local: dict = {}
        comments_local: list = []
        captcha_local = False
        err_local = ""

        async with async_playwright() as p:
            browser = await launch_browser_with_fallback(p, headless=headless)
            context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1366, "height": 900})
            if cookies:
                await context.add_cookies(cookies)
            page = await context.new_page()

            async def on_resp(resp):
                u = resp.url
                ct = resp.headers.get("content-type", "")
                if "/aweme/v1/web/aweme/detail/" in u:
                    try:
                        data = await resp.json()
                        detail = data.get("aweme_detail") or {}
                        d_vid = str(detail.get("aweme_id") or "")
                        if detail and (not video_id or not d_vid or d_vid == str(video_id)):
                            detail_local.update(detail)
                            for vu in extract_detail_video_urls(detail.get("video") or {}):
                                if vu not in detail_urls_local:
                                    detail_urls_local.append(vu)
                    except Exception:
                        pass
                elif "/aweme/v1/web/comment/list/" in u:
                    try:
                        if not video_id or f"aweme_id={video_id}" in u:
                            data = await resp.json()
                            cmts = data.get("comments") or []
                            if isinstance(cmts, list):
                                comments_local.extend(cmts)
                    except Exception:
                        pass
                elif ("video/mp4" in ct or ("douyinvod.com" in u and "mime_type=video_mp4" in u)):
                    # Ignore tiny UI mascot/sticker/banner animations from unrelated CDN paths
                    if "tos-cn-ve-2774" not in u and u not in found_urls_local:
                        found_urls_local.append(u)

            page.on("response", on_resp)
            try:
                await page.goto(target_url, wait_until="commit", timeout=45000)
                detail_arrived_sec = -1
                for sec in range(38):
                    await asyncio.sleep(1.0)
                    has_detail = bool(detail_local)
                    if has_detail and detail_arrived_sec < 0:
                        detail_arrived_sec = sec
                    has_cmts = (not with_comments) or len(comments_local) > 0
                    if has_detail and has_cmts:
                        await asyncio.sleep(1.2)
                        break
                    if has_detail and with_comments and int((detail_local.get("statistics") or {}).get("comment_count") or 0) == 0:
                        break
                    if detail_arrived_sec >= 0 and (sec - detail_arrived_sec) >= 7:
                        break
                    if sec % 4 == 3:
                        try:
                            txt = await page.inner_text("body")
                            if "验证" in txt and ("滑块" in txt or "拖动" in txt):
                                captcha_local = True
                                break
                        except Exception:
                            pass
                if detail_local and int(detail_local.get("aweme_type") or 0) == 163:
                    try:
                        dom_article = await page.evaluate(
                            """() => {
                            const nodes = Array.from(document.querySelectorAll('article, [class*="article"], [class*="long-text"], [class*="note"]'));
                            const texts = nodes.map(n => (n.innerText || '').trim()).filter(t => t.length > 120);
                            texts.sort((a, b) => b.length - a.length);
                            return texts[0] || '';
                        }"""
                        )
                        if dom_article and len(dom_article) > len(extract_article_text(detail_local)):
                            detail_local["_dom_article_text"] = dom_article[:12000]
                    except Exception:
                        pass
            except Exception as e:
                err_local = str(e)[:140]
            finally:
                await browser.close()

        return {
            "detail_urls": detail_urls_local,
            "found_urls": found_urls_local,
            "detail_obj": detail_local,
            "raw_comments": comments_local,
            "captcha_hit": captcha_local,
            "error": err_local,
        }

    # Try headless first; if Douyin served a blank risk-control shell (no detail_obj & no captcha), auto-retry once with visible window!
    page_res = await probe_video_page(headless=True)
    if not page_res["detail_obj"] and not page_res["captcha_hit"]:
        retry_res = await probe_video_page(headless=False)
        if retry_res["detail_obj"] or len(retry_res["detail_urls"]) > len(page_res["detail_urls"]):
            page_res = retry_res

    detail_urls = page_res["detail_urls"]
    found_urls = page_res["found_urls"]
    detail_obj = page_res["detail_obj"]
    raw_comments = page_res["raw_comments"]
    captcha_hit = page_res["captcha_hit"]

    if captcha_hit and not detail_obj and not detail_urls:
        emit({"ok": False, "status": "captcha_blocked", "reason": "打开视频详情触发抖音安全验证，已熔断停止"})
        return

    au = detail_obj.get("author") or {}
    author_sec_uid = str(au.get("sec_uid") or "").strip()
    av_urls = (au.get("avatar_thumb") or au.get("avatar_medium") or {}).get("url_list") or []
    author_avatar = av_urls[0] if av_urls else ""
    top_comments = extract_top_comments(raw_comments, author_sec_uid=author_sec_uid, limit=15)
    music_meta = extract_douyin_music(detail_obj)

    aweme_type = int(detail_obj.get("aweme_type") or 0)
    article_text = detail_obj.get("_dom_article_text") or extract_article_text(detail_obj)
    image_urls = extract_image_urls(detail_obj)
    cover_urls = ((detail_obj.get("video") or {}).get("origin_cover") or (detail_obj.get("video") or {}).get("cover") or {}).get("url_list") or []

    # Ground-truth expected duration from aweme_detail (ms -> sec), fallback to CLI --expected-duration
    raw_detail_ms = float((detail_obj.get("video") or {}).get("duration") or detail_obj.get("duration") or 0.0)
    detail_dur_sec = (raw_detail_ms / 1000.0) if raw_detail_ms > 1000 else raw_detail_ms
    strict_expected_dur = detail_dur_sec if detail_dur_sec >= 1.0 else expected_duration

    is_article = aweme_type == 163 or len(article_text) >= 30
    is_image_note = (aweme_type == 68 or (len(image_urls) > 0 and not detail_urls)) and not is_article

    if is_article:
        slide_targets = image_urls or (cover_urls[:1] if cover_urls else [])
        saved_imgs = download_image_slides(slide_targets, slides_dir or (out_path.parent / f"{out_path.stem}_slides"), cookie_header) if slide_targets else []
        meta = {
            "media_kind": "article",
            "article_text": article_text,
            "image_paths": saved_imgs,
            "comments": top_comments,
            "author_sec_uid": author_sec_uid,
            "author_avatar": author_avatar,
            "music_meta": music_meta,
        }
        write_meta(meta)
        emit({"ok": True, "media_kind": "article", "path": "", "article_chars": len(article_text), "slides_count": len(saved_imgs), "comments_count": len(top_comments), "music_meta": music_meta, "meta_path": str(out_meta) if out_meta else "", "via": "article_detail"})
        return

    if is_image_note:
        saved_imgs = download_image_slides(image_urls, slides_dir or (out_path.parent / f"{out_path.stem}_slides"), cookie_header)
        if saved_imgs:
            meta = {
                "media_kind": "image_note",
                "article_text": article_text,
                "image_paths": saved_imgs,
                "comments": top_comments,
                "author_sec_uid": author_sec_uid,
                "author_avatar": author_avatar,
                "music_meta": music_meta,
            }
            write_meta(meta)
            emit({"ok": True, "media_kind": "image_note", "path": "", "slides_count": len(saved_imgs), "comments_count": len(top_comments), "music_meta": music_meta, "meta_path": str(out_meta) if out_meta else "", "via": "image_slides"})
            return

    # Strictly try verified aweme_detail URLs FIRST, then catalog stream_url, and ONLY last sniffed found_urls (with anti-mascot duration check!)
    candidates: list[tuple[str, bool]] = []
    seen_cands: set[str] = set()
    for u in detail_urls:
        if u not in seen_cands:
            seen_cands.add(u)
            candidates.append((u, False))
    if stream_url and "tos-cn-ve-2774" not in stream_url and stream_url not in seen_cands:
        seen_cands.add(stream_url)
        candidates.append((stream_url, False))
    for u in found_urls:
        if u not in seen_cands:
            seen_cands.add(u)
            candidates.append((u, True))

    reject_reasons: list[str] = []
    for candidate, is_sniffed in candidates:
        try:
            sz = download_stream_http(candidate, out_path, cookie_header, retries=2)
            ok_vid, actual_dur, reason = probe_mp4_integrity(
                out_path,
                expected_dur_sec=strict_expected_dur,
                from_sniffed_fallback=is_sniffed,
            )
            if ok_vid:
                meta = {
                    "media_kind": "video",
                    "article_text": article_text,
                    "image_paths": [],
                    "comments": top_comments,
                    "author_sec_uid": author_sec_uid,
                    "author_avatar": author_avatar,
                    "actual_duration_sec": round(actual_dur, 1),
                    "expected_duration_sec": round(strict_expected_dur, 1),
                    "music_meta": music_meta,
                }
                write_meta(meta)
                emit({
                    "ok": True,
                    "media_kind": "video",
                    "path": str(out_path),
                    "size_bytes": sz,
                    "actual_duration_sec": round(actual_dur, 1),
                    "expected_duration_sec": round(strict_expected_dur, 1),
                    "comments_count": len(top_comments),
                    "music_meta": music_meta,
                    "meta_path": str(out_meta) if out_meta else "",
                    "via": "page_detail" if not is_sniffed else "page_sniff_verified",
                })
                return
            reject_reasons.append(reason)
            out_path.unlink(missing_ok=True)
        except Exception as e:
            reject_reasons.append(str(e)[:80])
            out_path.unlink(missing_ok=True)

    if top_comments or author_sec_uid or music_meta:
        write_meta({"media_kind": "unavailable", "article_text": article_text, "image_paths": [], "comments": top_comments, "author_sec_uid": author_sec_uid, "author_avatar": author_avatar, "music_meta": music_meta})
    err_summary = reject_reasons[0] if reject_reasons else (page_res["error"] or "视频可能已删除、设为私密或受限流影响")
    emit({
        "ok": False,
        "status": "duration_mismatch" if any("时长" in r for r in reject_reasons) else "video_unavailable",
        "comments_count": len(top_comments),
        "reason": f"未能获取到通过时长与完整性校验的正片（{err_summary}），已拒绝错片/残片入库，可稍后通过 repair 自动补录",
    })


def _norm_nick(s: str) -> str:
    return re.sub(r"\s+", "", str(s or "")).lower()


def _parse_user_card(user_obj: dict) -> dict | None:
    if not isinstance(user_obj, dict):
        return None
    sec = str(user_obj.get("sec_uid") or "").strip()
    nick = str(user_obj.get("nickname") or "").strip()
    if not sec or not nick:
        return None
    av = (
        user_obj.get("avatar_larger")
        or user_obj.get("avatar_medium")
        or user_obj.get("avatar_thumb")
        or {}
    ).get("url_list") or []
    return {
        "sec_uid": sec,
        "nickname": nick,
        "profile_url": f"https://www.douyin.com/user/{sec}",
        "avatar_url": av[0] if av else "",
        "signature": str(user_obj.get("signature") or "").strip()[:160],
        "follower_count": int(user_obj.get("follower_count") or user_obj.get("mplatform_followers_count") or 0),
        "unique_id": str(user_obj.get("unique_id") or user_obj.get("short_id") or "").strip(),
    }


async def do_resolve_creator(auth_file: Path, nickname: str = "", video_urls: list[str] | None = None):
    """
    自动查找重点关注博主的抖音主页（sec_uid + profile_url + 头像 + 粉丝数），免去用户手动找链接：
    1. 优先用库里已有的该博主视频链接反查 aweme_detail.author（100% 精准锁本人，绝不认错重名号）
    2. 无视频或视频已删时，自动用已登录态搜索抖音「用户」页：唯一精准匹配或绝对主号直接锁定，多号重名返回候选列表供确认
    """
    cookies = load_cookies(auth_file)
    if not cookies or not has_login_cookie(cookies):
        emit({"ok": False, "platform": "douyin", "status": "auth_missing", "reason": "请先扫码登录抖音", "resolved": False, "candidates": []})
        return

    from playwright.async_api import async_playwright

    urls = [u.strip() for u in (video_urls or []) if u and u.strip()]
    nick = (nickname or "").strip()

    # Channel 1: resolve directly from a known video URL of this creator (wait up to 42s for SPA hydration)
    for v_url in urls[:2]:
        vid_match = re.search(r"/(?:video|note|slides)/(\d{8,})", v_url)
        target_vid = vid_match.group(1) if vid_match else ""

        async def try_video(headless: bool) -> dict:
            found_creator = None
            captcha = False
            video_deleted = False
            async with async_playwright() as p:
                browser = await launch_browser_with_fallback(p, headless=headless)
                context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1366, "height": 900})
                await context.add_cookies(cookies)
                page = await context.new_page()
                await page.route(
                    "**/*",
                    lambda route: route.abort() if route.request.resource_type in ("media", "font", "image") else route.continue_(),
                )

                async def on_resp(resp):
                    nonlocal found_creator, video_deleted
                    if "/aweme/v1/web/aweme/detail/" not in resp.url:
                        return
                    try:
                        data = await resp.json()
                        detail = data.get("aweme_detail")
                        if not detail:
                            video_deleted = True
                            return
                        d_vid = str(detail.get("aweme_id") or "")
                        if not target_vid or not d_vid or d_vid == target_vid:
                            card = _parse_user_card(detail.get("author") or {})
                            if card:
                                found_creator = card
                    except Exception:
                        pass

                page.on("response", on_resp)
                try:
                    await page.goto(v_url, wait_until="commit", timeout=40000)
                    for sec in range(42):
                        await asyncio.sleep(1.0)
                        if found_creator or video_deleted:
                            break
                        if sec % 4 == 3:
                            try:
                                txt = await page.inner_text("body")
                                if "验证" in txt and ("滑块" in txt or "拖动" in txt):
                                    captcha = True
                                    break
                                if any(k in txt for k in ("作品已删除", "作品不见了", "该视频不存在")):
                                    video_deleted = True
                                    break
                            except Exception:
                                pass
                except Exception:
                    pass
                finally:
                    await browser.close()
            return {"creator": found_creator, "captcha": captcha, "video_deleted": video_deleted}

        for headless_mode in (True, False):
            r = await try_video(headless_mode)
            if r["captcha"]:
                emit({"ok": False, "platform": "douyin", "status": "captcha_blocked", "reason": "反查博主主页触发安全验证，已熔断停止", "resolved": False, "candidates": []})
                return
            if r["creator"]:
                emit({
                    "ok": True,
                    "platform": "douyin",
                    "resolved": True,
                    "via": "video_detail",
                    "creator": r["creator"],
                    "candidates": [r["creator"]],
                })
                return
            if r["video_deleted"]:
                break

    # Channel 2: search Douyin users by nickname
    if not nick:
        emit({"ok": True, "platform": "douyin", "resolved": False, "ambiguous": False, "reason": "缺少昵称与已知视频链接", "candidates": []})
        return

    search_url = f"https://www.douyin.com/search/{urllib.parse.quote(nick)}?type=user"

    async def try_user_search(headless: bool) -> dict:
        by_sec: dict[str, dict] = {}
        hits = 0
        captcha = False
        async with async_playwright() as p:
            browser = await launch_browser_with_fallback(p, headless=headless)
            context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1366, "height": 900})
            await context.add_cookies(cookies)
            page = await context.new_page()
            await page.route(
                "**/*",
                lambda route: route.abort() if route.request.resource_type in ("media", "font") else route.continue_(),
            )

            def ingest_user_list(ul):
                if not isinstance(ul, list):
                    return
                for item in ul:
                    if not isinstance(item, dict):
                        continue
                    uinfo = item.get("user_info") or item.get("user") or item
                    card = _parse_user_card(uinfo)
                    if card and card["sec_uid"] not in by_sec:
                        by_sec[card["sec_uid"]] = card

            async def on_resp(resp):
                nonlocal hits
                u = resp.url
                if not any(seg in u for seg in ("/aweme/v1/web/discover/search/", "/aweme/v1/web/general/search/", "/aweme/v1/web/search/")):
                    return
                try:
                    data = await resp.json()
                    if not isinstance(data, dict):
                        return
                    before = len(by_sec)
                    ingest_user_list(data.get("user_list"))
                    for blk in (data.get("data") or []):
                        if isinstance(blk, dict):
                            ingest_user_list(blk.get("user_list"))
                            if isinstance(blk.get("user_info"), dict):
                                ingest_user_list([blk])
                    if len(by_sec) > before:
                        hits += 1
                except Exception:
                    pass

            page.on("response", on_resp)
            try:
                await page.goto(search_url, wait_until="commit", timeout=40000)
                for sec in range(42):
                    await asyncio.sleep(1.0)
                    if hits > 0 and len(by_sec) > 0:
                        await asyncio.sleep(1.5)
                        break
                    if sec % 4 == 3:
                        try:
                            txt = await page.inner_text("body")
                            if "验证" in txt and ("滑块" in txt or "拖动" in txt):
                                captcha = True
                                break
                        except Exception:
                            pass
                # DOM fallback if search users rendered via SSR without XHR
                if not by_sec and not captcha:
                    try:
                        dom_cards = await page.evaluate(
                            """() => {
                            const out = [];
                            const seen = new Set();
                            for (const a of document.querySelectorAll('a[href*="/user/MS4wLjAB"]')) {
                                const m = (a.getAttribute('href') || '').match(/\\/user\\/(MS4wLjAB[A-Za-z0-9_-]+)/);
                                if (!m || seen.has(m[1])) continue;
                                seen.add(m[1]);
                                const txt = (a.innerText || '').trim().split(/\\n+/)[0]?.trim() || '';
                                if (txt) out.push({ sec_uid: m[1], nickname: txt });
                                if (out.length >= 8) break;
                            }
                            return out;
                        }"""
                        )
                        for dc in (dom_cards or []):
                            sec_u = str(dc.get("sec_uid") or "").strip()
                            nk = str(dc.get("nickname") or "").strip()
                            if sec_u and nk and sec_u not in by_sec:
                                by_sec[sec_u] = {
                                    "sec_uid": sec_u,
                                    "nickname": nk,
                                    "profile_url": f"https://www.douyin.com/user/{sec_u}",
                                    "avatar_url": "",
                                    "signature": "",
                                    "follower_count": 0,
                                    "unique_id": "",
                                }
                    except Exception:
                        pass
            except Exception:
                pass
            finally:
                await browser.close()
        return {"users": list(by_sec.values()), "captcha": captcha}

    users: list[dict] = []
    for headless_mode in (True, False):
        r = await try_user_search(headless_mode)
        if r["captcha"]:
            emit({"ok": False, "platform": "douyin", "status": "captcha_blocked", "reason": "站内搜索博主触发安全验证，已熔断停止", "resolved": False, "candidates": []})
            return
        if r["users"]:
            users = r["users"]
            break

    if not users:
        emit({"ok": True, "platform": "douyin", "resolved": False, "ambiguous": False, "reason": f"未在抖音搜到「{nick}」对应账号", "candidates": []})
        return

    target_norm = _norm_nick(nick)
    exact = sorted(
        [u for u in users if _norm_nick(u["nickname"]) == target_norm],
        key=lambda x: x.get("follower_count", 0),
        reverse=True,
    )
    if len(exact) == 1:
        emit({"ok": True, "platform": "douyin", "resolved": True, "via": "douyin_user_search_exact", "creator": exact[0], "candidates": exact[:5]})
        return
    if len(exact) > 1 and exact[0].get("follower_count", 0) >= max(5000, exact[1].get("follower_count", 0) * 5):
        emit({"ok": True, "platform": "douyin", "resolved": True, "via": "douyin_user_search_dominant", "creator": exact[0], "candidates": exact[:5]})
        return

    ranked = exact if exact else sorted(
        users,
        key=lambda x: (1 if target_norm in _norm_nick(x["nickname"]) else 0, x.get("follower_count", 0)),
        reverse=True,
    )
    emit({
        "ok": True,
        "platform": "douyin",
        "resolved": False,
        "ambiguous": True,
        "reason": f"搜到多个与「{nick}」相近的账号，请主人从候选中确认哪一位",
        "candidates": ranked[:5],
    })


async def do_comments_only(
    auth_file: Path,
    video_id: str,
    url: str,
    out_meta: Path | None = None,
):
    """Lightweight comments-only fetcher: opens video detail page to capture top comments without re-downloading video."""
    try:
        from playwright.async_api import async_playwright
    except Exception:
        emit({"ok": False, "status": "missing_dependency", "reason": "未安装 playwright"})
        return

    cookies = load_cookies(auth_file)
    target_url = url or (f"https://www.douyin.com/video/{video_id}" if video_id else "")
    if not target_url:
        emit({"ok": False, "status": "bad_args", "reason": "缺少视频链接或 video_id"})
        return

    async def probe(headless: bool) -> dict:
        detail_local: dict = {}
        comments_local: list = []
        captcha_local = False
        async with async_playwright() as p:
            browser = await launch_browser_with_fallback(p, headless=headless)
            context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1280, "height": 840})
            if cookies:
                await context.add_cookies(cookies)
            page = await context.new_page()

            async def on_resp(resp):
                u = resp.url
                if "/aweme/v1/web/aweme/detail/" in u:
                    try:
                        data = await resp.json()
                        d = data.get("aweme_detail") or {}
                        if d:
                            detail_local.update(d)
                    except Exception:
                        pass
                elif "/aweme/v1/web/comment/list/" in u:
                    try:
                        if not video_id or f"aweme_id={video_id}" in u:
                            data = await resp.json()
                            cmts = data.get("comments") or []
                            if isinstance(cmts, list):
                                comments_local.extend(cmts)
                    except Exception:
                        pass

            page.on("response", on_resp)
            try:
                await page.goto(target_url, wait_until="commit", timeout=35000)
                detail_sec = -1
                for sec in range(22):
                    await asyncio.sleep(1.0)
                    if detail_local and detail_sec < 0:
                        detail_sec = sec
                    if len(comments_local) >= 8:
                        await asyncio.sleep(0.8)
                        break
                    if detail_local and int((detail_local.get("statistics") or {}).get("comment_count") or 0) == 0:
                        break
                    if detail_sec >= 0 and (sec - detail_sec) >= 6:
                        break
                    if sec % 4 == 3:
                        try:
                            txt = await page.inner_text("body")
                            if "验证" in txt and ("滑块" in txt or "拖动" in txt):
                                captcha_local = True
                                break
                        except Exception:
                            pass
            except Exception:
                pass
            finally:
                await browser.close()
        return {"detail": detail_local, "comments": comments_local, "captcha": captcha_local}

    res = await probe(headless=True)
    if not res["comments"] and not res["captcha"] and not res["detail"]:
        res = await probe(headless=False)

    if res["captcha"] and not res["comments"]:
        emit({"ok": False, "status": "captcha_blocked", "reason": "拉取评论触发抖音安全验证，已诚实暂停"})
        return

    au = (res["detail"] or {}).get("author") or {}
    author_sec = str(au.get("sec_uid") or "").strip()
    top_comments = extract_top_comments(res["comments"], author_sec_uid=author_sec, limit=15)
    comment_count = int(((res["detail"] or {}).get("statistics") or {}).get("comment_count") or len(top_comments))
    if out_meta:
        out_meta.parent.mkdir(parents=True, exist_ok=True)
        out_meta.write_text(
            json.dumps({"top_comments": top_comments, "comment_count": comment_count}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    emit({"ok": True, "status": "ok", "comments_count": len(top_comments), "comment_count": comment_count, "top_comments": top_comments})


async def do_probe_url(auth_file: Path, url: str):
    """Lightweight single-URL probe: intercepts aweme/detail metadata without downloading MP4."""
    try:
        from playwright.async_api import async_playwright
    except Exception:
        emit({"ok": False, "status": "dependency_missing", "reason": "未安装 playwright 依赖"})
        return

    target_url = str(url or "").strip()
    if not target_url:
        emit({"ok": False, "status": "invalid_url", "reason": "缺少抖音视频链接"})
        return

    cookies = load_cookies(auth_file)
    detail_local: dict = {}
    captcha_local = False
    try:
        async with async_playwright() as p:
            browser = await launch_browser_with_fallback(p, headless=True)
            context = await browser.new_context(user_agent=USER_AGENT, viewport={"width": 1280, "height": 840})
            if cookies:
                await context.add_cookies(cookies)
            page = await context.new_page()

            async def on_resp(resp):
                u = resp.url
                if "/aweme/v1/web/aweme/detail/" in u:
                    try:
                        data = await resp.json()
                        d = data.get("aweme_detail") or {}
                        if d:
                            detail_local.update(d)
                    except Exception:
                        pass

            page.on("response", on_resp)
            try:
                await page.goto(target_url, wait_until="commit", timeout=25000)
                for sec in range(15):
                    await asyncio.sleep(1.0)
                    if detail_local:
                        break
                    if sec % 4 == 3:
                        try:
                            txt = await page.inner_text("body")
                            if "验证" in txt and ("滑块" in txt or "拖动" in txt):
                                captcha_local = True
                                break
                        except Exception:
                            pass
            finally:
                await browser.close()
    except Exception as e:
        emit({"ok": False, "status": "probe_error", "reason": f"抖音探测异常: {e}"})
        return

    if captcha_local and not detail_local:
        emit({"ok": False, "status": "captcha_blocked", "reason": "抖音探测触发滑块安全验证，已诚实暂停"})
        return
    if not detail_local:
        emit({
            "ok": False,
            "status": "auth_expired" if not cookies else "video_unavailable",
            "reason": "未能拦截到抖音作品详情（请先确认扫码登录有效，或核实作品是否公开）",
        })
        return

    aweme_type = int(detail_local.get("aweme_type") or 0)
    is_image = aweme_type in (68, 163) or bool(detail_local.get("images"))
    video = detail_local.get("video") or {}
    dur_ms = int(video.get("duration") or 0)
    cover_list = ((video.get("cover") or {}).get("url_list")) or []
    author = detail_local.get("author") or {}
    stats = detail_local.get("statistics") or {}
    emit({
        "ok": True,
        "platform": "douyin",
        "status": "ok",
        "video_id": str(detail_local.get("aweme_id") or ""),
        "title": str(detail_local.get("desc") or "").replace("\n", " ").strip()[:100],
        "author": str(author.get("nickname") or ""),
        "duration_sec": int(round(dur_ms / 1000)) if dur_ms > 0 else 0,
        "media_kind": "image_note" if is_image else "video",
        "slide_count": len(detail_local.get("images") or []),
        "has_stream": bool(((video.get("play_addr") or {}).get("url_list")) or is_image),
        "cover_url": str(cover_list[0]) if cover_list else "",
        "comment_count": int(stats.get("comment_count") or 0),
        "comments_available": True,
    })


def main():
    parser = argparse.ArgumentParser(description="ClipVault Douyin Adapter")
    parser.add_argument("--action", required=True, choices=["login", "check-auth", "catalog", "creator-catalog", "resolve-creator", "download", "comments", "probe-url"])
    parser.add_argument("--auth-file", required=True)
    parser.add_argument("--scopes", default="favorite")
    parser.add_argument("--max-items", type=int, default=500)
    parser.add_argument("--max-scrolls", type=int, default=35)
    parser.add_argument("--creator-url", default="")
    parser.add_argument("--sec-uid", default="")
    parser.add_argument("--nickname", default="")
    parser.add_argument("--video-url", default="")
    parser.add_argument("--video-id", default="")
    parser.add_argument("--url", default="")
    parser.add_argument("--stream-url", default="")
    parser.add_argument("--out", default="")
    parser.add_argument("--slides-dir", default="")
    parser.add_argument("--out-meta", default="")
    parser.add_argument("--expected-duration", type=float, default=0.0)
    parser.add_argument("--no-comments", action="store_true")
    args = parser.parse_args()

    auth_file = Path(args.auth_file)
    if args.action == "login":
        asyncio.run(do_login(auth_file))
    elif args.action == "check-auth":
        asyncio.run(do_check_auth(auth_file))
    elif args.action == "catalog":
        scopes = [s.strip() for s in args.scopes.split(",") if s.strip()]
        asyncio.run(do_catalog(auth_file, scopes, args.max_items, args.max_scrolls))
    elif args.action == "creator-catalog":
        asyncio.run(do_creator_catalog(auth_file, args.creator_url, args.sec_uid, args.max_items, args.max_scrolls))
    elif args.action == "resolve-creator":
        v_urls = [u.strip() for u in args.video_url.split(",") if u.strip()]
        asyncio.run(do_resolve_creator(auth_file, args.nickname, v_urls))
    elif args.action == "comments":
        asyncio.run(
            do_comments_only(
                auth_file,
                args.video_id,
                args.url,
                out_meta=Path(args.out_meta) if args.out_meta else None,
            )
        )
    elif args.action == "probe-url":
        asyncio.run(do_probe_url(auth_file, args.url))
    elif args.action == "download":
        if not args.out:
            emit({"ok": False, "status": "bad_args", "reason": "缺少 --out 路径"})
            sys.exit(2)
        asyncio.run(
            do_download(
                auth_file,
                args.video_id,
                args.url,
                Path(args.out),
                args.stream_url,
                with_comments=not args.no_comments,
                slides_dir=Path(args.slides_dir) if args.slides_dir else None,
                out_meta=Path(args.out_meta) if args.out_meta else None,
                expected_duration=max(0.0, float(args.expected_duration or 0.0)),
            )
        )


if __name__ == "__main__":
    main()
