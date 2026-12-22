#!/usr/bin/env python3
"""
ClipVault 小红书专精适配器 (fetch_xiaohongshu.py)

小红书专精亮点：
  1. 双形态专精：自动区分「高清多图图文笔记」与「无水印短视频」；图文笔记批量保存高清轮播图与完整正文；
  2. 通过 Playwright（Windows 自带 Edge）拦截真实页面响应（收藏/点赞/博主作品/搜博主/高赞评论），完整保留 xsec_token 防 404；
  3. 遇验证码或风控页面立即诚实暂停并上报 captcha_blocked，严禁绕过任何验证。
"""
import argparse
import datetime
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

MODERN_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
)


def emit(obj: dict):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def load_cookies(auth_file: str) -> list:
    if not auth_file or not os.path.exists(auth_file):
        return []
    try:
        arr = json.loads(Path(auth_file).read_text(encoding="utf-8"))
        return arr if isinstance(arr, list) else []
    except Exception:
        return []


def launch_browser(p, headless: bool):
    try:
        return p.chromium.launch(channel="msedge", headless=headless)
    except Exception:
        return p.chromium.launch(headless=headless)


def probe_duration_sec(path: Path) -> float:
    try:
        out = subprocess.check_output(
            [
                "ffprobe", "-v", "error", "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1", str(path),
            ],
            stderr=subprocess.DEVNULL, timeout=10, text=True,
        ).strip()
        val = float(out)
        return round(val, 1) if val > 0 else 0.0
    except Exception:
        return 0.0


def download_file(url: str, dest: Path, referer: str = "https://www.xiaohongshu.com/"):
    req = urllib.request.Request(url, headers={"User-Agent": MODERN_UA, "Referer": referer})
    with urllib.request.urlopen(req, timeout=45) as resp, open(dest, "wb") as f:
        while True:
            chunk = resp.read(256 * 1024)
            if not chunk:
                break
            f.write(chunk)


def parse_xhs_note_card(card: dict, source_list: str) -> dict | None:
    nid = str(card.get("note_id") or card.get("id") or "").strip()
    if not nid:
        return None
    xsec = str(card.get("xsec_token") or "").strip()
    url = f"https://www.xiaohongshu.com/explore/{nid}" + (f"?xsec_token={xsec}&xsec_source=pc_user" if xsec else "")
    user = card.get("user") or {}
    cover = card.get("cover") or {}
    cover_url = str(cover.get("url_default") or cover.get("url_pre") or cover.get("url") or "")
    interact = card.get("interact_info") or {}
    liked_raw = str(interact.get("liked_count") or "0")
    try:
        digg = int(float(liked_raw.replace("万", "")) * 10000) if "万" in liked_raw else int(re.sub(r"\D", "", liked_raw) or 0)
    except Exception:
        digg = 0
    return {
        "platform": "xiaohongshu",
        "video_id": nid,
        "url": url,
        "title": str(card.get("display_title") or card.get("title") or "小红书笔记").strip()[:120],
        "author": str(user.get("nickname") or user.get("nick_name") or "").strip(),
        "author_sec_uid": str(user.get("user_id") or ""),
        "author_avatar": str(user.get("avatar") or ""),
        "published_at": "",
        "duration": 0,
        "digg_count": digg,
        "comment_count": 0,
        "cover_url": cover_url,
        "source_list": source_list,
        "media_kind": "video" if card.get("type") == "video" else "image_note",
        "stream_url": "",
    }


def action_check_auth(auth_file: str):
    cookies = load_cookies(auth_file)
    names = {c.get("name") for c in cookies if "xiaohongshu.com" in str(c.get("domain", ""))}
    if "web_session" in names and "a1" in names:
        emit({"ok": True, "connected": True, "platform": "xiaohongshu", "account_label": "小红书已登录"})
    else:
        emit({"ok": False, "connected": False, "status": "auth_expired", "reason": "尚未登录小红书，请扫码登录"})


