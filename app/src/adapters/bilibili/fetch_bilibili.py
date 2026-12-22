#!/usr/bin/env python3
"""
ClipVault B站（哔哩哔哩）专精适配器 (fetch_bilibili.py)

B站专精亮点：
  1. 零 DOM 滚动直接调用官方 Web API（含标准 WBI 签名），毫秒级扫描全部自建/默认收藏夹与 UP 主投稿；
  2. 王牌能力：直拉 B 站官方/AI CC 字幕 JSON 并转写为带 [MM:SS] 精确时间码逐字稿（免跑 Whisper 提速 10x）；
  3. 自动抓取高赞热评与 UP 主置顶评论；
  4. 自动拉取 720p/1080p H.264 DASH 音视频流经 ffmpeg -c copy 无损封装 MP4 + ffprobe 时长校验。
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from pathlib import Path

MODERN_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
)

MIXIN_KEY_ENC_TAB = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
    27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
    37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
    22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
]


def emit(obj: dict):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def load_cookie_header(auth_file: str) -> str:
    if not auth_file or not os.path.exists(auth_file):
        return ""
    try:
        arr = json.loads(Path(auth_file).read_text(encoding="utf-8"))
        if not isinstance(arr, list):
            return ""
        pairs = []
        for c in arr:
            if "bilibili.com" in str(c.get("domain", "")):
                k = str(c.get("name", "")).strip()
                v = str(c.get("value", "")).strip()
                if k and v:
                    pairs.append(f"{k}={v}")
        return "; ".join(pairs)
    except Exception:
        return ""


def http_get_json(url: str, cookie_header: str = "", timeout: int = 18) -> dict:
    headers = {
        "User-Agent": MODERN_UA,
        "Referer": "https://www.bilibili.com/",
        "Origin": "https://www.bilibili.com",
        "Accept": "application/json, text/plain, */*",
    }
    if cookie_header:
        headers["Cookie"] = cookie_header
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def download_binary(url: str, dest: Path, cookie_header: str = "", timeout: int = 90):
    headers = {
        "User-Agent": MODERN_UA,
        "Referer": "https://www.bilibili.com/",
        "Origin": "https://www.bilibili.com",
    }
    if cookie_header:
        headers["Cookie"] = cookie_header
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp, open(dest, "wb") as f:
        while True:
            chunk = resp.read(256 * 1024)
            if not chunk:
                break
            f.write(chunk)


def get_nav_and_wbi(cookie_header: str) -> dict:
    data = http_get_json("https://api.bilibili.com/x/web-interface/nav", cookie_header)
    nav = data.get("data") or {}
    img_url = (nav.get("wbi_img") or {}).get("img_url", "")
    sub_url = (nav.get("wbi_img") or {}).get("sub_url", "")
    img_key = img_url.rsplit("/", 1)[-1].split(".")[0] if img_url else ""
    sub_key = sub_url.rsplit("/", 1)[-1].split(".")[0] if sub_url else ""
    raw = img_key + sub_key
    mixin_key = "".join(raw[i] for i in MIXIN_KEY_ENC_TAB if i < len(raw))[:32]
    return {
        "is_login": bool(nav.get("isLogin")),
        "mid": nav.get("mid") or 0,
        "uname": nav.get("uname") or "",
        "face": nav.get("face") or "",
        "mixin_key": mixin_key,
    }


def sign_wbi(params: dict, mixin_key: str) -> str:
    clean = {}
    for k, v in params.items():
        clean[k] = re.sub(r"[!'()*]", "", str(v))
    clean["wts"] = str(int(time.time()))
    sorted_items = sorted(clean.items())
    query = urllib.parse.urlencode(sorted_items)
    if mixin_key:
        w_rid = hashlib.md5((query + mixin_key).encode("utf-8")).hexdigest()
        return f"{query}&w_rid={w_rid}"
    return query


def probe_duration_sec(path: Path) -> float:
    try:
        out = subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(path),
            ],
            stderr=subprocess.DEVNULL,
            timeout=10,
            text=True,
        ).strip()
        val = float(out)
        return round(val, 1) if val > 0 else 0.0
    except Exception:
        return 0.0


def format_clock(sec: float) -> str:
    s = max(0, int(round(sec)))
    m, r = divmod(s, 60)
    return f"{m:02d}:{r:02d}"


def extract_bvid(raw: str) -> str:
    m = re.search(r"(BV[0-9A-Za-z]{10})", str(raw or ""))
    return m.group(1) if m else ""


def action_check_auth(auth_file: str):
    cookie = load_cookie_header(auth_file)
    if not cookie:
        emit({"ok": False, "connected": False, "status": "auth_expired", "reason": "尚未登录 B 站"})
        return
    try:
        nav = get_nav_and_wbi(cookie)
        if nav["is_login"] and nav["mid"]:
            emit(
                {
                    "ok": True,
                    "connected": True,
                    "platform": "bilibili",
                    "mid": str(nav["mid"]),
                    "account_label": f"B站 · {nav['uname']}" if nav["uname"] else "B站已登录",
                }
            )
        else:
            emit({"ok": False, "connected": False, "status": "auth_expired", "reason": "B站登录态已失效，请重新扫码"})
    except Exception as e:
        emit({"ok": False, "connected": False, "status": "auth_error", "reason": f"B站登录态校验失败: {e}"})


def action_login(auth_file: str):
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit({"ok": False, "connected": False, "status": "dependency_missing", "reason": "缺少 playwright 依赖"})
        return

    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(channel="msedge", headless=False)
        except Exception:
            browser = p.chromium.launch(headless=False)
        ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1160, "height": 780})
        page = ctx.new_page()
        page.goto("https://www.bilibili.com/", wait_until="domcontentloaded", timeout=30000)

        deadline = time.time() + 180
        saved = False
        while time.time() < deadline:
            try:
                cookies = ctx.cookies()
                scoped = [c for c in cookies if "bilibili.com" in c.get("domain", "")]
                names = {c.get("name") for c in scoped}
                if "SESSDATA" in names and "DedeUserID" in names:
                    Path(auth_file).parent.mkdir(parents=True, exist_ok=True)
                    Path(auth_file).write_text(json.dumps(scoped, ensure_ascii=False, indent=2), encoding="utf-8")
                    saved = True
                    break
            except Exception:
                break
            time.sleep(1.5)
        browser.close()

    if saved:
        action_check_auth(auth_file)
    else:
        emit({"ok": False, "connected": False, "status": "cancelled", "reason": "未完成 B 站扫码登录"})


def action_catalog(auth_file: str, scopes_str: str, max_items: int):
    cookie = load_cookie_header(auth_file)
    if not cookie:
        emit({"ok": False, "platform": "bilibili", "status": "auth_expired", "reason": "请先扫码登录 B 站"})
        return
    nav = get_nav_and_wbi(cookie)
    if not nav["is_login"] or not nav["mid"]:
        emit({"ok": False, "platform": "bilibili", "status": "auth_expired", "reason": "B站登录已过期，请重新扫码"})
        return

    scopes = [s.strip().lower() for s in scopes_str.split(",") if s.strip()]
    if not scopes:
        scopes = ["favorite"]

    items_by_id = {}
    scope_counts = {}
    warnings = []

    if "favorite" in scopes:
        fav_count = 0
        try:
            flist = http_get_json(
                f"https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid={nav['mid']}",
                cookie,
            )
            folders = ((flist.get("data") or {}).get("list")) or []
            for folder in folders:
                media_id = folder.get("id")
                if not media_id:
                    continue
                for pn in range(1, 15):
                    if len(items_by_id) >= max_items:
                        break
                    res = http_get_json(
                        f"https://api.bilibili.com/x/v3/fav/resource/list?media_id={media_id}&pn={pn}&ps=20&platform=web",
                        cookie,
                    )
                    medias = ((res.get("data") or {}).get("medias")) or []
                    if not medias:
                        break
                    for m in medias:
                        bvid = m.get("bvid") or m.get("bv_id") or ""
                        if not bvid or m.get("attr") == 9:
                            continue
                        fav_count += 1
                        pub_ts = m.get("pubtime") or m.get("ctime") or 0
                        pub_date = datetime.datetime.fromtimestamp(pub_ts).strftime("%Y-%m-%d") if pub_ts else ""
                        upper = m.get("upper") or {}
                        cnt = m.get("cnt_info") or {}
                        items_by_id[bvid] = {
                            "platform": "bilibili",
                            "video_id": bvid,
                            "url": f"https://www.bilibili.com/video/{bvid}",
                            "title": str(m.get("title") or "").strip(),
                            "author": str(upper.get("name") or "").strip(),
                            "author_sec_uid": str(upper.get("mid") or ""),
                            "author_avatar": str(upper.get("face") or ""),
                            "published_at": pub_date,
                            "duration": int(m.get("duration") or 0),
                            "digg_count": int(cnt.get("collect") or cnt.get("play") or 0),
                            "comment_count": int(cnt.get("danmaku") or 0),
                            "cover_url": str(m.get("cover") or ""),
                            "source_list": "收藏",
                            "stream_url": "",
                        }
                    if not (res.get("data") or {}).get("has_more"):
                        break
                    time.sleep(0.25)
        except Exception as e:
            warnings.append(f"B站收藏夹读取异常: {e}")
        scope_counts["favorite"] = fav_count

    if "like" in scopes:
        like_count = 0
        try:
            res = http_get_json(f"https://api.bilibili.com/x/space/like/video?vmid={nav['mid']}", cookie)
            arr = res.get("data") if isinstance(res.get("data"), list) else []
            for m in arr[:max_items]:
                bvid = m.get("bvid") or ""
                if not bvid:
                    continue
                like_count += 1
                if bvid in items_by_id:
                    items_by_id[bvid]["source_list"] = "赞+藏"
                    continue
                pub_ts = m.get("pubdate") or 0
                pub_date = datetime.datetime.fromtimestamp(pub_ts).strftime("%Y-%m-%d") if pub_ts else ""
                owner = m.get("owner") or {}
                stat = m.get("stat") or {}
                items_by_id[bvid] = {
                    "platform": "bilibili",
                    "video_id": bvid,
                    "url": f"https://www.bilibili.com/video/{bvid}",
                    "title": str(m.get("title") or "").strip(),
                    "author": str(owner.get("name") or "").strip(),
                    "author_sec_uid": str(owner.get("mid") or ""),
                    "author_avatar": str(owner.get("face") or ""),
                    "published_at": pub_date,
                    "duration": int(m.get("duration") or 0),
                    "digg_count": int(stat.get("like") or 0),
                    "comment_count": int(stat.get("reply") or 0),
                    "cover_url": str(m.get("pic") or ""),
                    "source_list": "喜爱",
                    "stream_url": "",
                }
        except Exception as e:
            warnings.append(f"B站点赞列表读取异常: {e}")
        scope_counts["like"] = like_count

    emit(
        {
            "ok": True,
            "platform": "bilibili",
            "status": "ok",
            "scope_counts": scope_counts,
            "scope_warnings": warnings,
            "items": list(items_by_id.values())[:max_items],
        }
    )


def action_resolve_creator(auth_file: str, nickname: str):
    cookie = load_cookie_header(auth_file)
    try:
        nav = get_nav_and_wbi(cookie)
        qs = sign_wbi({"search_type": "bili_user", "keyword": nickname, "page": 1}, nav["mixin_key"])
        res = http_get_json(f"https://api.bilibili.com/x/web-interface/wbi/search/type?{qs}", cookie)
        results = ((res.get("data") or {}).get("result")) or []
        if not results:
            emit({"ok": True, "resolved": False, "platform": "bilibili", "candidates": []})
            return
        top = results[0]
        mid = str(top.get("mid") or "")
        face = str(top.get("upic") or "")
        if face.startswith("//"):
            face = "https:" + face
        emit(
            {
                "ok": True,
                "resolved": bool(mid),
                "platform": "bilibili",
                "creator": {
                    "sec_uid": mid,
                    "nickname": str(top.get("uname") or nickname),
                    "avatar_url": face,
                    "profile_url": f"https://space.bilibili.com/{mid}" if mid else "",
                    "signature": str(top.get("usign") or "")[:180],
                    "follower_count": int(top.get("fans") or 0),
                },
            }
        )
    except Exception as e:
        emit({"ok": False, "resolved": False, "platform": "bilibili", "error": str(e)})


def action_creator_catalog(auth_file: str, sec_uid: str, creator_url: str, max_items: int):
    cookie = load_cookie_header(auth_file)
    mid = sec_uid.strip()
    if not mid and creator_url:
        m = re.search(r"space\.bilibili\.com/(\d+)", creator_url)
        if m:
            mid = m.group(1)
    if not mid:
        emit({"ok": False, "platform": "bilibili", "status": "missing_mid", "error": "缺少 B 站 UP 主 mid"})
        return
    try:
        nav = get_nav_and_wbi(cookie)
        items = []
        creator_meta = {"sec_uid": mid, "profile_url": f"https://space.bilibili.com/{mid}"}
        for pn in range(1, 5):
            if len(items) >= max_items:
                break
            qs = sign_wbi({"mid": mid, "ps": 30, "pn": pn, "order": "pubdate"}, nav["mixin_key"])
            res = http_get_json(f"https://api.bilibili.com/x/space/wbi/arc/search?{qs}", cookie)
            vlist = (((res.get("data") or {}).get("list")) or {}).get("vlist") or []
            if not vlist:
                break
            for v in vlist:
                bvid = v.get("bvid") or ""
                if not bvid:
                    continue
                if not creator_meta.get("nickname") and v.get("author"):
                    creator_meta["nickname"] = v.get("author")
                pub_ts = v.get("created") or 0
                pub_date = datetime.datetime.fromtimestamp(pub_ts).strftime("%Y-%m-%d") if pub_ts else ""
                length_str = str(v.get("length") or "0:00")
                parts = [int(x) for x in length_str.split(":") if x.isdigit()]
                dur_sec = parts[0] * 60 + parts[1] if len(parts) == 2 else (parts[0] * 3600 + parts[1] * 60 + parts[2] if len(parts) == 3 else 0)
                items.append(
                    {
                        "platform": "bilibili",
                        "video_id": bvid,
                        "url": f"https://www.bilibili.com/video/{bvid}",
                        "title": str(v.get("title") or "").strip(),
                        "author": str(v.get("author") or ""),
                        "author_sec_uid": mid,
                        "published_at": pub_date,
                        "duration": dur_sec,
                        "digg_count": int(v.get("play") or 0),
                        "comment_count": int(v.get("comment") or 0),
                        "cover_url": str(v.get("pic") or ""),
                        "source_list": "关注博主",
                        "stream_url": "",
                    }
                )
            time.sleep(0.3)
        emit({"ok": True, "platform": "bilibili", "creator": creator_meta, "items": items[:max_items]})
    except Exception as e:
        emit({"ok": False, "platform": "bilibili", "error": str(e), "items": []})


def extract_bilibili_music(bgm_info: dict | None) -> dict | None:
    if not isinstance(bgm_info, dict) or not bgm_info:
        return None
    title = str(bgm_info.get("music_title") or "").strip()
    music_id = str(bgm_info.get("music_id") or "").strip()
    if not title and not music_id:
        return None
    return {
        "title": title[:120],
        "author": "",
        "album": "",
        "music_id": music_id[:64],
        "platform": "bilibili",
        "source_kind": "bgm",
        "is_original_sound": False,
        "duration_sec": 0.0,
        "cover_url": "",
        "detected_via": "bilibili_bgm_info",
    }


def fetch_player_v2_bundle(bvid: str, cid: int, cookie: str, mixin_key: str) -> tuple[str, dict | None]:
    music_meta = None
    try:
        qs = sign_wbi({"bvid": bvid, "cid": cid}, mixin_key)
        res = http_get_json(f"https://api.bilibili.com/x/player/wbi/v2?{qs}", cookie)
        data = res.get("data") or {}
        music_meta = extract_bilibili_music(data.get("bgm_info"))
        subs = (data.get("subtitle") or {}).get("subtitles") or []
        chosen = None
        for s in subs:
            lan = str(s.get("lan") or "")
            if lan.startswith("zh") or "ai-zh" in lan:
                chosen = s
                break
        if not chosen and subs:
            chosen = subs[0]
        if not chosen or not chosen.get("subtitle_url"):
            return "", music_meta
        sub_url = str(chosen["subtitle_url"])
        if sub_url.startswith("//"):
            sub_url = "https:" + sub_url
        sub_json = http_get_json(sub_url, "")
        body = sub_json.get("body") or []
        lines = []
        for seg in body:
            txt = str(seg.get("content") or "").strip()
            if not txt:
                continue
            ts = format_clock(float(seg.get("from") or 0))
            lines.append(f"[{ts}] {txt}")
        return "\n".join(lines), music_meta
    except Exception:
        return "", music_meta


def fetch_official_subtitle(bvid: str, cid: int, cookie: str, mixin_key: str) -> str:
    transcript, _ = fetch_player_v2_bundle(bvid, cid, cookie, mixin_key)
    return transcript


def fetch_top_comments(aid: int, cookie: str) -> list:
    try:
        res = http_get_json(f"https://api.bilibili.com/x/v2/reply/main?type=1&oid={aid}&mode=3&ps=10", cookie)
        replies = ((res.get("data") or {}).get("replies")) or []
        top_upper = ((res.get("data") or {}).get("top") or {}).get("upper")
        if top_upper:
            replies = [top_upper] + replies
        out = []
        for r in replies[:10]:
            msg = str(((r.get("content") or {}).get("message")) or "").strip()
            if not msg:
                continue
            member = r.get("member") or {}
            out.append(
                {
                    "user": str(member.get("uname") or "B站网友")[:32],
                    "text": msg[:360],
                    "digg_count": int(r.get("like") or 0),
                    "is_pinned": r is top_upper,
                }
            )
        return out
    except Exception:
        return []


def action_download(auth_file: str, video_id: str, url: str, out_path: str, out_meta: str, no_comments: bool):
    cookie = load_cookie_header(auth_file)
    bvid = extract_bvid(video_id) or extract_bvid(url)
    if not bvid:
        emit({"ok": False, "status": "invalid_bvid", "reason": "未能识别有效 B 站 BV 号"})
        return

    try:
        nav = get_nav_and_wbi(cookie)
        view_res = http_get_json(f"https://api.bilibili.com/x/web-interface/view?bvid={bvid}", cookie)
        vdata = view_res.get("data") or {}
        if not vdata.get("cid"):
            emit({"ok": False, "status": "video_unavailable", "reason": view_res.get("message") or "B站视频不可用"})
            return

        aid = int(vdata.get("aid") or 0)
        cid = int(vdata.get("cid"))
        subtitle_transcript, music_meta = fetch_player_v2_bundle(bvid, cid, cookie, nav["mixin_key"])
        top_comments = [] if no_comments or not aid else fetch_top_comments(aid, cookie)

        # Fetch DASH H.264 stream (prefer 720p/1080p for crisp visual fidelity & fast download)
        qs = sign_wbi({"bvid": bvid, "cid": cid, "qn": 64, "fnval": 16, "fourk": 0}, nav["mixin_key"])
        play_res = http_get_json(f"https://api.bilibili.com/x/player/wbi/playurl?{qs}", cookie)
        pdata = play_res.get("data") or {}
        dash = pdata.get("dash") or {}
        videos = dash.get("video") or []
        audios = dash.get("audio") or []

        # Prefer AVC/H.264 (codecid=7) <= 1080p (id <= 80)
        h264_vids = [v for v in videos if int(v.get("codecid") or 0) == 7] or videos
        h264_vids.sort(key=lambda v: (0 if int(v.get("id") or 0) in (64, 80, 32) else 1, -int(v.get("id") or 0)))
        chosen_v = h264_vids[0] if h264_vids else None
        audios.sort(key=lambda a: -int(a.get("bandwidth") or 0))
        chosen_a = audios[0] if audios else None

        out_p = Path(out_path)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        downloaded_ok = False

        if chosen_v and chosen_v.get("baseUrl"):
            with tempfile.TemporaryDirectory(prefix="cv_bili_") as td:
                v_tmp = Path(td) / "v.m4s"
                a_tmp = Path(td) / "a.m4s"
                download_binary(chosen_v["baseUrl"], v_tmp, cookie)
                if chosen_a and chosen_a.get("baseUrl"):
                    download_binary(chosen_a["baseUrl"], a_tmp, cookie)
                    cmd = ["ffmpeg", "-y", "-i", str(v_tmp), "-i", str(a_tmp), "-c", "copy", "-movflags", "+faststart", str(out_p)]
                else:
                    cmd = ["ffmpeg", "-y", "-i", str(v_tmp), "-c", "copy", "-movflags", "+faststart", str(out_p)]
                subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
                downloaded_ok = out_p.exists() and out_p.stat().st_size > 12_000
        elif pdata.get("durl"):
            durl = pdata["durl"][0].get("url")
            if durl:
                download_binary(durl, out_p, cookie)
                downloaded_ok = out_p.exists() and out_p.stat().st_size > 12_000

        if not downloaded_ok:
            emit({"ok": False, "status": "download_failed", "reason": "B站视频流拉取失败（可能需要登录大会员或视频已受限）"})
            return

        actual_dur = probe_duration_sec(out_p)
        if out_meta:
            owner = vdata.get("owner") or {}
            Path(out_meta).parent.mkdir(parents=True, exist_ok=True)
            Path(out_meta).write_text(
                json.dumps(
                    {
                        "platform": "bilibili",
                        "video_id": bvid,
                        "title": str(vdata.get("title") or ""),
                        "author": str(owner.get("name") or ""),
                        "author_sec_uid": str(owner.get("mid") or ""),
                        "author_avatar": str(owner.get("face") or ""),
                        "desc": str(vdata.get("desc") or "")[:1200],
                        "actual_duration_sec": actual_dur,
                        "subtitle_transcript": subtitle_transcript,
                        "has_official_subtitle": bool(subtitle_transcript),
                        "top_comments": top_comments,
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
                "platform": "bilibili",
                "path": str(out_p),
                "size_bytes": out_p.stat().st_size,
                "actual_duration_sec": actual_dur,
                "has_official_subtitle": bool(subtitle_transcript),
                "music_meta": music_meta,
                "media_kind": "video",
            }
        )
    except Exception as e:
        emit({"ok": False, "status": "download_error", "reason": f"B站下载异常: {e}"})


def action_probe_url(auth_file: str, url: str):
    cookie = load_cookie_header(auth_file)
    target = str(url or "").strip()
    bvid = extract_bvid(target)
    if not bvid and "b23.tv" in target.lower():
        try:
            req = urllib.request.Request(target, headers={"User-Agent": MODERN_UA}, method="GET")
            with urllib.request.urlopen(req, timeout=12) as resp:
                bvid = extract_bvid(resp.geturl())
        except Exception:
            pass
    if not bvid:
        emit({"ok": False, "status": "invalid_url", "reason": "未能识别有效 B 站 BV 号（支持 bilibili.com/video/BV... 或 b23.tv 短链）"})
        return
    try:
        nav = get_nav_and_wbi(cookie)
        view_res = http_get_json(f"https://api.bilibili.com/x/web-interface/view?bvid={bvid}", cookie)
        vdata = view_res.get("data") or {}
        if not vdata.get("cid"):
            emit({"ok": False, "status": "video_unavailable", "reason": view_res.get("message") or "B站视频不可用或已下架"})
            return
        cid = int(vdata.get("cid"))
        has_stream = False
        has_sub = False
        try:
            qs = sign_wbi({"bvid": bvid, "cid": cid, "qn": 64, "fnval": 16, "fourk": 0}, nav["mixin_key"])
            play_res = http_get_json(f"https://api.bilibili.com/x/player/wbi/playurl?{qs}", cookie)
            pdata = play_res.get("data") or {}
            dash = pdata.get("dash") or {}
            has_stream = bool((dash.get("video") or []) or (pdata.get("durl") or []))
        except Exception:
            pass
        try:
            qs2 = sign_wbi({"bvid": bvid, "cid": cid}, nav["mixin_key"])
            pinfo = http_get_json(f"https://api.bilibili.com/x/player/wbi/v2?{qs2}", cookie)
            subs = ((pinfo.get("data") or {}).get("subtitle") or {}).get("subtitles") or []
            has_sub = len(subs) > 0
        except Exception:
            pass
        owner = vdata.get("owner") or {}
        emit({
            "ok": True,
            "platform": "bilibili",
            "status": "ok",
            "video_id": bvid,
            "title": str(vdata.get("title") or "")[:120],
            "author": str(owner.get("name") or ""),
            "duration_sec": int(vdata.get("duration") or 0),
            "cover_url": str(vdata.get("pic") or ""),
            "media_kind": "video",
            "has_stream": has_stream,
            "has_official_subtitle": has_sub,
            "comments_available": True,
        })
    except Exception as e:
        emit({"ok": False, "status": "probe_error", "reason": f"B站探测异常: {e}"})


def main():
    ap = argparse.ArgumentParser(description="ClipVault Bilibili Specialized Adapter")
    ap.add_argument("--action", required=True)
    ap.add_argument("--auth-file", default="")
    ap.add_argument("--scopes", default="favorite")
    ap.add_argument("--max-items", type=int, default=200)
    ap.add_argument("--video-id", default="")
    ap.add_argument("--url", default="")
    ap.add_argument("--out", default="")
    ap.add_argument("--out-meta", default="")
    ap.add_argument("--nickname", default="")
    ap.add_argument("--sec-uid", default="")
    ap.add_argument("--creator-url", default="")
    ap.add_argument("--no-comments", action="store_true")
    args, _ = ap.parse_known_args()

    if args.action == "check-auth":
        action_check_auth(args.auth_file)
    elif args.action == "login":
        action_login(args.auth_file)
    elif args.action == "catalog":
        action_catalog(args.auth_file, args.scopes, args.max_items)
    elif args.action == "resolve-creator":
        action_resolve_creator(args.auth_file, args.nickname)
    elif args.action == "creator-catalog":
        action_creator_catalog(args.auth_file, args.sec_uid, args.creator_url, args.max_items)
    elif args.action == "download":
        action_download(args.auth_file, args.video_id, args.url, args.out, args.out_meta, args.no_comments)
    elif args.action == "probe-url":
        action_probe_url(args.auth_file, args.url)
    else:
        emit({"ok": False, "error": f"不支持的 action: {args.action}"})


if __name__ == "__main__":
    main()
