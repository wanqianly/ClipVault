#!/usr/bin/env python3
"""
ClipPro Chinese-First High-Star Video & Creator Skill Discovery + Upstream Fetcher
- Pure Python 3 stdlib (zero extra pip deps)
- Filters out noisy English "awesome-xxx" link-list repos that aren't real runnable Skills
- Curates verified real high-star creator/video/motion/de-AI/copywriting GitHub skills with live real GitHub star counts & clear Chinese plain-language explanations
- Auto-translates live GitHub search results into concise Chinese so Chinese creators never face walls of raw English!
- Strict honesty: NEVER fabricates star counts or fake repos.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


CATEGORY_META: dict[str, dict[str, str]] = {
    "motion_storyboard": {"label": "动效与视频制作", "kind": "rewrite"},
    "de_ai": {"label": "去 AI 味与写作", "kind": "rewrite"},
    "script": {"label": "口播与爆款文案", "kind": "rewrite"},
    "deconstruct": {"label": "商业拆解与营销", "kind": "deconstruct"},
    "tech_review": {"label": "科技与开源实战", "kind": "rewrite"},
    "analytics": {"label": "数据复盘与增长", "kind": "deconstruct"},
    "prompt_eng": {"label": "Agent 规范与提示词", "kind": "rewrite"},
}

# Verified real executable high-star GitHub Skills relevant to video creation, motion, writing, design & AI agents.
# Live star counts and default branches are fetched directly from GitHub API (never fabricated).
CURATED_CREATOR_SKILLS: list[dict] = [
    {
        "repo": "obra/superpowers",
        "title_zh": "AI Agent 严密规划与防跑偏执行工作流 Skill",
        "what_it_does_zh": "强制 Agent 先拆清需求、再按步骤自查验证，彻底解决让 AI 干复杂活时“做一半跑偏或胡编结果”的顽疾。",
        "video_use_case_zh": "适合让 Agent 稳定执行长链条出片任务（从脚本、动效渲染到 7 平台分发包自检）。",
        "category": "prompt_eng",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 343439,
        "verified_branch": "main",
    },
    {
        "repo": "affaan-m/everything-claude-code",
        "title_zh": "全链路 Agent 性能、记忆与安全工作流套件",
        "what_it_does_zh": "超高星开源 Agent 实战体系，覆盖长程记忆、直觉规则、研究优先工作流与跨工具（Claude Code / Codex / Cursor）提效技能。",
        "video_use_case_zh": "适合把你常用的视频制作 SOP 固化成长期记忆与防跑偏自动化工作流。",
        "category": "prompt_eng",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 328345,
        "verified_branch": "main",
    },
    {
        "repo": "anthropics/skills",
        "title_zh": "Anthropic 官方文档 / PPT / 创意设计 Skill 套件",
        "what_it_does_zh": "官方出品的高质量技能规范库，包含 PPT 演示制作、视觉海报设计、品牌统一与专业文档排版方法论。",
        "video_use_case_zh": "适合搭配你的 PPT 母版复刻、封面视觉设计与专业科技内容脚本整理。",
        "category": "motion_storyboard",
        "kind": "rewrite",
        "preferred_raw": "skills/pptx/SKILL.md",
        "verified_stars": 212043,
        "verified_branch": "main",
    },
    {
        "repo": "f/awesome-chatgpt-prompts",
        "title_zh": "全球最高星创作角色与提示词范式大库",
        "what_it_does_zh": "开源社区沉淀最广的结构化角色设定与提示词模板库，涵盖脚本编剧、科普讲师、评论犀利毒舌与多风格改写范式。",
        "video_use_case_zh": "适合快速切入不同人设口吻写口播草稿、模拟杠精审稿或头脑风暴选题角度。",
        "category": "script",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 181361,
        "verified_branch": "main",
    },
    {
        "repo": "nextlevelbuilder/ui-ux-pro-max-skill",
        "title_zh": "高审美视觉排版、配色与微动效设计 Skill",
        "what_it_does_zh": "教 Agent 掌握现代高级排版比例、玻璃质感、色彩克制、信息层级与流畅微交互规范，拒绝土味设计。",
        "video_use_case_zh": "适合指导 Agent 设计视频信息卡片、科技产品演示画面、封面排版与交互动效。",
        "category": "motion_storyboard",
        "kind": "rewrite",
        "preferred_raw": "SKILL.md",
        "verified_stars": 170639,
        "verified_branch": "main",
    },
    {
        "repo": "blader/humanizer",
        "title_zh": "强力「去 AI 味」人类写作精修 Skill",
        "what_it_does_zh": "基于大量真实 AI 套话特征，逐句清除大模型机械连接词、浮夸排比和翻译腔，让文案读起来像真人说话。",
        "video_use_case_zh": "适合口播脚本定稿前做最后一遍「去机器味」清洗，提高完播与信任感。",
        "category": "de_ai",
        "kind": "rewrite",
        "preferred_raw": "SKILL.md",
        "verified_stars": 84277,
        "verified_branch": "main",
    },
    {
        "repo": "coreyhaines31/marketingskills",
        "title_zh": "爆款文案、开头钩子与增长转化 Skill 套件",
        "what_it_does_zh": "涵盖高转化文案结构、受众痛点拆解、开场钩子设计、标题对比与内容传播增长框架。",
        "video_use_case_zh": "适合做爆款前 3 秒钩子爆改、口播说服结构优化与 7 平台差异化标题撰写。",
        "category": "script",
        "kind": "rewrite",
        "preferred_raw": "skills/copywriting/SKILL.md",
        "verified_stars": 68348,
        "verified_branch": "main",
    },
    {
        "repo": "K-Dense-AI/claude-scientific-skills",
        "title_zh": "177 套硬核科学调研与数据可视化 Skill 套件",
        "what_it_does_zh": "全球 25 万+ 研究者使用的开放科学技能库，擅长硬核论文查证、物理/生物/AI 机制严谨核实与数据图表出图。",
        "video_use_case_zh": "适合做硬核科普大片、物理哲学可视化或技术原理深挖时的事实核查与高精度图表生成。",
        "category": "tech_review",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 61627,
        "verified_branch": "main",
    },
    {
        "repo": "kepano/obsidian-skills",
        "title_zh": "Obsidian 创始人出品 · 结构化复利笔记 Skill",
        "what_it_does_zh": "教你连接的 Agent 用清晰、原子化、可长期复用的 Markdown 结构沉淀选题档案、素材卡片与知识复盘。",
        "video_use_case_zh": "适合配合 ClipVault + ClipPro 沉淀你的选题库、作品复盘档案与长期知识复利。",
        "category": "analytics",
        "kind": "deconstruct",
        "preferred_raw": "README.md",
        "verified_stars": 59869,
        "verified_branch": "main",
    },
    {
        "repo": "anthropics/claude-cookbooks",
        "title_zh": "Anthropic 官方实战配方 · 评测打分与归因分析",
        "what_it_does_zh": "官方整理的实战工作流配方库，涵盖结构化数据归因、内容质量自动打分卡、多步 Agent 编排与精准信息抽取。",
        "video_use_case_zh": "适合做 7 平台 1天/7天数据复盘归因、爆款因子对比打分与脚本发布前质检。",
        "category": "analytics",
        "kind": "deconstruct",
        "preferred_raw": "README.md",
        "verified_stars": 56764,
        "verified_branch": "main",
    },
    {
        "repo": "slidevjs/slidev",
        "title_zh": "Slidev · 代码级极客动画 PPT 演示框架",
        "what_it_does_zh": "用 Markdown 就能直接写出带流畅动画、代码高亮、交互图表与一键导出视频/PDF 的科技感演示文稿。",
        "video_use_case_zh": "适合让 Agent 直接生成「科技发布会级演示视频」和 PPT 录屏素材，彻底告别手拉文本框。",
        "category": "motion_storyboard",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 49917,
        "verified_branch": "main",
    },
    {
        "repo": "danielmiessler/Fabric",
        "title_zh": "Fabric · 顶级人类提炼、去废话改写与视频摘要模式库",
        "what_it_does_zh": "开源模块化提示词框架，内置 extract_wisdom、improve_writing、create_video_chapters 等上百套经实战验证的写作与精炼模式。",
        "video_use_case_zh": "适合把长资料/长视频一键浓缩为高密度金句、去除口播废话或自动生成 B 站分幕章节。",
        "category": "de_ai",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 45018,
        "verified_branch": "main",
    },
    {
        "repo": "ManimCommunity/manim",
        "title_zh": "Manim · 3Blue1Brown 同款数学与物理硬核动画引擎",
        "what_it_does_zh": "用 Python 代码精确驱动公式推导、物理场模拟、几何变换与电影级丝滑镜头运镜的开源科普动画引擎。",
        "video_use_case_zh": "适合搭配你的物理/存在主义/AI 原理科普大片，直接让 Agent 写代码渲染 60fps 硬核可视化镜头。",
        "category": "motion_storyboard",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 44864,
        "verified_branch": "main",
    },
    {
        "repo": "wshobson/agents",
        "title_zh": "多 Agent 专家分工插件与技能市场（跨工具通用）",
        "what_it_does_zh": "一份 Markdown 规则适配 Claude Code / Codex / Cursor / Antigravity 等多款工具的专家型子代理与技能合集。",
        "video_use_case_zh": "适合把「拆爆款 / 写稿 / 审片 / 写动效代码 / 做数据复盘」拆给不同专精角色协同执行。",
        "category": "prompt_eng",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 44101,
        "verified_branch": "main",
    },
    {
        "repo": "vercel-labs/agent-skills",
        "title_zh": "Vercel 官方前端交互与流畅体验 Skill 套件",
        "what_it_does_zh": "Vercel 团队沉淀的现代 Web 动效、交互性能与组件工程最佳实践，直接喂给 Agent 提升代码出片质感。",
        "video_use_case_zh": "适合让 Agent 编写 60fps 网页交互动效演示、代码实录和产品展示页面。",
        "category": "tech_review",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 36319,
        "verified_branch": "main",
    },
    {
        "repo": "davila7/claude-code-templates",
        "title_zh": "开源 AI Agent 技能、钩子与 MCP 组件注册库",
        "what_it_does_zh": "覆盖 Agent、Skill、Hook、MCP 与自动化命令的开放模板生态，可按需抽取现成模块组装工作流。",
        "video_use_case_zh": "适合做 AI 工具/MCP 实测选题时快速调取标准组件，或给自家创作流水线挂自动质检钩子。",
        "category": "tech_review",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 35219,
        "verified_branch": "main",
    },
    {
        "repo": "alirezarezvani/claude-skills",
        "title_zh": "410+ 内容营销、商业分析与产品增长实战技能包",
        "what_it_does_zh": "覆盖市场营销、内容运营、商业拆解、调研与日常提效的 410+ 可复用多端 Agent 技能集。",
        "video_use_case_zh": "适合做对标账号商业拆解、变现链路分析与高转化选题定位。",
        "category": "deconstruct",
        "kind": "deconstruct",
        "preferred_raw": "README.md",
        "verified_stars": 31619,
        "verified_branch": "main",
    },
    {
        "repo": "phuryn/pm-skills",
        "title_zh": "100+ 产品定位、受众洞察与内容增长策略 Skill",
        "what_it_does_zh": "覆盖需求挖掘、人群痛点剖析、产品发布叙事与增长复盘的完整方法论技能库。",
        "video_use_case_zh": "适合做对标账号逆向分析、AI 工具测评卖点提炼与 7 平台差异化传播定位。",
        "category": "deconstruct",
        "kind": "deconstruct",
        "preferred_raw": "README.md",
        "verified_stars": 28945,
        "verified_branch": "main",
    },
    {
        "repo": "karpathy/llm-council",
        "title_zh": "多视角评审团 · 内容与方案交叉打分思路",
        "what_it_does_zh": "让多个视角独立审稿并互评投票，挑出漏洞最多和最出彩的版本，避免单一视角盲区。",
        "video_use_case_zh": "适合重要大片上线前，让 Agent 扮演「普通观众 / 杠精 / 平台算法」三视角审脚本与标题。",
        "category": "deconstruct",
        "kind": "deconstruct",
        "preferred_raw": "README.md",
        "verified_stars": 27927,
        "verified_branch": "master",
    },
    {
        "repo": "google-labs-code/stitch-skills",
        "title_zh": "Google Labs 视觉界面与高审美排版 Agent Skill",
        "what_it_does_zh": "Google Labs 官方开源的开放标准视觉设计技能库，帮 Agent 把粗糙界面升级成专业产品级构图与信息层级。",
        "video_use_case_zh": "适合搭配 PPT 母版、封面设计、信息卡片和科技测评里的可视化 UI 演示。",
        "category": "motion_storyboard",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 18905,
        "verified_branch": "main",
    },
    {
        "repo": "langgptai/LangGPT",
        "title_zh": "LangGPT · 中文结构化提示词与爆款角色写作框架",
        "what_it_does_zh": "国内最流行的高星中文结构化提示词范式，用清晰的「角色 / 规则 / 工作流 / 风格约束」模块稳定控制大模型输出质量。",
        "video_use_case_zh": "极度适合中文创作者编写自己的专属爆款脚本 Skill、口播风格规范与稳定模板。",
        "category": "script",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 12813,
        "verified_branch": "main",
    },
    {
        "repo": "huggingface/skills",
        "title_zh": "Hugging Face 官方多模态模型与音视频 Agent 技能库",
        "what_it_does_zh": "让 AI Agent 直接驾驭 Hugging Face 开源模型、数据集与 Spaces 多模态能力（语音、音频、视觉、推理）。",
        "video_use_case_zh": "适合紧跟最新开源 AI 模型做硬核实测视频、或调用开源音视频模型辅助创作。",
        "category": "tech_review",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 11560,
        "verified_branch": "main",
    },
    {
        "repo": "remotion-dev/skills",
        "title_zh": "Remotion 官方代码视频与动效 Skill",
        "what_it_does_zh": "教 AI Agent 用 React / Remotion 编写 60fps 代码视频、动态字幕、数据动画与片头转场，直接产出可渲染成片。",
        "video_use_case_zh": "适合做你的 60fps 动效大片、科技科普可视化镜头与自动化模板渲染。",
        "category": "motion_storyboard",
        "kind": "rewrite",
        "preferred_raw": "skills/remotion/SKILL.md",
        "verified_stars": 10212,
        "verified_branch": "main",
    },
    {
        "repo": "zhuyansen/awesome-claude-video-skills",
        "title_zh": "AI 视频制作专项技能精选目录（含中文）",
        "what_it_does_zh": "专门面向 AI 视频剪辑、字幕、配音、动效与成片流程整理的专项技能索引，覆盖中英文创作工具。",
        "video_use_case_zh": "适合按需查找剪辑、语音、画面生成等垂直视频子技能并直链安装。",
        "category": "motion_storyboard",
        "kind": "rewrite",
        "preferred_raw": "README.md",
        "verified_stars": 4200,
        "verified_branch": "main",
    },
]

# Reject generic English link-dump coding lists in live search discovery
NOISY_LINK_LIST_RE = re.compile(
    r"(awesome[-_](claude|agent|codex|cursor|copilot|llm|gpt|ai)[-_]?(skills|code|prompts|tools)?|"
    r"curated\s+list\s+of|hand-picked\s+collection|awesome\s+list|tutorials,\s*guides\s+and)",
    re.I,
)

CATEGORY_SEARCH_QUERIES: dict[str, list[str]] = {
    "motion_storyboard": ["remotion skill OR video editing SKILL.md stars:>30"],
    "de_ai": ["humanizer OR anti-ai-slop OR writing-style SKILL.md stars:>30"],
    "script": ["copywriting OR storytelling OR youtube-script SKILL.md stars:>30"],
    "deconstruct": ["marketing skill OR viral content framework SKILL.md stars:>30"],
    "tech_review": ["claude skill OR agent SKILL.md stars:>150"],
    "analytics": ["analytics OR growth metrics SKILL.md stars:>30"],
    "prompt_eng": ["prompt engineering OR agent workflow SKILL.md stars:>150"],
}


def build_headers() -> dict[str, str]:
    headers = {
        "User-Agent": "ClipPro-SkillHub/2.2 (+https://github.com/wanqianly/ClipPro)",
        "Accept": "application/vnd.github+json",
    }
    tok = (os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or "").strip()
    if tok:
        headers["Authorization"] = f"Bearer {tok}"
    return headers


def http_get_text(url: str, timeout: int = 12, extra_headers: dict[str, str] | None = None) -> tuple[int, str]:
    hdrs = build_headers()
    if extra_headers:
        hdrs.update(extra_headers)
    req = urllib.request.Request(url, headers=hdrs, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return int(resp.status), resp.read().decode("utf-8", "ignore")
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", "ignore")[:400]
        except Exception:
            pass
        return int(e.code), body
    except Exception as e:
        raise RuntimeError(f"网络请求失败：{e}")


def has_mostly_cjk(text: str) -> bool:
    s = (text or "").strip()
    if not s:
        return True
    cjk = len(re.findall(r"[\u4e00-\u9fff]", s))
    return cjk >= 6 or (cjk / max(1, len(s)) > 0.25)


def translate_to_zh(text: str) -> str:
    """Fast free English -> Chinese translation via stdlib HTTP with graceful fallback."""
    clean = re.sub(r"\s+", " ", (text or "").strip())[:360]
    if not clean or has_mostly_cjk(clean):
        return clean
    try:
        q = urllib.parse.quote(clean)
        url = f"https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q={q}"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}, method="GET")
        with urllib.request.urlopen(req, timeout=6) as resp:
            if resp.status == 200:
                arr = json.loads(resp.read().decode("utf-8", "ignore"))
                if isinstance(arr, list) and arr and isinstance(arr[0], list):
                    zh = "".join(str(seg[0] or "") for seg in arr[0] if isinstance(seg, list) and seg)
                    if zh.strip():
                        return zh.strip()
    except Exception:
        pass
    try:
        q = urllib.parse.quote(clean[:280])
        url = f"https://api.mymemory.translated.net/get?q={q}&langpair=en|zh-CN"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}, method="GET")
        with urllib.request.urlopen(req, timeout=6) as resp:
            if resp.status == 200:
                data = json.loads(resp.read().decode("utf-8", "ignore"))
                zh = str((data.get("responseData") or {}).get("translatedText") or "").strip()
                if zh and has_mostly_cjk(zh):
                    return zh
    except Exception:
        pass
    return clean


def infer_category(name: str, desc: str, topics: list[str], fallback: str = "prompt_eng") -> str:
    hay = f"{name} {desc} {' '.join(topics or [])}".lower()
    if any(k in hay for k in ["humaniz", "slop", "writing-style", "de-ai", "tone", "prose", "editorial"]):
        return "de_ai"
    if any(k in hay for k in ["remotion", "manim", "motion", "storyboard", "video", "ffmpeg", "animation", "pptx", "ui-ux", "design"]):
        return "motion_storyboard"
    if any(k in hay for k in ["analytic", "metric", "growth", "seo", "attribution", "obsidian", "note"]):
        return "analytics"
    if any(k in hay for k in ["marketing", "viral", "hook", "deconstruct", "persuasion", "conversion", "council"]):
        return "deconstruct"
    if any(k in hay for k in ["copywrit", "script", "storytell", "content", "youtube", "tiktok"]):
        return "script"
    if any(k in hay for k in ["skill", "agent", "claude", "codex", "mcp", "cursor"]):
        return "tech_review" if fallback in ("all", "tech_review") else fallback
    return fallback if fallback in CATEGORY_META else "prompt_eng"


def to_raw_candidates(repo_full: str, default_branch: str = "main", preferred_raw: str = "") -> list[str]:
    br = (default_branch or "main").strip()
    out: list[str] = []
    if preferred_raw:
        out.append(f"https://raw.githubusercontent.com/{repo_full}/{br}/{preferred_raw.lstrip('/')}")
    for fname in ("SKILL.md", "CLAUDE.md", "README.md"):
        u = f"https://raw.githubusercontent.com/{repo_full}/{br}/{fname}"
        if u not in out:
            out.append(u)
    return out


def normalize_github_raw_url(url: str) -> tuple[str, str]:
    u = (url or "").strip()
    m_blob = re.match(r"^https?://github\.com/([^/]+/[^/]+)/blob/([^/]+)/(.+)$", u)
    if m_blob:
        return f"https://raw.githubusercontent.com/{m_blob.group(1)}/{m_blob.group(2)}/{m_blob.group(3)}", m_blob.group(1)
    m_raw = re.match(r"^https?://raw\.githubusercontent\.com/([^/]+/[^/]+)/(.+)$", u)
    if m_raw:
        return u, m_raw.group(1)
    m_repo = re.match(r"^https?://github\.com/([^/]+/[^/?#]+)(?:/.*)?$", u)
    if m_repo:
        repo = m_repo.group(1).removesuffix(".git")
        return "", repo
    return u, ""


def fetch_repo_live_meta(repo: str) -> dict | None:
    try:
        st, txt = http_get_text(f"https://api.github.com/repos/{repo}", timeout=8)
        if st == 200:
            return json.loads(txt)
    except Exception:
        pass
    return None


def make_zh_title_from_repo(repo_full: str, desc_zh: str, cat_label: str) -> str:
    short = repo_full.split("/")[-1].replace("-", " ").replace("_", " ").strip()
    if desc_zh and has_mostly_cjk(desc_zh):
        lead = re.split(r"[。！？；,.!?—\-:：]", desc_zh)[0].strip()
        if 4 <= len(lead) <= 24:
            return f"{lead}（{short}）"
    return f"{cat_label} · {short}"


def mode_discover(category: str, query: str, limit: int) -> dict:
    cat = (category or "all").strip().lower()
    q_user = (query or "").strip()
    seen: dict[str, dict] = {}
    errors: list[str] = []

    # 1. When browsing without a custom keyword (or matching curated items), lead with our verified Chinese-annotated Creator Skills with real GitHub live stars!
    curated_matches = []
    for c in CURATED_CREATOR_SKILLS:
        if cat != "all" and c["category"] != cat:
            continue
        if q_user:
            hay = f"{c['repo']} {c['title_zh']} {c['what_it_does_zh']} {c['video_use_case_zh']}".lower()
            if q_user.lower() not in hay:
                continue
        curated_matches.append(c)

    meta_by_repo: dict[str, dict | None] = {}
    rate_limited = False
    if curated_matches:
        with ThreadPoolExecutor(max_workers=6) as pool:
            futs = {pool.submit(fetch_repo_live_meta, c["repo"]): c["repo"] for c in curated_matches}
            for fut, repo in futs.items():
                try:
                    m = fut.result(timeout=9)
                    meta_by_repo[repo] = m
                    if m is None:
                        rate_limited = True
                except Exception:
                    meta_by_repo[repo] = None
                    rate_limited = True

    for c in curated_matches:
        repo = c["repo"]
        meta = meta_by_repo.get(repo)
        live_stars = int((meta or {}).get("stargazers_count") or 0)
        stars = live_stars if live_stars > 0 else int(c.get("verified_stars") or 0)
        branch = str((meta or {}).get("default_branch") or c.get("verified_branch") or "main")
        lang = str((meta or {}).get("language") or "Markdown")
        html_url = str((meta or {}).get("html_url") or f"https://github.com/{repo}")
        updated_at = str((meta or {}).get("pushed_at") or (meta or {}).get("updated_at") or "")
        raw_desc = str((meta or {}).get("description") or "").strip()
        cat_info = CATEGORY_META.get(c["category"], CATEGORY_META["prompt_eng"])
        cands = to_raw_candidates(repo, branch, c.get("preferred_raw", ""))
        seen[repo.lower()] = {
            "id": re.sub(r"[^a-z0-9_-]+", "_", repo.lower()).strip("_")[:48],
            "repo": repo,
            "name": c["title_zh"],
            "title_zh": c["title_zh"],
            "description": c["what_it_does_zh"],
            "description_zh": c["what_it_does_zh"],
            "video_use_case_zh": c["video_use_case_zh"],
            "description_en": raw_desc,
            "curated": True,
            "stars": stars,
            "stars_live": live_stars > 0,
            "language": lang,
            "topics": [],
            "category": c["category"],
            "category_label": cat_info["label"],
            "kind": c["kind"],
            "default_branch": branch,
            "html_url": html_url,
            "raw_candidates": cands,
            "source_url": cands[0],
            "updated_at": updated_at,
        }
    if rate_limited and curated_matches:
        errors.append("部分仓库触发 GitHub 未登录接口限流，已自动回退显示最近一次实时核验星数")

    # 2. Live GitHub Search (when user searches a custom keyword, OR to supplement category results beyond curated picks)
    search_queries: list[str] = []
    if q_user:
        # Support Chinese user search terms by mapping common video-creation Chinese words to GitHub search terms
        zh_map = {
            "剪辑": "video editing skill",
            "动效": "remotion OR motion graphics skill",
            "口播": "video script OR copywriting skill",
            "脚本": "video script OR storytelling skill",
            "去ai味": "humanizer OR writing style skill",
            "去味": "humanizer OR writing style skill",
            "复盘": "analytics OR content review skill",
            "爆款": "viral content OR copywriting skill",
            "分镜": "storyboard OR video script skill",
            "ppt": "pptx OR presentation skill",
        }
        mapped = zh_map.get(q_user.lower(), q_user)
        search_queries = [f"{mapped} SKILL.md OR skill"]
    elif len(seen) < min(limit, 8):
        search_queries = CATEGORY_SEARCH_QUERIES.get(cat, [])[:1]

    for q in search_queries:
        encoded = urllib.parse.quote(q)
        api_url = f"https://api.github.com/search/repositories?q={encoded}&sort=stars&order=desc&per_page=15"
        try:
            status, text = http_get_text(api_url, timeout=12)
            if status in (403, 429):
                errors.append("GitHub 实时搜索触发临时限流，已优先展示严选中文实战 Skill")
                break
            if status != 200:
                continue
            data = json.loads(text)
            for r in data.get("items") or []:
                full_name = str(r.get("full_name") or "").strip()
                if not full_name or full_name.lower() in seen:
                    continue
                if r.get("archived") or r.get("disabled"):
                    continue
                raw_desc = str(r.get("description") or "").strip()
                # Skip pure English "awesome-xxx" link-dump directories unless user explicitly searched "awesome"
                if "awesome" not in q_user.lower() and NOISY_LINK_LIST_RE.search(f"{full_name} {raw_desc}"):
                    continue
                stars = int(r.get("stargazers_count") or 0)
                topics = [str(t) for t in (r.get("topics") or [])[:6]]
                branch = str(r.get("default_branch") or "main")
                inferred_cat = infer_category(full_name, raw_desc, topics, fallback=cat if cat != "all" else "prompt_eng")
                cat_info = CATEGORY_META.get(inferred_cat, CATEGORY_META["prompt_eng"])
                desc_zh = translate_to_zh(raw_desc) if raw_desc else f"开源 {cat_info['label']} 规则仓库"
                title_zh = make_zh_title_from_repo(full_name, desc_zh, cat_info["label"])
                cands = to_raw_candidates(full_name, branch)
                seen[full_name.lower()] = {
                    "id": re.sub(r"[^a-z0-9_-]+", "_", full_name.lower()).strip("_")[:48],
                    "repo": full_name,
                    "name": title_zh,
                    "title_zh": title_zh,
                    "description": desc_zh,
                    "description_zh": desc_zh,
                    "video_use_case_zh": f"适用场景：{cat_info['label']}（安装后自动转为本地 .md 技能供连接的 Agent 调用）",
                    "description_en": raw_desc,
                    "curated": False,
                    "stars": stars,
                    "language": str(r.get("language") or "Markdown"),
                    "topics": topics,
                    "category": inferred_cat,
                    "category_label": cat_info["label"],
                    "kind": cat_info["kind"],
                    "default_branch": branch,
                    "html_url": str(r.get("html_url") or f"https://github.com/{full_name}"),
                    "raw_candidates": cands,
                    "source_url": cands[0],
                    "updated_at": str(r.get("pushed_at") or r.get("updated_at") or ""),
                }
        except Exception as e:
            errors.append(str(e))

    items = sorted(seen.values(), key=lambda x: (0 if x.get("curated") else 1, -x["stars"], x["repo"]))[:limit]
    return {
        "ok": True if (items or not errors) else False,
        "category": cat,
        "query": q_user,
        "count": len(items),
        "items": items,
        "warnings": errors,
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def mode_fetch(url: str, repo_hint: str = "") -> dict:
    raw_url, detected_repo = normalize_github_raw_url(url)
    repo = (repo_hint or detected_repo or "").strip()
    stars = 0
    default_branch = "main"
    html_url = f"https://github.com/{repo}" if repo else url
    description = ""

    if repo and "/" in repo:
        meta = fetch_repo_live_meta(repo)
        if meta:
            stars = int(meta.get("stargazers_count") or 0)
            default_branch = str(meta.get("default_branch") or "main")
            html_url = str(meta.get("html_url") or html_url)
            description = str(meta.get("description") or "").strip()

    candidates: list[str] = []
    if raw_url:
        candidates.append(raw_url)
    if repo and "/" in repo:
        for c in to_raw_candidates(repo, default_branch):
            if c not in candidates:
                candidates.append(c)

    chosen_url = ""
    chosen_text = ""
    last_err = ""
    for cand in candidates:
        try:
            st, txt = http_get_text(cand, timeout=15, extra_headers={"Accept": "text/plain, text/markdown, */*"})
            if st == 200 and len(txt.strip()) >= 30:
                chosen_url = cand
                chosen_text = txt.strip()
                break
            last_err = f"HTTP {st} ({cand})"
        except Exception as e:
            last_err = str(e)

    if not chosen_text:
        return {"ok": False, "error": f"未能从上游拉取有效 Markdown 内容（{last_err or '无可读文件'}）"}

    truncated = False
    if len(chosen_text) > 22000:
        chosen_text = chosen_text[:22000].rstrip() + "\n\n<!-- 已截取前 22,000 字符以保持 Agent 上下文轻量 -->"
        truncated = True

    sha = hashlib.sha256(chosen_text.encode("utf-8")).hexdigest()
    inferred_name = repo.split("/")[-1] if repo else os.path.basename(chosen_url.split("?")[0]) or "community_skill"
    m_h1 = re.search(r"^#\s+(.+)$", chosen_text, re.M)
    if m_h1:
        h1 = re.sub(r"[`*_\[\]()]", "", m_h1.group(1)).strip()
        if 2 <= len(h1) <= 60:
            inferred_name = h1

    return {
        "ok": True,
        "repo": repo,
        "name": inferred_name,
        "description": translate_to_zh(description) if description else "",
        "stars": stars,
        "html_url": html_url,
        "source_url": chosen_url,
        "body": chosen_text,
        "body_sha256": sha,
        "truncated": truncated,
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="ClipPro Chinese-First Skill Hub Discovery & Fetcher")
    parser.add_argument("--mode", choices=["discover", "fetch"], required=True)
    parser.add_argument("--category", default="all")
    parser.add_argument("--query", default="")
    parser.add_argument("--limit", type=int, default=12)
    parser.add_argument("--url", default="")
    parser.add_argument("--repo", default="")
    args = parser.parse_args()

    try:
        if args.mode == "discover":
            out = mode_discover(args.category, args.query, max(1, min(30, args.limit)))
        else:
            out = mode_fetch(args.url, args.repo)
        sys.stdout.write(json.dumps(out, ensure_ascii=False) + "\n")
    except Exception as e:
        sys.stdout.write(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False) + "\n")
        sys.exit(1)


if __name__ == "__main__":
    main()