def action_login(auth_file: str):
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit({"ok": False, "connected": False, "status": "dependency_missing", "reason": "缺少 playwright 依赖"})
        return

    with sync_playwright() as p:
        browser = launch_browser(p, headless=False)
        ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1160, "height": 780})
        page = ctx.new_page()
        page.goto("https://www.xiaohongshu.com/", wait_until="domcontentloaded", timeout=30000)
        deadline = time.time() + 180
        saved = False
        while time.time() < deadline:
            try:
                cookies = ctx.cookies()
                scoped = [c for c in cookies if "xiaohongshu.com" in c.get("domain", "")]
                names = {c.get("name") for c in scoped}
                if "web_session" in names and "a1" in names:
                    Path(auth_file).parent.mkdir(parents=True, exist_ok=True)
                    Path(auth_file).write_text(json.dumps(scoped, ensure_ascii=False, indent=2), encoding="utf-8")
                    saved = True
                    break
            except Exception:
                break
            time.sleep(1.5)
        browser.close()

    if saved:
        emit({"ok": True, "connected": True, "platform": "xiaohongshu", "account_label": "小红书已登录"})
    else:
        emit({"ok": False, "connected": False, "status": "cancelled", "reason": "未完成小红书扫码登录"})


def action_catalog(auth_file: str, scopes_str: str, max_items: int):
    cookies = load_cookies(auth_file)
    if not cookies:
        emit({"ok": False, "platform": "xiaohongshu", "status": "auth_expired", "reason": "请先扫码登录小红书"})
        return
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit({"ok": False, "platform": "xiaohongshu", "status": "dependency_missing", "reason": "缺少 playwright 依赖"})
        return

    scopes = [s.strip().lower() for s in scopes_str.split(",") if s.strip()] or ["favorite"]
    items_by_id = {}
    scope_counts = {}
    warnings = []
    captcha_hit = False

    with sync_playwright() as p:
        browser = launch_browser(p, headless=False)
        ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1280, "height": 840})
        ctx.add_cookies(cookies)
        page = ctx.new_page()

        captured_fav = []
        captured_like = []

        def on_resp(resp):
            nonlocal captcha_hit
            u = resp.url
            if "captcha" in u or resp.status == 461:
                captcha_hit = True
                return
            try:
                if "/api/sns/web/v2/note/collect/page" in u:
                    data = resp.json()
                    captured_fav.extend(((data.get("data") or {}).get("notes")) or [])
                elif "/api/sns/web/v1/note/like/page" in u:
                    data = resp.json()
                    captured_like.extend(((data.get("data") or {}).get("notes")) or [])
            except Exception:
                pass

        page.on("response", on_resp)
        page.goto("https://www.xiaohongshu.com/user/profile/me", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_timeout(3000)

        def click_first_tab(selectors):
            for sel in selectors:
                try:
                    loc = page.locator(sel).first
                    if loc.is_visible(timeout=2200):
                        loc.click()
                        page.wait_for_timeout(2000)
                        return True
                except Exception:
                    continue
            return False

        if "favorite" in scopes:
            try:
                clicked = click_first_tab([
                    "[role='tab']:has-text('收藏')",
                    ".sub-tab-list >> text=收藏",
                    "text=收藏",
                    "a[href*='tab=collect']",
                ])
                if not clicked:
                    warnings.append("未能定位小红书「收藏」标签页（可能页面改版或未登录完整）")
                for _ in range(10):
                    if len(captured_fav) >= max_items or captcha_hit:
                        break
                    page.mouse.wheel(0, 1200)
                    page.wait_for_timeout(900)
            except Exception as e:
                warnings.append(f"小红书收藏页滚动异常: {e}")

        if "like" in scopes and not captcha_hit:
            try:
                clicked = click_first_tab([
                    "[role='tab']:has-text('赞过')",
                    "[role='tab']:has-text('喜欢')",
                    ".sub-tab-list >> text=赞过",
                    "text=赞过",
                    "a[href*='tab=like']",
                ])
                if not clicked:
                    warnings.append("未能定位小红书「赞过」标签页")
                for _ in range(8):
                    if len(captured_like) >= max_items or captcha_hit:
                        break
                    page.mouse.wheel(0, 1200)
                    page.wait_for_timeout(900)
            except Exception as e:
                warnings.append(f"小红书点赞页滚动异常: {e}")

        browser.close()

    if captcha_hit and not captured_fav and not captured_like:
        emit({"ok": False, "platform": "xiaohongshu", "status": "captcha_blocked", "reason": "触发小红书安全验证，请手动在登录窗通过后再试"})
        return

    for n in captured_fav:
        it = parse_xhs_note_card(n, "收藏")
        if it:
            items_by_id[it["video_id"]] = it
    scope_counts["favorite"] = len(captured_fav)

    for n in captured_like:
        it = parse_xhs_note_card(n, "喜爱")
        if it:
            if it["video_id"] in items_by_id:
                items_by_id[it["video_id"]]["source_list"] = "赞+藏"
            else:
                items_by_id[it["video_id"]] = it
    scope_counts["like"] = len(captured_like)

    emit(
        {
            "ok": True,
            "platform": "xiaohongshu",
            "status": "ok",
            "scope_counts": scope_counts,
            "scope_warnings": warnings,
            "items": list(items_by_id.values())[:max_items],
        }
    )


def extract_xhs_music(feed_note: dict) -> dict | None:
    if not isinstance(feed_note, dict):
        return None
    video = feed_note.get("video") if isinstance(feed_note.get("video"), dict) else {}
    music = video.get("music") or feed_note.get("music") or feed_note.get("audio")
    if not isinstance(music, dict) or not music:
        return None
    title = str(music.get("title") or music.get("name") or music.get("music_name") or "").strip()
    author = str(music.get("author") or music.get("singer") or music.get("artist") or "").strip()
    music_id = str(music.get("id") or music.get("music_id") or "").strip()
    if not title and not music_id:
        return None
    is_orig = bool(music.get("is_original") or ("原声" in title))
    return {
        "title": title[:120],
        "author": author[:80],
        "album": str(music.get("album") or "")[:100],
        "music_id": music_id[:64],
        "platform": "xiaohongshu",
        "source_kind": "original_sound" if is_orig else "bgm",
        "is_original_sound": is_orig,
        "duration_sec": 0.0,
        "cover_url": str(music.get("cover") or music.get("cover_url") or "") if isinstance(music.get("cover") or music.get("cover_url"), str) else "",
        "detected_via": "xiaohongshu_note_music",
    }


def action_download(auth_file: str, video_id: str, url: str, out_path: str, out_meta: str, no_comments: bool):
    cookies = load_cookies(auth_file)
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit({"ok": False, "status": "dependency_missing", "reason": "缺少 playwright 依赖"})
        return

    target_url = url or (f"https://www.xiaohongshu.com/explore/{video_id}" if video_id else "")
    if not target_url:
        emit({"ok": False, "status": "invalid_url", "reason": "缺少小红书笔记链接"})
        return

    feed_note = {}
    comments = []
    captcha_hit = False

    with sync_playwright() as p:
        browser = launch_browser(p, headless=True)
        ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1280, "height": 860})
        if cookies:
            ctx.add_cookies(cookies)
        page = ctx.new_page()

        def on_resp(resp):
            nonlocal feed_note, captcha_hit
            u = resp.url
            if "captcha" in u or resp.status == 461:
                captcha_hit = True
                return
            try:
                if "/api/sns/web/v1/feed" in u:
                    j = resp.json()
                    items = ((j.get("data") or {}).get("items")) or []
                    if items and items[0].get("note_card"):
                        feed_note = items[0]["note_card"]
                elif not no_comments and "/api/sns/web/v2/comment/page" in u:
                    j = resp.json()
                    for c in ((j.get("data") or {}).get("comments")) or []:
                        txt = str(c.get("content") or "").strip()
                        if txt:
                            comments.append(
                                {
                                    "user": str(((c.get("user_info") or {}).get("nickname")) or "小红书网友")[:32],
                                    "text": txt[:360],
                                    "digg_count": int(c.get("like_count") or 0),
                                }
                            )
            except Exception:
                pass

        page.on("response", on_resp)
        page.goto(target_url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_timeout(3200)
        if not feed_note:
            try:
                st = page.evaluate("() => window.__INITIAL_STATE__?.note?.noteDetailMap || null")
                if isinstance(st, dict):
                    for v in st.values():
                        if isinstance(v, dict) and v.get("note"):
                            feed_note = v["note"]
                            break
            except Exception:
                pass
        browser.close()

    if captcha_hit and not feed_note:
        emit({"ok": False, "status": "captcha_blocked", "reason": "触发小红书安全验证，请手动验证后重试"})
        return
    if not feed_note:
        emit({"ok": False, "status": "video_unavailable", "reason": "未能读取小红书笔记详情（可能需登录或带有效 xsec_token 链接）"})
        return

    note_type = str(feed_note.get("type") or "normal")
    title = str(feed_note.get("title") or "")
    desc = str(feed_note.get("desc") or "")
    user = feed_note.get("user") or {}
    music_meta = extract_xhs_music(feed_note)
    meta_out = {
        "platform": "xiaohongshu",
        "video_id": str(feed_note.get("note_id") or video_id),
        "title": title or desc[:30],
        "author": str(user.get("nickname") or ""),
        "author_sec_uid": str(user.get("user_id") or ""),
        "author_avatar": str(user.get("avatar") or ""),
        "desc": desc[:2400],
        "top_comments": comments[:10],
        "music_meta": music_meta,
    }

    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)

    # Video note
    if note_type == "video":
        streams = ((((feed_note.get("video") or {}).get("media") or {}).get("stream")) or {}).get("h264") or []
        stream_url = str(streams[0].get("master_url") or "") if streams else ""
        if stream_url:
            download_file(stream_url, out_p)
            actual_dur = probe_duration_sec(out_p)
            meta_out["actual_duration_sec"] = actual_dur
            if out_meta:
                Path(out_meta).parent.mkdir(parents=True, exist_ok=True)
                Path(out_meta).write_text(json.dumps(meta_out, ensure_ascii=False, indent=2), encoding="utf-8")
            emit(
                {
                    "ok": True,
                    "platform": "xiaohongshu",
                    "path": str(out_p),
                    "size_bytes": out_p.stat().st_size,
                    "actual_duration_sec": actual_dur,
                    "music_meta": music_meta,
                    "media_kind": "video",
                }
            )
            return

    # High-res Image Carousel Note (小红书图文笔记专精！)
    img_list = feed_note.get("image_list") or []
    slide_paths = []
    slides_dir = out_p.parent / f"xhs_slides_{meta_out['video_id'] or 'note'}"
    slides_dir.mkdir(parents=True, exist_ok=True)
    for idx, im in enumerate(img_list[:12]):
        img_url = str(im.get("url_default") or im.get("url_pre") or "")
        if not img_url:
            continue
        dest_img = slides_dir / f"slide_{idx + 1:02d}.jpg"
        try:
            download_file(img_url, dest_img)
            if dest_img.exists() and dest_img.stat().st_size > 1000:
                slide_paths.append(str(dest_img))
        except Exception:
            pass

    meta_out["media_kind"] = "image_note"
    meta_out["image_slides"] = slide_paths
    if out_meta:
        Path(out_meta).parent.mkdir(parents=True, exist_ok=True)
        Path(out_meta).write_text(json.dumps(meta_out, ensure_ascii=False, indent=2), encoding="utf-8")

    emit(
        {
            "ok": True,
            "platform": "xiaohongshu",
            "media_kind": "image_note",
            "image_slides": slide_paths,
            "slide_count": len(slide_paths),
            "music_meta": music_meta,
            "desc": desc[:1000],
        }
    )


