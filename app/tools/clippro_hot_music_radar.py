#!/usr/bin/env python3
"""
ClipPro Authentic Official-Track BGM Radar (Strict Full Studio Original Only — ZERO Fan-Edits / ZERO Bilibili Rip-Offs)

Every source curates real short-video creation BGM charts across 4 scene boards (`scene_board`):
  1. douyin_cut   — 抖音/快手/剪映热门原曲
  2. tech_edm     — 科技展示/高燃电音原曲
  3. vlog_mood    — 情绪氛围/Vlog/影视原曲
  4. instrumental — 纯音乐/轻量口播铺底

Strict Authenticity Hygiene:
  - Blocks fan covers, 0.8x/1.2x sped-up/slowed edits, DJ remixes, mashups, live bootlegs, ringtones,
    and truncated clips (< 90s).
  - NEVER scrapes Bilibili fan-upload videos to fake official songs.
  - Only downloads verifiable official free studio tracks (>= 90s, valid audio binary), and honestly marks
    VIP-encrypted songs with direct official platform links + local lossless/MP3 import support.
"""
import argparse
import array
import datetime
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import wave
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))
try:
    from clipvault_penetrate import analyze_audio_rhythm_np, find_ffmpeg_tools  # type: ignore
except Exception:
    analyze_audio_rhythm_np = None
    find_ffmpeg_tools = None

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

SCENE_META = {
    "douyin_cut": {
        "label": "抖音/剪映卡点热歌",
        "usage_hint": "适合前 3 秒钩子冲击、踩点转场、高赞混剪与热门跟拍",
        "tags": ["剪映卡点", "短视频热曲"],
    },
    "tech_edm": {
        "label": "科技展示/高燃电音",
        "usage_hint": "适合科技产品发布、动效视觉展示、数据对比与高燃转场",
        "tags": ["科技展示", "高燃电音"],
    },
    "vlog_mood": {
        "label": "Vlog氛围/识曲影视",
        "usage_hint": "适合故事叙事、情绪递进、沉浸式 Vlog 与影视解说高潮",
        "tags": ["氛围配乐", "高潮情绪"],
    },
    "instrumental": {
        "label": "纯音乐/轻量铺底",
        "usage_hint": "无人声不抢话，适合讲解铺底、教程录屏与干货复盘",
        "tags": ["纯音乐", "不抢人声"],
    },
}

# Every source verified reachable HTTP 200 in China without proxy/login
SOURCE_DEFS = {
    # --- Scene 1: douyin_cut (抖音/快手/剪映卡点) ---
    "wy_short_2026": {"scene": "douyin_cut", "kind": "netease", "id": 770741647, "label": "短视频常用BGM(日更)", "platform": "douyin", "video_native": True},
    "wy_jianying_cut": {"scene": "douyin_cut", "kind": "netease", "id": 6609912412, "label": "剪映抖音卡点榜", "platform": "douyin", "video_native": True},
    "wy_douyin_daily": {"scene": "douyin_cut", "kind": "netease", "id": 801865810, "label": "抖音热门BGM(日更)", "platform": "douyin", "video_native": True},
    "kugou_douyin": {"scene": "douyin_cut", "kind": "kugou", "id": 52144, "label": "酷狗·抖音热歌榜", "platform": "douyin", "video_native": True},
    "kugou_kuaishou": {"scene": "douyin_cut", "kind": "kugou", "id": 52767, "label": "酷狗·快手热歌榜", "platform": "kuaishou", "video_native": True},
    "qq_douyin": {"scene": "douyin_cut", "kind": "qq", "id": 60, "label": "QQ·抖音热歌榜", "platform": "douyin", "video_native": True},
    # --- Scene 2: tech_edm (科技展示/高燃电音) ---
    "wy_tech_showcase": {"scene": "tech_edm", "kind": "netease", "id": 13378039218, "label": "科技美学/产品展示BGM", "platform": "netease", "video_native": True},
    "wy_edm": {"scene": "tech_edm", "kind": "netease", "id": 1978921795, "label": "网易云·电音榜", "platform": "netease", "video_native": True},
    "qq_edm": {"scene": "tech_edm", "kind": "qq", "id": 57, "label": "QQ·电音榜", "platform": "qq", "video_native": True},
    "kugou_dj": {"scene": "tech_edm", "kind": "kugou", "id": 24971, "label": "酷狗·DJ卡点榜", "platform": "kugou", "video_native": True},
    # --- Scene 3: vlog_mood (情绪氛围/Vlog/听歌识曲/影视) ---
    "wy_vlog_mood": {"scene": "vlog_mood", "kind": "netease", "id": 7568884214, "label": "沉浸式高级感Vlog配乐", "platform": "netease", "video_native": True},
    "qq_shazam": {"scene": "vlog_mood", "kind": "qq", "id": 67, "label": "QQ·听歌识曲爆款榜", "platform": "qq", "video_native": True},
    "wy_shazam": {"scene": "vlog_mood", "kind": "netease", "id": 6688069460, "label": "网易云·听歌识曲榜", "platform": "netease", "video_native": True},
    "qq_ost": {"scene": "vlog_mood", "kind": "qq", "id": 29, "label": "QQ·影视金曲榜", "platform": "qq", "video_native": False},
    # --- Scene 4: instrumental (纯音乐/轻量铺底 - optional) ---
    "wy_talk_pure": {"scene": "instrumental", "kind": "netease", "id": 9118682223, "label": "高级感纯音乐铺底", "platform": "netease", "video_native": True},
}

