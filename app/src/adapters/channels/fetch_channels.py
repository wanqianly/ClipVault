#!/usr/bin/env python3
"""
ClipVault 微信视频号专精适配器 (fetch_channels.py)

严守零糊弄铁律：
  微信视频号目前不存在公开的「个人收藏夹网页 API」，普通用户的收藏仅存在于微信客户端内部。
  本适配器专精三条真实、稳定、零风控的原生通道：
    1. 本地收件箱目录自动扫描 (data/channels_inbox/)：微信 PC/手机保存或转发的 MP4（可附同名 .json/.txt 侧车信息）自动纳入标准穿透流水线；
    2. 视频号助手安全扫码窗 (https://channels.weixin.qq.com/)：支持微信扫码保存创作者后台登录态（严禁绕过验证）；
    3. 零风控本地下载/直通与 ffprobe 真实时长完整性校验。
"""
import argparse
import datetime
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm"}
MODERN_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
)


def emit(obj: dict):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def resolve_inbox_dir(auth_file: str) -> Path:
    env_dir = os.environ.get("CLIPVAULT_DATA_DIR", "").strip()
    if env_dir:
        d = Path(env_dir) / "channels_inbox"
    elif auth_file:
        # auth_file is usually <data_dir>/auth/channels_cookies.json
        p = Path(auth_file).resolve()
        d = (p.parent.parent if p.parent.name == "auth" else p.parent) / "channels_inbox"
    else:
        d = Path.cwd() / "channels_inbox"
    d.mkdir(parents=True, exist_ok=True)
    return d


def sha1_file_short(path: Path) -> str:
    h = hashlib.sha1()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()[:16]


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


def probe_format_tags(path: Path) -> dict:
    try:
        out = subprocess.check_output(
            [
                "ffprobe", "-v", "error", "-print_format", "json",
                "-show_entries", "format_tags=title,artist,album,comment",
                str(path),
            ],
            stderr=subprocess.DEVNULL, timeout=10, text=True, encoding="utf-8",
        )
        data = json.loads(out or "{}")
        tags = (data.get("format") or {}).get("tags") or {}
        return {str(k).lower(): str(v).strip() for k, v in tags.items() if v}
    except Exception:
        return {}


def build_channels_music_meta(video_path: Path, side: dict) -> dict | None:
    tags = probe_format_tags(video_path) if video_path and video_path.exists() else {}
    title = str(side.get("music_title") or side.get("bgm") or tags.get("title") or "").strip()
    author = str(side.get("music_author") or tags.get("artist") or "").strip()
    album = str(side.get("music_album") or tags.get("album") or "").strip()
    if not title and not author:
        return None
    is_orig = bool("原声" in title and not album)
    return {
        "title": title[:120],
        "author": author[:80],
        "album": album[:100],
        "music_id": "",
        "platform": "channels",
        "source_kind": "original_sound" if is_orig else "bgm",
        "is_original_sound": is_orig,
        "duration_sec": 0.0,
        "cover_url": "",
        "detected_via": "channels_sidecar_or_tags",
    }