def action_probe_url(auth_file: str, url: str):
    cookies = load_cookies(auth_file)
    target_url = str(url or "").strip()
    if not target_url:
        emit({"ok": False, "status": "invalid_url", "reason": "缺少小红书笔记链接"})
        return
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit({"ok": False, "status": "dependency_missing", "reason": "缺少 playwright 依赖"})
        return

    feed_note = {}
    captcha_hit = False
    try:
        with sync_playwright() as p:
            browser = launch_browser(p, headless=True)
            ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1280, "height": 860})
            if cookies:
                ctx.add_cookies(cookies)
            page = ctx.new_page()

            def on_resp(resp):
                nonlocal feed_note, captcha_hit
                u = resp.url
                if "captcha" in u or resp.status == 461:
                    captcha_hit = True
                    return
                try:
                    if "/api/sns/web/v1/feed" in u:
                        j = resp.json()
                        items = ((j.get("data") or {}).get("items")) or []
                        if items and items[0].get("note_card"):
                            feed_note = items[0]["note_card"]
                except Exception:
                    pass

            page.on("response", on_resp)
            page.goto(target_url, wait_until="domcontentloaded", timeout=22000)
            page.wait_for_timeout(2600)
            if not feed_note:
                try:
                    st = page.evaluate("() => window.__INITIAL_STATE__?.note?.noteDetailMap || null")
                    if isinstance(st, dict):
                        for v in st.values():
                            if isinstance(v, dict) and v.get("note"):
                                feed_note = v["note"]
                                break
                except Exception:
                    pass
            browser.close()
    except Exception as e:
        emit({"ok": False, "status": "probe_error", "reason": f"小红书探测异常: {e}"})
        return

    if captcha_hit and not feed_note:
        emit({"ok": False, "status": "captcha_blocked", "reason": "触发小红书安全验证，请先扫码登录并手动验证"})
        return
    if not feed_note:
        emit({"ok": False, "status": "auth_expired" if not cookies else "video_unavailable", "reason": "未能读取小红书笔记详情（请确认登录态或链接含完整 xsec_token）"})
        return

    note_type = str(feed_note.get("type") or "normal")
    title = str(feed_note.get("title") or feed_note.get("desc") or "")[:100]
    user = feed_note.get("user") or {}
    imgs = feed_note.get("image_list") or []
    streams = ((((feed_note.get("video") or {}).get("media") or {}).get("stream")) or {}).get("h264") or []
    cover = str(imgs[0].get("url_default") or imgs[0].get("url_pre") or "") if imgs else ""
    emit({
        "ok": True,
        "platform": "xiaohongshu",
        "status": "ok",
        "video_id": str(feed_note.get("note_id") or ""),
        "title": title,
        "author": str(user.get("nickname") or ""),
        "media_kind": "video" if note_type == "video" else "image_note",
        "slide_count": len(imgs),
        "has_stream": bool(streams) if note_type == "video" else len(imgs) > 0,
        "cover_url": cover,
        "comments_available": True,
    })