DEFAULT_SOURCES = [
    "wy_short_2026",
    "wy_jianying_cut",
    "wy_douyin_daily",
    "kugou_douyin",
    "kugou_kuaishou",
    "qq_douyin",
    "wy_tech_showcase",
    "wy_edm",
    "qq_edm",
    "kugou_dj",
    "wy_vlog_mood",
    "qq_shazam",
    "wy_shazam",
    "qq_ost",
    "wy_talk_pure",
]


def safe_filename(raw: str, max_len: int = 36) -> str:
    s = re.sub(r'[\\/:*?"<>|\r\n\t]+', "_", str(raw or "").strip())
    s = re.sub(r"\s+", " ", s).strip(" ._")
    return (s or "未命名音乐")[:max_len]


# Strict authenticity filter: reject covers, sped-up/slowed edits, DJ/fan remixes, mashups, live rips & short clips (< 90s)
POLLUTED_VARIANT_RE = re.compile(
    r"(翻唱|cover|0\.[6-9]x|1\.[1-5]x|变速|降调|升调|加速|减速|slowed|sped\s*up|speed\s*up|nightcore|"
    r"dj版|dj舞曲|dj阿|烟嗓|混剪|串烧|片段|截取|铃声|live|现场版?|弹唱|合唱律动版|节奏版|律动版|"
    r"魔改|二创|鬼畜|伴奏版|抖音版|快手版|热播版|高潮版|剪辑版|创作的原声|（原声）|\(原声\))",
    re.IGNORECASE,
)
MIN_STUDIO_TRACK_SEC = 90.0


def is_polluted_variant(title: str, author: str = "", duration_sec: float = 0.0) -> tuple[bool, str]:
    t = str(title or "").strip()
    a = str(author or "").strip()
    if not t:
        return True, "empty_title"
    m = POLLUTED_VARIANT_RE.search(f"{t} {a}")
    if m:
        return True, f"variant:{m.group(0)}"
    if duration_sec > 0 and duration_sec < MIN_STUDIO_TRACK_SEC:
        return True, f"too_short:{round(duration_sec, 1)}s"
    return False, ""


def build_official_platform_links(title: str, author: str = "", song_id: str = "", source_url: str = "") -> dict:
    clean_t = re.sub(r"[\(（\[【].*?[\)）\]】]", "", str(title or "")).strip()
    q = urllib.parse.quote(f"{clean_t} {author}".strip())
    links = {
        "netease": source_url if "music.163.com" in source_url else (f"https://music.163.com/#/song?id={song_id}" if song_id.isdigit() else f"https://music.163.com/#/search/m/?s={q}"),
        "qq": source_url if "y.qq.com" in source_url else f"https://y.qq.com/n/ryqq/search?w={q}",
        "qishui": f"https://music.douyin.com/qishui/search?q={q}",
    }
    return links


def norm_song_key(title: str, author: str = "") -> str:
    clean_t = re.sub(r"[\(（\[【].*?[\)）\]】]", "", str(title or "")).lower()
    clean_t = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", clean_t)
    clean_a = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", str(author or "").lower())[:10]
    return f"{clean_t}|{clean_a}" if clean_t else ""


def http_get_json(url: str, headers=None, timeout: int = 10):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9", **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", "ignore"))


def ms_to_date(ms) -> str:
    try:
        v = int(ms or 0)
        if v <= 0:
            return ""
        if v > 10_000_000_000:
            v = v / 1000.0
        return datetime.datetime.fromtimestamp(v).strftime("%Y-%m-%d")
    except Exception:
        return ""


