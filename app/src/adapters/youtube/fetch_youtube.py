#!/usr/bin/env python3
"""
ClipVault 3.0 — Native Specialized YouTube Adapter
Specialties:
  1. Watch Later (WL = favorite) & Liked Videos (LL = like) + Channel (@handle) scanning via yt-dlp + saved cookies
  2. Official & auto-generated Chinese/English subtitle extraction (json3 / vtt -> [MM:SS] transcript, skipping Whisper 10x faster!)
  3. Native YouTube Chapters extraction + top comments + H.264 MP4 download with ffprobe verification
  4. 100% honest proxy/network detection — never fakes results or bypasses bot/CAPTCHA challenges
"""

import argparse
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

BEIJING_TZ = timezone(timedelta(hours=8))
AUTH_COOKIE_KEYS = {"SAPISID", "SID", "HSID", "__Secure-3PSID", "__Secure-1PSID"}


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def format_clock(sec):
    s = max(0, int(round(float(sec or 0))))
    h = s // 3600
    m = (s % 3600) // 60
    r = s % 60
    if h > 0:
        return f"{h:02d}:{m:02d}:{r:02d}"
    return f"{m:02d}:{r:02d}"


def format_date_yyyymmdd(raw):
    s = str(raw or "").strip()
    if len(s) == 8 and s.isdigit():
        return f"{s[:4]}-{s[4:6]}-{s[6:8]}"
    return datetime.now(BEIJING_TZ).strftime("%Y-%m-%d")


def extract_video_id(raw):
    s = str(raw or "").strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", s):
        return s
    m = re.search(r"(?:v=|youtu\.be/|shorts/|embed/)([A-Za-z0-9_-]{11})", s)
    return m.group(1) if m else ""


def find_yt_dlp():
    exe = shutil.which("yt-dlp")
    if exe:
        return [exe]
    try:
        r = subprocess.run([sys.executable, "-m", "yt_dlp", "--version"], capture_output=True, text=True, timeout=6)
        if r.returncode == 0:
            return [sys.executable, "-m", "yt_dlp"]
    except Exception:
        pass
    return None


def load_cookies_json(auth_file):
    p = Path(auth_file)
    if not p.exists():
        return []
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
        if isinstance(raw, list):
            return raw
        if isinstance(raw, dict) and isinstance(raw.get("cookies"), list):
            return raw["cookies"]
    except Exception:
        pass
    return []


def has_auth_cookies(cookies):
    names = {str(c.get("name", "")) for c in cookies if isinstance(c, dict)}
    return bool(names & AUTH_COOKIE_KEYS)


def write_netscape_cookies(cookies, dest_path):
    lines = ["# Netscape HTTP Cookie File", "# Generated temporarily by ClipVault YouTube Adapter"]
    for c in cookies:
        if not isinstance(c, dict):
            continue
        domain = str(c.get("domain", "")).strip()
        name = str(c.get("name", "")).strip()
        value = str(c.get("value", ""))
        if not domain or not name:
            continue
        include_sub = "TRUE" if domain.startswith(".") else "FALSE"
        path_val = str(c.get("path") or "/")
        secure = "TRUE" if c.get("secure") else "FALSE"
        exp = c.get("expires")
        try:
            exp_int = int(float(exp)) if exp is not None and float(exp) > 0 else 0
        except Exception:
            exp_int = 0
        lines.append(f"{domain}\t{include_sub}\t{path_val}\t{secure}\t{exp_int}\t{name}\t{value}")
    Path(dest_path).write_text("\n".join(lines) + "\n", encoding="utf-8")


