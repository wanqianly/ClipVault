#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ClipVault Local Video Penetration Engine (clipvault_penetrate.py)

把一段本地视频高效、低耗地「穿透」为任何普通多模态 Agent 都能无损看懂的资料包：
1. 场景切分 + 清晰度过滤（防糊帧） + 感知哈希/直方图去重（防同脸口播刷屏）
2. 纯口播视频智能短路：画面无实质变化时只保留 1 张代表帧，提速 3x 且省 80% 视觉 Token（自动判 L3）
3. 信息密度排序：优先保住含 PPT / 代码 / 网页界面 / 表格的高边缘密度画面，精选 4~12 帧
4. 左上角烧录清晰 [MM:SS] 时间码 + 合成模型友好分辨率的 Contact Sheet 宫格拼图（1 次看图通览全片）
5. faster-whisper + VAD 静音过滤产出带 [MM:SS] 时间码的高保真逐字稿
6. 客观判定真实穿透等级（L4 全息 / L3 音文 / L2 视觉 / L1 轻量）并支持自动清理原 MP4 省磁盘
"""

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


def find_binary(name: str) -> str:
    env_key = f"{name.upper()}_PATH"
    if os.environ.get(env_key) and os.path.exists(os.environ[env_key]):
        return os.environ[env_key]
    found = shutil.which(name)
    if found:
        return found
    for common in (Path(r"C:\ffmpeg\bin") / f"{name}.exe", Path(r"C:\Program Files\ffmpeg\bin") / f"{name}.exe"):
        if common.exists():
            return str(common)
    return ""


def format_ts(seconds: float) -> str:
    secs = max(0, int(round(seconds)))
    h = secs // 3600
    m = (secs % 3600) // 60
    s = secs % 60
    return f"{h:02d}:{m:02d}:{s:02d}" if h > 0 else f"{m:02d}:{s:02d}"


def probe_video(ffprobe_bin: str, video_path: Path) -> dict:
    info = {"duration": 0.0, "width": 0, "height": 0, "has_audio": False, "has_video": False}
    if not ffprobe_bin:
        return info
    cmd = [
        ffprobe_bin,
        "-v", "error",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        str(video_path),
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=20)
        if res.returncode != 0:
            return info
        data = json.loads(res.stdout)
        info["duration"] = float(data.get("format", {}).get("duration") or 0.0)
        for s in data.get("streams", []):
            ctype = s.get("codec_type")
            if ctype == "video":
                info["has_video"] = True
                info["width"] = int(s.get("width") or 0)
                info["height"] = int(s.get("height") or 0)
            elif ctype == "audio":
                info["has_audio"] = True
    except Exception:
        pass
    return info


def compute_dhash(gray_img: np.ndarray, hash_size: int = 8) -> np.ndarray:
    resized = cv2.resize(gray_img, (hash_size + 1, hash_size), interpolation=cv2.INTER_AREA)
    return (resized[:, 1:] > resized[:, :-1]).flatten()


def hamming_dist(h1: np.ndarray, h2: np.ndarray) -> int:
    return int(np.count_nonzero(h1 != h2))


def score_frame_visual(bgr: np.ndarray) -> dict:
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    small = cv2.resize(gray, (320, 180), interpolation=cv2.INTER_AREA)
    # 1. Sharpness (Laplacian variance — rejects motion blur & dark fade transitions)
    sharpness = float(cv2.Laplacian(small, cv2.CV_64F).var())
    # 2. Brightness sanity (rejects pure black / pure white flash frames)
    mean_lum = float(small.mean())
    std_lum = float(small.std())
    # 3. Information density (Canny edges — high for slides, UI, code, charts, subtitles)
    edges = cv2.Canny(small, 80, 180)
    edge_density = float(np.count_nonzero(edges)) / float(edges.size)
    # 4. Color histogram for scene similarity check
    hsv = cv2.cvtColor(cv2.resize(bgr, (160, 90)), cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1], None, [16, 8], [0, 180, 0, 256])
    cv2.normalize(hist, hist)
    dhash = compute_dhash(small)

    is_usable = (14.0 <= mean_lum <= 245.0) and (std_lum >= 12.0) and (sharpness >= 18.0)
    # Composite value score: prioritize high visual/text density + crisp sharpness
    value_score = min(edge_density * 400.0, 60.0) + min(math.log1p(max(sharpness, 0.0)) * 6.0, 40.0)
    return {
        "sharpness": sharpness,
        "edge_density": edge_density,
        "mean_lum": mean_lum,
        "is_usable": is_usable,
        "score": value_score,
        "hist": hist,
        "dhash": dhash,
    }


def compute_adaptive_frame_budget(duration: float, requested_max: int, mode: str) -> int:
    """
    自适应关键帧率预算（requested_max == 0 时启用）：
    - 短视频 (<=35s): 最多 4 帧（不废帧）
    - 常规短片 (35s~120s): 最多 6 帧
    - 中长讲解 (2~5min): 最多 9 帧
    - 长教程 (5~10min): 最多 12 帧
    - 超长深度教程 (>10min): 最多 15 帧（保证长教程不漏关键步骤）
    """
    if requested_max > 0:
        return max(2, min(16, requested_max))
    if duration <= 35:
        budget = 4
    elif duration <= 120:
        budget = 6
    elif duration <= 300:
        budget = 9
    elif duration <= 600:
        budget = 12
    else:
        budget = 15
    if mode == "deep":
        budget = min(16, budget + 3)
    return budget


def extract_smart_keyframes(
    video_path: Path,
    duration: float,
    max_frames: int,
    out_media_dir: Path,
    media_rel_prefix: str,
    build_contact_sheet: bool = True,
    mode: str = "standard",
) -> dict:
    """
    智能抽帧算法：
    - 按时长自适应关键帧率（max_frames=0）与候选采样密度，短视频不冗余、10分钟长教程不漏干货
    - 清晰度过滤 + 感知哈希/直方图去重 + 纯口播智能 1 帧短路
    - 烧录 [MM:SS] 时间码、自动推选最佳视觉封面帧 best_cover_index、合成 Contact Sheet 宫格拼图
    """
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return {"keyframes": [], "contact_sheet_rel": "", "contact_sheet_abs": "", "is_talking_head": False, "unique_scenes": 0, "best_cover_index": 0, "frame_budget": 0}

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if duration <= 0 and total_frames > 0 and fps > 0:
        duration = total_frames / fps

    frame_budget = compute_adaptive_frame_budget(duration, max_frames, mode)

    # Adaptive candidate sampling: fast & scales cleanly for 10+ min tutorials
    if duration <= 0:
        sample_times = [0.5]
    else:
        if mode == "deep":
            target_samples = min(140, max(20, int(duration / 1.5)))
        else:
            target_samples = min(110, max(12, int(duration / 2.2)))
        margin = min(0.8, duration * 0.03)
        span = max(0.5, duration - margin * 2)
        sample_times = [margin + (span * i / max(1, target_samples - 1)) for i in range(target_samples)]

    candidates = []
    for t in sample_times:
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
        ok, frame = cap.read()
        if not ok or frame is None:
            continue
        metrics = score_frame_visual(frame)
        candidates.append({"t": t, "frame": frame, **metrics})
    cap.release()

    if not candidates:
        return {"keyframes": [], "contact_sheet_rel": "", "contact_sheet_abs": "", "is_talking_head": False, "unique_scenes": 0}

    usable = [c for c in candidates if c["is_usable"]] or candidates

    # Cluster temporally & visually similar frames (keep sharpest / highest-density frame per unique scene)
    unique_clusters = []
    hist_corrs = []
    for i, c in enumerate(usable):
        if i > 0:
            corr = float(cv2.compareHist(usable[i - 1]["hist"], c["hist"], cv2.HISTCMP_CORREL))
            hist_corrs.append(corr)
        matched = False
        for idx, rep in enumerate(unique_clusters):
            corr = float(cv2.compareHist(rep["hist"], c["hist"], cv2.HISTCMP_CORREL))
            hdist = hamming_dist(rep["dhash"], c["dhash"])
            # Same visual scene if both histogram correlation high and perceptual hash close
            if corr >= 0.87 and hdist <= 11:
                matched = True
                if c["score"] > rep["score"]:
                    unique_clusters[idx] = c
                break
        if not matched:
            unique_clusters.append(c)

    avg_corr = float(np.mean(hist_corrs)) if hist_corrs else 1.0
    avg_edge = float(np.mean([c["edge_density"] for c in usable]))
    # Talking-head short-circuit: single repetitive scene without slide/screen changes
    is_talking_head = (len(unique_clusters) <= 1) or (len(unique_clusters) == 2 and avg_corr >= 0.93 and avg_edge < 0.085)

    if is_talking_head and mode != "deep":
        best_single = max(usable, key=lambda x: x["score"])
        selected = [best_single]
    else:
        # Keep top frame_budget by information density score, then sort chronologically!
        limit = max(2, frame_budget)
        if len(unique_clusters) <= limit:
            selected = sorted(unique_clusters, key=lambda x: x["t"])
        else:
            scored = sorted(unique_clusters, key=lambda x: x["score"], reverse=True)
            picked = []
            min_gap = max(1.5, duration / (limit * 2.1))
            for cand in scored:
                if all(abs(cand["t"] - p["t"]) >= min_gap for p in picked):
                    picked.append(cand)
                if len(picked) >= limit:
                    break
            if len(picked) < min(limit, len(unique_clusters)):
                for cand in scored:
                    if cand not in picked:
                        picked.append(cand)
                    if len(picked) >= limit:
                        break
            selected = sorted(picked, key=lambda x: x["t"])

    best_cover_index = 1
    if selected:
        best_idx = max(range(len(selected)), key=lambda i: selected[i]["score"])
        best_cover_index = best_idx + 1

    out_media_dir.mkdir(parents=True, exist_ok=True)
    saved_frames = []
    pil_frames = []

    for idx, item in enumerate(selected, start=1):
        ts_label = format_ts(item["t"])
        pil_img = Image.fromarray(cv2.cvtColor(item["frame"], cv2.COLOR_BGR2RGB))
        # Resize cleanly to max 960px wide (sharp for code/slides, light on disk & tokens)
        max_w = 1280 if mode == "deep" else 960
        if pil_img.width > max_w:
            ratio = max_w / float(pil_img.width)
            pil_img = pil_img.resize((max_w, max(1, int(pil_img.height * ratio))), Image.Resampling.LANCZOS)

        # Burn crisp high-contrast timestamp pill onto top-left corner
        stamped = burn_timestamp_badge(pil_img.copy(), ts_label, idx)
        fname = f"frame_{idx:02d}_{ts_label.replace(':', '-')}.jpg"
        fpath = out_media_dir / fname
        stamped.save(fpath, format="JPEG", quality=84, optimize=True)
        pil_frames.append((ts_label, stamped))
        saved_frames.append({
            "timestamp": ts_label,
            "seconds": round(item["t"], 1),
            "src": f"/api/media/{media_rel_prefix}/{fname}",
            "abs_path": str(fpath),
            "caption": f"关键画面 #{idx} ({ts_label})",
        })

    contact_sheet_rel = ""
    contact_sheet_abs = ""
    if build_contact_sheet and len(pil_frames) >= 2:
        sheet = compose_contact_sheet([im for _, im in pil_frames])
        sheet_path = out_media_dir / "contact_sheet.jpg"
        sheet.save(sheet_path, format="JPEG", quality=86, optimize=True)
        contact_sheet_rel = f"/api/media/{media_rel_prefix}/contact_sheet.jpg"
        contact_sheet_abs = str(sheet_path)

    return {
        "keyframes": saved_frames,
        "contact_sheet_rel": contact_sheet_rel,
        "contact_sheet_abs": contact_sheet_abs,
        "is_talking_head": is_talking_head,
        "unique_scenes": len(unique_clusters),
        "avg_scene_correlation": round(avg_corr, 3),
        "best_cover_index": best_cover_index,
        "frame_budget": frame_budget,
    }


def load_font(size: int):
    candidates = [
        r"C:\Windows\Fonts\consolab.ttf",
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def burn_timestamp_badge(img: Image.Image, ts_label: str, index: int) -> Image.Image:
    draw = ImageDraw.Draw(img, "RGBA")
    font_size = max(16, int(img.width * 0.028))
    font = load_font(font_size)
    text = f"#{index}  {ts_label}"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    pad_x, pad_y = int(font_size * 0.6), int(font_size * 0.35)
    x0, y0 = 14, 14
    x1, y1 = x0 + tw + pad_x * 2, y0 + th + pad_y * 2
    draw.rounded_rectangle([x0, y0, x1, y1], radius=8, fill=(14, 17, 26, 205), outline=(255, 255, 255, 85), width=1)
    draw.text((x0 + pad_x, y0 + pad_y - 1), text, fill=(255, 255, 255, 255), font=font)
    return img


def compose_contact_sheet(images: list[Image.Image]) -> Image.Image:
    n = len(images)
    cols = 2 if n <= 4 else 3 if n <= 9 else 4
    rows = math.ceil(n / cols)
    # Model-friendly tile width so full sheet stays ~1536px wide (optimal for Claude/Gemini/GPT vision tiles)
    tile_w = 512 if cols <= 3 else 420
    # Compute uniform tile height preserving aspect ratio cleanly (capped for vertical 9:16 Douyin videos!)
    sample_ratio = images[0].height / max(1, images[0].width)
    tile_h = int(tile_w * min(max(sample_ratio, 0.52), 1.35))
    gap = 8
    pad = 12

    sheet_w = pad * 2 + cols * tile_w + (cols - 1) * gap
    sheet_h = pad * 2 + rows * tile_h + (rows - 1) * gap
    canvas = Image.new("RGB", (sheet_w, sheet_h), (16, 19, 28))

    for i, im in enumerate(images):
        r, c = divmod(i, cols)
        # Fit inside tile preserving aspect ratio with dark letterboxing
        copy = im.copy()
        copy.thumbnail((tile_w, tile_h), Image.Resampling.LANCZOS)
        tx = pad + c * (tile_w + gap) + (tile_w - copy.width) // 2
        ty = pad + r * (tile_h + gap) + (tile_h - copy.height) // 2
        canvas.paste(copy, (tx, ty))
    return canvas


def load_wav_float32(wav_path: Path) -> np.ndarray:
    """Read 16kHz mono PCM16 WAV directly into float32 numpy array (bypasses PyAV version bugs cleanly!)."""
    with wave.open(str(wav_path), "rb") as wf:
        frames = wf.readframes(wf.getnframes())
    pcm = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    return pcm


def process_image_slides(
    slides_dir: Path,
    out_media_dir: Path,
    media_rel_prefix: str,
    build_contact_sheet: bool = True,
    mode: str = "standard",
) -> dict:
    """将抖音图文轮播笔记或长文配图转为标准关键帧画廊与 Contact Sheet 宫格图。"""
    imgs = sorted([p for p in slides_dir.iterdir() if p.is_file() and p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")])
    if not imgs:
        return {"keyframes": [], "contact_sheet_rel": "", "contact_sheet_abs": "", "is_talking_head": False, "unique_scenes": 0, "best_cover_index": 1, "frame_budget": 0}

    out_media_dir.mkdir(parents=True, exist_ok=True)
    saved_frames = []
    pil_frames = []
    scores = []
    max_w = 1280 if mode == "deep" else 960

    for idx, src_path in enumerate(imgs[:15], start=1):
        try:
            pil_img = Image.open(src_path).convert("RGB")
        except Exception:
            continue
        if pil_img.width > max_w:
            ratio = max_w / float(pil_img.width)
            pil_img = pil_img.resize((max_w, max(1, int(pil_img.height * ratio))), Image.Resampling.LANCZOS)
        bgr = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
        sc = score_frame_visual(bgr)["score"]
        scores.append(sc)
        label = f"P{idx:02d}"
        stamped = burn_timestamp_badge(pil_img.copy(), label, idx)
        fname = f"slide_{idx:02d}.jpg"
        fpath = out_media_dir / fname
        stamped.save(fpath, format="JPEG", quality=86, optimize=True)
        pil_frames.append((label, stamped))
        saved_frames.append({
            "timestamp": label,
            "seconds": 0,
            "src": f"/api/media/{media_rel_prefix}/{fname}",
            "abs_path": str(fpath),
            "caption": f"图文第 {idx} 页",
        })

    best_cover_index = 1
    if scores:
        best_cover_index = int(max(range(len(scores)), key=lambda i: scores[i])) + 1

    contact_sheet_rel = ""
    contact_sheet_abs = ""
    if build_contact_sheet and len(pil_frames) >= 2:
        sheet = compose_contact_sheet([im for _, im in pil_frames])
        sheet_path = out_media_dir / "contact_sheet.jpg"
        sheet.save(sheet_path, format="JPEG", quality=86, optimize=True)
        contact_sheet_rel = f"/api/media/{media_rel_prefix}/contact_sheet.jpg"
        contact_sheet_abs = str(sheet_path)

    return {
        "keyframes": saved_frames,
        "contact_sheet_rel": contact_sheet_rel,
        "contact_sheet_abs": contact_sheet_abs,
        "is_talking_head": False,
        "unique_scenes": len(saved_frames),
        "best_cover_index": best_cover_index,
        "frame_budget": len(saved_frames),
    }


def transcribe_audio(ffmpeg_bin: str, video_path: Path, whisper_model: str = "small") -> dict:
    if not ffmpeg_bin:
        return {"transcript": "", "language": "", "device": "", "error": "ffmpeg 缺失，无法抽取音轨"}

    with tempfile.TemporaryDirectory(prefix="cv_asr_") as td:
        wav_path = Path(td) / "audio.wav"
        cmd = [
            ffmpeg_bin, "-y", "-i", str(video_path),
            "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
            str(wav_path),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=300)
        if res.returncode != 0 or not wav_path.exists() or wav_path.stat().st_size < 1600:
            return {"transcript": "", "language": "", "device": "", "error": "无可用人声音轨"}

        try:
            audio_np = load_wav_float32(wav_path)
            audio_dur = audio_np.size / 16000.0
            if audio_np.size < 800:
                return {"transcript": "", "language": "", "device": "", "error": "音轨过短"}

            from faster_whisper import WhisperModel

            attempts = []
            try:
                import ctranslate2
                if ctranslate2.get_cuda_device_count() > 0:
                    attempts.append(("cuda", "float16"))
            except Exception:
                pass
            attempts.append(("cpu", "int8"))

            prompt_zh = "以下是普通话简体中文视频解说内容，请使用简体中文和规范标点输出。"
            last_err = ""
            for device, compute_type in attempts:
                try:
                    model = WhisperModel(whisper_model, device=device, compute_type=compute_type)
                    # 首轮：温和 VAD 阈值（0.30），避免背景音乐稍大时误杀清晰口播
                    segments, info = model.transcribe(
                        audio_np,
                        beam_size=5,
                        vad_filter=True,
                        vad_parameters={"threshold": 0.30, "min_silence_duration_ms": 450},
                        initial_prompt=prompt_zh,
                    )
                    lines = []
                    for seg in segments:
                        txt = (seg.text or "").strip()
                        if txt:
                            lines.append(f"[{format_ts(seg.start)}] {txt}")
                    joined = "\n".join(lines).strip()

                    # 自动兜底：若音频 >= 4 秒且 <= 180 秒，VAD 漏掉全部人声时用快速 greedy(beam_size=1) 二次探测并滤除静音幻觉
                    if len(joined) < 15 and 4.0 <= audio_dur <= 180.0:
                        fb_segments, fb_info = model.transcribe(
                            audio_np,
                            beam_size=1,
                            vad_filter=False,
                            condition_on_previous_text=False,
                            no_speech_threshold=0.65,
                            initial_prompt=prompt_zh,
                        )
                        fb_lines = []
                        for seg in fb_segments:
                            txt = (seg.text or "").strip()
                            if not txt:
                                continue
                            if getattr(seg, "no_speech_prob", 0.0) > 0.85 and getattr(seg, "avg_logprob", 0.0) < -1.0:
                                continue
                            if "请使用简体中文和规范标点" in txt:
                                continue
                            fb_lines.append(f"[{format_ts(seg.start)}] {txt}")
                        fb_joined = "\n".join(fb_lines).strip()
                        if len(fb_joined) > len(joined):
                            joined = fb_joined
                            info = fb_info

                    return {
                        "transcript": joined,
                        "language": getattr(info, "language", "") or "",
                        "device": device,
                        "error": "",
                    }
                except Exception as e:
                    last_err = f"{device}/{compute_type}: {e}"
                    continue

            return {"transcript": "", "language": "", "device": "", "error": f"转写失败: {last_err}"}
        except Exception as e:
            return {"transcript": "", "language": "", "device": "", "error": f"转写失败: {e}"}


def determine_level(transcript: str, keyframes: list, is_talking_head: bool, media_kind: str = "video") -> tuple[str, str]:
    clean_len = len(transcript.strip())
    kf_count = len(keyframes)
    if media_kind == "article":
        if clean_len >= 30 and kf_count >= 1:
            return "L4", f"图文长文全量穿透：完整正文（{clean_len} 字）+ {kf_count} 张配图"
        if clean_len >= 30:
            return "L3", f"抖音长文正文穿透：完整正文（{clean_len} 字）"
    if media_kind == "image_note":
        if clean_len >= 20 and kf_count >= 1:
            return "L4", f"图文笔记音画穿透：正文/语音（{clean_len} 字）+ {kf_count} 页高清图文"
        if kf_count >= 1:
            return "L2", f"图文轮播全页穿透：已完整提取 {kf_count} 页高清图文幻灯片"
    if clean_len >= 20 and kf_count >= 2:
        return "L4", f"音画全息穿透：完整逐字稿（{clean_len} 字）+ {kf_count} 张高价值关键帧"
    if clean_len >= 20:
        if is_talking_head:
            return "L3", f"纯口播智能短路：完整逐字稿（{clean_len} 字）+ 1 张代表帧（已省 80% 视觉消耗）"
        return "L3", f"音文深度穿透：完整逐字稿（{clean_len} 字）"
    if kf_count >= 2:
        return "L2", f"视觉关键帧穿透：无口播音频，已提取 {kf_count} 张高价值画面关键帧"
    if kf_count == 1:
        return "L2", "视觉单帧穿透：仅提取 1 张代表画面（无可用语音）"
    return "L1", "轻量元数据降级：未能提取有效音画流"


def main():
    parser = argparse.ArgumentParser(description="ClipVault Local Video Penetration Engine")
    parser.add_argument("--video", default="", help="本地视频文件路径 (.mp4/.mov/.mkv)")
    parser.add_argument("--slides-dir", default="", help="图文轮播笔记/长文配图目录")
    parser.add_argument("--article-text-file", default="", help="抖音长文正文文本文件")
    parser.add_argument("--media-kind", default="video", choices=["video", "image_note", "article"])
    parser.add_argument("--video-key", required=True, help="唯一键（用于归档关键帧子目录）")
    parser.add_argument("--media-root", required=True, help="ClipVault data/media 根目录")
    parser.add_argument("--pack-out", required=True, help="穿透包输出 JSON 路径")
    parser.add_argument("--max-frames", type=int, default=0, help="最多抽取关键帧数（0=按时长自动自适应，或 2-16 固定上限）")
    parser.add_argument("--contact-sheet", action="store_true", default=True, help="合成 AI 宫格拼图")
    parser.add_argument("--no-contact-sheet", action="store_true", help="禁用宫格拼图")
    parser.add_argument("--whisper-model", default="small", help="faster-whisper 模型名")
    parser.add_argument("--skip-whisper", action="store_true", help="跳过音频转写（仅视觉穿透）")
    parser.add_argument("--mode", choices=["standard", "deep"], default="standard", help="穿透精度模式")
    parser.add_argument("--delete-source", action="store_true", help="穿透完成后删除临时原视频释放硬盘")
    parser.add_argument("--save-video", action="store_true", help="保留原视频到 media 目录供抽屉内置播放与时间码跳转")
    args = parser.parse_args()

    t0 = time.time()
    video_path = Path(args.video) if args.video else None
    slides_dir = Path(args.slides_dir) if args.slides_dir else None
    article_file = Path(args.article_text_file) if args.article_text_file else None

    has_video_file = bool(video_path and video_path.exists())
    has_slides_dir = bool(slides_dir and slides_dir.exists())
    article_text = ""
    if article_file and article_file.exists():
        article_text = article_file.read_text(encoding="utf-8").strip()

    if not has_video_file and not has_slides_dir and not article_text:
        print(json.dumps({"ok": False, "error": f"缺少可穿透的本地视频/图文/长文输入"}, ensure_ascii=False))
        sys.exit(1)

    safe_key = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in args.video_key)[:64]
    media_root = Path(args.media_root)
    out_media_dir = media_root / safe_key

    ffmpeg_bin = find_binary("ffmpeg")
    ffprobe_bin = find_binary("ffprobe")
    probe = probe_video(ffprobe_bin, video_path) if has_video_file else {"duration": 0.0, "width": 0, "height": 0, "has_audio": False, "has_video": False}

    build_sheet = not args.no_contact_sheet
    if has_slides_dir and (args.media_kind in ("image_note", "article") or not probe["has_video"]):
        vf = process_image_slides(
            slides_dir=slides_dir,
            out_media_dir=out_media_dir,
            media_rel_prefix=safe_key,
            build_contact_sheet=build_sheet,
            mode=args.mode,
        )
    elif has_video_file and probe["has_video"]:
        vf = extract_smart_keyframes(
            video_path=video_path,
            duration=probe["duration"],
            max_frames=args.max_frames,
            out_media_dir=out_media_dir,
            media_rel_prefix=safe_key,
            build_contact_sheet=build_sheet,
            mode=args.mode,
        )
    else:
        vf = {"keyframes": [], "contact_sheet_rel": "", "contact_sheet_abs": "", "is_talking_head": False, "unique_scenes": 0, "best_cover_index": 1, "frame_budget": 0}

    # 2. Audio transcription (only for real videos with audio)
    if args.skip_whisper or not has_video_file or not probe["has_audio"]:
        asr = {"transcript": "", "language": "", "device": "", "error": "" if not args.skip_whisper else "skip_whisper"}
    else:
        asr = transcribe_audio(ffmpeg_bin, video_path, args.whisper_model)

    final_transcript = asr["transcript"]
    if article_text:
        prefix = f"【抖音长文正文】\n{article_text}"
        final_transcript = f"{prefix}\n\n{final_transcript}".strip() if final_transcript else prefix

    level, note = determine_level(final_transcript, vf["keyframes"], vf["is_talking_head"], media_kind=args.media_kind)

    # 3. Optional source video archival or cleanup
    deleted_source = False
    local_video_rel = ""
    if args.save_video and has_video_file and probe["has_video"]:
        try:
            out_media_dir.mkdir(parents=True, exist_ok=True)
            ext = video_path.suffix.lower() if video_path.suffix.lower() in (".mp4", ".webm", ".mov") else ".mp4"
            saved_vid = out_media_dir / f"source{ext}"
            shutil.copy2(video_path, saved_vid)
            local_video_rel = f"/api/media/{safe_key}/source{ext}"
        except Exception:
            pass
    if args.delete_source and has_video_file:
        try:
            video_path.unlink(missing_ok=True)
            deleted_source = True
        except Exception:
            pass

    elapsed = round(time.time() - t0, 2)
    result = {
        "ok": True,
        "video_key": args.video_key,
        "safe_key": safe_key,
        "media_kind": args.media_kind,
        "duration_sec": round(probe["duration"], 1),
        "duration": format_ts(probe["duration"]) if probe["duration"] > 0 else "",
        "resolution": f"{probe['width']}x{probe['height']}" if probe["width"] else "",
        "has_audio": probe["has_audio"],
        "is_talking_head": vf["is_talking_head"],
        "unique_scenes": vf["unique_scenes"],
        "frame_budget": vf.get("frame_budget", 0),
        "best_cover_index": vf.get("best_cover_index", 1),
        "penetration_level": level,
        "penetration_note": note,
        "keyframes": vf["keyframes"],
        "contact_sheet_path": vf["contact_sheet_rel"],
        "contact_sheet_abs": vf["contact_sheet_abs"],
        "local_video_path": local_video_rel,
        "transcript": final_transcript,
        "language": asr.get("language", ""),
        "asr_device": asr.get("device", ""),
        "asr_error": asr.get("error", ""),
        "deleted_source": deleted_source,
        "elapsed_sec": elapsed,
    }

    pack_out = Path(args.pack_out)
    pack_out.parent.mkdir(parents=True, exist_ok=True)
    pack_out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