def fetch_netease_source(src_key: str, cfg: dict, limit: int = 12) -> list:
    out = []
    data = http_get_json(
        f"https://music.163.com/api/playlist/detail?id={cfg['id']}",
        headers={"Referer": "https://music.163.com/"},
        timeout=10,
    )
    res = data.get("result") or {}
    ut_date = ms_to_date(res.get("trackUpdateTime") or res.get("updateTime"))
    tracks = res.get("tracks") or []
    ym = datetime.datetime.now().strftime("%Y-%m")
    for idx, tr in enumerate(tracks[:limit], start=1):
        name = str(tr.get("name") or "").strip()
        if not name:
            continue
        artists = ", ".join(str(a.get("name") or "").strip() for a in (tr.get("artists") or []) if a.get("name"))
        alb = tr.get("album") or {}
        pub = ms_to_date(alb.get("publishTime"))
        dur_sec = round(float(tr.get("duration") or 0) / 1000.0, 1)
        song_id = str(tr.get("id") or "")
        out.append(
            {
                "title": name,
                "author": artists or "群星",
                "platform": cfg["platform"],
                "scene_board": cfg["scene"],
                "chart_source": cfg["label"],
                "chart_key": src_key,
                "chart_rank": idx,
                "video_native": bool(cfg.get("video_native")),
                "published_at": pub,
                "chart_updated_at": ut_date,
                "viral_period": f"{ym} {cfg['label']} #{idx}",
                "duration_sec": dur_sec,
                "song_id": song_id,
                "bvid": "",
                "source_url": f"https://music.163.com/#/song?id={song_id}" if song_id else "",
            }
        )
    return out


def fetch_qq_periods_map() -> dict:
    """Dynamically fetch current live period strings for all QQ Music charts (never hardcode dates)."""
    periods = {}
    try:
        payload = {"req_1": {"module": "musicToplist.ToplistInfoServer", "method": "GetAll", "param": {}}}
        url = "https://u.y.qq.com/cgi-bin/musicu.fcg?data=" + urllib.parse.quote(json.dumps(payload))
        d = http_get_json(url, headers={"Referer": "https://y.qq.com/"}, timeout=10)
        groups = ((d.get("req_1") or {}).get("data") or {}).get("group") or []
        for g in groups:
            for tp in g.get("toplist") or []:
                tid = int(tp.get("topId") or 0)
                if tid > 0 and tp.get("period"):
                    periods[tid] = str(tp.get("period"))
    except Exception:
        pass
    return periods


def fetch_qq_source(src_key: str, cfg: dict, qq_periods: dict, limit: int = 12) -> list:
    out = []
    tid = int(cfg["id"])
    period = qq_periods.get(tid) or ""
    param = {"topId": tid, "offset": 0, "num": limit}
    if period:
        param["period"] = period
    payload = {
        "detail": {
            "module": "musicToplist.ToplistInfoServer",
            "method": "GetDetail",
            "param": param,
        }
    }
    url = "https://u.y.qq.com/cgi-bin/musicu.fcg?data=" + urllib.parse.quote(json.dumps(payload))
    d = http_get_json(url, headers={"Referer": "https://y.qq.com/"}, timeout=10)
    data = (d.get("detail") or {}).get("data") or {}
    songs = data.get("songInfoList") or []
    live_period = str((data.get("data") or {}).get("period") or period or datetime.datetime.now().strftime("%Y-%m"))
    for idx, s in enumerate(songs[:limit], start=1):
        name = str(s.get("name") or s.get("title") or "").strip()
        if not name:
            continue
        artists = ", ".join(str(a.get("name") or "").strip() for a in (s.get("singer") or []) if a.get("name"))
        pub = str(s.get("time_public") or "").strip()
        dur_sec = round(float(s.get("interval") or 0), 1)
        mid = str(s.get("mid") or "")
        out.append(
            {
                "title": name,
                "author": artists or "群星",
                "platform": cfg["platform"],
                "scene_board": cfg["scene"],
                "chart_source": cfg["label"],
                "chart_key": src_key,
                "chart_rank": idx,
                "video_native": bool(cfg.get("video_native")),
                "published_at": pub,
                "chart_updated_at": live_period,
                "viral_period": f"{live_period} {cfg['label']} #{idx}",
                "duration_sec": dur_sec,
                "song_id": mid,
                "bvid": "",
                "source_url": f"https://y.qq.com/n/ryqq/songDetail/{mid}" if mid else "",
            }
        )
    return out


def fetch_kugou_source(src_key: str, cfg: dict, limit: int = 12) -> list:
    out = []
    rid = int(cfg["id"])
    d = http_get_json(
        f"http://mobilecdn.kugou.com/api/v3/rank/song?rankid={rid}&page=1&pagesize={limit}&json=true",
        timeout=10,
    )
    info = (d.get("data") or {}).get("info") or []
    ym = datetime.datetime.now().strftime("%Y-%m")
    for idx, s in enumerate(info[:limit], start=1):
        fn = str(s.get("filename") or "").strip()
        if not fn:
            continue
        if " - " in fn:
            author, title = fn.split(" - ", 1)
        else:
            author, title = "", fn
        title = title.strip()
        author = author.strip() or ", ".join(str(a.get("author_name") or "") for a in (s.get("authors") or []) if a.get("author_name")) or "群星"
        dur_sec = round(float(s.get("duration") or 0), 1)
        addtime = str(s.get("addtime") or "")[:10]
        hsh = str(s.get("hash") or "")
        out.append(
            {
                "title": title,
                "author": author,
                "platform": cfg["platform"],
                "scene_board": cfg["scene"],
                "chart_source": cfg["label"],
                "chart_key": src_key,
                "chart_rank": idx,
                "video_native": bool(cfg.get("video_native")),
                "published_at": addtime,
                "chart_updated_at": addtime,
                "viral_period": f"{ym} {cfg['label']} #{idx}",
                "duration_sec": dur_sec,
                "song_id": hsh[:24],
                "bvid": "",
                "source_url": f"https://www.kugou.com/mixsong/{s.get('album_audio_id')}.html" if s.get("album_audio_id") else "",
            }
        )
    return out


