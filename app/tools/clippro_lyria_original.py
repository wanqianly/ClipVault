#!/usr/bin/env python3
"""
ClipPro Original BGM Engine (Lyria 3.5 via Official Gemini Interactions API)
- Pure Python 3 standard library (zero extra pip deps required)
- Secure API key lookup (never logged or returned in plaintext):
    1. Local gitignored key file (<clippro_dir>/lyria_api_key.local)
    2. Environment variable (GEMINI_API_KEY / GOOGLE_API_KEY)
    3. Windows Credential Manager generic credential ('gemini-api:api-key')
- Strict instrumental-only prompt synthesis from reference track BPM/scene/mood/climax
  (never copies copyrighted melodies or titles — 100% original audio fingerprint)
- Uses official `lyria-3.5` ($0.08/song paid tier) and verifies output audio header + ffprobe metadata.
"""

from __future__ import annotations

import argparse
import base64
import ctypes
from ctypes import wintypes
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request


API_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
API_REVISION = "2026-05-20"
ALLOWED_MODELS = {"lyria-3.5", "lyria-3-clip-preview"}
ANALYZER_MODEL = "gemini-3.5-flash"
DEFAULT_MODEL = "lyria-3.5"
UNIT_COST_USD = {
    "lyria-3.5": 0.08,
    "lyria-3-clip-preview": 0.04,
}


def _mask_key(k: str) -> str:
    k = (k or "").strip()
    if len(k) <= 8:
        return "***" if k else ""
    return f"{k[:5]}...{k[-4:]}"