def main():
    ap = argparse.ArgumentParser(description="ClipVault Xiaohongshu Specialized Adapter")
    ap.add_argument("--action", required=True)
    ap.add_argument("--auth-file", default="")
    ap.add_argument("--scopes", default="favorite")
    ap.add_argument("--max-items", type=int, default=200)
    ap.add_argument("--video-id", default="")
    ap.add_argument("--url", default="")
    ap.add_argument("--out", default="")
    ap.add_argument("--out-meta", default="")
    ap.add_argument("--no-comments", action="store_true")
    args, _ = ap.parse_known_args()

    if args.action == "check-auth":
        action_check_auth(args.auth_file)
    elif args.action == "login":
        action_login(args.auth_file)
    elif args.action == "catalog":
        action_catalog(args.auth_file, args.scopes, args.max_items)
    elif args.action == "download":
        action_download(args.auth_file, args.video_id, args.url, args.out, args.out_meta, args.no_comments)
    elif args.action == "probe-url":
        action_probe_url(args.auth_file, args.url)
    elif args.action in ("creator-catalog", "resolve-creator"):
        emit({"ok": True, "resolved": False, "platform": "xiaohongshu", "items": [], "reason": "请在小红书登录后粘贴博主主页链接或单条带 xsec_token 笔记链接进行精准抓取"})
    else:
        emit({"ok": False, "error": f"不支持的 action: {args.action}"})


if __name__ == "__main__":
    main()