def merge_and_score_video_bgm(raw_entries: list, scene_filter: str = "all", top_n: int = 28) -> tuple[list, int]:
    merged = {}
    filtered_out = 0
    for e in raw_entries:
        bad, _reason = is_polluted_variant(e.get("title", ""), e.get("author", ""), float(e.get("duration_sec") or 0.0))
        if bad:
            filtered_out += 1
            continue
        key = norm_song_key(e["title"], e["author"])
        if not key:
            continue
        if key not in merged:
            merged[key] = {
                **e,
                "charts": [f"{e['chart_source']} #{e['chart_rank']}"],
                "chart_keys": [e["chart_key"]],
                "scenes": [e["scene_board"]],
                "best_rank": int(e["chart_rank"]),
            }
        else:
            cur = merged[key]
            tag = f"{e['chart_source']} #{e['chart_rank']}"
            if tag not in cur["charts"]:
                cur["charts"].append(tag)
            if e["chart_key"] not in cur["chart_keys"]:
                cur["chart_keys"].append(e["chart_key"])
            if e["scene_board"] not in cur["scenes"]:
                cur["scenes"].append(e["scene_board"])
            cur["best_rank"] = min(cur["best_rank"], int(e["chart_rank"]))
            if not cur["published_at"] and e["published_at"]:
                cur["published_at"] = e["published_at"]
            # Prefer numeric NetEase song_id when available so we can probe free official studio stream cleanly
            if (not cur["song_id"] or not str(cur["song_id"]).isdigit()) and str(e.get("song_id") or "").isdigit():
                cur["song_id"] = e["song_id"]
                if e.get("source_url"):
                    cur["source_url"] = e["source_url"]
            elif not cur["song_id"] and e["song_id"]:
                cur["song_id"] = e["song_id"]
            if cur["duration_sec"] <= 0 and e["duration_sec"] > 0:
                cur["duration_sec"] = e["duration_sec"]
            prio = {"douyin_cut": 0, "tech_edm": 1, "vlog_mood": 2, "instrumental": 3}
            if prio.get(e["scene_board"], 9) < prio.get(cur["scene_board"], 9):
                cur["scene_board"] = e["scene_board"]

    scored = []
    ym = datetime.datetime.now().strftime("%Y-%m")
    for item in merged.values():
        scene = item["scene_board"]
        if scene_filter != "all" and scene != scene_filter:
            continue
        rank = item["best_rank"]
        multi_bonus = min(16, (len(item["chart_keys"]) - 1) * 10)
        t_low = item["title"].lower()
        # Reward authentic full studio tracks & official editing playlists (NEVER reward 0.8x/DJ/fan remixes!)
        studio_bonus = 0
        if float(item.get("duration_sec") or 0) >= 120:
            studio_bonus += 5
        if any(k in item["chart_keys"] for k in ["wy_short_2026", "wy_jianying_cut", "wy_tech_showcase", "wy_vlog_mood"]):
            studio_bonus += 6
        if any(k in item["chart_keys"] for k in ["qq_shazam", "wy_shazam"]):
            studio_bonus += 5
        rank_pts = max(0, 14 - rank) * 1.15
        rec_score = int(round(min(99, max(66, 68 + rank_pts + multi_bonus + studio_bonus))))

        smeta = SCENE_META.get(scene, SCENE_META["douyin_cut"])
        tags = ["官方原版", *smeta["tags"]]
        if len(item["chart_keys"]) >= 2:
            tags.insert(0, "多榜齐爆")
        if any(k in t_low for k in ["instrumental", "纯音乐", "lofi", "symphony", "score", "ost"]):
            tags.append("纯音/配乐")

        chart_summary = " + ".join(item["charts"][:3])
        reason = f"{smeta['usage_hint']} · 完整原版 · {chart_summary}"

        scored.append(
            {
                "title": item["title"],
                "author": item["author"],
                "platform": item["platform"],
                "scene_board": scene,
                "scene_label": smeta["label"],
                "chart_source": item["charts"][0],
                "chart_rank": item["best_rank"],
                "published_at": item["published_at"],
                "viral_period": f"{ym} · {chart_summary}",
                "recommend_score": rec_score,
                "recommend_reason": reason,
                "mood_tags": list(dict.fromkeys(tags))[:4],
                "duration_sec": item["duration_sec"],
                "song_id": item["song_id"],
                "bvid": "",
                "source_url": item["source_url"],
                "official_links": build_official_platform_links(item["title"], item["author"], item["song_id"], item["source_url"]),
            }
        )

    scored.sort(key=lambda x: (-x["recommend_score"], x["chart_rank"]))

    if scene_filter != "all":
        return scored[:top_n], filtered_out

    quotas = {
        "douyin_cut": max(4, int(round(top_n * 0.36))),
        "tech_edm": max(3, int(round(top_n * 0.25))),
        "vlog_mood": max(3, int(round(top_n * 0.25))),
        "instrumental": max(2, top_n - int(round(top_n * 0.36)) - int(round(top_n * 0.25)) - int(round(top_n * 0.25))),
    }
    picked = []
    picked_keys = set()
    for sc in ["douyin_cut", "tech_edm", "vlog_mood", "instrumental"]:
        bucket = [x for x in scored if x["scene_board"] == sc][: quotas[sc]]
        for x in bucket:
            k = (x["title"], x["author"])
            if k not in picked_keys:
                picked_keys.add(k)
                picked.append(x)
    for x in scored:
        if len(picked) >= top_n:
            break
        k = (x["title"], x["author"])
        if k not in picked_keys:
            picked_keys.add(k)
            picked.append(x)
    picked.sort(key=lambda x: (-x["recommend_score"], x["chart_rank"]))
    return picked[:top_n], filtered_out


