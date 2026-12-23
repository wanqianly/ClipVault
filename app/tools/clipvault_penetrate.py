#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ClipVault 2.1 Multi-Signal Intelligent Video Penetration Engine (clipvault_penetrate.py)

5 信号融合智能关键帧 + 语音先导语义对齐 + Agent 自主定点抽帧引擎：
1. 【语音先导 ASR-First】先用 faster-whisper + VAD 产出带真实 [MM:SS] 时间码的逐字稿与语义重点锚点（步骤/结论/工具/数据/避坑/演示切换）
2. 【开源镜头切分 PySceneDetect】集成 PySceneDetect AdaptiveDetector（抗手持抖动）+ ContentDetector，结合语音锚点在镜头稳定内部（避开淡入淡出与切镜糊帧）精准采样
3. 【5 信号画面价值评分】拉普拉斯+Tenengrad 清晰度 × 文字/UI/代码/图表结构密度 × 画面整洁度 × 人脸占比去噪 × 语音语义对齐加权 + 感知哈希/HSV 双重去重
4. 【Agent 自主定点抽帧】支持 --extract-only --timestamps "00:15,00:48,..."（±1.2s 窗口自动挑最清晰无糊帧），让读完逐字稿的 Agent 亲自决定最值得留存的画面时刻
5. 【双保险时长校验】输出真实 ffprobe 时长、分辨率与客观穿透等级（L4 全息 / L3 音文 / L2 视觉 / L1 轻量）
"""

import argparse
import json
import math
import os
import re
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


SEMANTIC_HIGH_CUES = re.compile(
    r"(?:第[一二三四五六七八九十\d]+[步点个条招]|首先|其次|接下来|然后|最后|总结|核心|关键|重点|注意|避坑|千万别|缺点|前提|局限|"
    r"推荐|开源|免费|工具|神器|软件|网站|网址|官网|仓库|GitHub|API|MCP|Skill|Prompt|命令|代码|配置|参数|教程|演示|实操|"
    r"打开|点击|输入|运行|安装|对比|红黑榜|结论|方法|技巧|原理|框架|模型|案例|实测|效果|看屏幕|看这里|如图|表格|界面|"
    r"流程|架构|公式|快捷键|报错|原因|机制|本质|反例|场景|步骤|设置|菜单|"
    r"\d+(?:\.\d+)?\s*(?:%|％|倍|万|亿|GB|MB|ms|fps|元|块|分钟|小时))"
)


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


def parse_ts_to_seconds(raw: str) -> float:
    s = str(raw or "").strip().strip("[]【】()")
    if not s:
        return -1.0
    if re.fullmatch(r"\d+(?:\.\d+)?", s):
        return float(s)
    parts = s.split(":")
    try:
        nums = [float(p) for p in parts]
        if len(nums) == 2:
            return nums[0] * 60.0 + nums[1]
        if len(nums) == 3:
            return nums[0] * 3600.0 + nums[1] * 60.0 + nums[2]
    except Exception:
        pass
    return -1.0


def probe_video(ffprobe_bin: str, video_path: Path) -> dict:
    info = {
        "duration": 0.0,
        "width": 0,
        "height": 0,
        "has_audio": False,
        "has_video": False,
        "fps": 25.0,
        "audio_codec": "",
        "audio_bitrate_kbps": 0,
        "format_tags": {},
    }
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
        fmt = data.get("format", {}) or {}
        info["duration"] = float(fmt.get("duration") or 0.0)
        raw_tags = fmt.get("tags") or {}
        if isinstance(raw_tags, dict):
            info["format_tags"] = {str(k).lower(): str(v).strip() for k, v in raw_tags.items() if v}
        for s in data.get("streams", []):
            ctype = s.get("codec_type")
            if ctype == "video":
                info["has_video"] = True
                info["width"] = int(s.get("width") or 0)
                info["height"] = int(s.get("height") or 0)
                rfr = str(s.get("avg_frame_rate") or s.get("r_frame_rate") or "25/1")
                if "/" in rfr:
                    a, b = rfr.split("/", 1)
                    if float(b) > 0:
                        fps_val = float(a) / float(b)
                        if 1.0 <= fps_val <= 120.0:
                            info["fps"] = fps_val
            elif ctype == "audio":
                info["has_audio"] = True
                if not info["audio_codec"]:
                    info["audio_codec"] = str(s.get("codec_name") or "").lower()
                br = s.get("bit_rate")
                if br and str(br).isdigit():
                    info["audio_bitrate_kbps"] = int(round(int(br) / 1000.0))
    except Exception:
        pass
    return info


def compute_dhash(gray_img: np.ndarray, hash_size: int = 8) -> np.ndarray:
    resized = cv2.resize(gray_img, (hash_size + 1, hash_size), interpolation=cv2.INTER_AREA)
    return (resized[:, 1:] > resized[:, :-1]).flatten()


def hamming_dist(h1: np.ndarray, h2: np.ndarray) -> int:
    return int(np.count_nonzero(h1 != h2))


def score_frame_visual(bgr: np.ndarray) -> dict:
    """
    ClipVault v3.6 七信号纵横比自适应视觉评估（兼顾 9:16 竖屏与 16:9 横屏教程/PPT/代码/网页/豆包操作界面）：
    1. 纵横比自适应缩放（长边 320px，杜绝把竖屏强拉成横屏失真）
    2. 分横/竖屏 ROI 裁剪（跳过顶部状态栏与底部字幕/水印噪音）
    3. 清晰度（Laplacian + Tenengrad 梯度能量，严拒糊帧/黑场/过渡帧）
    4. 文字/UI/代码/表格结构密度（横纵双方向笔画边缘 + 整洁卡片面板）
    5. 人脸皮肤主导度抑制（同时有口播人脸与实操屏幕时让屏幕/PPT 胜出）
    6. 结构缩略灰度图 roi_thumb（用于联合去重，避免同底色 PPT 翻页被误合并）
    """
    orig_h, orig_w = bgr.shape[:2]
    is_portrait = orig_h > orig_w * 1.08
    if orig_w >= orig_h:
        tw = 320
        th = max(120, int(round(320 * orig_h / max(1, orig_w))))
    else:
        th = 320
        tw = max(120, int(round(320 * orig_w / max(1, orig_h))))
    small_bgr = cv2.resize(bgr, (tw, th), interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2GRAY)

    # Aspect-aware ROI: portrait clips have thicker bottom caption/UI chrome
    h, w = gray.shape
    if is_portrait:
        y0, y1, x0, x1 = int(h * 0.10), int(h * 0.78), int(w * 0.05), int(w * 0.95)
    else:
        y0, y1, x0, x1 = int(h * 0.08), int(h * 0.84), int(w * 0.04), int(w * 0.96)
    roi_gray = gray[y0:y1, x0:x1]
    roi_bgr = small_bgr[y0:y1, x0:x1]
    roi_thumb = cv2.resize(roi_gray, (48, 48), interpolation=cv2.INTER_AREA)

    # 1. Sharpness (Laplacian + Tenengrad)
    lap_var = float(cv2.Laplacian(roi_gray, cv2.CV_64F).var())
    gx = cv2.Sobel(roi_gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(roi_gray, cv2.CV_32F, 0, 1, ksize=3)
    grad_mag = cv2.magnitude(gx, gy)
    tenengrad = float(np.mean(grad_mag ** 2))

    # 2. Brightness & contrast sanity
    mean_lum = float(roi_gray.mean())
    std_lum = float(roi_gray.std())

    # 3. Structured text / UI / slide / code / table detector
    edges = cv2.Canny(roi_gray, 75, 175)
    edge_density = float(np.count_nonzero(edges)) / float(edges.size)

    abs_gx = np.abs(gx)
    abs_gy = np.abs(gy)
    text_mask = (abs_gx > 52.0) & (abs_gx > abs_gy * 0.72)
    table_mask = (abs_gy > 58.0) & (abs_gy > abs_gx * 1.45)
    gh, gw = text_mask.shape
    rows_g, cols_g = (8, 6) if is_portrait else (6, 8)
    ch, cw = max(1, gh // rows_g), max(1, gw // cols_g)
    text_tiles = 0
    clean_tiles = 0
    table_tiles = 0
    total_tiles = rows_g * cols_g
    for r in range(rows_g):
        for c in range(cols_g):
            tile_txt = text_mask[r * ch:(r + 1) * ch, c * cw:(c + 1) * cw]
            tile_tbl = table_mask[r * ch:(r + 1) * ch, c * cw:(c + 1) * cw]
            tile_lum = roi_gray[r * ch:(r + 1) * ch, c * cw:(c + 1) * cw]
            td = float(np.mean(tile_txt))
            if 0.055 <= td <= 0.48:
                text_tiles += 1
            if float(np.mean(tile_tbl)) >= 0.06:
                table_tiles += 1
            if float(tile_lum.std()) < 16.0:
                clean_tiles += 1
    text_tile_ratio = text_tiles / float(total_tiles)
    clean_tile_ratio = clean_tiles / float(total_tiles)
    table_tile_ratio = table_tiles / float(total_tiles)
    ui_structure_score = (
        min(text_tile_ratio * 58.0, 42.0)
        + min(table_tile_ratio * 22.0, 8.0)
        + (min(clean_tile_ratio * 24.0, 14.0) if text_tile_ratio >= 0.13 else 0.0)
    )

    # 4. Talking-head close-up skin dominance detector (center crop)
    hsv_small = cv2.cvtColor(cv2.resize(roi_bgr, (96, 144) if is_portrait else (160, 90)), cv2.COLOR_BGR2HSV)
    sh, sw = hsv_small.shape[:2]
    center_hsv = hsv_small[int(sh * 0.16):int(sh * 0.84), int(sw * 0.22):int(sw * 0.78)]
    skin_mask = (
        (center_hsv[:, :, 0] <= 25)
        & (center_hsv[:, :, 1] >= 35) & (center_hsv[:, :, 1] <= 190)
        & (center_hsv[:, :, 2] >= 65)
    )
    skin_ratio = float(np.mean(skin_mask))
    talking_face_penalty = 11.5 if (skin_ratio > 0.26 and text_tile_ratio < 0.21) else 0.0

    # Color histogram + dHash for scene uniqueness
    hist = cv2.calcHist([hsv_small], [0, 1], None, [16, 8], [0, 180, 0, 256])
    cv2.normalize(hist, hist)
    dhash = compute_dhash(roi_gray)

    is_usable = (14.0 <= mean_lum <= 246.0) and (std_lum >= 11.0) and (lap_var >= 16.0)
    sharp_score = min(math.log1p(max(lap_var, 0.0)) * 4.5 + math.log1p(max(tenengrad, 0.0)) * 1.4, 34.0)
    edge_score = min(edge_density * 220.0, 22.0)
    value_score = max(0.0, ui_structure_score + sharp_score + edge_score - talking_face_penalty)

    return {
        "sharpness": lap_var,
        "edge_density": edge_density,
        "text_tile_ratio": round(text_tile_ratio, 3),
        "skin_ratio": round(skin_ratio, 3),
        "mean_lum": mean_lum,
        "is_usable": is_usable,
        "score": value_score,
        "hist": hist,
        "dhash": dhash,
        "roi_thumb": roi_thumb,
    }


def parse_transcript_file_to_segments(transcript_path: Path, duration: float) -> list[dict]:
    """从已保存的 [MM:SS] 逐字稿文本中还原分段锚点，免重跑 Whisper 快速对齐。"""
    if not transcript_path or not transcript_path.exists():
        return []
    raw_text = transcript_path.read_text(encoding="utf-8", errors="ignore")
    entries = []
    for line in raw_text.splitlines():
        m = re.match(r"^\s*\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.+)$", line.strip())
        if m:
            t_sec = parse_ts_to_seconds(m.group(1))
            if t_sec >= 0:
                entries.append((t_sec, m.group(2).strip()))
    segments = []
    for i, (t_start, txt) in enumerate(entries):
        t_end = entries[i + 1][0] if i + 1 < len(entries) else (duration if duration > t_start else t_start + 3.0)
        segments.append({"start": t_start, "end": max(t_start + 0.5, t_end), "text": txt})
    return segments


def refine_frame_stability(cap: cv2.VideoCapture, cand: dict, duration: float) -> dict:
    """终选帧 ±0.6s 微调精锁：避开瞬时转场/滚动糊帧，锁定最锐利清晰的一帧。"""
    base_t = float(cand["t"])
    best = cand
    for off in (-0.6, -0.3, 0.3, 0.6):
        tp = base_t + off
        if tp < 0.1 or (duration > 0 and tp > duration - 0.12):
            continue
        cap.set(cv2.CAP_PROP_POS_MSEC, tp * 1000.0)
        ok, fr = cap.read()
        if not ok or fr is None:
            continue
        m = score_frame_visual(fr)
        if not m["is_usable"]:
            continue
        # Only replace if clearly sharper / richer structure than current frame
        if m["score"] > best["score"] + 2.2:
            best = {**best, **m, "t": tp, "frame": fr, "total_score": m["score"] + best.get("semantic_boost", 0.0)}
    return best


def extract_transcript_anchors(segments: list[dict], duration: float) -> list[dict]:
    """从 faster-whisper 分段逐字稿中提取高价值语义锚点（步骤/结论/工具/数据/避坑/屏幕演示）。"""
    if not segments:
        return []
    anchors = []
    for seg in segments:
        txt = (seg.get("text") or "").strip()
        if len(txt) < 4:
            continue
        start_s = float(seg.get("start") or 0.0)
        end_s = float(seg.get("end") or start_s)
        hits = SEMANTIC_HIGH_CUES.findall(txt)
        if not hits:
            continue
        # Weight grows with unique cue hits and informative sentence length
        weight = min(26.0, 10.0 + len(set(hits)) * 5.5 + (3.0 if len(txt) >= 14 else 0.0))
        # Aim slightly into the segment where visual illustration / slide usually settles
        target_t = min(max(0.4, start_s + min(1.0, max(0.25, (end_s - start_s) * 0.35))), max(0.5, duration - 0.4))
        anchors.append({
            "t": target_t,
            "weight": weight,
            "snippet": txt[:32],
        })

    # Merge anchors closer than 3.0s keeping the higher-weight one
    anchors.sort(key=lambda a: a["t"])
    merged = []
    for anc in anchors:
        if merged and abs(anc["t"] - merged[-1]["t"]) < 3.0:
            if anc["weight"] > merged[-1]["weight"]:
                merged[-1] = anc
        else:
            merged.append(anc)
    return merged


def detect_scenes_pyscenedetect(video_path: Path, duration: float, mode: str = "standard") -> tuple[list[tuple[float, float]], str]:
    """
    使用开源 PySceneDetect (AdaptiveDetector + ContentDetector 兜底) 检测真实镜头边界；
    若环境尚未安装 scenedetect，则无缝降级为内置快速采样切分。
    """
    try:
        from scenedetect import open_video, SceneManager
        from scenedetect.detectors import AdaptiveDetector, ContentDetector

        video = open_video(str(video_path))
        fps = float(video.frame_rate or 25.0)
        frame_skip = 1 if mode == "deep" else (2 if fps >= 24 else 1)
        min_len = max(8, int(fps * 0.65))

        sm = SceneManager()
        sm.add_detector(AdaptiveDetector(adaptive_threshold=2.6, min_scene_len=min_len))
        sm.detect_scenes(video=video, frame_skip=frame_skip)
        raw_scenes = sm.get_scene_list(start_in_scene=True)

        # If AdaptiveDetector found only 1 continuous shot on a longer video, try ContentDetector for subtle slide switches
        if len(raw_scenes) <= 1 and duration >= 18.0:
            video2 = open_video(str(video_path))
            sm2 = SceneManager()
            sm2.add_detector(ContentDetector(threshold=18.0, min_scene_len=min_len))
            sm2.detect_scenes(video=video2, frame_skip=frame_skip)
            alt_scenes = sm2.get_scene_list(start_in_scene=True)
            if len(alt_scenes) > len(raw_scenes):
                raw_scenes = alt_scenes

        scenes = []
        for s_start, s_end in raw_scenes:
            a = float(s_start.get_seconds())
            b = float(s_end.get_seconds())
            if b > a + 0.15:
                scenes.append((a, b))
        if scenes:
            return scenes, "pyscenedetect"
    except Exception:
        pass
    return [], "opencv_fallback"


def compute_adaptive_frame_budget(duration: float, requested_max: int, mode: str) -> int:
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


def build_candidate_timestamps(
    duration: float,
    scenes: list[tuple[float, float]],
    anchors: list[dict],
    mode: str,
) -> list[float]:
    """
    合并三路采样时刻（严防漏掉重要画面，又避开切镜黑场/糊帧）：
    1. PySceneDetect 每个真实镜头的内部稳定区（25% / 55% / 80%，避开首尾 0.35s 转场）
    2. 逐字稿高价值语义锚点（讲到关键步骤/工具/数字后的 +0.4s 与 +1.3s 画面稳定点）
    3. 兜底均匀时间栅格（保证长镜头内缓慢翻页/滚动页面也能被捕捉）
    """
    if duration <= 0:
        return [0.5]

    times: list[float] = []
    margin = min(0.5, duration * 0.025)
    max_t = max(margin + 0.1, duration - margin)

    # 1. Shot interiors from PySceneDetect
    for s_start, s_end in scenes[:65]:
        seg_len = s_end - s_start
        if seg_len < 0.5:
            continue
        pad = min(0.35, seg_len * 0.18)
        lo = max(margin, s_start + pad)
        hi = min(max_t, s_end - pad)
        if hi <= lo:
            times.append(min(max_t, max(margin, (s_start + s_end) * 0.5)))
        elif seg_len <= 4.5:
            times.append((lo + hi) * 0.5)
        elif seg_len <= 14.0:
            times.append(lo + (hi - lo) * 0.32)
            times.append(lo + (hi - lo) * 0.72)
        else:
            for frac in (0.20, 0.50, 0.80):
                times.append(lo + (hi - lo) * frac)

    # 2. Transcript semantic anchors
    for anc in anchors[:40]:
        t0 = min(max_t, max(margin, anc["t"]))
        times.append(t0)
        if t0 + 0.9 < max_t:
            times.append(t0 + 0.9)

    # 3. Baseline coverage grid (guarantees screen scrolling / continuous tutorials never miss content)
    grid_n = min(90 if mode == "deep" else 65, max(12, int(duration / (2.0 if mode == "deep" else 3.2))))
    span = max(0.4, max_t - margin)
    for i in range(grid_n):
        times.append(margin + span * i / max(1, grid_n - 1))

    # Deduplicate close timestamps (< 0.45s) while respecting total cap
    times.sort()
    deduped: list[float] = []
    for t in times:
        if not deduped or (t - deduped[-1]) >= 0.45:
            deduped.append(round(t, 2))
    max_cap = 150 if mode == "deep" else 115
    if len(deduped) > max_cap:
        step = len(deduped) / float(max_cap)
        deduped = [deduped[min(len(deduped) - 1, int(i * step))] for i in range(max_cap)]
    return deduped


def save_selected_frames(
    selected: list[dict],
    out_media_dir: Path,
    media_rel_prefix: str,
    build_contact_sheet: bool = True,
    mode: str = "standard",
    clean_old_frames: bool = True,
) -> dict:
    out_media_dir.mkdir(parents=True, exist_ok=True)
    if clean_old_frames:
        for old in out_media_dir.glob("frame_*.jpg"):
            try:
                old.unlink()
            except Exception:
                pass
        try:
            (out_media_dir / "contact_sheet.jpg").unlink(missing_ok=True)
        except Exception:
            pass

    best_cover_index = 1
    if selected:
        best_idx = max(range(len(selected)), key=lambda i: selected[i].get("total_score", selected[i].get("score", 0.0)))
        best_cover_index = best_idx + 1

    saved_frames = []
    pil_frames = []
    max_w = 1280 if mode == "deep" else 960

    for idx, item in enumerate(selected, start=1):
        ts_label = format_ts(item["t"])
        pil_img = Image.fromarray(cv2.cvtColor(item["frame"], cv2.COLOR_BGR2RGB))
        if pil_img.width > max_w:
            ratio = max_w / float(pil_img.width)
            pil_img = pil_img.resize((max_w, max(1, int(pil_img.height * ratio))), Image.Resampling.LANCZOS)

        stamped = burn_timestamp_badge(pil_img.copy(), ts_label, idx)
        fname = f"frame_{idx:02d}_{ts_label.replace(':', '-')}.jpg"
        fpath = out_media_dir / fname
        stamped.save(fpath, format="JPEG", quality=85, optimize=True)
        pil_frames.append((ts_label, stamped))

        caption = item.get("custom_caption") or ""
        if not caption:
            hint = item.get("anchor_hint") or ""
            caption = f"{hint}" if hint else f"关键画面 #{idx} ({ts_label})"

        saved_frames.append({
            "timestamp": ts_label,
            "seconds": round(float(item["t"]), 1),
            "src": f"/api/media/{media_rel_prefix}/{fname}",
            "abs_path": str(fpath),
            "caption": caption[:60],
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
        "best_cover_index": best_cover_index,
    }


def extract_smart_keyframes(
    video_path: Path,
    duration: float,
    max_frames: int,
    out_media_dir: Path,
    media_rel_prefix: str,
    build_contact_sheet: bool = True,
    mode: str = "standard",
    transcript_segments: list[dict] | None = None,
) -> dict:
    """
    2.1 多信号融合智能抽帧：
    PySceneDetect 真实镜头切分 + 逐字稿高价值语义锚点 + 5 信号清晰度/文字UI结构/去人脸/去重排序。
    """
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return {
            "keyframes": [],
            "contact_sheet_rel": "",
            "contact_sheet_abs": "",
            "is_talking_head": False,
            "unique_scenes": 0,
            "best_cover_index": 1,
            "frame_budget": 0,
            "scene_engine": "none",
        }

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if duration <= 0 and total_frames > 0 and fps > 0:
        duration = total_frames / fps

    frame_budget = compute_adaptive_frame_budget(duration, max_frames, mode)
    anchors = extract_transcript_anchors(transcript_segments or [], duration)
    scenes, scene_engine = detect_scenes_pyscenedetect(video_path, duration, mode=mode)
    sample_times = build_candidate_timestamps(duration, scenes, anchors, mode=mode)

    candidates = []
    for t in sample_times:
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
        ok, frame = cap.read()
        if not ok or frame is None:
            continue
        metrics = score_frame_visual(frame)
        # Apply transcript semantic alignment boost if near a high-value spoken anchor
        sem_boost = 0.0
        anchor_hint = ""
        for anc in anchors:
            dist = abs(t - anc["t"])
            if dist <= 2.6:
                decay = max(0.25, 1.0 - dist / 3.0)
                cand_boost = anc["weight"] * decay
                if cand_boost > sem_boost:
                    sem_boost = cand_boost
                    anchor_hint = anc["snippet"]
        candidates.append({
            "t": t,
            "frame": frame,
            **metrics,
            "semantic_boost": round(sem_boost, 2),
            "anchor_hint": anchor_hint,
            "total_score": metrics["score"] + sem_boost,
        })
    cap.release()

    if not candidates:
        return {
            "keyframes": [],
            "contact_sheet_rel": "",
            "contact_sheet_abs": "",
            "is_talking_head": False,
            "unique_scenes": 0,
            "best_cover_index": 1,
            "frame_budget": frame_budget,
            "scene_engine": scene_engine,
        }

    usable = [c for c in candidates if c["is_usable"]] or candidates

    # Cluster visually duplicate frames (preserving sharpest / highest semantic+UI score frame per distinct visual state)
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
            struct_diff = float(np.mean(np.abs(rep["roi_thumb"].astype(np.float32) - c["roi_thumb"].astype(np.float32))))
            # Structural diff guard: same-background PPT slide flips / IDE code switches are NEVER merged away!
            if corr >= 0.92 and hdist <= 7 and struct_diff < 10.5:
                matched = True
                if c["total_score"] > rep["total_score"]:
                    unique_clusters[idx] = c
                break
        if not matched:
            unique_clusters.append(c)

    avg_corr = float(np.mean(hist_corrs)) if hist_corrs else 1.0
    max_text_tile = max((c["text_tile_ratio"] for c in usable), default=0.0)
    # Talking-head short-circuit ONLY for short (<55s) genuinely static face-only clips without slides/UI
    is_talking_head = (
        duration < 55.0
        and len(unique_clusters) <= 1
        and avg_corr >= 0.94
        and max_text_tile < 0.16
    )

    if is_talking_head and mode != "deep":
        best_single = max(usable, key=lambda x: x["total_score"])
        selected = [best_single]
    else:
        limit = max(2, frame_budget)
        # If talking-head is long (>=55s) and collapsed into <=2 clusters, pick transcript-aligned spaced frames instead of 1 frame!
        pool = unique_clusters
        if len(pool) < min(3, limit) and duration >= 55.0 and len(usable) >= 3:
            pool = usable

        if len(pool) <= limit:
            selected = sorted(pool, key=lambda x: x["t"])
        else:
            # Ensure chronological coverage across the full video while strongly preferring top-scored frames!
            scored = sorted(pool, key=lambda x: x["total_score"], reverse=True)
            picked = []
            min_gap = max(1.8, duration / (limit * 1.9))
            for cand in scored:
                if all(abs(cand["t"] - p["t"]) >= min_gap for p in picked):
                    picked.append(cand)
                if len(picked) >= limit:
                    break
            if len(picked) < min(limit, len(pool)):
                for cand in scored:
                    if cand not in picked and all(abs(cand["t"] - p["t"]) >= 1.0 for p in picked):
                        picked.append(cand)
                    if len(picked) >= limit:
                        break
            selected = sorted(picked, key=lambda x: x["t"])

    # Final ±0.6s micro-lock on selected frames to avoid transient motion blur
    if selected:
        cap_ref = cv2.VideoCapture(str(video_path))
        if cap_ref.isOpened():
            try:
                selected = [refine_frame_stability(cap_ref, s, duration) for s in selected]
                selected.sort(key=lambda x: x["t"])
            finally:
                cap_ref.release()

    saved = save_selected_frames(
        selected=selected,
        out_media_dir=out_media_dir,
        media_rel_prefix=media_rel_prefix,
        build_contact_sheet=build_contact_sheet,
        mode=mode,
        clean_old_frames=True,
    )

    return {
        **saved,
        "is_talking_head": is_talking_head,
        "unique_scenes": len(unique_clusters),
        "detected_shots": len(scenes),
        "transcript_anchors": len(anchors),
        "scene_engine": scene_engine,
        "avg_scene_correlation": round(avg_corr, 3),
        "frame_budget": frame_budget,
    }


def extract_frames_at_timestamps(
    video_path: Path,
    duration: float,
    timestamps_raw: list[str],
    captions_raw: list[str],
    out_media_dir: Path,
    media_rel_prefix: str,
    jitter_sec: float = 1.2,
    build_contact_sheet: bool = True,
    mode: str = "deep",
) -> dict:
    """
    Agent 自主定点抽帧模式：
    按 Agent 读完逐字稿后指定的精确时间点列表，在每个目标时刻 ±jitter_sec 窗口内自动挑选最清晰、
    无动态模糊、文字/UI 结构最锐利的一帧，重新生成关键帧与宫格图。
    """
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return {"ok": False, "error": f"无法打开视频文件: {video_path}", "keyframes": []}

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if duration <= 0 and total_frames > 0 and fps > 0:
        duration = total_frames / fps

    selected = []
    seen_t = []
    for idx, ts_str in enumerate(timestamps_raw[:16]):
        t_req = parse_ts_to_seconds(ts_str)
        if t_req < 0:
            continue
        if duration > 0:
            t_req = min(max(0.2, t_req), max(0.2, duration - 0.15))
        if any(abs(t_req - prev) < 0.6 for prev in seen_t):
            continue
        seen_t.append(t_req)

        # Sweep ±jitter_sec to dodge motion blur / fade cuts and pick the crispest frame
        offsets = [0.0]
        if jitter_sec > 0.1:
            step = 0.3
            k = 1
            while k * step <= jitter_sec + 1e-6:
                offsets.extend([k * step, -k * step])
                k += 1

        best = None
        for off in offsets:
            t_probe = t_req + off
            if t_probe < 0.05 or (duration > 0 and t_probe > duration - 0.1):
                continue
            cap.set(cv2.CAP_PROP_POS_MSEC, t_probe * 1000.0)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            m = score_frame_visual(frame)
            # Mildly prefer frames closest to the exact requested timestamp when quality is close
            proximity_bonus = max(0.0, (1.0 - abs(off) / max(0.5, jitter_sec + 0.3)) * 5.0)
            cand_score = m["score"] + proximity_bonus + (12.0 if m["is_usable"] else 0.0)
            if best is None or cand_score > best["total_score"]:
                best = {
                    "t": t_probe,
                    "frame": frame,
                    **m,
                    "total_score": cand_score,
                    "custom_caption": captions_raw[idx].strip() if idx < len(captions_raw) else "",
                }
        if best is not None:
            selected.append(best)

    cap.release()
    if not selected:
        return {"ok": False, "error": "未能从指定时间点提取到有效画面", "keyframes": []}

    selected.sort(key=lambda x: x["t"])
    # Final ±0.6s micro-lock on selected frames to avoid transient motion blur
    if selected:
        cap_ref = cv2.VideoCapture(str(video_path))
        if cap_ref.isOpened():
            try:
                selected = [refine_frame_stability(cap_ref, s, duration) for s in selected]
                selected.sort(key=lambda x: x["t"])
            finally:
                cap_ref.release()

    saved = save_selected_frames(
        selected=selected,
        out_media_dir=out_media_dir,
        media_rel_prefix=media_rel_prefix,
        build_contact_sheet=build_contact_sheet,
        mode=mode,
        clean_old_frames=True,
    )
    return {
        "ok": True,
        "duration_sec": round(duration, 1),
        "duration": format_ts(duration) if duration > 0 else "",
        **saved,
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
    tile_w = 512 if cols <= 3 else 420
    sample_ratio = images[0].height / max(1, images[0].width)
    tile_h = int(tile_w * min(max(sample_ratio, 0.52), 1.35))
    gap = 8
    pad = 12

    sheet_w = pad * 2 + cols * tile_w + (cols - 1) * gap
    sheet_h = pad * 2 + rows * tile_h + (rows - 1) * gap
    canvas = Image.new("RGB", (sheet_w, sheet_h), (16, 19, 28))

    for i, im in enumerate(images):
        r, c = divmod(i, cols)
        copy = im.copy()
        copy.thumbnail((tile_w, tile_h), Image.Resampling.LANCZOS)
        tx = pad + c * (tile_w + gap) + (tile_w - copy.width) // 2
        ty = pad + r * (tile_h + gap) + (tile_h - copy.height) // 2
        canvas.paste(copy, (tx, ty))
    return canvas


def load_wav_float32(wav_path: Path) -> np.ndarray:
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
        return {"transcript": "", "segments": [], "language": "", "device": "", "error": "ffmpeg 缺失，无法抽取音轨"}

    with tempfile.TemporaryDirectory(prefix="cv_asr_") as td:
        wav_path = Path(td) / "audio.wav"
        cmd = [
            ffmpeg_bin, "-y", "-i", str(video_path),
            "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
            str(wav_path),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=300)
        if res.returncode != 0 or not wav_path.exists() or wav_path.stat().st_size < 1600:
            return {"transcript": "", "segments": [], "language": "", "device": "", "error": "无可用人声音轨"}

        try:
            audio_np = load_wav_float32(wav_path)
            audio_dur = audio_np.size / 16000.0
            if audio_np.size < 800:
                return {"transcript": "", "segments": [], "language": "", "device": "", "error": "音轨过短"}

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
                    segments, info = model.transcribe(
                        audio_np,
                        beam_size=5,
                        vad_filter=True,
                        vad_parameters={"threshold": 0.30, "min_silence_duration_ms": 450},
                        initial_prompt=prompt_zh,
                    )
                    lines = []
                    seg_objs = []
                    for seg in segments:
                        txt = (seg.text or "").strip()
                        if txt:
                            lines.append(f"[{format_ts(seg.start)}] {txt}")
                            seg_objs.append({"start": round(float(seg.start), 2), "end": round(float(seg.end), 2), "text": txt})
                    joined = "\n".join(lines).strip()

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
                        fb_objs = []
                        for seg in fb_segments:
                            txt = (seg.text or "").strip()
                            if not txt:
                                continue
                            if getattr(seg, "no_speech_prob", 0.0) > 0.85 and getattr(seg, "avg_logprob", 0.0) < -1.0:
                                continue
                            if "请使用简体中文和规范标点" in txt:
                                continue
                            fb_lines.append(f"[{format_ts(seg.start)}] {txt}")
                            fb_objs.append({"start": round(float(seg.start), 2), "end": round(float(seg.end), 2), "text": txt})
                        fb_joined = "\n".join(fb_lines).strip()
                        if len(fb_joined) > len(joined):
                            joined = fb_joined
                            seg_objs = fb_objs
                            info = fb_info

                    return {
                        "transcript": joined,
                        "segments": seg_objs,
                        "language": getattr(info, "language", "") or "",
                        "device": device,
                        "error": "",
                    }
                except Exception as e:
                    last_err = f"{device}/{compute_type}: {e}"
                    continue

            return {"transcript": "", "segments": [], "language": "", "device": "", "error": f"转写失败: {last_err}"}
        except Exception as e:
            return {"transcript": "", "segments": [], "language": "", "device": "", "error": f"转写失败: {e}"}


def analyze_audio_rhythm_np(wav_path: Path) -> dict:
    """
    Pure NumPy audio rhythm & waveform analyzer (zero extra Python dependencies):
    - 48-bucket RMS energy waveform profile (0..100)
    - Spectral-flux onset envelope over 60Hz..4000Hz
    - Autocorrelation BPM estimator (65..175 BPM with gentle 115 BPM prior) + honest confidence
    - Ordered beat marker timestamps & spaced high-energy highlight beat timestamps
    """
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
            sr = wf.getframerate()
            n_ch = wf.getnchannels()
            n_frames = wf.getnframes()
            raw = wf.readframes(n_frames)
        if sr <= 0 or not raw:
            return empty
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        if n_ch > 1:
            samples = samples.reshape(-1, n_ch).mean(axis=1)
        dur = float(samples.size) / float(sr)
        if dur < 0.8 or samples.size < 1024:
            return {**empty, "duration_sec": round(dur, 2)}

        # 1. 48-bucket RMS energy waveform
        buckets = 48
        edges = np.linspace(0, samples.size, buckets + 1, dtype=np.int64)
        rms = np.zeros(buckets, dtype=np.float32)
        for i in range(buckets):
            seg = samples[edges[i]:edges[i + 1]]
            if seg.size > 0:
                rms[i] = float(np.sqrt(np.mean(seg * seg)))
        peak_rms = float(np.percentile(rms, 97)) if rms.size > 0 else 0.0
        if peak_rms > 1e-6:
            norm_rms = np.clip((rms / peak_rms) * 100.0, 0.0, 100.0)
        else:
            norm_rms = np.zeros(buckets, dtype=np.float32)
        energy_profile = [int(round(float(v))) for v in norm_rms]

        if dur < 4.0:
            return {
                **empty,
                "duration_sec": round(dur, 2),
                "energy_profile": energy_profile,
            }

        # 2. Pure NumPy STFT spectral flux onset envelope (60Hz..4000Hz)
        n_fft = 1024
        hop = 256
        # Cap analysis to first 180s for snappy runtime on long videos
        max_samples = int(sr * 180)
        work = samples[:max_samples]
        n_hops = (work.size - n_fft) // hop + 1
        if n_hops < 24:
            return {
                **empty,
                "duration_sec": round(dur, 2),
                "energy_profile": energy_profile,
            }
        # Strided frame matrix
        idx = np.arange(n_fft)[None, :] + (np.arange(n_hops) * hop)[:, None]
        frames = work[idx] * np.hanning(n_fft)[None, :]
        spec = np.abs(np.fft.rfft(frames, axis=1))
        freqs = np.fft.rfftfreq(n_fft, d=1.0 / float(sr))
        band = (freqs >= 60.0) & (freqs <= 4000.0)
        log_mag = np.log1p(spec[:, band] * 10.0)
        diff = np.diff(log_mag, axis=0)
        flux = np.sum(np.maximum(diff, 0.0), axis=1).astype(np.float32)

        # Smooth & subtract local moving mean
        k_smooth = 3
        flux_sm = np.convolve(flux, np.ones(k_smooth, dtype=np.float32) / k_smooth, mode="same")
        k_mean = max(7, int(round(0.45 * sr / hop)))
        local_mean = np.convolve(flux_sm, np.ones(k_mean, dtype=np.float32) / k_mean, mode="same")
        onset_env = np.maximum(flux_sm - local_mean * 1.05, 0.0)
        env_std = float(np.std(onset_env))
        if env_std < 1e-6:
            return {
                **empty,
                "duration_sec": round(dur, 2),
                "energy_profile": energy_profile,
            }

        # 3. Autocorrelation BPM estimator (65..175 BPM with gentle 115 BPM prior)
        fps = float(sr) / float(hop)
        min_lag = max(2, int(round(fps * 60.0 / 175.0)))
        max_lag = min(onset_env.size // 2, int(round(fps * 60.0 / 65.0)))
        env_zm = onset_env - float(np.mean(onset_env))
        ac_full = np.correlate(env_zm, env_zm, mode="full")[onset_env.size - 1:]
        denom = float(ac_full[0]) if ac_full.size > 0 and ac_full[0] > 1e-8 else 1.0
        ac = ac_full / denom

        bpm = 0
        beat_conf = 0.0
        if max_lag > min_lag + 2:
            lags = np.arange(min_lag, max_lag + 1)
            bpms = 60.0 * fps / lags
            # Gentle Gaussian prior centered at 115 BPM to curb octave/half-tempo flips
            prior = np.exp(-0.5 * ((np.log2(bpms / 115.0)) / 0.58) ** 2)
            raw_scores = ac[lags]
            weighted = raw_scores * (0.65 + 0.35 * prior)
            best_i = int(np.argmax(weighted))
            best_lag = int(lags[best_i])
            beat_conf = max(0.0, min(1.0, float(raw_scores[best_i])))
            if beat_conf >= 0.16:
                bpm = int(round(60.0 * fps / float(best_lag)))
            else:
                bpm = 0

        # 4. Local peak picking for beat markers (up to 160 timestamps)
        pos_vals = onset_env[onset_env > 0]
        thr = float(np.mean(pos_vals) + 0.55 * np.std(pos_vals)) if pos_vals.size > 0 else 0.0
        min_sep_hops = max(4, int(round((60.0 / float(bpm)) * fps * 0.72))) if bpm > 0 else max(6, int(round(0.38 * fps)))
        peaks = []
        last_p = -min_sep_hops
        for i in range(1, onset_env.size - 1):
            v = float(onset_env[i])
            if v >= thr and v >= float(onset_env[i - 1]) and v >= float(onset_env[i + 1]):
                if i - last_p >= min_sep_hops:
                    peaks.append((i, v))
                    last_p = i
                elif peaks and v > peaks[-1][1]:
                    peaks[-1] = (i, v)
                    last_p = i

        # Keep strongest up to 160 peaks sorted by time
        if len(peaks) > 160:
            peaks = sorted(peaks, key=lambda x: -x[1])[:160]
        peaks.sort(key=lambda x: x[0])
        beat_markers_sec = [round((idx_h + 0.5) / fps, 2) for idx_h, _ in peaks]

        # Highlight beats: top peaks spaced >= 2.0s apart (up to 24)
        hl_cands = sorted(peaks, key=lambda x: -x[1])
        hl_times = []
        for idx_h, _ in hl_cands:
            t_sec = round((idx_h + 0.5) / fps, 2)
            if all(abs(t_sec - prev) >= 2.0 for prev in hl_times):
                hl_times.append(t_sec)
                if len(hl_times) >= 24:
                    break
        hl_times.sort()

        # 5. Detect golden climax / viral chorus window (highest sustained energy 12s..26s stretch)
        viral_start_sec = 0.0
        viral_end_sec = round(min(dur, 20.0), 1)
        if dur >= 8.0 and len(energy_profile) >= 12:
            sec_per_bin = dur / float(len(energy_profile))
            target_win_sec = min(max(10.0, dur * 0.28), 24.0)
            win_bins = max(3, min(len(energy_profile) - 1, int(round(target_win_sec / max(0.1, sec_per_bin)))))
            best_sum = -1.0
            best_s = 0
            for s_i in range(0, len(energy_profile) - win_bins + 1):
                w_sum = float(sum(energy_profile[s_i:s_i + win_bins]))
                if w_sum > best_sum:
                    best_sum = w_sum
                    best_s = s_i
            viral_start_sec = round(best_s * sec_per_bin, 1)
            viral_end_sec = round(min(dur, (best_s + win_bins) * sec_per_bin), 1)

        return {
            "duration_sec": round(dur, 2),
            "bpm": bpm,
            "beat_confidence": round(beat_conf, 3),
            "beat_markers_sec": beat_markers_sec,
            "highlight_beats_sec": hl_times,
            "energy_profile": energy_profile,
            "viral_start_sec": viral_start_sec,
            "viral_end_sec": viral_end_sec,
        }
    except Exception:
        return empty


def extract_music_and_beats(ffmpeg_bin: str, ffprobe_bin: str, video_path: Path, out_media_dir: Path, safe_key: str) -> dict:
    if not ffmpeg_bin:
        return {"ok": False, "error": "ffmpeg 缺失，无法提取独立音轨"}
    probe = probe_video(ffprobe_bin, video_path)
    if not probe.get("has_audio"):
        return {"ok": False, "error": "当前视频不含可用音轨"}

    out_media_dir.mkdir(parents=True, exist_ok=True)
    audio_dest = out_media_dir / "audio.m4a"
    audio_codec = probe.get("audio_codec") or ""
    audio_br = int(probe.get("audio_bitrate_kbps") or 0)

    # Prefer lossless stream copy when source is reasonable AAC
    extracted = False
    if audio_codec == "aac" and (audio_br == 0 or audio_br <= 256):
        cmd_copy = [
            ffmpeg_bin, "-y", "-i", str(video_path),
            "-vn", "-c:a", "copy", "-movflags", "+faststart",
            str(audio_dest),
        ]
        res_copy = subprocess.run(cmd_copy, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=120)
        if res_copy.returncode == 0 and audio_dest.exists() and audio_dest.stat().st_size > 2048:
            extracted = True

    if not extracted:
        cmd_enc = [
            ffmpeg_bin, "-y", "-i", str(video_path),
            "-vn", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
            str(audio_dest),
        ]
        res_enc = subprocess.run(cmd_enc, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=180)
        if res_enc.returncode != 0 or not audio_dest.exists() or audio_dest.stat().st_size < 2048:
            return {"ok": False, "error": (res_enc.stderr or "提取独立音轨失败").strip()[:240]}

    # Analyze rhythm via temporary 22050Hz mono PCM16 WAV
    rhythm = {
        "duration_sec": round(probe.get("duration") or 0.0, 2),
        "bpm": 0,
        "beat_confidence": 0.0,
        "beat_markers_sec": [],
        "highlight_beats_sec": [],
        "energy_profile": [],
    }
    with tempfile.TemporaryDirectory(prefix="cv_beat_") as td:
        wav_tmp = Path(td) / "rhythm.wav"
        cmd_wav = [
            ffmpeg_bin, "-y", "-i", str(audio_dest),
            "-vn", "-ac", "1", "-ar", "22050", "-c:a", "pcm_s16le",
            str(wav_tmp),
        ]
        res_wav = subprocess.run(cmd_wav, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=120)
        if res_wav.returncode == 0 and wav_tmp.exists() and wav_tmp.stat().st_size > 2048:
            rhythm = analyze_audio_rhythm_np(wav_tmp)

    a_probe = probe_video(ffprobe_bin, audio_dest)
    fmt_tags = probe.get("format_tags") or {}
    size_bytes = int(audio_dest.stat().st_size)
    music_meta = {
        "title": str(fmt_tags.get("title") or "")[:120],
        "author": str(fmt_tags.get("artist") or "")[:80],
        "album": str(fmt_tags.get("album") or "")[:100],
        "local_audio_path": f"/api/media/{safe_key}/audio.m4a",
        "audio_codec": a_probe.get("audio_codec") or "aac",
        "audio_bitrate_kbps": int(a_probe.get("audio_bitrate_kbps") or audio_br or 128),
        "audio_size_bytes": size_bytes,
        "duration_sec": round(float(a_probe.get("duration") or rhythm.get("duration_sec") or probe.get("duration") or 0.0), 2),
        "bpm": int(rhythm.get("bpm") or 0),
        "beat_confidence": float(rhythm.get("beat_confidence") or 0.0),
        "beat_markers_sec": rhythm.get("beat_markers_sec") or [],
        "highlight_beats_sec": rhythm.get("highlight_beats_sec") or [],
        "energy_profile": rhythm.get("energy_profile") or [],
        "viral_start_sec": float(rhythm.get("viral_start_sec") or 0.0),
        "viral_end_sec": float(rhythm.get("viral_end_sec") or 0.0),
        "detected_via": "ffmpeg_numpy_rhythm",
        "extracted_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    return {"ok": True, "music_meta": music_meta}


def quick_penetrate_music_url(ffmpeg_bin: str, ffprobe_bin: str, url: str, out_dir: Path) -> dict:
    """Fast audio-only music penetration from any video URL (real track name, artist, upload_date, full .m4a, BPM & climax seconds)."""
    ytdlp_bin = find_binary("yt-dlp")
    if not ytdlp_bin:
        return {"ok": False, "error": "本机未检测到 yt-dlp，请先由 Agent 补齐环境或把链接发给 Agent 穿透"}
    if not ffmpeg_bin:
        return {"ok": False, "error": "ffmpeg 缺失，无法分析音轨与爆火高潮段"}
    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="cv_qmusic_") as td:
        td_path = Path(td)
        cmd_meta = [ytdlp_bin, "--no-playlist", "--dump-single-json", "--no-warnings", url]
        meta_res = subprocess.run(cmd_meta, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=45)
        info = {}
        if meta_res.returncode == 0 and meta_res.stdout.strip():
            try:
                info = json.loads(meta_res.stdout.strip().splitlines()[-1])
            except Exception:
                info = {}
        raw_tpl = str(td_path / "src.%(ext)s")
        cmd_dl = [
            ytdlp_bin, "--no-playlist", "--no-warnings",
            "-f", "bestaudio[ext=m4a]/bestaudio/best",
            "-o", raw_tpl, url,
        ]
        dl_res = subprocess.run(cmd_dl, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=120)
        files = [p for p in td_path.iterdir() if p.is_file() and p.name.startswith("src.")]
        if not files:
            err_msg = (dl_res.stderr or meta_res.stderr or "链接音频拉取失败（可能需要平台登录态，建议一键发给 Agent 处理）").strip()[:260]
            return {"ok": False, "error": err_msg}
        src_file = files[0]
        raw_title = str(info.get("track") or info.get("alt_title") or info.get("title") or "未命名热门曲目").strip()
        raw_author = str(info.get("artist") or info.get("creator") or info.get("uploader") or info.get("channel") or "").strip()
        up_date = str(info.get("upload_date") or "").strip()
        pub_date = f"{up_date[:4]}-{up_date[4:6]}-{up_date[6:8]}" if len(up_date) == 8 and up_date.isdigit() else ""

        def _safe_fn(s: str, limit: int = 36) -> str:
            cleaned = "".join("_" if c in '\\/:*?"<>|\r\n\t' else c for c in s).strip(" ._-")
            return (cleaned or "audio")[:limit]

        nice_name = f"{_safe_fn(raw_title, 34)}_{_safe_fn(raw_author, 18)}" if raw_author else _safe_fn(raw_title, 44)
        dest_m4a = out_dir / f"{nice_name}.m4a"
        cmd_conv = [
            ffmpeg_bin, "-y", "-i", str(src_file),
            "-vn", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
            str(dest_m4a),
        ]
        conv = subprocess.run(cmd_conv, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=120)
        if conv.returncode != 0 or not dest_m4a.exists() or dest_m4a.stat().st_size < 2048:
            return {"ok": False, "error": (conv.stderr or "音频转码失败").strip()[:240]}

        wav_tmp = td_path / "rhythm.wav"
        rhythm = {"duration_sec": 0.0, "bpm": 0, "beat_confidence": 0.0, "beat_markers_sec": [], "highlight_beats_sec": [], "energy_profile": [], "viral_start_sec": 0.0, "viral_end_sec": 0.0}
        cmd_wav = [ffmpeg_bin, "-y", "-i", str(dest_m4a), "-vn", "-ac", "1", "-ar", "22050", "-c:a", "pcm_s16le", str(wav_tmp)]
        wres = subprocess.run(cmd_wav, capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=90)
        if wres.returncode == 0 and wav_tmp.exists():
            rhythm = analyze_audio_rhythm_np(wav_tmp)

        return {
            "ok": True,
            "music": {
                "title": raw_title[:140],
                "author": raw_author[:100],
                "published_at": pub_date,
                "viral_period": f"{pub_date[:7]} 热门期" if pub_date else time.strftime("%Y-%m 热门期"),
                "source_url": url,
                "audio_abs_path": str(dest_m4a),
                "duration_sec": float(rhythm.get("duration_sec") or info.get("duration") or 0.0),
                "bpm": int(rhythm.get("bpm") or 0),
                "beat_confidence": float(rhythm.get("beat_confidence") or 0.0),
                "beat_markers_sec": rhythm.get("beat_markers_sec") or [],
                "highlight_beats_sec": rhythm.get("highlight_beats_sec") or [],
                "energy_profile": rhythm.get("energy_profile") or [],
                "viral_start_sec": float(rhythm.get("viral_start_sec") or 0.0),
                "viral_end_sec": float(rhythm.get("viral_end_sec") or 0.0),
            },
        }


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
        return "L4", f"音画全息穿透：完整逐字稿（{clean_len} 字）+ {kf_count} 张语义/场景对齐关键帧"
    if clean_len >= 20:
        if is_talking_head:
            return "L3", f"纯口播智能短路：完整逐字稿（{clean_len} 字）+ 1 张代表帧"
        return "L3", f"音文深度穿透：完整逐字稿（{clean_len} 字）"
    if kf_count >= 2:
        return "L2", f"视觉关键帧穿透：无口播音频，已提取 {kf_count} 张高价值画面关键帧"
    if kf_count == 1:
        return "L2", "视觉单帧穿透：仅提取 1 张代表画面（无可用语音）"
    return "L1", "轻量元数据降级：未能提取有效音画流"


def main():
    parser = argparse.ArgumentParser(description="ClipVault 2.1 Multi-Signal Video Penetration Engine")
    parser.add_argument("--video", default="", help="本地视频文件路径 (.mp4/.mov/.mkv)")
    parser.add_argument("--slides-dir", default="", help="图文轮播笔记/长文配图目录")
    parser.add_argument("--article-text-file", default="", help="抖音长文正文文本文件")
    parser.add_argument("--media-kind", default="video", choices=["video", "image_note", "article"])
    parser.add_argument("--video-key", required=True, help="唯一键（用于归档关键帧子目录）")
    parser.add_argument("--media-root", required=True, help="ClipVault data/media 根目录")
    parser.add_argument("--pack-out", default="", help="穿透包输出 JSON 路径")
    parser.add_argument("--max-frames", type=int, default=0, help="最多抽取关键帧数（0=按时长自动自适应）")
    parser.add_argument("--contact-sheet", action="store_true", default=True, help="合成 AI 宫格拼图")
    parser.add_argument("--no-contact-sheet", action="store_true", help="禁用宫格拼图")
    parser.add_argument("--whisper-model", default="small", help="faster-whisper 模型名")
    parser.add_argument("--skip-whisper", action="store_true", help="跳过音频转写（仅视觉穿透）")
    parser.add_argument("--mode", choices=["standard", "deep"], default="standard", help="穿透精度模式")
    parser.add_argument("--delete-source", action="store_true", help="穿透完成后删除临时原视频释放硬盘")
    parser.add_argument("--save-video", action="store_true", help="保留原视频到 media 目录")
    # Agent-driven precision extraction mode
    parser.add_argument("--extract-only", action="store_true", help="仅按指定时间点或重新跑多信号抽帧（不重跑 Whisper）")
    parser.add_argument("--timestamps", default="", help="Agent 指定的精确时间点（逗号分隔，如 00:15,00:48,01:25）")
    parser.add_argument("--captions-json", default="", help="与 --timestamps 对应的自定义说明数组 JSON")
    parser.add_argument("--transcript-file", default="", help="可选：已有 [MM:SS] 逐字稿文件，用于 --extract-only 免重跑 Whisper 语义对齐")
    parser.add_argument("--capture-at", type=float, default=-1.0, help="快速截取单帧时间点（秒），±0.25s 选最清晰帧")
    parser.add_argument("--caption", default="", help="与 --capture-at 配套的画面说明")
    parser.add_argument("--jitter-sec", type=float, default=1.2, help="定点抽帧防糊帧微调窗口半径（秒，默认 1.2）")
    parser.add_argument("--extract-music", action="store_true", help="仅提取独立音轨 audio.m4a 与节拍/能量波形分析")
    parser.add_argument("--with-music", action="store_true", help="常规全量穿透时顺带提取独立音轨与节拍分析")
    parser.add_argument("--quick-music-url", default="", help="急穿透音乐：从视频链接极速直提完整原音频、真实曲名、BPM 与爆火高潮秒段")
    parser.add_argument("--music-out-dir", default="", help="急穿透音乐的输出目录")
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

    safe_key = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in args.video_key)[:64]
    media_root = Path(args.media_root)
    out_media_dir = media_root / safe_key

    ffmpeg_bin = find_binary("ffmpeg")
    ffprobe_bin = find_binary("ffprobe")
    probe = probe_video(ffprobe_bin, video_path) if has_video_file else {"duration": 0.0, "width": 0, "height": 0, "has_audio": False, "has_video": False}
    build_sheet = not args.no_contact_sheet

    # Fast URL-only Music Penetration mode (for ClipPro Hot Music Listening Deck)
    if args.quick_music_url:
        m_out = Path(args.music_out_dir) if args.music_out_dir else (media_root / "_quick_music")
        qres = quick_penetrate_music_url(ffmpeg_bin, ffprobe_bin, args.quick_music_url.strip(), m_out)
        qres["elapsed_sec"] = round(time.time() - t0, 2)
        print(json.dumps(qres, ensure_ascii=False))
        sys.exit(0 if qres.get("ok") else 1)

    # Ultra-fast dedicated mode: extract independent audio.m4a + BPM/beat/energy profile
    if args.extract_music:
        if not has_video_file:
            print(json.dumps({"ok": False, "error": "本地视频文件不存在，无法提取音轨"}, ensure_ascii=False))
            sys.exit(1)
        mres = extract_music_and_beats(ffmpeg_bin, ffprobe_bin, video_path, out_media_dir, safe_key)
        mres["elapsed_sec"] = round(time.time() - t0, 2)
        print(json.dumps(mres, ensure_ascii=False))
        sys.exit(0 if mres.get("ok") else 1)

    # Ultra-fast single frame capture mode (used by in-app "+ 截当前帧" button)
    if args.capture_at is not None and args.capture_at >= 0:
        if not has_video_file or not probe["has_video"]:
            print(json.dumps({"ok": False, "error": "本地视频文件不存在或无可用视频流"}, ensure_ascii=False))
            sys.exit(1)
        cap = cv2.VideoCapture(str(video_path))
        if not cap.isOpened():
            print(json.dumps({"ok": False, "error": "无法打开本地视频文件"}, ensure_ascii=False))
            sys.exit(1)
        dur = probe["duration"]
        t_req = min(max(0.05, float(args.capture_at)), max(0.05, dur - 0.1)) if dur > 0 else max(0.05, float(args.capture_at))
        best = None
        for off in (0.0, -0.25, 0.25):
            tp = t_req + off
            if tp < 0.05 or (dur > 0 and tp > dur - 0.08):
                continue
            cap.set(cv2.CAP_PROP_POS_MSEC, tp * 1000.0)
            ok, fr = cap.read()
            if not ok or fr is None:
                continue
            m = score_frame_visual(fr)
            cand_sc = m["score"] + (6.0 if off == 0.0 else 0.0)
            if best is None or cand_sc > best["total_score"]:
                best = {"t": tp, "frame": fr, **m, "total_score": cand_sc}
        cap.release()
        if best is None:
            print(json.dumps({"ok": False, "error": "未能读取当前时刻画面"}, ensure_ascii=False))
            sys.exit(1)
        out_media_dir.mkdir(parents=True, exist_ok=True)
        ts_label = format_ts(best["t"])
        pil_img = Image.fromarray(cv2.cvtColor(best["frame"], cv2.COLOR_BGR2RGB))
        if pil_img.width > 1280:
            ratio = 1280.0 / float(pil_img.width)
            pil_img = pil_img.resize((1280, max(1, int(pil_img.height * ratio))), Image.Resampling.LANCZOS)
        stamped = burn_timestamp_badge(pil_img.copy(), ts_label, 0)
        fname = f"frame_pin_{ts_label.replace(':', '-')}.jpg"
        fpath = out_media_dir / fname
        stamped.save(fpath, format="JPEG", quality=88, optimize=True)
        frame_obj = {
            "timestamp": ts_label,
            "seconds": round(float(best["t"]), 1),
            "src": f"/api/media/{safe_key}/{fname}",
            "abs_path": str(fpath),
            "caption": str(args.caption or f"手动精截关键帧 ({ts_label})").strip()[:60],
        }
        print(json.dumps({"ok": True, "frame": frame_obj, "elapsed_sec": round(time.time() - t0, 2)}, ensure_ascii=False))
        sys.exit(0)

    # Fast dedicated mode: Agent-driven precision timestamp frame extraction!
    if args.extract_only:
        if not has_video_file or not probe["has_video"]:
            print(json.dumps({"ok": False, "error": "本地视频文件不存在或无可用视频流，无法抽帧"}, ensure_ascii=False))
            sys.exit(1)
        ts_list = [x.strip() for x in re.split(r"[,，\s]+", args.timestamps or "") if x.strip()]
        cap_list = []
        if args.captions_json:
            try:
                parsed_caps = json.loads(args.captions_json)
                if isinstance(parsed_caps, list):
                    cap_list = [str(x or "") for x in parsed_caps]
            except Exception:
                pass
        if ts_list:
            ex = extract_frames_at_timestamps(
                video_path=video_path,
                duration=probe["duration"],
                timestamps_raw=ts_list,
                captions_raw=cap_list,
                out_media_dir=out_media_dir,
                media_rel_prefix=safe_key,
                jitter_sec=max(0.0, min(3.0, args.jitter_sec)),
                build_contact_sheet=build_sheet,
                mode="deep",
            )
        else:
            tr_segments = (
                parse_transcript_file_to_segments(Path(args.transcript_file), probe["duration"])
                if args.transcript_file
                else []
            )
            vf = extract_smart_keyframes(
                video_path=video_path,
                duration=probe["duration"],
                max_frames=args.max_frames,
                out_media_dir=out_media_dir,
                media_rel_prefix=safe_key,
                build_contact_sheet=build_sheet,
                mode=args.mode,
                transcript_segments=tr_segments,
            )
            ex = {
                "ok": len(vf["keyframes"]) > 0,
                "duration_sec": round(probe["duration"], 1),
                "duration": format_ts(probe["duration"]) if probe["duration"] > 0 else "",
                **vf,
            }
        ex["elapsed_sec"] = round(time.time() - t0, 2)
        print(json.dumps(ex, ensure_ascii=False))
        sys.exit(0 if ex.get("ok") else 1)

    if not has_video_file and not has_slides_dir and not article_text:
        print(json.dumps({"ok": False, "error": "缺少可穿透的本地视频/图文/长文输入"}, ensure_ascii=False))
        sys.exit(1)

    # 1. ASR FIRST! So keyframe extraction knows WHERE the speaker explains high-value points!
    if args.skip_whisper or not has_video_file or not probe["has_audio"]:
        asr = {"transcript": "", "segments": [], "language": "", "device": "", "error": "" if not args.skip_whisper else "skip_whisper"}
    else:
        asr = transcribe_audio(ffmpeg_bin, video_path, args.whisper_model)

    # 2. Multi-signal keyframe extraction (PySceneDetect + Transcript Semantic Alignment + 5-Signal Scoring)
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
            transcript_segments=asr.get("segments") or [],
        )
    else:
        vf = {"keyframes": [], "contact_sheet_rel": "", "contact_sheet_abs": "", "is_talking_head": False, "unique_scenes": 0, "best_cover_index": 1, "frame_budget": 0}

    final_transcript = asr["transcript"]
    if article_text:
        prefix = f"【抖音长文正文】\n{article_text}"
        final_transcript = f"{prefix}\n\n{final_transcript}".strip() if final_transcript else prefix

    extracted_music = None
    if args.with_music and has_video_file and probe["has_audio"]:
        try:
            mres = extract_music_and_beats(ffmpeg_bin, ffprobe_bin, video_path, out_media_dir, safe_key)
            if mres.get("ok"):
                extracted_music = mres.get("music_meta")
        except Exception:
            extracted_music = None

    level, note = determine_level(final_transcript, vf["keyframes"], vf["is_talking_head"], media_kind=args.media_kind)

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
        "unique_scenes": vf.get("unique_scenes", 0),
        "detected_shots": vf.get("detected_shots", 0),
        "transcript_anchors": vf.get("transcript_anchors", 0),
        "scene_engine": vf.get("scene_engine", ""),
        "frame_budget": vf.get("frame_budget", 0),
        "best_cover_index": vf.get("best_cover_index", 1),
        "penetration_level": level,
        "penetration_note": note,
        "keyframes": vf["keyframes"],
        "contact_sheet_path": vf["contact_sheet_rel"],
        "contact_sheet_abs": vf["contact_sheet_abs"],
        "local_video_path": local_video_rel,
        "transcript": final_transcript,
        "music_meta": extracted_music,
        "language": asr.get("language", ""),
        "asr_device": asr.get("device", ""),
        "asr_error": asr.get("error", ""),
        "deleted_source": deleted_source,
        "elapsed_sec": elapsed,
    }

    if args.pack_out:
        pack_out = Path(args.pack_out)
        pack_out.parent.mkdir(parents=True, exist_ok=True)
        pack_out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
