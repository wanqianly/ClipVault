#!/usr/bin/env python3
"""
ClipPro Compound Script & 5-Dimension Commercial Deconstruct Engine
- Pure Python 3 stdlib (zero extra pip deps)
- Reuses secure Gemini API key resolution from clippro_lyria_original.py
- Calls official Gemini Interactions API (gemini-3.5-flash) to:
    1. --mode deconstruct : 5-dimension commercial deconstruct (audience / trigger / structure / persuasion / conversion / skeleton)
    2. --mode rewrite     : Rewrite / refine script strictly applying chosen Skill + Expression DNA + ±10% word budget + user feedback
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request

from clippro_lyria_original import API_REVISION, API_URL, resolve_api_key

TEXT_MODEL = "gemini-3.5-flash"


def call_gemini_text(api_key: str, prompt: str, model: str = TEXT_MODEL, timeout: int = 90) -> str:
    payload = {
        "model": model,
        "input": prompt,
    }
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        API_URL,
        data=data,
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
            "Api-Revision": API_REVISION,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = json.loads(resp.read().decode("utf-8", "ignore"))
    except urllib.error.HTTPError as e:
        err_txt = ""
        try:
            err_txt = e.read().decode("utf-8", "ignore")[:400]
        except Exception:
            pass
        raise RuntimeError(f"Gemini API 返回 HTTP {e.code}：{err_txt or e.reason}")
    except Exception as e:
        raise RuntimeError(f"连接 Gemini API 失败：{e}")

    texts: list[str] = []
    for out in body.get("outputs") or []:
        if isinstance(out, dict):
            if out.get("type") == "text" and out.get("text"):
                texts.append(str(out["text"]))
            elif isinstance(out.get("content"), list):
                for part in out["content"]:
                    if isinstance(part, dict) and part.get("text"):
                        texts.append(str(part["text"]))
    merged = "\n".join(texts).strip()
    if not merged:
        raise RuntimeError("Gemini 未返回有效文本内容")
    return merged


def extract_json_object(raw: str) -> dict:
    s = (raw or "").strip()
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", s)
    if m:
        s = m.group(1).strip()
    start = s.find("{")
    end = s.rfind("}")
    if start >= 0 and end > start:
        try:
            obj = json.loads(s[start : end + 1])
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    return {}


def main() -> int:
    parser = argparse.ArgumentParser(description="ClipPro Script & Commercial Deconstruct Engine")
    parser.add_argument("--mode", required=True, choices=["deconstruct", "rewrite"])
    parser.add_argument("--payload-file", required=True)
    parser.add_argument("--key-file", default="")
    parser.add_argument("--model", default=TEXT_MODEL)
    args = parser.parse_args()

    t0 = time.time()
    api_key, key_source = resolve_api_key(args.key_file)
    if not api_key:
        print(json.dumps({"ok": False, "error": "未检测到 Gemini API Key（仍可使用 0 成本「一键发给外部 Agent」按钮免费完成）"}, ensure_ascii=False))
        return 1

    try:
        payload = json.loads(pathlib.Path(args.payload_file).read_text(encoding="utf-8"))
    except Exception as e:
        print(json.dumps({"ok": False, "error": f"读取输入任务失败：{e}"}, ensure_ascii=False))
        return 1

    title = str(payload.get("title") or "").strip()
    source_text = str(payload.get("source_transcript") or "").strip()
    skill_name = str(payload.get("skill_name") or "").strip()
    skill_body = str(payload.get("skill_body") or "").strip()
    dna_body = str(payload.get("dna_body") or "").strip()
    banned = payload.get("banned_phrases") or []
    deconstruct_5d = payload.get("deconstruct_5d") or {}
    current_draft = str(payload.get("draft_script") or "").strip()
    feedback = str(payload.get("feedback") or "").strip()
    de_ai = bool(payload.get("de_ai_enabled", True))
    source_words = int(payload.get("source_words") or 0)

    try:
        if args.mode == "deconstruct":
            prompt = f"""你是一位实战派爆款短视频操盘手与结构拆解专家。请严格执行以下拆解 Skill，对给定爆款内容做深度五维商业拆解，并只输出一个合法 JSON 对象（不要任何 Markdown 以外的闲聊）。