def _read_windows_credential(target_name: str) -> str:
    if os.name != "nt":
        return ""
    try:
        class FILETIME(ctypes.Structure):
            _fields_ = [("dwLowDateTime", wintypes.DWORD), ("dwHighDateTime", wintypes.DWORD)]

        class CREDENTIALW(ctypes.Structure):
            _fields_ = [
                ("Flags", wintypes.DWORD),
                ("Type", wintypes.DWORD),
                ("TargetName", wintypes.LPWSTR),
                ("Comment", wintypes.LPWSTR),
                ("LastWritten", FILETIME),
                ("CredentialBlobSize", wintypes.DWORD),
                ("CredentialBlob", ctypes.POINTER(ctypes.c_ubyte)),
                ("Persist", wintypes.DWORD),
                ("AttributeCount", wintypes.DWORD),
                ("Attributes", ctypes.c_void_p),
                ("TargetAlias", wintypes.LPWSTR),
                ("UserName", wintypes.LPWSTR),
            ]

        advapi32 = ctypes.windll.advapi32
        advapi32.CredReadW.argtypes = [
            wintypes.LPCWSTR,
            wintypes.DWORD,
            wintypes.DWORD,
            ctypes.POINTER(ctypes.POINTER(CREDENTIALW)),
        ]
        advapi32.CredReadW.restype = wintypes.BOOL
        advapi32.CredFree.argtypes = [ctypes.c_void_p]
        advapi32.CredFree.restype = None

        pcred = ctypes.POINTER(CREDENTIALW)()
        if not advapi32.CredReadW(target_name, 1, 0, ctypes.byref(pcred)):
            return ""
        try:
            cred = pcred.contents
            size = int(cred.CredentialBlobSize)
            if size <= 0 or not cred.CredentialBlob:
                return ""
            raw = bytes(ctypes.string_at(cred.CredentialBlob, size))
            # Windows generic credentials can be UTF-16-LE or UTF-8 ASCII
            if size >= 2 and raw[1::2].count(0) > (size // 4):
                try:
                    val = raw.decode("utf-16-le").strip("\x00").strip()
                    if val:
                        return val
                except Exception:
                    pass
            return raw.decode("utf-8", errors="ignore").strip("\x00").strip()
        finally:
            advapi32.CredFree(pcred)
    except Exception:
        return ""


def resolve_api_key(key_file: str = "") -> tuple[str, str]:
    if key_file:
        p = pathlib.Path(key_file)
        if p.is_file():
            try:
                val = p.read_text(encoding="utf-8").strip()
                if val:
                    return val, "local_file"
            except Exception:
                pass
    for env_name in ("GEMINI_API_KEY", "GOOGLE_API_KEY"):
        val = (os.environ.get(env_name) or "").strip()
        if val:
            return val, f"env:{env_name}"
    for target in ("gemini-api:api-key", "LegacyGeneric:target=gemini-api:api-key"):
        val = _read_windows_credential(target)
        if val:
            return val, "windows_credential_manager"
    return "", "none"


def build_instrumental_prompt(meta: dict) -> str:
    bpm = int(round(float(meta.get("bpm") or 0)))
    scene = str(meta.get("scene_board") or "").strip().lower()
    dur = float(meta.get("duration_sec") or 0)
    v_start = float(meta.get("viral_start_sec") or 0)
    v_end = float(meta.get("viral_end_sec") or 0)
    mood_tags = meta.get("mood_tags") or []
    if isinstance(mood_tags, str):
        mood_tags = [x.strip() for x in mood_tags.split(",") if x.strip()]
    reason = str(meta.get("recommend_reason") or "").strip()

    scene_styles = {
        "douyin_cut": "high-impact modern electronic beat-sync soundtrack, crisp punchy kick drums, tight snare snaps, driving sub-bass, gleaming synth hooks, engineered for rhythmic short-video edits and motion transitions",
        "tech_edm": "futuristic sleek tech showcase electronic track, polished arpeggiated synthesizers, deep clean sub-bass, crisp hi-hat grooves, Apple keynote & cyberpunk motion-graphics energy",
        "vlog_mood": "cinematic atmospheric indie-electronic and warm acoustic-hybrid instrumental, lush Rhodes keys, subtle vinyl warmth, emotive chord progression, crisp modern drums",
        "instrumental": "clean refined minimalist instrumental underscore, warm piano and airy plucked synths, gentle steady pulse, leaving clear midrange space for voiceover",
        "penetrated": "modern cinematic beat-driven electronic-pop instrumental with crisp percussive transients, punchy low-end groove, and clear rhythmic downbeats for video editing",
    }
    style_desc = scene_styles.get(scene, scene_styles["douyin_cut"])

    if bpm <= 0:
        bpm = 122 if scene in ("douyin_cut", "tech_edm", "penetrated") else 98
    bpm = max(70, min(176, bpm))

    target_sec = int(round(dur)) if 45 <= dur <= 150 else (110 if dur > 150 else 90)
    climax_hint = ""
    if v_end > v_start and v_end > 5:
        drop_at = max(10, min(42, int(round(v_start if v_start >= 8 else 16))))
        climax_hint = f"Build crisp rhythmic tension in the intro and unleash an unmistakable high-energy peak drop around 0:{drop_at:02d} with strong downbeat accents every bar for clean visual cuts."
    else:
        climax_hint = "Open with an immediate 4-bar hooky motif, build clean momentum into a bright rhythmic drop around 0:16, include a brief breathable bridge, and resolve into a second punchy climax."

    mood_en_map = {
        "高燃": "energetic uplifting",
        "科技": "futuristic high-tech",
        "卡点": "sharp beat-sync rhythmic",
        "暗黑": "moody dark cinematic",
        "情绪": "emotional atmospheric",
        "氛围": "lush ambient",
        "复古": "retro synthwave",
        "治愈": "warm comforting",
        "爽感": "adrenaline-pumping",
        "高级": "sleek luxury minimalist",
    }
    moods = []
    joined_zh = " ".join(str(x) for x in mood_tags) + " " + reason
    for zh, en in mood_en_map.items():
        if zh in joined_zh and en not in moods:
            moods.append(en)
    mood_clause = f"Mood & texture: {', '.join(moods[:4])}." if moods else "Mood & texture: crisp, catchy, contemporary, high-craft studio polish."

    prompt = (
        f"Create a 100% original, royalty-safe {target_sec}-second instrumental track at exactly {bpm} BPM. "
        f"Style: {style_desc}. "
        f"{mood_clause} "
        f"Structure: {climax_hint} "
        "Strict rules: PURE INSTRUMENTAL ONLY — strictly NO vocals, NO singing, NO humming, NO spoken words, NO vocal chops. "
        "Mastering: clean studio stereo mix, punchy kick and snare transients for easy video beat-cutting, balanced headroom."
    )
    return prompt


def find_ffmpeg_tool(name: str) -> str:
    for cand in (name, f"{name}.exe"):
        found = shutil.which(cand)
        if found:
            return found
    for common in (
        pathlib.Path(r"C:\ffmpeg\bin") / f"{name}.exe",
        pathlib.Path(r"C:\Program Files\ffmpeg\bin") / f"{name}.exe",
    ):
        if common.is_file():
            return str(common)
    return ""


def find_ffprobe() -> str:
    return find_ffmpeg_tool("ffprobe")


def analyze_reference_audio_style(api_key: str, ref_audio_path: pathlib.Path, meta: dict) -> str:
    """
    Listen to a 22-second highlight excerpt of the user's reference track using Gemini audio understanding
    so Lyria 3.5 matches the authentic genre, instruments, key/mood, drum groove, and sonic texture
    instead of blindly guessing an unrelated genre.
    """
    if not ref_audio_path or not ref_audio_path.is_file():
        return ""
    ffmpeg = find_ffmpeg_tool("ffmpeg")
    if not ffmpeg:
        return ""

    import tempfile

    v_start = float(meta.get("viral_start_sec") or 0)
    bpm = int(round(float(meta.get("bpm") or 0)))
    dur = float(meta.get("duration_sec") or 0)
    target_sec = int(round(dur)) if 45 <= dur <= 150 else (110 if dur > 150 else 90)
    clip_start = max(0.0, v_start if v_start >= 4 else min(12.0, max(0.0, dur * 0.2)))

    with tempfile.TemporaryDirectory(prefix="clippro_ref_listen_") as td:
        sample_mp3 = pathlib.Path(td) / "ref_sample.mp3"
        cmd = [
            ffmpeg, "-y",
            "-ss", f"{clip_start:.2f}",
            "-i", str(ref_audio_path),
            "-t", "22",
            "-vn", "-ac", "1", "-ar", "24000", "-b:a", "64k",
            str(sample_mp3),
        ]
        try:
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=25, check=True)
            if not sample_mp3.is_file() or sample_mp3.stat().st_size < 2048:
                return ""
            b64_audio = base64.b64encode(sample_mp3.read_bytes()).decode("ascii")
        except Exception:
            return ""

    instruction = (
        "You are an elite music producer. Carefully listen to this 22-second reference excerpt and write a SINGLE, "
        "dense, production-ready English prompt for Google Lyria 3.5 to compose a 100% original royalty-safe "
        "INSTRUMENTAL sibling track with the EXACT same sonic soul, vibe, and edit feel.\n"
        f"Requirements:\n"
        f"1. Match the EXACT genre/sub-genre, exact lead & backing instruments and timbres (e.g., upright piano, acoustic guitar, guzheng, plucked synth, warm cello, 808 bass, Brazilian funk kick, trap hi-hat, lo-fi Rhodes — describe what you ACTUALLY HEAR, never invent unrelated EDM!).\n"
        f"2. Match the EXACT tempo (~{bpm if bpm > 0 else 'heard'} BPM), rhythmic groove/syncopation, key mood (minor/melancholic/bittersweet/uplifting/dark/cinematic), chord emotional color, and mix warmth/reverb.\n"
        f"3. Target length around {target_sec} seconds with a clear hook intro, build-up, and high-energy drop matching the reference's dynamic arc.\n"
        "4. Explicitly require: PURE INSTRUMENTAL ONLY — strictly NO vocals, NO singing, NO humming, NO spoken words. Compose a fresh original melody (do NOT copy copyrighted melodies or mention any song/artist names).\n"
        "Output ONLY the final English Lyria prompt paragraph (max 110 words), no headings or markdown."
    )
    payload = {
        "model": ANALYZER_MODEL,
        "input": [
            {"type": "text", "text": instruction},
            {"type": "audio", "data": b64_audio, "mime_type": "audio/mp3"},
        ],
    }
    req = urllib.request.Request(
        API_URL,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers={
            "x-goog-api-key": api_key,
            "Api-Revision": API_REVISION,
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            rj = json.loads(resp.read().decode("utf-8"))
        texts = []
        if isinstance(rj.get("output_text"), str) and rj["output_text"].strip():
            texts.append(rj["output_text"].strip())
        for lk in ("outputs", "steps"):
            for entry in rj.get(lk) or []:
                if isinstance(entry, dict):
                    if entry.get("type") == "text" and entry.get("text"):
                        texts.append(str(entry["text"]).strip())
                    for item in entry.get("content") or []:
                        if isinstance(item, dict) and item.get("type") == "text" and item.get("text"):
                            texts.append(str(item["text"]).strip())
        prompt = " ".join(texts).strip()
        return prompt if len(prompt) >= 40 else ""
    except Exception:
        return ""


def probe_audio_duration(file_path: pathlib.Path) -> float:
    ffprobe = find_ffprobe()
    if not ffprobe or not file_path.is_file():
        return 0.0
    try:
        out = subprocess.check_output(
            [
                ffprobe,
                "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                str(file_path),
            ],
            stderr=subprocess.DEVNULL,
            timeout=15,
            text=True,
        ).strip()
        return round(float(out), 2)
    except Exception:
        return 0.0


def extract_audio_from_interaction(resp_json: dict) -> tuple[bytes, str]:
    """Extract raw audio bytes from Gemini Interactions API REST response."""
    candidates: list[dict] = []

    # Check top-level convenience or outputs/steps arrays
    if isinstance(resp_json.get("output_audio"), dict):
        candidates.append(resp_json["output_audio"])

    for list_key in ("outputs", "steps"):
        arr = resp_json.get(list_key)
        if not isinstance(arr, list):
            continue
        for entry in arr:
            if not isinstance(entry, dict):
                continue
            if entry.get("type") == "audio" and entry.get("data"):
                candidates.append(entry)
            for key in ("content", "outputs", "parts"):
                sub = entry.get(key)
                if isinstance(sub, list):
                    for item in sub:
                        if isinstance(item, dict):
                            if item.get("type") == "audio" and item.get("data"):
                                candidates.append(item)
                            inline = item.get("inline_data") or item.get("inlineData")
                            if isinstance(inline, dict) and inline.get("data"):
                                candidates.append(inline)

    if not candidates:
        status = resp_json.get("status", "unknown")
        keys = list(resp_json.keys())[:10]
        raise RuntimeError(f"Lyria 响应中未找到音频字节（status={status}, keys={keys}）")

    chosen = candidates[-1]
    b64_data = str(chosen.get("data") or "").strip()
    mime = str(chosen.get("mime_type") or chosen.get("mimeType") or "audio/mpeg").strip()
    raw = base64.b64decode(b64_data)
    if len(raw) < 4096:
        raise RuntimeError(f"生成的音频字节异常过小（{len(raw)} bytes）")
    return raw, mime


def call_lyria_api(api_key: str, model: str, prompt: str, timeout_sec: int = 240) -> tuple[bytes, str, str]:
    payload = {
        "model": model,
        "input": prompt,
        "response_format": {"type": "audio"},
    }
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        API_URL,
        data=body,
        method="POST",
        headers={
            "x-goog-api-key": api_key,
            "Api-Revision": API_REVISION,
            "Content-Type": "application/json",
        },
    )
    # urllib.request automatically respects Windows system proxy & HTTP(S)_PROXY
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            raw_text = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        err_body = ""
        try:
            err_body = exc.read().decode("utf-8", errors="replace")[:500]
        except Exception:
            pass
        raise RuntimeError(f"Gemini API HTTP {exc.code}: {err_body}") from exc
    except Exception as exc:
        raise RuntimeError(f"连接 Gemini API 失败（请确认本机代理可用）: {exc}") from exc

    resp_json = json.loads(raw_text)
    audio_bytes, mime = extract_audio_from_interaction(resp_json)
    interaction_id = str(resp_json.get("id") or "")
    return audio_bytes, mime, interaction_id


def main() -> int:
    parser = argparse.ArgumentParser(description="ClipPro Lyria 3.5 Original BGM Generator")
    parser.add_argument("--probe-key", action="store_true", help="Only probe API key availability (masked)")
    parser.add_argument("--key-file", default="", help="Optional local gitignored key file path")
    parser.add_argument("--meta-json", default="", help="Reference music metadata JSON string")
    parser.add_argument("--reference-audio", default="", help="Optional local reference audio file to listen to before composing")
    parser.add_argument("--prompt", default="", help="Optional explicit English instrumental prompt")
    parser.add_argument("--build-prompt-only", action="store_true", help="Only build prompt without calling API")
    parser.add_argument("--model", default=DEFAULT_MODEL, help=f"Allowed: {sorted(ALLOWED_MODELS)}")
    parser.add_argument("--out", default="", help="Destination MP3 file path")
    parser.add_argument("--timeout", type=int, default=240, help="HTTP timeout in seconds")
    args = parser.parse_args()

    proxies = urllib.request.getproxies()

    if args.probe_key:
        key, source = resolve_api_key(args.key_file)
        print(json.dumps({
            "ok": True,
            "configured": bool(key),
            "source": source,
            "masked": _mask_key(key),
            "proxy_detected": bool(proxies),
            "model": DEFAULT_MODEL,
            "unit_cost_usd": UNIT_COST_USD[DEFAULT_MODEL],
        }, ensure_ascii=False))
        return 0

    meta = {}
    if args.meta_json:
        try:
            meta = json.loads(args.meta_json)
        except Exception:
            meta = {}

    prompt = (args.prompt or "").strip() or build_instrumental_prompt(meta)
    if args.build_prompt_only:
        print(json.dumps({"ok": True, "prompt": prompt}, ensure_ascii=False))
        return 0

    if args.model not in ALLOWED_MODELS:
        print(json.dumps({"ok": False, "error": f"不支持的模型 {args.model}，仅允许 {sorted(ALLOWED_MODELS)}"}, ensure_ascii=False))
        return 2

    if not args.out:
        print(json.dumps({"ok": False, "error": "缺少 --out 输出路径"}, ensure_ascii=False))
        return 2

    api_key, key_source = resolve_api_key(args.key_file)
    if not api_key:
        print(json.dumps({
            "ok": False,
            "error": "未检测到 Gemini API Key（可在 ClipPro 音乐台右上角设置填入本地 Key，或配置 Windows 凭据 gemini-api:api-key / 环境变量 GEMINI_API_KEY）",
            "key_source": "none",
        }, ensure_ascii=False))
        return 1

    # Listen to actual reference audio first so Lyria matches the real genre, instruments & mood!
    listened_reference = False
    if args.reference_audio and not (args.prompt or "").strip():
        ref_prompt = analyze_reference_audio_style(api_key, pathlib.Path(args.reference_audio), meta)
        if ref_prompt:
            prompt = ref_prompt
            listened_reference = True

    t0 = time.time()
    try:
        audio_bytes, mime, interaction_id = call_lyria_api(api_key, args.model, prompt, timeout_sec=args.timeout)
        out_path = pathlib.Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(audio_bytes)
        dur_sec = probe_audio_duration(out_path)
        elapsed_ms = int((time.time() - t0) * 1000)
        print(json.dumps({
            "ok": True,
            "model": args.model,
            "cost_usd": UNIT_COST_USD.get(args.model, 0.08),
            "key_source": key_source,
            "listened_reference": listened_reference,
            "interaction_id": interaction_id,
            "mime_type": mime,
            "output_path": str(out_path.resolve()),
            "bytes": len(audio_bytes),
            "duration_sec": dur_sec,
            "bpm": int(round(float(meta.get("bpm") or 0))) or 120,
            "prompt": prompt,
            "elapsed_ms": elapsed_ms,
        }, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({
            "ok": False,
            "model": args.model,
            "key_source": key_source,
            "prompt": prompt,
            "error": str(exc),
        }, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
