#!/usr/bin/env python3
"""
ClipPro Studio Recipe Physical Packager
Fast ffmpeg-backed physical trimmer for AI Assembly Editing Studio:
  - cut-audio: trims exact [start_sec, end_sec] from original / instrumental / vocals audio
               with optional fade-in / fade-out into clean MP3 (192k).
  - cut-video: trims exact [start_sec, end_sec] from a video/fragment MP4 into frame-accurate MP4.
All outputs stay strictly inside gitignored app/data/clippro/personal_assets/studio_recipes/.
"""
import argparse
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path


def resolve_bins():
    return shutil.which("ffmpeg") or "", shutil.which("ffprobe") or ""


def probe_duration(ffprobe_bin: str, src: Path) -> float:
    if not ffprobe_bin or not src.exists():
        return 0.0
    try:
        r = subprocess.run(
            [
                ffprobe_bin,
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                str(src),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="ignore",
            timeout=15,
        )
        data = json.loads(r.stdout or "{}")
        return float((data.get("format") or {}).get("duration") or 0.0)
    except Exception:
        return 0.0


def run_cut_audio(args):
    t0 = time.time()
    ff, fp = resolve_bins()
    if not ff:
        return {"ok": False, "error": "本机未找到 ffmpeg，无法物理裁切音频"}
    src = Path(args.input)
    out = Path(args.output)
    if not src.exists():
        return {"ok": False, "error": f"源音频不存在：{src}"}
    out.parent.mkdir(parents=True, exist_ok=True)

    total = probe_duration(fp, src)
    start = max(0.0, float(args.start or 0.0))
    end = float(args.end or 0.0)
    if total > 0:
        if end <= 0 or end > total:
            end = total
        start = min(start, max(0.0, total - 0.5))
    dur = max(0.5, (end - start) if end > start + 0.3 else (total - start if total > start else 15.0))

    filters = []
    vol = max(0.05, min(2.0, float(args.volume or 100.0) / 100.0))
    if abs(vol - 1.0) > 0.02:
        filters.append(f"volume={vol:.3f}")
    fade_in = max(0.0, min(dur * 0.4, float(args.fade_in or 0.0)))
    fade_out = max(0.0, min(dur * 0.4, float(args.fade_out or 0.0)))
    if fade_in > 0.05:
        filters.append(f"afade=t=in:st=0:d={fade_in:.2f}")
    if fade_out > 0.05:
        out_st = max(0.0, dur - fade_out)
        filters.append(f"afade=t=out:st={out_st:.2f}:d={fade_out:.2f}")

    cmd = [
        ff,
        "-y",
        "-ss",
        f"{start:.3f}",
        "-i",
        str(src),
        "-t",
        f"{dur:.3f}",
        "-vn",
    ]
    if filters:
        cmd += ["-af", ",".join(filters)]
    cmd += [
        "-c:a",
        "libmp3lame",
        "-b:a",
        "192k",
        "-ar",
        "44100",
        str(out),
    ]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=60)
    if r.returncode != 0 or not out.exists():
        return {"ok": False, "error": f"音频裁切失败：{(r.stderr or '')[-260:]}"}
    return {
        "ok": True,
        "output": str(out),
        "start_sec": round(start, 2),
        "end_sec": round(start + dur, 2),
        "duration_sec": round(dur, 2),
        "bytes": out.stat().st_size,
        "elapsed_sec": round(time.time() - t0, 2),
    }


def run_cut_video(args):
    t0 = time.time()
    ff, fp = resolve_bins()
    if not ff:
        return {"ok": False, "error": "本机未找到 ffmpeg，无法物理裁切视频"}
    src = Path(args.input)
    out = Path(args.output)
    if not src.exists():
        return {"ok": False, "error": f"源视频不存在：{src}"}
    out.parent.mkdir(parents=True, exist_ok=True)

    total = probe_duration(fp, src)
    start = max(0.0, float(args.start or 0.0))
    end = float(args.end or 0.0)
    if total > 0:
        if end <= 0 or end > total:
            end = total
        start = min(start, max(0.0, total - 0.5))
    dur = max(0.5, (end - start) if end > start + 0.3 else (total - start if total > start else 10.0))

    pre_seek = max(0.0, start - 1.5)
    fine_offset = start - pre_seek
    cmd = [
        ff,
        "-y",
        "-ss",
        f"{pre_seek:.3f}",
        "-i",
        str(src),
        "-ss",
        f"{fine_offset:.3f}",
        "-t",
        f"{dur:.3f}",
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
        str(out),
    ]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=120)
    if r.returncode != 0 or not out.exists():
        return {"ok": False, "error": f"视频裁切失败：{(r.stderr or '')[-260:]}"}
    return {
        "ok": True,
        "output": str(out),
        "start_sec": round(start, 2),
        "end_sec": round(start + dur, 2),
        "duration_sec": round(dur, 2),
        "bytes": out.stat().st_size,
        "elapsed_sec": round(time.time() - t0, 2),
    }


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)

    pa = sub.add_parser("cut-audio")
    pa.add_argument("--input", required=True)
    pa.add_argument("--output", required=True)
    pa.add_argument("--start", type=float, default=0.0)
    pa.add_argument("--end", type=float, default=0.0)
    pa.add_argument("--volume", type=float, default=100.0)
    pa.add_argument("--fade-in", type=float, default=0.0)
    pa.add_argument("--fade-out", type=float, default=0.0)

    pv = sub.add_parser("cut-video")
    pv.add_argument("--input", required=True)
    pv.add_argument("--output", required=True)
    pv.add_argument("--start", type=float, default=0.0)
    pv.add_argument("--end", type=float, default=0.0)

    args = p.parse_args()
    res = run_cut_audio(args) if args.cmd == "cut-audio" else run_cut_video(args)
    print(json.dumps(res, ensure_ascii=False))
    sys.exit(0 if res.get("ok") else 1)


if __name__ == "__main__":
    main()