【拆解 Skill：{skill_name}】
{skill_body}

【目标选题 / 爆款标题】
{title}

【爆款原文 / 逐字稿 / 情报】
{source_text[:8000]}

请严格输出以下 JSON 结构（全部使用直白、犀利、可落地的中文，禁止空话套话）：
{{
  "audience": "人群洞察（精准命中哪类人的什么焦虑/渴望）",
  "trigger_scene": "触发场景（什么瞬间刷到前 3 秒会停下来）",
  "narrative_structure": "叙事结构（开场钩子 -> 痛点/悬念 -> 核心实证/反转 -> 收口节拍）",
  "persuasion_path": "情绪与传播诱因（为什么愿意点赞、收藏或转发）",
  "conversion_hook": "互动/转化收口（如何自然撬动评论或关注）",
  "one_line_skeleton": "一句话可复刻骨架公式（抽离题材，可直接套用到新选题）",
  "hook_candidates": ["3秒开场钩子备选1", "3秒开场钩子备选2", "3秒开场钩子备选3"]
}}"""
            raw = call_gemini_text(api_key, prompt, model=args.model)
            parsed = extract_json_object(raw)
            if not parsed:
                parsed = {
                    "audience": "",
                    "trigger_scene": "",
                    "narrative_structure": raw[:1200],
                    "persuasion_path": "",
                    "conversion_hook": "",
                    "one_line_skeleton": "",
                    "hook_candidates": [],
                }
            print(json.dumps({
                "ok": True,
                "mode": "deconstruct",
                "deconstruct_5d": parsed,
                "key_source": key_source,
                "elapsed_sec": round(time.time() - t0, 2),
            }, ensure_ascii=False))
            return 0

        # mode == "rewrite"
        word_rule = (
            f"参考原稿字数约为 {source_words} 字，请严格把改写后的成稿字数控制在 {int(source_words * 0.9)}–{int(source_words * 1.1)} 字以内（误差 ±10%）。"
            if source_words >= 40
            else "请控制成稿精炼紧凑，约 260–480 字，适合 60–120 秒高完播节奏。"
        )
        dna_block = (
            f"【个人表达 DNA 与去 AI 味红线（必须严格遵守）】\n{dna_body}\n严禁出现以下禁用词：{'、'.join(str(x) for x in banned[:30])}"
            if de_ai and dna_body
            else ""
        )
        dec_block = (
            f"【已完成的五维商业拆解】\n{json.dumps(deconstruct_5d, ensure_ascii=False, indent=2)}"
            if isinstance(deconstruct_5d, dict) and any(deconstruct_5d.values())
            else ""
        )
        draft_block = (
            f"【当前已有草稿（请在此基础上按修改意见精准打磨）】\n{current_draft[:8000]}"
            if current_draft
            else ""
        )
        fb_block = (
            f"【主人本轮具体修改意见（最高优先级，逐条落实）】\n{feedback}"
            if feedback
            else "请基于参考原稿骨架与拆解洞察，输出一版 100% 原创、查重体感低于 30%、直接可开拍/配音的高完播脚本。"
        )
        prompt = f"""你是我专属的短视频脚本精修合伙人。请直接输出最终可拍可念的纯净成稿（不要“好的没问题”等废话开场白）。

【创作 Skill：{skill_name}】
{skill_body}

{dna_block}

【字数与节奏硬红线】
{word_rule}

【作品标题 / 主题】
{title}

【参考爆款原文 / 素材情报】
{source_text[:7000] if source_text else '（无参考原稿，请按主题与 Skill 直接原创）'}

{dec_block}

{draft_block}

{fb_block}
"""
        rewritten = call_gemini_text(api_key, prompt, model=args.model)
        print(json.dumps({
            "ok": True,
            "mode": "rewrite",
            "draft_script": rewritten.strip(),
            "key_source": key_source,
            "elapsed_sec": round(time.time() - t0, 2),
        }, ensure_ascii=False))
        return 0
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