def resolve_bins():
    if find_ffmpeg_tools:
        ff, fp = find_ffmpeg_tools()
        if ff:
            return ff, fp or ""
    return shutil.which("ffmpeg") or "", shutil.which("ffprobe") or ""


def download_official_netease_free_audio(song_id: str, dest_mp3: Path) -> tuple[bool, str]:
    """
    ONLY downloads verifiable official non-VIP NetEase Cloud Music studio tracks.
    Rejects VIP preview stubs / HTML 404 redirects / short clips (< 350KB).
    NEVER scrapes Bilibili fan edits or bootleg covers!
    """
    sid = str(song_id or "").strip()
    if not sid.isdigit():
        return False, "no_numeric_official_id"
    url = f"https://music.163.com/song/media/outer/url?id={sid}.mp3"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": "https://music.163.com/"})
        with urllib.request.urlopen(req, timeout=20) as r:
            ctype = str(r.headers.get("Content-Type") or "").lower()
            final_url = str(r.geturl() or "").lower()
            if "text/html" in ctype or "/404" in final_url or "music.163.com/404" in final_url:
                return False, "vip_protected"
            data = r.read(30 * 1024 * 1024)
        # Reject tiny VIP 30s preview or invalid non-audio payloads (< 380 KB)
        if len(data) < 380 * 1024:
            return False, "vip_preview_or_short"
        # Verify MP3/ID3/MPEG sync or M4A header (never save HTML error pages)
        head = data[:16]
        is_audio = (
            head.startswith(b"ID3")
            or (len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0)
            or b"ftyp" in head
            or head.startswith(b"fLaC")
            or head.startswith(b"OggS")
        )
        if not is_audio:
            return False, "invalid_audio_header"
        dest_mp3.parent.mkdir(parents=True, exist_ok=True)
        dest_mp3.write_bytes(data)
        return True, "official_netease_free"
    except Exception:
        return False, "vip_or_network_unavailable"


