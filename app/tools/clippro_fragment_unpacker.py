#!/usr/bin/env python3
"""
ClipPro Atomic Video Fragment Unpacker
Cuts an exact [start_sec, end_sec] clip from a local video into a self-contained
private remake asset folder:
  - <name>_片段原片.mp4 (frame-accurate H.264/AAC, zero black start frames)
  - <name>_片段原音频.m4a (clean audio track with BPM & beat energy analysis)
  - frames/frame_01_00.0s.jpg ... (dense storyboard keyframes every ~1.5-2.5s)
All output lives inside gitignored data/clippro/personal_assets/fragments/.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

# Reuse rhythm analyzer from sibling clipvault_penetrate.py
TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))
try:
    from clippro_hot_music_radar import analyze_wav_pure_python  # type: ignore
except Exception:
    analyze_wav_pure_python = None


def safe_filename(raw: str, max_len: int = 34) -> str:
    s = re.sub(r'[\\/:*?"<>|\r\n\t]+', "_", str(raw or "").strip())
    s = re.sub(r"\s+", " ", s).strip(" ._")
    return (s or "未命名片段")[:max_len]


def resolve_bins():
    ff = shutil.which("ffmpeg") or ""
    fp = shutil.which("ffprobe") or ""
    return ff, fp


def probe_media(ffprobe_bin: str, media_path: Path) -> dict:
    if not ffprobe_bin or not media_path.exists():
        return {"duration": 0.0, "width": 0, "height": 0, "fps": 30.0}
    try:
        r = subprocess.run(
            [
                ffprobe_bin,
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                str(media_path),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="ignore",
            timeout=20,
        )
        data = json.loads(r.stdout or "{}")
        dur = float((data.get("format") or {}).get("duration") or 0.0)
        w, h, fps = 0, 0, 30.0
        for st in data.get("streams") or []:
            if st.get("codec_type") == "video":
                w = int(st.get("width") or 0)
                h = int(st.get("height") or 0)
                rfr = str(st.get("avg_frame_rate") or st.get("r_frame_rate") or "30/1")
                if "/" in rfr:
                    a, b = rfr.split("/", 1)
                    if float(b or 0) > 0:
                        fps = round(float(a) / float(b), 2)
                break
        return {"duration": dur, "width": w, "height": h, "fps": fps}
    except Exception:
        return {"duration": 0.0, "width": 0, "height": 0, "fps": 30.0}


def unpack_fragment(
    video_path: Path,
    start_sec: float,
    end_sec: float,
    out_dir: Path,
    base_name: str,
) -> dict:
    t0 = time.time()
    ffmpeg_bin, ffprobe_bin = resolve_bins()
    if not ffmpeg_bin:
        return {"ok": False, "error": "本机未找到 ffmpeg，无法拆封视频片段"}
    if not video_path.exists():
        return {"ok": False, "error": f"原视频文件不存在：{video_path}"}

    src_info = probe_media(ffprobe_bin, video_path)
    src_dur = float(src_info.get("duration") or 0.0)
    s_sec = max(0.0, float(start_sec))
    e_sec = float(end_sec)
    if src_dur > 0:
        s_sec = min(s_sec, max(0.0, src_dur - 1.0))
        e_sec = min(e_sec, src_dur)
    if e_sec <= s_sec + 0.5:
        e_sec = s_sec + min(8.0, max(1.5, src_dur - s_sec if src_dur > s_sec else 8.0))
    clip_dur = round(max(0.8, e_sec - s_sec), 2)

    out_dir.mkdir(parents=True, exist_ok=True)
    frames_dir = out_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    clean = safe_filename(base_name, 34)
    clip_mp4 = out_dir / f"{clean}_片段原片.mp4"
    clip_m4a = out_dir / f"{clean}_片段原音频.m4a"

    # 1) Frame-accurate H.264/AAC cut (fastseek before input + fine trim after input avoids black start frames!)
    pre_seek = max(0.0, s_sec - 1.5)
    fine_offset = s_sec - pre_seek
    cmd_mp4 = [
        ffmpeg_bin,
        "-y",
        "-ss",
        f"{pre_seek:.3f}",
        "-i",
        str(video_path),
        "-ss",
        f"{fine_offset:.3f}",
        "-t",
        f"{clip_dur:.3f}",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "21",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        str(clip_mp4),
    ]
    res_mp4 = subprocess.run(cmd_mp4, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=120)
    if res_mp4.returncode != 0 or not clip_mp4.exists() or clip_mp4.stat().st_size < 1024:
        return {"ok": False, "error": f"ffmpeg 截取片段失败：{(res_mp4.stderr or '')[-260:]}"}

    # 2) Extract clean standalone fragment audio (.m4a) + rhythm/BPM
    rhythm = {"bpm": 0, "beat_confidence": 0.0, "energy_profile": [], "viral_start_sec": 0.0, "viral_end_sec": clip_dur}
    audio_ok = False
    cmd_aud = [
        ffmpeg_bin,
        "-y",
        "-i",
        str(clip_mp4),
        "-vn",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        str(clip_m4a),
    ]
    res_aud = subprocess.run(cmd_aud, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=60)
    if res_aud.returncode == 0 and clip_m4a.exists() and clip_m4a.stat().st_size > 512:
        audio_ok = True
        if analyze_wav_pure_python:
            try:
                with tempfile.TemporaryDirectory(prefix="clippro_frag_") as td:
                    wav_tmp = Path(td) / "frag.wav"
                    subprocess.run(
                        [ffmpeg_bin, "-y", "-i", str(clip_m4a), "-vn", "-ac", "1", "-ar", "8000", "-c:a", "pcm_s16le", str(wav_tmp)],
                        capture_output=True,
                        timeout=40,
                    )
                    if wav_tmp.exists():
                        rhythm = analyze_wav_pure_python(wav_tmp) or rhythm
            except Exception:
                pass

    # 3) Extract dense storyboard keyframes across the fragment (4 to 8 crisp frames)
    frame_count = max(4, min(8, int(round(clip_dur / 1.8)) + 1))
    keyframes = []
    for i in range(frame_count):
        ratio = i / max(1, frame_count - 1) if frame_count > 1 else 0.0
        rel_t = round(min(max(0.05, ratio * (clip_dur - 0.12)), max(0.05, clip_dur - 0.05)), 2)
        abs_t = round(s_sec + rel_t, 2)
        fname = f"frame_{i + 1:02d}_{abs_t:05.1f}s.jpg"
        fpath = frames_dir / fname
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-ss",
                f"{rel_t:.3f}",
                "-i",
                str(clip_mp4),
                "-frames:v",
                "1",
                "-vf",
                "scale='min(720,iw)':-2",
                "-q:v",
                "3",
                str(fpath),
            ],
            capture_output=True,
            timeout=25,
        )
        if fpath.exists() and fpath.stat().st_size > 512:
            m_int, s_int = divmod(int(round(abs_t)), 60)
            keyframes.append(
                {
                    "index": i + 1,
                    "rel_sec": rel_t,
                    "abs_sec": abs_t,
                    "time": f"{m_int:02d}:{s_int:02d}",
                    "abs_path": str(fpath),
                    "filename": fname,
                }
            )

    out_info = probe_media(ffprobe_bin, clip_mp4)
    return {
        "ok": True,
        "start_sec": round(s_sec, 2),
        "end_sec": round(e_sec, 2),
        "duration_sec": round(float(out_info.get("duration") or clip_dur), 2),
        "width": int(out_info.get("width") or src_info.get("width") or 0),
        "height": int(out_info.get("height") or src_info.get("height") or 0),
        "fps": float(out_info.get("fps") or src_info.get("fps") or 30.0),
        "clip_mp4_path": str(clip_mp4),
        "clip_mp4_bytes": int(clip_mp4.stat().st_size),
        "clip_audio_path": str(clip_m4a) if audio_ok else "",
        "bpm": int(round(float(rhythm.get("bpm") or 0))),
        "energy_profile": rhythm.get("energy_profile") or [],
        "keyframes": keyframes,
        "elapsed_sec": round(time.time() - t0, 2),
    }


def main():
    parser = argparse.ArgumentParser(description="ClipPro Atomic Video Fragment Unpacker")
    parser.add_argument("--video", required=True, help="Source local MP4 path")
    parser.add_argument("--start", type=float, required=True, help="Fragment start seconds")
    parser.add_argument("--end", type=float, required=True, help="Fragment end seconds")
    parser.add_argument("--out-dir", required=True, help="Private destination directory for this fragment")
    parser.add_argument("--name", default="高能片段", help="Clean display name for files")
    args = parser.parse_args()

    res = unpack_fragment(
        video_path=Path(args.video),
        start_sec=args.start,
        end_sec=args.end,
        out_dir=Path(args.out_dir),
        base_name=args.name,
    )
    print(json.dumps(res, ensure_ascii=False))
    sys.exit(0 if res.get("ok") else 1)


if __name__ == "__main__":
    main()