def probe_youtube_network(timeout=6):
    try:
        req = urllib.request.Request(
            "https://www.youtube.com/generate_204",
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status in (200, 204, 301, 302)
    except Exception:
        return False


def probe_mp4_duration(path_str):
    ffprobe = shutil.which("ffprobe")
    if not ffprobe or not os.path.exists(path_str):
        return None
    try:
        out = subprocess.check_output(
            [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", path_str],
            stderr=subprocess.DEVNULL,
            timeout=15,
            text=True,
        ).strip()
        val = float(out)
        return val if val > 0 else None
    except Exception:
        return None


def parse_vtt_to_transcript(vtt_text):
    lines = str(vtt_text or "").splitlines()
    out = []
    last_text = ""
    cur_ts = ""
    ts_re = re.compile(r"(\d{2}:)?(\d{2}):(\d{2})\.\d+\s*-->")
    for raw in lines:
        s = raw.strip()
        if not s or s.startswith("WEBVTT") or s.startswith("Kind:") or s.startswith("Language:") or s.isdigit():
            continue
        m = ts_re.search(s)
        if m:
            hh = int(m.group(1)[:-1]) if m.group(1) else 0
            mm = int(m.group(2))
            ss = int(m.group(3))
            cur_ts = format_clock(hh * 3600 + mm * 60 + ss)
            continue
        clean = html.unescape(re.sub(r"<[^>]+>", "", s)).strip()
        if not clean or clean == last_text:
            continue
        # Avoid incremental duplicate overlap in auto-captions
        if last_text and clean.startswith(last_text) and len(clean) > len(last_text):
            delta = clean[len(last_text):].strip()
            last_text = clean
            if not delta:
                continue
            clean = delta
        else:
            last_text = clean
        if cur_ts:
            out.append(f"[{cur_ts}] {clean}")
        else:
            out.append(clean)
    return "\n".join(out[:600])


def parse_json3_to_transcript(raw_json):
    try:
        doc = json.loads(raw_json)
    except Exception:
        return ""
    events = doc.get("events") or []
    out = []
    last_txt = ""
    for ev in events:
        segs = ev.get("segs")
        if not isinstance(segs, list):
            continue
        text = "".join(str(s.get("utf8", "")) for s in segs).replace("\n", " ").strip()
        text = re.sub(r"\s+", " ", text).strip()
        if not text or text == last_txt:
            continue
        last_txt = text
        ts_sec = float(ev.get("tStartMs", 0)) / 1000.0
        out.append(f"[{format_clock(ts_sec)}] {text}")
    return "\n".join(out[:600])


def extract_subtitles_from_dir(work_dir):
    # Prefer Chinese official/auto subs first, then English
    candidates = list(Path(work_dir).glob("*.json3")) + list(Path(work_dir).glob("*.vtt"))
    if not candidates:
        return "", ""

    def score_file(p):
        name = p.name.lower()
        sc = 0
        if "zh-hans" in name or "zh-cn" in name:
            sc += 50
        elif "zh-hant" in name or ".zh." in name:
            sc += 40
        elif ".en" in name:
            sc += 20
        if p.suffix.lower() == ".json3":
            sc += 5
        return sc

    candidates.sort(key=score_file, reverse=True)
    best = candidates[0]
    raw = best.read_text(encoding="utf-8", errors="ignore")
    if best.suffix.lower() == ".json3":
        transcript = parse_json3_to_transcript(raw)
    else:
        transcript = parse_vtt_to_transcript(raw)
    return transcript, best.name


def run_yt_dlp_json(yt_cmd, args_list, cookies_file=None, timeout=90):
    cmd = list(yt_cmd) + ["--no-warnings", "--ignore-errors"]
    if cookies_file and os.path.exists(cookies_file):
        cmd += ["--cookies", cookies_file]
    cmd += args_list
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    out = (p.stdout or "").strip()
    err = (p.stderr or "").strip()
    if not out:
        return None, err or f"yt-dlp exited with {p.returncode}"
    try:
        return json.loads(out), err
    except Exception:
        # Try last JSON line if multiple lines were printed
        for line in reversed(out.splitlines()):
            line = line.strip()
            if line.startswith("{") and line.endswith("}"):
                try:
                    return json.loads(line), err
                except Exception:
                    pass
        return None, err or "yt-dlp output not valid JSON"


def action_check_auth(args):
    cookies = load_cookies_json(args.auth_file)
    authed = has_auth_cookies(cookies)
    yt_cmd = find_yt_dlp()
    reachable = probe_youtube_network(timeout=5)
    if not reachable:
        emit({
            "ok": authed,
            "connected": authed,
            "network_reachable": False,
            "yt_dlp_ready": bool(yt_cmd),
            "account_label": "YouTube 已保存登录（当前直连超时，请开启代理）" if authed else "",
            "status": "network_unreachable" if not authed else "connected_proxy_needed",
            "reason": "当前网络直连 YouTube 超时，请开启代理后重试；若未装 yt-dlp 请运行 pip install yt-dlp",
        })
        return
    if not authed:
        emit({
            "ok": False,
            "connected": False,
            "network_reachable": True,
            "yt_dlp_ready": bool(yt_cmd),
            "status": "not_logged_in",
            "reason": "尚未登录 YouTube（点击「扫码/账号登录」后即可读取稍后观看、点赞列表与高画质字幕）",
        })
        return
    emit({
        "ok": True,
        "connected": True,
        "network_reachable": True,
        "yt_dlp_ready": bool(yt_cmd),
        "account_label": "YouTube 已登录" + ("" if yt_cmd else "（缺少 yt-dlp）"),
        "reason": "YouTube 登录态与网络均正常" if yt_cmd else "已登录，但需安装 yt-dlp（pip install yt-dlp）以抓取播放列表与字幕",
    })


def action_login(args):
    try:
        from playwright.sync_api import sync_playwright
    except Exception as e:
        emit({"ok": False, "connected": False, "reason": f"缺少 playwright：{e}"})
        return
    auth_path = Path(args.auth_file)
    auth_path.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(headless=False, channel="msedge")
        except Exception:
            browser = p.chromium.launch(headless=False)
        ctx = browser.new_context(viewport={"width": 1180, "height": 820})
        page = ctx.new_page()
        try:
            page.goto("https://www.youtube.com/", wait_until="domcontentloaded", timeout=30000)
        except Exception:
            pass
        deadline = time.time() + 180
        authed = False
        while time.time() < deadline:
            cookies = ctx.cookies(["https://www.youtube.com", "https://accounts.google.com"])
            if has_auth_cookies(cookies):
                authed = True
                auth_path.write_text(json.dumps(cookies, ensure_ascii=False, indent=2), encoding="utf-8")
                break
            time.sleep(1.5)
        browser.close()
    emit({
        "ok": authed,
        "connected": authed,
        "account_label": "YouTube 已登录" if authed else "",
        "reason": "YouTube 登录成功" if authed else "登录超时或未完成 Google 登录",
    })


def normalize_flat_entry(entry, source_label="收藏"):
    vid = extract_video_id(entry.get("id") or entry.get("url") or "")
    if not vid:
        return None
    title = str(entry.get("title") or "").strip()
    if not title or title in ("[Deleted video]", "[Private video]"):
        return None
    author = str(entry.get("channel") or entry.get("uploader") or "").strip()
    channel_id = str(entry.get("channel_id") or entry.get("uploader_id") or "").strip()
    channel_url = str(entry.get("channel_url") or entry.get("uploader_url") or "").strip()
    duration_sec = entry.get("duration") or 0
    thumbs = entry.get("thumbnails") or []
    cover = ""
    if isinstance(thumbs, list) and thumbs:
        cover = str(thumbs[-1].get("url") or "")
    elif entry.get("thumbnail"):
        cover = str(entry.get("thumbnail"))
    if not cover:
        cover = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    return {
        "video_id": vid,
        "video_key": f"youtube:{vid}",
        "platform": "youtube",
        "source_list": source_label,
        "title": title[:120],
        "author": author[:64],
        "author_sec_uid": channel_id,
        "author_url": channel_url,
        "url": f"https://www.youtube.com/watch?v={vid}",
        "cover_url": cover,
        "duration": format_clock(duration_sec) if duration_sec else "",
        "duration_sec": int(duration_sec or 0),
        "digg_count": int(entry.get("like_count") or entry.get("view_count") or 0),
        "view_count": int(entry.get("view_count") or 0),
        "published_at": format_date_yyyymmdd(entry.get("upload_date")),
        "collected_at": datetime.now(BEIJING_TZ).strftime("%Y-%m-%d"),
    }


def action_catalog(args):
    yt_cmd = find_yt_dlp()
    if not yt_cmd:
        emit({"ok": False, "error": "yt_dlp_missing", "reason": "请先安装 yt-dlp（pip install -U yt-dlp）", "items": []})
        return
    if not probe_youtube_network(timeout=6):
        emit({"ok": False, "error": "network_unreachable", "reason": "当前网络直连 YouTube 超时，请开启代理后重试", "items": []})
        return

    cookies = load_cookies_json(args.auth_file)
    if not has_auth_cookies(cookies):
        emit({"ok": False, "error": "not_logged_in", "reason": "请先扫码/登录 YouTube 以读取稍后观看与点赞列表", "items": []})
        return

    scopes = [s.strip() for s in str(args.scopes or "favorite").split(",") if s.strip()]
    max_items = max(1, min(150, int(args.max_items or 40)))
    tmp_cookie = tempfile.NamedTemporaryFile(prefix="cv_yt_", suffix=".txt", delete=False)
    tmp_cookie.close()
    all_items = {}
    scope_counts = {}
    errors = []
    try:
        write_netscape_cookies(cookies, tmp_cookie.name)
        playlist_map = {
            "favorite": ("https://www.youtube.com/playlist?list=WL", "收藏"),
            "like": ("https://www.youtube.com/playlist?list=LL", "喜爱"),
        }
        for sc in scopes:
            if sc not in playlist_map:
                continue
            pl_url, label = playlist_map[sc]
            doc, err = run_yt_dlp_json(
                yt_cmd,
                ["--flat-playlist", "--dump-single-json", "--playlist-end", str(max_items), pl_url],
                cookies_file=tmp_cookie.name,
                timeout=75,
            )
            if not doc:
                errors.append(f"{sc}: {err[:160]}")
                scope_counts[sc] = 0
                continue
            entries = doc.get("entries") or []
            cnt = 0
            for e in entries:
                norm = normalize_flat_entry(e, source_label=label)
                if not norm:
                    continue
                cnt += 1
                k = norm["video_key"]
                if k in all_items:
                    all_items[k]["source_list"] = "赞+藏"
                else:
                    all_items[k] = norm
            scope_counts[sc] = cnt
    finally:
        try:
            os.unlink(tmp_cookie.name)
        except Exception:
            pass

    items = list(all_items.values())
    emit({
        "ok": len(items) > 0 or len(errors) == 0,
        "platform": "youtube",
        "count": len(items),
        "scope_counts": scope_counts,
        "errors": errors,
        "items": items,
    })


def action_creator_catalog(args):
    yt_cmd = find_yt_dlp()
    if not yt_cmd:
        emit({"ok": False, "error": "yt_dlp_missing", "reason": "请先安装 yt-dlp", "items": []})
        return
    target = str(args.creator_url or "").strip()
    if not target and args.sec_uid:
        su = str(args.sec_uid).strip()
        target = f"https://www.youtube.com/{su}" if su.startswith("@") else f"https://www.youtube.com/channel/{su}/videos"
    if not target:
        emit({"ok": False, "error": "missing_creator", "reason": "缺少 YouTube 频道链接或 @handle", "items": []})
        return
    if not target.endswith(("/videos", "/shorts", "/streams")):
        target = target.rstrip("/") + "/videos"

    cookies = load_cookies_json(args.auth_file)
    tmp_cookie = None
    if cookies:
        tf = tempfile.NamedTemporaryFile(prefix="cv_yt_", suffix=".txt", delete=False)
        tf.close()
        write_netscape_cookies(cookies, tf.name)
        tmp_cookie = tf.name
    try:
        max_items = max(1, min(100, int(args.max_items or 30)))
        doc, err = run_yt_dlp_json(
            yt_cmd,
            ["--flat-playlist", "--dump-single-json", "--playlist-end", str(max_items), target],
            cookies_file=tmp_cookie,
            timeout=85,
        )
        if not doc:
            emit({"ok": False, "error": "fetch_failed", "reason": err[:240], "items": []})
            return
        creator = {
            "platform": "youtube",
            "nickname": str(doc.get("channel") or doc.get("uploader") or doc.get("title") or "").replace(" - Videos", "").strip(),
            "sec_uid": str(doc.get("channel_id") or doc.get("uploader_id") or ""),
            "profile_url": str(doc.get("channel_url") or doc.get("uploader_url") or target),
            "follower_count": int(doc.get("channel_follower_count") or 0),
        }
        items = []
        for e in doc.get("entries") or []:
            norm = normalize_flat_entry(e, source_label="重点博主")
            if norm:
                if not norm["author"] and creator["nickname"]:
                    norm["author"] = creator["nickname"]
                if not norm["author_sec_uid"] and creator["sec_uid"]:
                    norm["author_sec_uid"] = creator["sec_uid"]
                items.append(norm)
        emit({"ok": True, "platform": "youtube", "creator": creator, "count": len(items), "items": items})
    finally:
        if tmp_cookie:
            try:
                os.unlink(tmp_cookie)
            except Exception:
                pass


def action_resolve_creator(args):
    yt_cmd = find_yt_dlp()
    nick = str(args.nickname or "").strip()
    if not yt_cmd or not nick:
        emit({"ok": False, "resolved": False, "reason": "缺少 yt-dlp 或频道名"})
        return
    if nick.startswith("@"):
        doc, _ = run_yt_dlp_json(yt_cmd, ["--flat-playlist", "--dump-single-json", "--playlist-end", "1", f"https://www.youtube.com/{nick}/videos"], timeout=45)
        if doc and (doc.get("channel_id") or doc.get("channel_url")):
            emit({
                "ok": True,
                "resolved": True,
                "creator": {
                    "nickname": str(doc.get("channel") or nick),
                    "sec_uid": str(doc.get("channel_id") or nick),
                    "profile_url": str(doc.get("channel_url") or f"https://www.youtube.com/{nick}"),
                    "follower_count": int(doc.get("channel_follower_count") or 0),
                },
            })
            return
    doc, err = run_yt_dlp_json(yt_cmd, ["--flat-playlist", "--dump-single-json", f"ytsearch5:{nick}"], timeout=45)
    if not doc:
        emit({"ok": False, "resolved": False, "reason": err[:200]})
        return
    seen = {}
    for e in doc.get("entries") or []:
        cid = str(e.get("channel_id") or e.get("uploader_id") or "").strip()
        cname = str(e.get("channel") or e.get("uploader") or "").strip()
        curl = str(e.get("channel_url") or e.get("uploader_url") or "").strip()
        if cid and cid not in seen:
            seen[cid] = {"nickname": cname, "sec_uid": cid, "profile_url": curl}
    candidates = list(seen.values())
    exact = [c for c in candidates if c["nickname"].lower() == nick.lower()]
    if len(exact) == 1:
        emit({"ok": True, "resolved": True, "creator": exact[0]})
    elif len(candidates) == 1:
        emit({"ok": True, "resolved": True, "creator": candidates[0]})
    else:
        emit({"ok": True, "resolved": False, "candidates": candidates[:5]})


def extract_youtube_music(info: dict) -> dict | None:
    if not isinstance(info, dict):
        return None
    track = str(info.get("track") or "").strip()
    if not track:
        return None
    artist = str(info.get("artist") or info.get("creator") or "").strip()
    album = str(info.get("album") or "").strip()
    return {
        "title": track[:120],
        "author": artist[:80],
        "album": album[:100],
        "music_id": "",
        "platform": "youtube",
        "source_kind": "bgm",
        "is_original_sound": False,
        "duration_sec": 0.0,
        "cover_url": "",
        "detected_via": "youtube_info_json",
    }


def action_download(args):
    yt_cmd = find_yt_dlp()
    if not yt_cmd:
        emit({"ok": False, "error": "yt_dlp_missing", "reason": "请先安装 yt-dlp（pip install -U yt-dlp）"})
        return
    url = str(args.url or "").strip()
    vid = extract_video_id(url)
    if not vid:
        emit({"ok": False, "error": "invalid_url", "reason": f"无法识别 YouTube 视频 ID：{url}"})
        return
    out_path = Path(args.output or "").resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    work_dir = Path(tempfile.mkdtemp(prefix="cv_yt_dl_"))
    tmp_cookie = None
    cookies = load_cookies_json(args.auth_file)
    if cookies:
        tf = tempfile.NamedTemporaryFile(prefix="cv_yt_", suffix=".txt", delete=False)
        tf.close()
        write_netscape_cookies(cookies, tf.name)
        tmp_cookie = tf.name

    try:
        watch_url = f"https://www.youtube.com/watch?v={vid}"
        cmd = list(yt_cmd) + [
            "--no-warnings",
            "--no-playlist",
            "--write-info-json",
            "--write-sub",
            "--write-auto-sub",
            "--sub-langs", "zh-Hans,zh-CN,zh-Hant,zh,en.*",
            "--sub-format", "json3/vtt/best",
            "--get-comments",
            "--extractor-args", "youtube:max_comments=15,all,10,0",
            "-f", "bestvideo[vcodec^=avc1][height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
            "--merge-output-format", "mp4",
            "-o", str(work_dir / "%(id)s.%(ext)s"),
        ]
        if tmp_cookie:
            cmd += ["--cookies", tmp_cookie]
        cmd.append(watch_url)

        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
        mp4_files = list(work_dir.glob("*.mp4"))
        if not mp4_files:
            # Retry without comments (faster & avoids comment endpoint errors)
            cmd_fallback = [c for c in cmd if c != "--get-comments"]
            proc = subprocess.run(cmd_fallback, capture_output=True, text=True, timeout=200)
            mp4_files = list(work_dir.glob("*.mp4"))

        info = {}
        info_files = list(work_dir.glob("*.info.json"))
        if info_files:
            try:
                info = json.loads(info_files[0].read_text(encoding="utf-8", errors="ignore"))
            except Exception:
                info = {}

        subtitle_transcript, sub_file = extract_subtitles_from_dir(work_dir)

        chapters = []
        for ch in info.get("chapters") or []:
            if isinstance(ch, dict) and ch.get("title"):
                chapters.append(f"[{format_clock(ch.get('start_time', 0))}] {str(ch.get('title')).strip()}")

        top_comments = []
        raw_comments = info.get("comments") or []
        raw_comments.sort(key=lambda c: int(c.get("like_count") or 0), reverse=True)
        for c in raw_comments[:12]:
            txt = str(c.get("text") or "").replace("\r", " ").replace("\n", " ").strip()
            if not txt:
                continue
            top_comments.append({
                "author": str(c.get("author") or ""),
                "text": txt[:260],
                "digg_count": int(c.get("like_count") or 0),
                "is_author": bool(c.get("author_is_uploader")),
            })

        video_saved = ""
        probed_sec = None
        if mp4_files:
            shutil.copy2(mp4_files[0], out_path)
            video_saved = str(out_path)
            probed_sec = probe_mp4_duration(video_saved)

        music_meta = extract_youtube_music(info)
        if args.out_meta:
            Path(args.out_meta).parent.mkdir(parents=True, exist_ok=True)
            Path(args.out_meta).write_text(
                json.dumps(
                    {
                        "platform": "youtube",
                        "video_id": vid,
                        "title": str(info.get("title") or ""),
                        "author": str(info.get("channel") or info.get("uploader") or ""),
                        "actual_duration_sec": int(probed_sec or info.get("duration") or 0),
                        "subtitle_transcript": subtitle_transcript,
                        "chapters": chapters,
                        "top_comments": top_comments,
                        "music_meta": music_meta,
                    },
                    ensure_ascii=False,
                    indent=2,
                ),
                encoding="utf-8",
            )

        ok = bool(video_saved or subtitle_transcript)
        emit({
            "ok": ok,
            "platform": "youtube",
            "video_id": vid,
            "title": str(info.get("title") or ""),
            "author": str(info.get("channel") or info.get("uploader") or ""),
            "duration_sec": int(probed_sec or info.get("duration") or 0),
            "duration": format_clock(probed_sec or info.get("duration") or 0),
            "digg_count": int(info.get("like_count") or 0),
            "cover_url": str(info.get("thumbnail") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"),
            "output": video_saved,
            "subtitle_transcript": subtitle_transcript,
            "subtitle_source": sub_file,
            "chapters": chapters,
            "top_comments": top_comments,
            "music_meta": music_meta,
            "reason": "" if ok else (proc.stderr or proc.stdout or "YouTube 下载失败")[:300],
        })
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)
        if tmp_cookie:
            try:
                os.unlink(tmp_cookie)
            except Exception:
                pass


def action_probe_url(args):
    yt_cmd = find_yt_dlp()
    if not yt_cmd:
        emit({"ok": False, "status": "dependency_missing", "reason": "本机未安装 yt-dlp，请前往设置页「环境自检」一键安装"})
        return
    url = str(args.url or "").strip()
    vid = extract_video_id(url)
    if not vid:
        emit({"ok": False, "status": "invalid_url", "reason": f"无法识别 YouTube 视频 ID：{url}"})
        return
    tmp_cookie = None
    cookies = load_cookies_json(args.auth_file)
    if cookies:
        tf = tempfile.NamedTemporaryFile(prefix="cv_yt_probe_", suffix=".txt", delete=False)
        tf.close()
        write_netscape_cookies(cookies, tf.name)
        tmp_cookie = tf.name
    try:
        watch_url = f"https://www.youtube.com/watch?v={vid}"
        cmd = list(yt_cmd) + ["--dump-single-json", "--skip-download", "--no-playlist", "--no-warnings"]
        if tmp_cookie:
            cmd += ["--cookies", tmp_cookie]
        cmd.append(watch_url)
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        if proc.returncode != 0 or not proc.stdout.strip():
            err_txt = (proc.stderr or proc.stdout or "yt-dlp 探测失败").strip()[:260]
            status = "auth_expired" if ("sign in" in err_txt.lower() or "cookies" in err_txt.lower()) else "video_unavailable"
            emit({"ok": False, "status": status, "reason": err_txt})
            return
        info = json.loads(proc.stdout)
        subs = info.get("subtitles") or {}
        autos = info.get("automatic_captions") or {}
        has_sub = any(k.startswith(("zh", "en")) for k in list(subs.keys()) + list(autos.keys()))
        chapters = info.get("chapters") or []
        formats = info.get("formats") or []
        emit({
            "ok": True,
            "platform": "youtube",
            "status": "ok",
            "video_id": vid,
            "title": str(info.get("title") or "")[:120],
            "author": str(info.get("channel") or info.get("uploader") or ""),
            "duration_sec": int(info.get("duration") or 0),
            "cover_url": str(info.get("thumbnail") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"),
            "media_kind": "video",
            "has_stream": len(formats) > 0,
            "has_official_subtitle": has_sub,
            "chapter_count": len(chapters),
            "comments_available": True,
        })
    except subprocess.TimeoutExpired:
        emit({"ok": False, "status": "timeout", "reason": "YouTube 元数据探测超时（请确认网络连通）"})
    except Exception as e:
        emit({"ok": False, "status": "probe_error", "reason": f"YouTube 探测异常: {e}"})
    finally:
        if tmp_cookie:
            try:
                os.unlink(tmp_cookie)
            except Exception:
                pass


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--action", required=True, choices=["check-auth", "login", "catalog", "creator-catalog", "resolve-creator", "download", "probe-url"])
    parser.add_argument("--auth-file", default="")
    parser.add_argument("--scopes", default="favorite")
    parser.add_argument("--max-items", type=int, default=40)
    parser.add_argument("--creator-url", default="")
    parser.add_argument("--sec-uid", default="")
    parser.add_argument("--nickname", default="")
    parser.add_argument("--url", default="")
    parser.add_argument("--output", default="")
    parser.add_argument("--out-meta", default="")
    args, _ = parser.parse_known_args()

    if args.action == "check-auth":
        action_check_auth(args)
    elif args.action == "login":
        action_login(args)
    elif args.action == "catalog":
        action_catalog(args)
    elif args.action == "creator-catalog":
        action_creator_catalog(args)
    elif args.action == "resolve-creator":
        action_resolve_creator(args)
    elif args.action == "download":
        action_download(args)
    elif args.action == "probe-url":
        action_probe_url(args)


if __name__ == "__main__":
    main()