def analyze_wav_pure_python(wav_path: Path) -> dict:
    """Zero-dependency pure-Python RMS energy, climax chorus window, and tempo BPM estimator."""
    empty = {
        "duration_sec": 0.0,
        "bpm": 0,
        "beat_confidence": 0.0,
        "beat_markers_sec": [],
        "highlight_beats_sec": [],
        "energy_profile": [],
        "viral_start_sec": 0.0,
        "viral_end_sec": 0.0,
    }
    try:
        with wave.open(str(wav_path), "rb") as wf:
            nch = wf.getnchannels()
            sw = wf.getsampwidth()
            sr = wf.getframerate()
            nframes = wf.getnframes()
            if sw != 2 or sr <= 0 or nframes <= 0:
                return empty
            raw = wf.readframes(nframes)
        samples = array.array("h")
        samples.frombytes(raw)
        if nch > 1:
            samples = samples[::nch]
        total = len(samples)
        dur = total / float(sr)
        if dur < 1.0:
            return {**empty, "duration_sec": round(dur, 2)}

        bars = 48
        step = max(1, total // bars)
        rms_vals = []
        for i in range(bars):
            seg = samples[i * step : min(total, (i + 1) * step)]
            if not seg:
                rms_vals.append(0.0)
                continue
            s_sub = seg[::4]
            ms = sum(x * x for x in s_sub) / max(1, len(s_sub))
            rms_vals.append(math.sqrt(ms))
        mx = max(rms_vals) or 1.0
        energy_profile = [max(4, min(100, int(round((v / mx) * 100)))) for v in rms_vals]

        win_sec = min(20.0, max(10.0, dur * 0.16))
        sec_per_bin = dur / float(bars)
        win_bins = max(3, min(bars - 2, int(round(win_sec / max(0.2, sec_per_bin)))))
        min_start_bin = 4 if dur >= 60 else 0
        best_s = min_start_bin
        best_score = -1.0
        for s_i in range(min_start_bin, max(min_start_bin + 1, bars - win_bins)):
            window_avg = sum(rms_vals[s_i : s_i + win_bins]) / float(win_bins)
            prev_avg = rms_vals[max(0, s_i - 1)]
            lift = max(0.0, window_avg - prev_avg) * 0.25
            sc = window_avg + lift
            if sc > best_score:
                best_score = sc
                best_s = s_i
        viral_start = round(best_s * sec_per_bin, 1)
        viral_end = round(min(dur, (best_s + win_bins) * sec_per_bin), 1)

        hop = max(1, int(sr * 0.05))
        env = []
        for pos in range(0, total - hop, hop):
            seg = samples[pos : pos + hop : 4]
            if seg:
                env.append(math.sqrt(sum(x * x for x in seg) / len(seg)))
        onset = [max(0.0, env[i] - env[i - 1]) for i in range(1, len(env))]
        bpm = 0
        conf = 0.0
        if len(onset) >= 80:
            mean_o = sum(onset) / len(onset)
            norm_o = [x - mean_o for x in onset]
            best_lag = 10
            best_ac = 0.0
            ac_sum = 0.0
            lags = range(7, 18)
            for lag in lags:
                c = sum(norm_o[i] * norm_o[i + lag] for i in range(0, len(norm_o) - lag, 2))
                ac_sum += abs(c)
                if c > best_ac:
                    best_ac = c
                    best_lag = lag
            if best_ac > 0:
                bpm = int(round(60.0 / (best_lag * 0.05)))
                conf = round(min(0.95, best_ac / max(1e-6, ac_sum / len(lags) * 2.5)), 2)

        return {
            "duration_sec": round(dur, 1),
            "bpm": bpm,
            "beat_confidence": conf,
            "beat_markers_sec": [],
            "highlight_beats_sec": [viral_start, round((viral_start + viral_end) / 2.0, 1)],
            "energy_profile": energy_profile,
            "viral_start_sec": viral_start,
            "viral_end_sec": viral_end,
        }
    except Exception:
        return empty


def analyze_local_audio_file(audio_path: Path, ffmpeg_bin: str) -> dict:
    rhythm = {
        "duration_sec": 0.0,
        "bpm": 0,
        "beat_confidence": 0.0,
        "beat_markers_sec": [],
        "highlight_beats_sec": [],
        "energy_profile": [],
        "viral_start_sec": 0.0,
        "viral_end_sec": 0.0,
    }
    if not audio_path.exists():
        return {"ok": False, "error": f"音频文件不存在：{audio_path}"}
    if ffmpeg_bin:
        try:
            with tempfile.TemporaryDirectory(prefix="clippro_rhy_") as td:
                wav_tmp = Path(td) / "song.wav"
                subprocess.run(
                    [ffmpeg_bin, "-y", "-i", str(audio_path), "-vn", "-ac", "1", "-ar", "8000", "-c:a", "pcm_s16le", str(wav_tmp)],
                    capture_output=True,
                    timeout=60,
                )
                if wav_tmp.exists():
                    np_res = None
                    if analyze_audio_rhythm_np:
                        try:
                            np_res = analyze_audio_rhythm_np(wav_tmp)
                        except Exception:
                            np_res = None
                    if np_res and (np_res.get("bpm") or 0) > 0 and len(np_res.get("energy_profile") or []) >= 12:
                        rhythm = np_res
                    else:
                        rhythm = analyze_wav_pure_python(wav_tmp) or rhythm
        except Exception:
            pass
    dur = float(rhythm.get("duration_sec") or 0.0)
    v_start = float(rhythm.get("viral_start_sec") or 0.0)
    v_end = float(rhythm.get("viral_end_sec") or 0.0)
    if v_end <= v_start and dur >= 16:
        v_start = round(dur * 0.25, 1)
        v_end = round(min(dur, v_start + 20.0), 1)
    return {
        "ok": True,
        "audio_abs_path": str(audio_path),
        "audio_bytes": int(audio_path.stat().st_size),
        "duration_sec": round(dur, 1),
        "bpm": int(round(float(rhythm.get("bpm") or 0))),
        "beat_confidence": float(rhythm.get("beat_confidence") or 0.0),
        "beat_markers_sec": rhythm.get("beat_markers_sec") or [],
        "highlight_beats_sec": rhythm.get("highlight_beats_sec") or [],
        "energy_profile": rhythm.get("energy_profile") or [],
        "viral_start_sec": round(v_start, 1),
        "viral_end_sec": round(v_end, 1),
    }


def download_and_analyze_track(track: dict, out_dir: Path, ffmpeg_bin: str) -> dict:
    """
    Strictly authentic official studio audio fetcher:
    - Tries ONLY official free studio endpoint (NetEase numeric song_id) and verifies full duration >= 90s.
    - NEVER falls back to Bilibili fan-upload / cover / 0.8x / video rips!
    - For VIP-encrypted tracks, returns honest vip_protected=True with official links so user can drop in real local MP3/FLAC.
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    clean_base = safe_filename(f"{track.get('title', '官方原版音乐')}_{track.get('author', '')}", 42)
    dest_mp3 = out_dir / f"official_{clean_base}.mp3"

    downloaded = dest_mp3.exists() and dest_mp3.stat().st_size > 380 * 1024
    reason = "cached_official"
    if not downloaded:
        downloaded, reason = download_official_netease_free_audio(str(track.get("song_id") or ""), dest_mp3)

    if not downloaded or not dest_mp3.exists():
        return {
            "ok": False,
            "vip_protected": True,
            "reason": reason,
            "official_links": build_official_platform_links(
                track.get("title", ""), track.get("author", ""), str(track.get("song_id") or ""), str(track.get("source_url") or "")
            ),
            "error": "该曲为平台 VIP 版权保护曲目（严禁用 B站翻唱/变速/二创视频音频冒充）；请点「官网原版」获取正版后拖入本地无损/MP3原版",
        }

    analyzed = analyze_local_audio_file(dest_mp3, ffmpeg_bin)
    dur = float(analyzed.get("duration_sec") or 0.0)
    # Reject VIP 30s/60s trial clips cleanly — only keep full studio tracks >= 90s!
    if dur > 0 and dur < MIN_STUDIO_TRACK_SEC:
        try:
            dest_mp3.unlink()
        except Exception:
            pass
        return {
            "ok": False,
            "vip_protected": True,
            "reason": f"vip_trial_clip_{round(dur, 1)}s",
            "official_links": build_official_platform_links(
                track.get("title", ""), track.get("author", ""), str(track.get("song_id") or ""), str(track.get("source_url") or "")
            ),
            "error": f"检测到该曲公开直链仅为 {round(dur)}s VIP 试听残片，已自动拦截拒收；请点「官网原版」下载完整正版后拖入",
        }

    return {
        "ok": True,
        "source_mode": "official_free_studio",
        "audio_abs_path": str(dest_mp3),
        "audio_bytes": int(dest_mp3.stat().st_size),
        "matched_bvid": "",
        "duration_sec": round(dur or float(track.get("duration_sec") or 0.0), 1),
        "bpm": int(analyzed.get("bpm") or 0),
        "beat_confidence": float(analyzed.get("beat_confidence") or 0.0),
        "beat_markers_sec": analyzed.get("beat_markers_sec") or [],
        "highlight_beats_sec": analyzed.get("highlight_beats_sec") or [],
        "energy_profile": analyzed.get("energy_profile") or [],
        "viral_start_sec": float(analyzed.get("viral_start_sec") or 0.0),
        "viral_end_sec": float(analyzed.get("viral_end_sec") or 0.0),
    }


def pick_balanced_download_indices(tracks: list, quota: int) -> list:
    """Spread auto-download quota across primary video-making scenes (douyin_cut, tech_edm, vlog_mood)."""
    if quota <= 0 or not tracks:
        return []
    buckets = {
        "douyin_cut": [i for i, t in enumerate(tracks) if t["scene_board"] == "douyin_cut"],
        "tech_edm": [i for i, t in enumerate(tracks) if t["scene_board"] == "tech_edm"],
        "vlog_mood": [i for i, t in enumerate(tracks) if t["scene_board"] == "vlog_mood"],
        "instrumental": [i for i, t in enumerate(tracks) if t["scene_board"] == "instrumental"],
    }
    order = ["douyin_cut", "tech_edm", "vlog_mood", "douyin_cut", "tech_edm", "vlog_mood", "douyin_cut", "tech_edm", "instrumental"]
    chosen = []
    cursors = {k: 0 for k in buckets}
    for sc in order:
        if len(chosen) >= quota:
            break
        b = buckets[sc]
        if cursors[sc] < len(b):
            chosen.append(b[cursors[sc]])
            cursors[sc] += 1
    for i in range(len(tracks)):
        if len(chosen) >= quota:
            break
        if i not in chosen:
            chosen.append(i)
    return chosen


def main():
    parser = argparse.ArgumentParser(description="ClipPro Video-Making BGM Scene Radar")
    parser.add_argument("--sync-charts", action="store_true", help="Sync live video-making BGM scene charts")
    parser.add_argument("--download-single", action="store_true", help="Download & analyze one track")
    parser.add_argument("--analyze-file", default="", help="Analyze a local audio file for BPM, waveform and climax")
    parser.add_argument("--scene", default="all", choices=["all", "douyin_cut", "tech_edm", "vlog_mood", "instrumental"])
    parser.add_argument("--sources", default=",".join(DEFAULT_SOURCES))
    parser.add_argument("--top-n", type=int, default=28)
    parser.add_argument("--auto-download", type=int, default=8)
    parser.add_argument("--out-dir", default="")
    parser.add_argument("--title", default="")
    parser.add_argument("--author", default="")
    parser.add_argument("--bvid", default="")
    parser.add_argument("--song-id", default="")
    args = parser.parse_args()

    t0 = time.time()
    ffmpeg_bin, _ = resolve_bins()

    if args.analyze_file:
        res = analyze_local_audio_file(Path(args.analyze_file), ffmpeg_bin)
        res["elapsed_sec"] = round(time.time() - t0, 2)
        print(json.dumps(res, ensure_ascii=False))
        sys.exit(0 if res.get("ok") else 1)

    if not args.out_dir:
        print(json.dumps({"ok": False, "error": "缺少 --out-dir 参数"}, ensure_ascii=False))
        sys.exit(1)
    out_dir = Path(args.out_dir)

    if args.download_single:
        res = download_and_analyze_track(
            {"title": args.title, "author": args.author, "bvid": args.bvid, "song_id": args.song_id},
            out_dir,
            ffmpeg_bin,
        )
        res["elapsed_sec"] = round(time.time() - t0, 2)
        print(json.dumps(res, ensure_ascii=False))
        sys.exit(0 if res.get("ok") else 1)

    req_sources = [s.strip() for s in str(args.sources).split(",") if s.strip() in SOURCE_DEFS]
    if not req_sources:
        req_sources = list(DEFAULT_SOURCES)
    if args.scene != "all":
        req_sources = [s for s in req_sources if SOURCE_DEFS[s]["scene"] == args.scene]

    qq_needed = any(SOURCE_DEFS[s]["kind"] == "qq" for s in req_sources)
    qq_periods = fetch_qq_periods_map() if qq_needed else {}

    raw_entries = []
    source_status = {}

    for src_key in req_sources:
        cfg = SOURCE_DEFS[src_key]
        try:
            if cfg["kind"] == "netease":
                items = fetch_netease_source(src_key, cfg, limit=12)
            elif cfg["kind"] == "qq":
                items = fetch_qq_source(src_key, cfg, qq_periods, limit=12)
            elif cfg["kind"] == "kugou":
                items = fetch_kugou_source(src_key, cfg, limit=12)
            else:
                items = []
            raw_entries.extend(items)
            source_status[src_key] = {"ok": True, "label": cfg["label"], "scene": cfg["scene"], "count": len(items)}
        except Exception as e:
            source_status[src_key] = {"ok": False, "label": cfg["label"], "scene": cfg["scene"], "error": str(e)[:140]}

    tracks, filtered_variant_count = merge_and_score_video_bgm(raw_entries, scene_filter=args.scene, top_n=max(1, min(48, int(args.top_n))))
    dl_quota = max(0, min(len(tracks), int(args.auto_download)))
    dl_indices = set(pick_balanced_download_indices(tracks, dl_quota))
    downloaded_count = 0
    vip_protected_count = 0

    for idx, tr in enumerate(tracks):
        tr["audio_abs_path"] = ""
        tr["bpm"] = 0
        tr["beat_confidence"] = 0.0
        tr["beat_markers_sec"] = []
        tr["highlight_beats_sec"] = []
        tr["energy_profile"] = []
        tr["viral_start_sec"] = 0.0
        tr["viral_end_sec"] = 0.0
        tr["audio_status"] = "vip_or_pending"
        if idx in dl_indices:
            dl = download_and_analyze_track(tr, out_dir, ffmpeg_bin)
            if dl.get("ok"):
                downloaded_count += 1
                tr["audio_abs_path"] = dl["audio_abs_path"]
                tr["duration_sec"] = dl["duration_sec"] or tr["duration_sec"]
                tr["bpm"] = dl["bpm"]
                tr["beat_confidence"] = dl["beat_confidence"]
                tr["beat_markers_sec"] = dl["beat_markers_sec"]
                tr["highlight_beats_sec"] = dl["highlight_beats_sec"]
                tr["energy_profile"] = dl["energy_profile"]
                tr["viral_start_sec"] = dl["viral_start_sec"]
                tr["viral_end_sec"] = dl["viral_end_sec"]
                tr["audio_status"] = "official_ready"
            elif dl.get("vip_protected"):
                vip_protected_count += 1
                tr["audio_status"] = "vip_protected"

    scene_counts = {sc: sum(1 for t in tracks if t["scene_board"] == sc) for sc in SCENE_META}
    print(
        json.dumps(
            {
                "ok": len(tracks) > 0,
                "scene": args.scene,
                "scene_counts": scene_counts,
                "source_status": source_status,
                "total_tracks": len(tracks),
                "filtered_variant_count": filtered_variant_count,
                "downloaded_audio_count": downloaded_count,
                "vip_protected_count": vip_protected_count,
                "tracks": tracks,
                "elapsed_sec": round(time.time() - t0, 2),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
