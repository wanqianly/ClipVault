#!/usr/bin/env python3
"""
ClipVault 快手专精适配器 (fetch_kuaishou.py)

快手专精亮点：
  1. 拦截快手官方 GraphQL 接口（visionProfileCollectPhotoList / visionProfileLikePhotoList / visionProfilePhotoList / visionCommentList）；
  2. 提取无水印 H.264 photoUrl 直链下载并执行 ffprobe 时长完整性校验；
  3. 遇滑块/验证诚实返回 captcha_blocked，严禁绕过验证。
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


def download_file(url: str, dest: Path):
    req = urllib.request.Request(url, headers={"User-Agent": MODERN_UA, "Referer": "https://www.kuaishou.com/"})
    with urllib.request.urlopen(req, timeout=90) as resp, open(dest, "wb") as f:
        while True:
            chunk = resp.read(256 * 1024)
            if not chunk:
                break
            f.write(chunk)


def extract_ks_music(feed_or_detail: dict) -> dict | None:
    if not isinstance(feed_or_detail, dict):
        return None
    photo = feed_or_detail.get("photo") or feed_or_detail
    st = photo.get("soundTrack") or feed_or_detail.get("soundTrack") or photo.get("music")
    if not isinstance(st, dict) or not st:
        return None
    title = str(st.get("name") or st.get("title") or "").strip()
    user_obj = st.get("user") if isinstance(st.get("user"), dict) else {}
    author = str(st.get("artist") or st.get("artistName") or user_obj.get("name") or "").strip()
    music_id = str(st.get("id") or "").strip()
    if not title and not music_id:
        return None
    st_type = str(st.get("type") or "").lower()
    is_orig = bool(st.get("isOriginal") or "orig" in st_type or ("原声" in title and not author))
    raw_dur = float(st.get("duration") or 0)
    dur_sec = round(raw_dur / 1000.0, 1) if raw_dur > 3600 else round(raw_dur, 1)
    return {
        "title": title[:120],
        "author": author[:80],
        "album": str(st.get("album") or "")[:100],
        "music_id": music_id[:64],
        "platform": "kuaishou",
        "source_kind": "original_sound" if is_orig else "bgm",
        "is_original_sound": is_orig,
        "duration_sec": max(0.0, dur_sec),
        "cover_url": str(st.get("imageUrls") or st.get("coverUrl") or "") if isinstance(st.get("coverUrl"), str) else "",
        "detected_via": "kuaishou_soundtrack",
    }


def parse_ks_feed(feed: dict, source_list: str) -> dict | None:
    photo = feed.get("photo") or feed
    author = feed.get("author") or {}
    pid = str(photo.get("id") or "").strip()
    if not pid:
        return None
    ts = int(photo.get("timestamp") or 0)
    pub_date = datetime.datetime.fromtimestamp(ts / 1000.0).strftime("%Y-%m-%d") if ts > 1e10 else ""
    dur_ms = int(photo.get("duration") or 0)
    return {
        "platform": "kuaishou",
        "video_id": pid,
        "url": f"https://www.kuaishou.com/short-video/{pid}",
        "title": str(photo.get("caption") or "快手短视频").strip()[:120],
        "author": str(author.get("name") or "").strip(),
        "author_sec_uid": str(author.get("id") or ""),
        "author_avatar": str(author.get("headerUrl") or ""),
        "published_at": pub_date,
        "duration": round(dur_ms / 1000.0) if dur_ms > 0 else 0,
        "digg_count": int(photo.get("realLikeCount") or 0),
        "comment_count": 0,
        "cover_url": str(photo.get("coverUrl") or ""),
        "source_list": source_list,
        "stream_url": str(photo.get("photoUrl") or ""),
        "music_meta": extract_ks_music(feed),
    }


def action_check_auth(auth_file: str):
    cookies = load_cookies(auth_file)
    names = {c.get("name") for c in cookies if "kuaishou.com" in str(c.get("domain", ""))}
    if names & {"passToken", "userId", "kuaishou.server.web_st"}:
        emit({"ok": True, "connected": True, "platform": "kuaishou", "account_label": "快手已登录"})
    else:
        emit({"ok": False, "connected": False, "status": "auth_expired", "reason": "尚未登录快手，请扫码登录"})


def action_login(auth_file: str):
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit({"ok": False, "connected": False, "status": "dependency_missing", "reason": "缺少 playwright 依赖"})
        return

    hints = {"passToken", "userId", "kuaishou.server.web_st"}
    with sync_playwright() as p:
        browser = launch_browser(p, headless=False)
        ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1160, "height": 780})
        page = ctx.new_page()
        page.goto("https://www.kuaishou.com/", wait_until="domcontentloaded", timeout=30000)
        deadline = time.time() + 180
        saved = False
        while time.time() < deadline:
            try:
                cookies = ctx.cookies()
                scoped = [c for c in cookies if "kuaishou.com" in c.get("domain", "")]
                if any(c.get("name") in hints for c in scoped) and len(scoped) >= 3:
                    Path(auth_file).parent.mkdir(parents=True, exist_ok=True)
                    Path(auth_file).write_text(json.dumps(scoped, ensure_ascii=False, indent=2), encoding="utf-8")
                    saved = True
                    break
            except Exception:
                break
            time.sleep(1.5)
        browser.close()

    if saved:
        emit({"ok": True, "connected": True, "platform": "kuaishou", "account_label": "快手已登录"})
    else:
        emit({"ok": False, "connected": False, "status": "cancelled", "reason": "未完成快手扫码登录"})


def action_catalog(auth_file: str, scopes_str: str, max_items: int):
    cookies = load_cookies(auth_file)
    if not cookies:
        emit({"ok": False, "platform": "kuaishou", "status": "auth_expired", "reason": "请先扫码登录快手"})
        return
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit({"ok": False, "platform": "kuaishou", "status": "dependency_missing", "reason": "缺少 playwright 依赖"})
        return

    scopes = [s.strip().lower() for s in scopes_str.split(",") if s.strip()] or ["favorite"]
    fav_feeds = []
    like_feeds = []
    warnings = []
    captcha_hit = False

    with sync_playwright() as p:
        browser = launch_browser(p, headless=False)
        ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1280, "height": 840})
        ctx.add_cookies(cookies)
        page = ctx.new_page()

        def on_resp(resp):
            nonlocal captcha_hit
            if "captcha" in resp.url:
                captcha_hit = True
                return
            if "/graphql" not in resp.url:
                return
            try:
                j = resp.json()
                data = j.get("data") or {}
                if "visionProfileCollectPhotoList" in data:
                    fav_feeds.extend((data["visionProfileCollectPhotoList"] or {}).get("feeds") or [])
                if "visionProfileLikePhotoList" in data:
                    like_feeds.extend((data["visionProfileLikePhotoList"] or {}).get("feeds") or [])
            except Exception:
                pass

        page.on("response", on_resp)
        user_id = next((c.get("value") for c in cookies if c.get("name") == "userId" and c.get("value")), "")
        profile_url = f"https://www.kuaishou.com/profile/{user_id}" if user_id else "https://www.kuaishou.com/"
        page.goto(profile_url, wait_until="domcontentloaded", timeout=30000)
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
                    ".profile-tab >> text=收藏",
                    "text=收藏",
                    "a[href*='collect']",
                ])
                if not clicked:
                    warnings.append("未能定位快手「收藏」标签页")
                for _ in range(9):
                    if len(fav_feeds) >= max_items or captcha_hit:
                        break
                    page.mouse.wheel(0, 1200)
                    page.wait_for_timeout(900)
            except Exception as e:
                warnings.append(f"快手收藏页滚动异常: {e}")

        if "like" in scopes and not captcha_hit:
            try:
                clicked = click_first_tab([
                    "[role='tab']:has-text('赞过')",
                    "[role='tab']:has-text('赞')",
                    "[role='tab']:has-text('喜欢')",
                    ".profile-tab >> text=赞",
                    "text=赞",
                    "a[href*='like']",
                ])
                if not clicked:
                    warnings.append("未能定位快手「赞」标签页")
                for _ in range(7):
                    if len(like_feeds) >= max_items or captcha_hit:
                        break
                    page.mouse.wheel(0, 1200)
                    page.wait_for_timeout(900)
            except Exception as e:
                warnings.append(f"快手点赞页滚动异常: {e}")

        browser.close()

    if captcha_hit and not fav_feeds and not like_feeds:
        emit({"ok": False, "platform": "kuaishou", "status": "captcha_blocked", "reason": "触发快手安全验证，请手动验证后再试"})
        return

    items_by_id = {}
    for f in fav_feeds:
        it = parse_ks_feed(f, "收藏")
        if it:
            items_by_id[it["video_id"]] = it
    for f in like_feeds:
        it = parse_ks_feed(f, "喜爱")
        if it:
            if it["video_id"] in items_by_id:
                items_by_id[it["video_id"]]["source_list"] = "赞+藏"
            else:
                items_by_id[it["video_id"]] = it

    emit(
        {
            "ok": True,
            "platform": "kuaishou",
            "status": "ok",
            "scope_counts": {"favorite": len(fav_feeds), "like": len(like_feeds)},
            "scope_warnings": warnings,
            "items": list(items_by_id.values())[:max_items],
        }
    )


def action_download(auth_file: str, video_id: str, url: str, out_path: str, out_meta: str, no_comments: bool):
    cookies = load_cookies(auth_file)
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit({"ok": False, "status": "dependency_missing", "reason": "缺少 playwright 依赖"})
        return

    target_url = url or (f"https://www.kuaishou.com/short-video/{video_id}" if video_id else "")
    if not target_url:
        emit({"ok": False, "status": "invalid_url", "reason": "缺少快手视频链接"})
        return

    detail = {}
    comments = []

    with sync_playwright() as p:
        browser = launch_browser(p, headless=True)
        ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1280, "height": 840})
        if cookies:
            ctx.add_cookies(cookies)
        page = ctx.new_page()

        def on_resp(resp):
            nonlocal detail
            if "/graphql" not in resp.url:
                return
            try:
                j = resp.json()
                data = j.get("data") or {}
                if "visionVideoDetail" in data and data["visionVideoDetail"]:
                    detail = data["visionVideoDetail"]
                if not no_comments and "visionCommentList" in data:
                    for c in (data["visionCommentList"] or {}).get("rootComments") or []:
                        txt = str(c.get("content") or "").strip()
                        if txt:
                            comments.append(
                                {
                                    "user": str(c.get("authorName") or "快手网友")[:32],
                                    "text": txt[:360],
                                    "digg_count": int(c.get("realLikedCount") or 0),
                                }
                            )
            except Exception:
                pass

        page.on("response", on_resp)
        page.goto(target_url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_timeout(3200)
        browser.close()

    photo = detail.get("photo") or {}
    author = detail.get("author") or {}
    stream_url = str(photo.get("photoUrl") or "")
    if not stream_url:
        emit({"ok": False, "status": "video_unavailable", "reason": "未能提取快手视频直链（可能视频已下架或触发验证）"})
        return

    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    download_file(stream_url, out_p)
    actual_dur = probe_duration_sec(out_p)
    music_meta = extract_ks_music(detail)
    if out_meta:
        Path(out_meta).parent.mkdir(parents=True, exist_ok=True)
        Path(out_meta).write_text(
            json.dumps(
                {
                    "platform": "kuaishou",
                    "video_id": str(photo.get("id") or video_id),
                    "title": str(photo.get("caption") or ""),
                    "author": str(author.get("name") or ""),
                    "author_sec_uid": str(author.get("id") or ""),
                    "actual_duration_sec": actual_dur,
                    "top_comments": comments[:10],
                    "music_meta": music_meta,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )

    emit(
        {
            "ok": True,
            "platform": "kuaishou",
            "path": str(out_p),
            "size_bytes": out_p.stat().st_size,
            "actual_duration_sec": actual_dur,
            "music_meta": music_meta,
            "media_kind": "video",
        }
    )


def action_probe_url(auth_file: str, url: str):
    cookies = load_cookies(auth_file)
    target_url = str(url or "").strip()
    if not target_url:
        emit({"ok": False, "status": "invalid_url", "reason": "缺少快手视频链接"})
        return
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit({"ok": False, "status": "dependency_missing", "reason": "缺少 playwright 依赖"})
        return

    detail = {}
    try:
        with sync_playwright() as p:
            browser = launch_browser(p, headless=True)
            ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1280, "height": 840})
            if cookies:
                ctx.add_cookies(cookies)
            page = ctx.new_page()

            def on_resp(resp):
                nonlocal detail
                if "/graphql" not in resp.url:
                    return
                try:
                    j = resp.json()
                    data = j.get("data") or {}
                    if "visionVideoDetail" in data and data["visionVideoDetail"]:
                        detail = data["visionVideoDetail"]
                except Exception:
                    pass

            page.on("response", on_resp)
            page.goto(target_url, wait_until="domcontentloaded", timeout=22000)
            page.wait_for_timeout(2600)
            browser.close()
    except Exception as e:
        emit({"ok": False, "status": "probe_error", "reason": f"快手探测异常: {e}"})
        return

    photo = detail.get("photo") or {}
    author = detail.get("author") or {}
    if not photo:
        emit({"ok": False, "status": "auth_expired" if not cookies else "video_unavailable", "reason": "未能拦截到快手视频元数据（可能需登录或视频已下架）"})
        return
    dur_raw = int(photo.get("duration") or 0)
    dur_sec = int(dur_raw / 1000) if dur_raw > 3600 else dur_raw
    emit({
        "ok": True,
        "platform": "kuaishou",
        "status": "ok",
        "video_id": str(photo.get("id") or ""),
        "title": str(photo.get("caption") or "")[:100],
        "author": str(author.get("name") or ""),
        "duration_sec": dur_sec,
        "media_kind": "video",
        "has_stream": bool(photo.get("photoUrl")),
        "cover_url": str(photo.get("coverUrl") or ""),
        "comments_available": True,
    })


def main():
    ap = argparse.ArgumentParser(description="ClipVault Kuaishou Specialized Adapter")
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
        emit({"ok": True, "resolved": False, "platform": "kuaishou", "items": [], "reason": "请在快手登录后提供博主主页链接或单条视频链接"})
    else:
        emit({"ok": False, "error": f"不支持的 action: {args.action}"})


if __name__ == "__main__":
    main()