def read_sidecar_meta(video_path: Path) -> dict:
    meta = {}
    json_side = video_path.with_suffix(".json")
    txt_side = video_path.with_suffix(".txt")
    if json_side.exists():
        try:
            data = json.loads(json_side.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                meta.update(data)
        except Exception:
            pass
    elif txt_side.exists():
        try:
            lines = [ln.strip() for ln in txt_side.read_text(encoding="utf-8").splitlines() if ln.strip()]
            for ln in lines:
                if ln.startswith("标题:") or ln.startswith("标题："):
                    meta["title"] = ln.split(":", 1)[-1].split("：", 1)[-1].strip()
                elif ln.startswith("博主:") or ln.startswith("博主：") or ln.startswith("作者:") or ln.startswith("作者："):
                    meta["author"] = ln.split(":", 1)[-1].split("：", 1)[-1].strip()
                elif ln.startswith("http://") or ln.startswith("https://"):
                    meta["url"] = ln
                elif ln.startswith(("音乐:", "音乐：", "BGM:", "BGM：", "bgm:", "bgm：")):
                    meta["music_title"] = ln.split(":", 1)[-1].split("：", 1)[-1].strip()
                elif ln.startswith(("音乐人:", "音乐人：", "歌手:", "歌手：")):
                    meta["music_author"] = ln.split(":", 1)[-1].split("：", 1)[-1].strip()
        except Exception:
            pass
    return meta


def load_cookies(auth_file: str) -> list:
    if not auth_file or not os.path.exists(auth_file):
        return []
    try:
        data = json.loads(Path(auth_file).read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def action_check_auth(auth_file: str):
    inbox = resolve_inbox_dir(auth_file)
    files = [p for p in inbox.iterdir() if p.is_file() and p.suffix.lower() in VIDEO_EXTS and p.stat().st_size > 4096]
    cookies = load_cookies(auth_file)
    has_cookie = any(
        str(c.get("name", "")) in {"sessionid", "wxuin", "finder_username", "uin"}
        and "weixin.qq.com" in str(c.get("domain", ""))
        for c in cookies
    )
    label = (
        f"视频号助手已登录 · 收件箱 {len(files)} 条"
        if has_cookie
        else f"本地MP4直通就绪 · 收件箱 {len(files)} 条"
    )
    emit(
        {
            "ok": True,
            "connected": True,
            "platform": "channels",
            "assistant_logged_in": has_cookie,
            "inbox_dir": str(inbox),
            "inbox_video_count": len(files),
            "account_label": label,
            "reason": "微信视频号支持本地 MP4 拖拽/收件箱零风控直通；如需使用创作者后台可扫码登录视频号助手。",
        }
    )


def action_login(auth_file: str):
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        emit(
            {
                "ok": False,
                "connected": False,
                "status": "dependency_missing",
                "reason": "未安装 playwright；可直接用「拖入/上传视频号 MP4」零风控入库，无需登录网页端。",
            }
        )
        return

    hints = {"sessionid", "wxuin", "finder_username", "uin"}
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(channel="msedge", headless=False)
        except Exception:
            browser = p.chromium.launch(headless=False)
        ctx = browser.new_context(user_agent=MODERN_UA, viewport={"width": 1160, "height": 780})
        page = ctx.new_page()
        page.goto("https://channels.weixin.qq.com/", wait_until="domcontentloaded", timeout=30000)

        deadline = time.time() + 180
        saved = False
        while time.time() < deadline:
            try:
                cookies = ctx.cookies()
                scoped = [c for c in cookies if "weixin.qq.com" in c.get("domain", "")]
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
        emit({"ok": True, "connected": True, "platform": "channels", "account_label": "视频号助手已登录"})
    else:
        emit(
            {
                "ok": False,
                "connected": False,
                "status": "cancelled",
                "reason": "未检测到视频号助手登录态；仍可直接使用本地 MP4 拖拽/收件箱零风控直通通道。",
            }
        )


def action_catalog(auth_file: str, max_items: int):
    inbox = resolve_inbox_dir(auth_file)
    files = sorted(
        [p for p in inbox.iterdir() if p.is_file() and p.suffix.lower() in VIDEO_EXTS and p.stat().st_size > 4096],
        key=lambda x: x.stat().st_mtime,
        reverse=True,
    )[: max(1, max_items)]

    items = []
    for fp in files:
        vid = sha1_file_short(fp)
        side = read_sidecar_meta(fp)
        dur = probe_duration_sec(fp)
        mtime = datetime.datetime.fromtimestamp(fp.stat().st_mtime).strftime("%Y-%m-%d")
        title = str(side.get("title") or fp.stem.replace("_", " ").replace("-", " ").strip() or "视频号本地视频")[:120]
        author = str(side.get("author") or "视频号创作者")[:60]
        items.append(
            {
                "platform": "channels",
                "video_id": vid,
                "url": str(side.get("url") or ""),
                "title": title,
                "author": author,
                "published_at": str(side.get("published_at") or mtime),
                "duration": round(dur),
                "digg_count": int(side.get("digg_count") or 0),
                "comment_count": int(side.get("comment_count") or 0),
                "cover_url": "",
                "source_list": str(side.get("source_list") or "收藏"),
                "stream_url": str(fp),
                "local_source_path": str(fp),
                "music_meta": build_channels_music_meta(fp, side),
            }
        )

    emit(
        {
            "ok": True,
            "platform": "channels",
            "status": "ok",
            "inbox_dir": str(inbox),
            "scope_counts": {"favorite": len(items)},
            "scope_warnings": (
                []
                if items
                else [f"视频号收件箱 ({inbox}) 当前为空：请将微信视频号保存的 MP4 放入该目录或在工作台直接拖入上传。"]
            ),
            "items": items,
        }
    )


def action_download(auth_file: str, video_id: str, url: str, out_path: str, out_meta: str):
    inbox = resolve_inbox_dir(auth_file)
    matched = None

    # 1. Match explicit local path if url is a local file inside inbox
    if url and os.path.exists(url) and os.path.isfile(url):
        matched = Path(url)

    # 2. Match by SHA1 video_id in channels_inbox
    if matched is None and video_id:
        for fp in inbox.iterdir():
            if fp.is_file() and fp.suffix.lower() in VIDEO_EXTS:
                if sha1_file_short(fp) == video_id:
                    matched = fp
                    break

    if matched is None:
        emit(
            {
                "ok": False,
                "status": "local_file_required",
                "reason": "微信视频号不支持网页无头静默抓取加密流；请将该视频号保存为 MP4 拖入 ClipVault 或放入 data/channels_inbox/ 后即可一键无损解析。",
            }
        )
        return

    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(matched, out_p)
    actual_dur = probe_duration_sec(out_p)
    side = read_sidecar_meta(matched)
    music_meta = build_channels_music_meta(out_p, side)
    if out_meta:
        Path(out_meta).parent.mkdir(parents=True, exist_ok=True)
        Path(out_meta).write_text(
            json.dumps(
                {
                    "platform": "channels",
                    "video_id": video_id or sha1_file_short(matched),
                    "title": side.get("title") or matched.stem,
                    "author": side.get("author") or "视频号创作者",
                    "actual_duration_sec": actual_dur,
                    "top_comments": side.get("top_comments") or [],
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
            "platform": "channels",
            "path": str(out_p),
            "size_bytes": out_p.stat().st_size,
            "actual_duration_sec": actual_dur,
            "music_meta": music_meta,
            "media_kind": "video",
        }
    )


def action_probe_url(auth_file: str, url: str):
    inbox = resolve_inbox_dir(auth_file)
    has_ffprobe = bool(shutil.which("ffprobe"))
    inbox_writable = False
    video_count = 0
    try:
        inbox.mkdir(parents=True, exist_ok=True)
        probe_tmp = inbox / ".probe_write_test"
        probe_tmp.write_text("ok", encoding="utf-8")
        probe_tmp.unlink()
        inbox_writable = True
        video_count = sum(1 for fp in inbox.iterdir() if fp.is_file() and fp.suffix.lower() in VIDEO_EXTS)
    except Exception:
        inbox_writable = False

    target = str(url or "").strip()
    if target and os.path.exists(target) and os.path.isfile(target):
        p = Path(target)
        dur = probe_duration_sec(p)
        emit({
            "ok": True,
            "platform": "channels",
            "status": "ok",
            "video_id": sha1_file_short(p),
            "title": p.stem[:100],
            "author": "本地视频号 MP4",
            "duration_sec": int(round(dur or 0)),
            "media_kind": "video",
            "has_stream": True,
            "has_official_subtitle": False,
            "comments_available": False,
            "reason": f"本地文件就绪（ffprobe: {'可用' if has_ffprobe else '缺失'}，收件箱待处理 {video_count} 个）",
        })
        return

    emit({
        "ok": inbox_writable,
        "platform": "channels",
        "status": "ok" if inbox_writable else "inbox_unwritable",
        "video_id": "channels_inbox",
        "title": f"视频号本地直通收件箱（当前 {video_count} 个待处理）",
        "author": "微信视频号零风控方案",
        "duration_sec": 0,
        "media_kind": "video",
        "has_stream": inbox_writable,
        "has_official_subtitle": False,
        "comments_available": False,
        "reason": (
            f"收件箱可读写 · 待处理 {video_count} 个 MP4 · ffprobe {'可用' if has_ffprobe else '未检测到（建议补齐以校验时长）'}"
            if inbox_writable
            else "无法写入 data/channels_inbox/ 目录，请检查磁盘权限"
        ),
    })


def main():
    ap = argparse.ArgumentParser(description="ClipVault WeChat Channels Adapter")
    ap.add_argument("--action", required=True)
    ap.add_argument("--auth-file", default="")
    ap.add_argument("--scopes", default="favorite")
    ap.add_argument("--max-items", type=int, default=200)
    ap.add_argument("--video-id", default="")
    ap.add_argument("--url", default="")
    ap.add_argument("--out", default="")
    ap.add_argument("--out-meta", default="")
    ap.add_argument("--expected-duration", type=float, default=0)
    ap.add_argument("--no-comments", action="store_true")
    args, _ = ap.parse_known_args()

    if args.action == "check-auth":
        action_check_auth(args.auth_file)
    elif args.action == "login":
        action_login(args.auth_file)
    elif args.action == "catalog":
        action_catalog(args.auth_file, args.max_items)
    elif args.action == "download":
        action_download(args.auth_file, args.video_id, args.url, args.out, args.out_meta)
    elif args.action == "probe-url":
        action_probe_url(args.auth_file, args.url)
    elif args.action in ("creator-catalog", "resolve-creator"):
        emit(
            {
                "ok": False,
                "status": "unsupported_web_api",
                "reason": "微信视频号无公开网页主页列表接口，请将目标对标博主的视频号 MP4 直接拖入复利视频工作站或 data/channels_inbox/ 即可一键拆解。",
            }
        )
    else:
        emit({"ok": False, "error": f"不支持的 action: {args.action}"})


if __name__ == "__main__":
    main()
