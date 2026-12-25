#!/usr/bin/env python3
"""
ClipPro Live Video & Creator Trends Radar (Zero-Fake Real 2026 Multi-Platform Video-Making Boards)

Fetches authentic live creator charts across 7 reachable public boards (zero proxy, zero login):
  1. bili_popular  — B站全站飙升爆款视频 (real covers, play/like/fav-rate, rcmd_reason, bvid)
  2. bili_tech     — B站科技数码爆款榜 (rid=188)
  3. bili_know     — B站知识干货爆款榜 (rid=36)
  4. bili_film     — B站影视剪辑爆款榜 (rid=181)
  5. bili_ai       — B站热门 AI/效率工具飙升视频
  6. douyin_hot    — 抖音实时热点选题榜 (live heat value, video_count, cover, 爆/热/新 label)
  7. github_ai     — GitHub 今日飙升开源项目榜 (for tech/AI video creators turning hot repos into videos)
"""
import argparse
import base64
import concurrent.futures
import datetime
import html as html_lib
import json
import re
import sys
import time
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

BOARD_META = {
    "bili_popular": {"label": "B站全站飙升", "platform": "bilibili", "item_kind": "video"},
    "bili_tech": {"label": "B站科技数码榜", "platform": "bilibili", "item_kind": "video"},
    "bili_know": {"label": "B站知识干货榜", "platform": "bilibili", "item_kind": "video"},
    "bili_film": {"label": "B站影视剪辑榜", "platform": "bilibili", "item_kind": "video"},
    "bili_ai": {"label": "AI/效率工具热播", "platform": "bilibili", "item_kind": "video"},
    "douyin_hot": {"label": "抖音实时热点榜", "platform": "douyin", "item_kind": "topic"},
    "github_ai": {"label": "GitHub今日飙升榜", "platform": "github", "item_kind": "repo"},
}

DEFAULT_BOARDS = ["douyin_hot", "bili_popular", "bili_tech", "bili_know", "bili_film", "bili_ai", "github_ai"]


def http_get_text(url: str, headers=None, timeout: int = 10) -> str:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9", **(headers or {})},
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "ignore")


def http_get_json(url: str, headers=None, timeout: int = 10):
    return json.loads(http_get_text(url, headers=headers, timeout=timeout))


def fmt_duration(sec: int) -> str:
    s = max(0, int(sec or 0))
    m, r = divmod(s, 60)
    h, m = divmod(m, 60)
    if h > 0:
        return f"{h:02d}:{m:02d}:{r:02d}"
    return f"{m:02d}:{r:02d}"


def ts_to_date(ts) -> str:
    try:
        v = int(ts or 0)
        if v <= 0:
            return ""
        if v > 10_000_000_000:
            v = v / 1000.0
        return datetime.datetime.fromtimestamp(v).strftime("%Y-%m-%d")
    except Exception:
        return ""


def normalize_bili_video(it: dict, board: str, rank: int) -> dict:
    stat = it.get("stat") or {}
    view = int(stat.get("view") or 0)
    like = int(stat.get("like") or 0)
    fav = int(stat.get("favorite") or 0)
    coin = int(stat.get("coin") or 0)
    reply = int(stat.get("reply") or 0)
    bvid = str(it.get("bvid") or "").strip()
    dur = int(it.get("duration") or 0)
    pic = str(it.get("pic") or "").strip()
    if pic.startswith("http://"):
        pic = "https://" + pic[7:]
    elif pic.startswith("//"):
        pic = "https:" + pic
    fav_rate = round((fav / view) * 100, 2) if view > 0 else 0.0
    like_rate = round((like / view) * 100, 2) if view > 0 else 0.0
    rcmd = str((it.get("rcmd_reason") or {}).get("content") or it.get("tname") or "").strip()
    # Creator remake value score (real signals: rank + high fav_rate + strong play velocity + manageable length)
    score = 68 + max(0, 18 - rank) * 1.1 + min(12, fav_rate * 2.4) + (4 if view >= 500_000 else 0) + (3 if 30 <= dur <= 480 else 0)
    viral_score = int(round(min(99, max(62, score))))

    tags = []
    if rcmd:
        tags.append(rcmd[:16])
    if fav_rate >= 3.5:
        tags.append(f"高收藏 {fav_rate}%")
    elif like_rate >= 6.0:
        tags.append(f"高赞比 {like_rate}%")
    if view >= 1_000_000:
        tags.append("百万爆款")
    if 15 <= dur <= 240:
        tags.append("短平快易复刻")

    desc_clean = str(it.get("desc") or "").strip().replace("\n", " ")[:280]
    zh_why = (
        f"当前播放 {view:,}，收藏率 {fav_rate}%（{'干货留存极高，复刻价值拉满' if fav_rate >= 3.0 else '强传播热点，适合蹭流量节奏'}）"
        + (f" · 官方推荐语：{rcmd}" if rcmd else "")
    )
    zh_angle = (
        "重点拆解前 3 秒开场反差和信息密度，拆封它的 2 个高能片段直接送入 AI 拼装剪辑台改写成你的实测版"
        if fav_rate >= 3.0
        else "借鉴该爆款标题情绪与剪辑节奏，结合自己赛道案例做 60 秒精简提速版"
    )

    return {
        "uid": f"{board}:{bvid}",
        "board": board,
        "board_label": BOARD_META[board]["label"],
        "item_kind": "video",
        "platform": "bilibili",
        "rank": rank,
        "title": str(it.get("title") or "").strip(),
        "author": str((it.get("owner") or {}).get("name") or "").strip(),
        "cover_url": pic,
        "url": f"https://www.bilibili.com/video/{bvid}" if bvid else "",
        "external_id": bvid,
        "summary": desc_clean[:180],
        "duration_sec": dur,
        "duration_text": fmt_duration(dur),
        "published_at": ts_to_date(it.get("pubdate")),
        "hot_value": view,
        "like_count": like,
        "fav_count": fav,
        "comment_count": reply,
        "coin_count": coin,
        "fav_rate": fav_rate,
        "like_rate": like_rate,
        "viral_score": viral_score,
        "badge_text": rcmd or (f"#{rank} 飙升" if rank <= 3 else ""),
        "tags": list(dict.fromkeys(tags))[:4],
        "detail": {
            "zh_what": desc_clean or str(it.get("title") or "").strip(),
            "zh_category": BOARD_META[board]["label"],
            "zh_why_hot": zh_why,
            "zh_video_angle": zh_angle,
            "source": "auto",
        },
    }


def fetch_bili_popular(limit: int = 18) -> list:
    d = http_get_json("https://api.bilibili.com/x/web-interface/popular?ps=24&pn=1", headers={"Referer": "https://www.bilibili.com/"})
    lst = (d.get("data") or {}).get("list") or []
    return [normalize_bili_video(it, "bili_popular", i) for i, it in enumerate(lst[:limit], 1) if it.get("bvid")]


def fetch_bili_rank(rid: int, board: str, limit: int = 18) -> list:
    d = http_get_json(f"https://api.bilibili.com/x/web-interface/ranking/v2?rid={rid}&type=all", headers={"Referer": "https://www.bilibili.com/"})
    lst = (d.get("data") or {}).get("list") or []
    return [normalize_bili_video(it, board, i) for i, it in enumerate(lst[:limit], 1) if it.get("bvid")]


def fetch_bili_ai_videos(limit: int = 16) -> list:
    headers = {
        "Referer": "https://search.bilibili.com/",
        "Cookie": "buvid3=CLIPPRO-TRENDS-8F9A2B1C-1234-5678-9ABCinfoc",
    }
    now_ts = int(time.time())
    min_pub = now_ts - 210 * 86400
    merged = {}
    for kw in ["AI工具", "AI 视频 剪辑", "Claude Agent"]:
        try:
            q = urllib.parse.quote(kw)
            d = http_get_json(
                f"https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword={q}&order=totalrank&page_size=30",
                headers=headers,
            )
            for it in (d.get("data") or {}).get("result") or []:
                bv = str(it.get("bvid") or "").strip()
                pub = int(it.get("pubdate") or 0)
                play = int(it.get("play") or 0)
                if not bv or pub < min_pub or play < 3000:
                    continue
                if bv not in merged or play > int(merged[bv].get("play") or 0):
                    merged[bv] = it
        except Exception:
            continue
    lst = sorted(merged.values(), key=lambda x: int(x.get("play") or 0), reverse=True)
    out = []
    for i, it in enumerate(lst[:limit], 1):
        bvid = str(it.get("bvid") or "").strip()
        if not bvid:
            continue
        title = html_lib.unescape(re.sub(r"<[^>]+>", "", str(it.get("title") or ""))).strip()
        pic = str(it.get("pic") or "").strip()
        if pic.startswith("//"):
            pic = "https:" + pic
        elif pic.startswith("http://"):
            pic = "https://" + pic[7:]
        play = int(it.get("play") or 0)
        fav = int(it.get("favorites") or 0)
        like = int(it.get("like") or 0)
        dur_str = str(it.get("duration") or "0:00")
        parts = [int(x) for x in dur_str.split(":") if x.isdigit()]
        dur_sec = parts[0] * 60 + parts[1] if len(parts) == 2 else (parts[0] if parts else 0)
        fav_rate = round((fav / play) * 100, 2) if play > 0 else 0.0
        score = int(round(min(98, max(65, 70 + max(0, 16 - i) * 1.1 + min(12, fav_rate * 2.2)))))
        out.append(
            {
                "uid": f"bili_ai:{bvid}",
                "board": "bili_ai",
                "board_label": BOARD_META["bili_ai"]["label"],
                "item_kind": "video",
                "platform": "bilibili",
                "rank": i,
                "title": title,
                "author": str(it.get("author") or "").strip(),
                "cover_url": pic,
                "url": f"https://www.bilibili.com/video/{bvid}",
                "external_id": bvid,
                "summary": html_lib.unescape(str(it.get("description") or "").replace("\n", " "))[:180],
                "duration_sec": dur_sec,
                "duration_text": fmt_duration(dur_sec),
                "published_at": ts_to_date(it.get("pubdate")),
                "hot_value": play,
                "like_count": like,
                "fav_count": fav,
                "comment_count": int(it.get("review") or 0),
                "coin_count": 0,
                "fav_rate": fav_rate,
                "like_rate": round((like / play) * 100, 2) if play > 0 else 0.0,
                "viral_score": score,
                "badge_text": str(it.get("typename") or "AI爆款"),
                "tags": ["AI工具", f"收藏率 {fav_rate}%" if fav_rate > 0 else "热门点击"],
            }
        )
    return out


def fetch_douyin_hot(limit: int = 24) -> list:
    label_map = {1: "新", 2: "荐", 3: "热", 4: "爆", 5: "首发", 8: "独家"}
    out = []
    active_time = ""
    try:
        d = http_get_json(
            "https://www.douyin.com/aweme/v1/web/hot/search/list/?device_platform=webapp&aid=6383",
            headers={"Referer": "https://www.douyin.com/"},
        )
        data = d.get("data") or {}
        active_time = str(data.get("active_time") or "")
        wlist = data.get("word_list") or []
    except Exception:
        d = http_get_json("https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/")
        active_time = str(d.get("active_time") or "")
        wlist = d.get("word_list") or []

    for idx, w in enumerate(wlist[:limit], 1):
        word = str(w.get("word") or "").strip()
        if not word:
            continue
        hot_val = int(w.get("hot_value") or 0)
        vid_cnt = int(w.get("video_count") or 0)
        lbl = label_map.get(int(w.get("label") or 0), "")
        cov = ((w.get("word_cover") or {}).get("url_list") or [""])[0]
        score = int(round(min(99, max(68, 74 + max(0, 20 - idx) * 1.15 + (5 if lbl in ("爆", "热", "新") else 0)))))
        tags = ["抖音实时热榜"]
        if lbl:
            tags.append(f"官方标「{lbl}」")
        if vid_cnt > 0:
            tags.append(f"{vid_cnt} 条关联爆款")
        out.append(
            {
                "uid": f"douyin_hot:{word[:48]}",
                "board": "douyin_hot",
                "board_label": BOARD_META["douyin_hot"]["label"],
                "item_kind": "topic",
                "platform": "douyin",
                "rank": idx,
                "title": word,
                "author": "抖音实时热点",
                "cover_url": cov,
                "url": f"https://www.douyin.com/search/{urllib.parse.quote(word)}?type=video",
                "external_id": str(w.get("sentence_id") or idx),
                "summary": f"实时热度 {hot_val / 10000:.1f} 万" + (f" · 更新于 {active_time}" if active_time else ""),
                "duration_sec": 0,
                "duration_text": "",
                "published_at": active_time[:10] if active_time else datetime.datetime.now().strftime("%Y-%m-%d"),
                "hot_value": hot_val,
                "like_count": 0,
                "fav_count": 0,
                "comment_count": vid_cnt,
                "coin_count": 0,
                "fav_rate": 0.0,
                "like_rate": 0.0,
                "viral_score": score,
                "badge_text": lbl or f"TOP {idx}",
                "tags": tags[:4],
                "detail": {
                    "zh_what": f"抖音当前热榜第 {idx} 名焦点话题，实时热度 {hot_val / 10000:.1f} 万，关联 {vid_cnt} 条热播视频。",
                    "zh_category": "抖音实时借势热点",
                    "zh_why_hot": f"官方标注「{lbl or '飙升'}」，正处于流量上升期，强情绪/强讨论度。",
                    "zh_video_angle": "用「热点事件 + 你的专业/AI视角反常识解读」做 45 秒快评，前 3 秒直接抛核心悬念或实测结论。",
                    "source": "auto",
                },
            }
        )
    return out


_REPO_CATEGORY_RULES = [
    (
        ["computer-use", "computer use", "browser agent", "desktop agent", "gui agent", "noca"],
        "AI 操控电脑智能体",
        "让 AI 自动看屏幕、点鼠标、操作桌面软件和浏览器的自动化工具",
        "AI 提效玩家 / 自动化办公 / 独立开发者",
        "实拍 15 秒录屏：一句话让它自动操作桌面/浏览器干完活，开场直接上“以后不用自己点鼠标了”反差钩子",
    ),
    (
        ["skill", "skills", "claude code", "codex", "cursor", "awesome-agent", "harness", "coding agent", "multi-agent", "code review"],
        "AI 编程 / Agent 技能库",
        "给 Claude Code / Codex / Cursor 等 AI 编程助手装外挂的高复利技能包或评测框架",
        "程序员 / AI 编程重度用户 / 一人公司创业者",
        "挑里面最惊艳的 2 个 Skill 现场演示前后对比（不用前 vs 装上后），片尾送合集清单拉满收藏率",
    ),
    (
        ["trading", "quant", "stock", "crypto", "finance"],
        "AI 量化与交易智能体",
        "面向个人或研究者的 AI 辅助行情分析、策略回测与交易智能体工具",
        "投资观察者 / 量化极客 / 科技热点观众",
        "实测用 AI 跑一段历史行情回测，重点讲清“能帮你省去哪些盯盘分析”，同时合规标注非投资建议",
    ),
    (
        ["pentest", "vulnerability", "security", "scanner", "red team", "jailbreak", "garak"],
        "AI 安全 / 漏洞攻防",
        "专门给大模型或系统做自动化渗透测试、漏洞扫描与安全红队评测的开源神器",
        "网络安全工程师 / AI 应用开发者 / 极客",
        "演示用它 30 秒扫出大模型提示词注入或系统漏洞，强视觉冲击 + 科普企业级 AI 安全痛点",
    ),
    (
        ["distributed file", "filesystem", "inference", "training", "cuda", "kernel", "tensor", "llm engine", "3fs"],
        "大模型底层基础设施",
        "支撑大模型训练与推理的高性能存储/算力底层开源组件（硬核技术向）",
        "AI 工程师 / 硬核科技粉 / 架构师",
        "把硬核架构翻译成大白话比喻（比如给显卡修高速公路），讲清它为什么能让大模型更便宜更快",
    ),
    (
        ["reverse engineer", "api client", "scraper", "crawler", "extract"],
        "逆向 / 自动化数据接口",
        "自动分析网页接口并生成可直接调用的代码客户端，省去手写爬虫与抓包烦恼",
        "开发者 / 自动化折腾党 / 数据抓取玩家",
        "10 秒现场演示“输入一个网站，自动吐出可用 API 代码”，极客爽感拉满，收藏率会极高",
    ),
    (
        ["notepad", "meeting", "notes", "local-first", "private", "sqlite", "markdown", "knowledge"],
        "本地隐私 AI 效率工具",
        "数据完全留在本地电脑、不上传云端的 AI 笔记/会议记录或个人效率软件",
        "大学生 / 职场办公党 / 隐私敏感用户",
        "直击“免费本地运行 + 断网可用 + 不怕隐私泄露”三大痛点，1 分钟手把手演示安装和使用",
    ),
    (
        ["human model", "3d", "vision", "perception", "video", "audio", "speech", "tts", "music", "image"],
        "多模态 / 视觉音频 AI",
        "面向图像、3D 建模、视频或音视频理解与生成的开源多模态模型及生态工具",
        "设计师 / 视频创作者 / AIGC 玩家",
        "直接用实测生成前后画面做首屏 3 秒对比，视觉冲击力天然适合抖音/B站爆款",
    ),
    (
        ["ui", "ux", "css", "bootstrap", "frontend", "react", "design", "tailwind", "component"],
        "前端设计 / UI 效率神器",
        "快速构建高颜值网页界面与交互组件的前端开源框架或 AI 审美技能工具",
        "前端开发者 / 独立产品开发者 / Vibe Coding 玩家",
        "展示“同一句提示词，加了它之后网页颜值暴涨 10 倍”的前后分屏对比，极易出圈",
    ),
]


def _has_cjk(text: str) -> bool:
    return bool(re.search(r"[\u4e00-\u9fff]", text or ""))


def _polish_tech_zh(zh: str) -> str:
    if not zh:
        return ""
    replacements = [
        ("客服代表技能", "AI Agent 技能"),
        ("客服代表", "AI 智能体"),
        ("代理技能", "Agent 技能"),
        ("计算机使用代理", "电脑操控智能体"),
        ("个人交易代理", "个人交易智能体"),
        ("编码代理", "AI 编程智能体"),
        ("多代理开发", "多智能体协同开发"),
        ("线束", "运行框架 / Harness"),
        ("背带", "运行框架 / Harness"),
    ]
    out = zh
    for bad, good in replacements:
        out = out.replace(bad, good)
    return out


def _translate_en_to_zh_fast(text: str, timeout: float = 2.6) -> str:
    clean = re.sub(r"\s+", " ", str(text or "")).strip()
    if not clean or _has_cjk(clean):
        return clean
    try:
        q = urllib.parse.quote(clean[:360])
        url = f"https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q={q}"
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = json.loads(r.read().decode("utf-8", "ignore"))
        if isinstance(data, list) and data and isinstance(data[0], list):
            zh = "".join(str(seg[0] or "") for seg in data[0] if isinstance(seg, list) and seg)
            zh = _polish_tech_zh(re.sub(r"\s+", " ", zh).strip())
            if zh and _has_cjk(zh):
                return zh
    except Exception:
        pass
    try:
        q = urllib.parse.quote(clean[:300])
        url = f"https://api.mymemory.translated.net/get?q={q}&langpair=en|zh-CN"
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = json.loads(r.read().decode("utf-8", "ignore"))
        zh = _polish_tech_zh(str((data.get("responseData") or {}).get("translatedText") or "").strip())
        if zh and _has_cjk(zh) and "MYMEMORY WARNING" not in zh.upper():
            return zh
    except Exception:
        pass
    return ""


def enrich_github_repo_zh(repo: str, desc: str, lang: str, today_stars: int, total_stars: int, forks: int = 0) -> dict:
    hay = f"{repo} {desc} {lang}".lower()
    zh_category = "热门开源工具 / 框架"
    fallback_what = f"{repo.split('/')[-1]} 开源项目（{lang or '多语言'}），提供面向开发与效率场景的实用能力"
    zh_audience = "开发者 / AI 工具爱好者 / 科技内容创作者"
    zh_angle = "提炼它解决的 1 个高频痛点 + 15 秒真实跑通演示，结尾附上 GitHub 名称和避坑建议"

    for kws, cat, fb_what, aud, angle in _REPO_CATEGORY_RULES:
        if any(k in hay for k in kws):
            zh_category = cat
            fallback_what = fb_what
            zh_audience = aud
            zh_angle = angle
            break

    zh_desc = _translate_en_to_zh_fast(desc) if desc else ""
    if zh_desc:
        zh_what = zh_desc
    else:
        zh_what = f"{fallback_what}。" + (f"（原述：{desc[:110]}）" if desc else "")

    owner = repo.split("/")[0] if "/" in repo else ""
    famous_orgs = {
        "nvidia": "英伟达（NVIDIA）官方出品",
        "google": "谷歌（Google）官方出品",
        "google-research": "Google Research 官方研究开源",
        "deepseek-ai": "DeepSeek 官方硬核开源",
        "alibaba": "阿里巴巴官方开源",
        "openai": "OpenAI 官方开源",
        "microsoft": "微软官方开源",
        "meta": "Meta 官方开源",
        "anthropic": "Anthropic 官方开源",
    }
    org_hint = famous_orgs.get(owner.lower(), f"开源社区热门作者 {owner} 出品")
    hot_bits = []
    if today_stars > 0:
        hot_bits.append(f"今日暴涨 +{today_stars:,}⭐")
    if total_stars > 0:
        hot_bits.append(f"累计 {total_stars:,}⭐")
    if forks > 0:
        hot_bits.append(f"{forks:,} Forks")
    if lang:
        hot_bits.append(f"主力语言 {lang}")
    zh_why_hot = f"{org_hint}，{' · '.join(hot_bits) if hot_bits else '登上 GitHub 今日趋势榜'}。"

    return {
        "zh_what": zh_what,
        "zh_category": zh_category,
        "zh_why_hot": zh_why_hot,
        "zh_video_angle": zh_angle,
        "zh_audience": zh_audience,
        "en_desc": desc,
        "language": lang,
        "today_stars": today_stars,
        "total_stars": total_stars,
        "forks": forks,
        "source": "auto",
    }


def _extract_readme_points(md_text: str) -> tuple[str, list[str]]:
    """Extract clean human-readable intro paragraph + up to 5 real feature/usage highlights from a GitHub README."""
    cleaned = re.sub(r"```.*?```", "\n", md_text or "", flags=re.S)
    cleaned = re.sub(r"<!--.*?-->", " ", cleaned, flags=re.S)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = re.sub(r"!\[[^\]]*\]\([^)]+\)", " ", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)

    intro_lines: list[str] = []
    bullet_lines: list[str] = []
    skip_re = re.compile(
        r"^(license|mit|apache|contributing|acknowledg|star history|table of contents|sponsors?|badges?|"
        r"http|www\.|npm install|pip install|git clone|docker )",
        re.I,
    )
    for raw_ln in cleaned.splitlines():
        s = raw_ln.strip()
        if not s or len(s) < 16:
            continue
        if s.startswith("|") or s.startswith("---"):
            continue
        is_bullet = bool(re.match(r"^[-*+•]\s+", s)) or bool(re.match(r"^\d+\.\s+", s))
        text = re.sub(r"^[#>*\-+•\d.\s]+", "", s).strip()
        text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
        text = re.sub(r"`([^`]+)`", r"\1", text)
        text = re.sub(r"\s+", " ", text).strip()
        if len(text) < 18 or skip_re.search(text) or "shields.io" in text.lower():
            continue
        if is_bullet:
            if len(bullet_lines) < 5:
                bullet_lines.append(text[:170])
        else:
            if len(intro_lines) < 3 and not raw_ln.lstrip().startswith("#"):
                intro_lines.append(text[:220])
    intro = " ".join(intro_lines)[:440]
    return intro, bullet_lines


def fetch_github_repo_deep_detail(repo: str) -> dict:
    clean_repo = re.sub(r"^https?://github\.com/", "", str(repo or "").strip()).strip("/")
    if "/" not in clean_repo:
        raise ValueError("无效的 GitHub 仓库名，需为 owner/repo 格式")
    headers = {"Accept": "application/vnd.github+json", "User-Agent": UA}
    meta = {}
    try:
        meta = http_get_json(f"https://api.github.com/repos/{clean_repo}", headers=headers, timeout=10)
    except Exception:
        meta = {}

    desc = str(meta.get("description") or "").strip()
    lang = str(meta.get("language") or "").strip()
    stars = int(meta.get("stargazers_count") or 0)
    forks = int(meta.get("forks_count") or 0)
    topics = [str(t) for t in (meta.get("topics") or [])[:8]]
    homepage = str(meta.get("homepage") or "").strip()
    license_name = str(((meta.get("license") or {}).get("spdx_id")) or "").strip()

    readme_excerpt = ""
    raw_bullets: list[str] = []
    try:
        rm = http_get_json(f"https://api.github.com/repos/{clean_repo}/readme", headers=headers, timeout=10)
        raw_b64 = str(rm.get("content") or "")
        if raw_b64:
            md_text = base64.b64decode(raw_b64).decode("utf-8", "ignore")
            readme_excerpt, raw_bullets = _extract_readme_points(md_text)
    except Exception:
        pass

    base_detail = enrich_github_repo_zh(clean_repo, desc, lang, 0, stars, forks)
    zh_readme = _translate_en_to_zh_fast(readme_excerpt, timeout=4.0) if readme_excerpt else ""
    zh_highlights: list[str] = []
    for b in raw_bullets[:5]:
        zb = _translate_en_to_zh_fast(b, timeout=3.0) if not _has_cjk(b) else b
        zh_highlights.append(zb or b)

    # Upgrade zh_what with REAL translated README intro when GitHub description was missing or too cryptic!
    if zh_readme and (not desc or len(desc) < 42 or len(str(base_detail.get("zh_what") or "")) < 26):
        first_sentence = re.split(r"[。！？\n]", zh_readme)[0].strip()
        if len(first_sentence) >= 12:
            base_detail["zh_what"] = f"{first_sentence}。"

    base_detail.update(
        {
            "topics": topics,
            "homepage": homepage,
            "license": license_name,
            "readme_excerpt": zh_readme or readme_excerpt,
            "readme_excerpt_raw": readme_excerpt,
            "zh_highlights": zh_highlights,
            "deep_fetched": True,
        }
    )
    return base_detail


def fetch_github_trending(limit: int = 16) -> list:
    html = http_get_text("https://github.com/trending?since=daily", headers={"Referer": "https://github.com/"}, timeout=12)
    articles = re.findall(r"<article class=\"Box-row\">(.*?)</article>", html, flags=re.S)
    raw_entries = []
    today = datetime.datetime.now().strftime("%Y-%m-%d")
    for idx, block in enumerate(articles[:limit], 1):
        m_repo = re.search(r"<h2[^>]*>.*?href=\"/([^\"]+)\"", block, flags=re.S)
        if not m_repo:
            continue
        repo = m_repo.group(1).strip()
        m_desc = re.search(r"<p class=\"col-9[^\"]*\">(.*?)</p>", block, flags=re.S)
        desc = html_lib.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", m_desc.group(1)))).strip() if m_desc else ""
        m_lang = re.search(r"itemprop=\"programmingLanguage\">([^<]+)<", block)
        lang = m_lang.group(1).strip() if m_lang else ""
        m_today = re.search(r"([\d,]+)\s+stars today", block)
        today_stars = int(m_today.group(1).replace(",", "")) if m_today else 0
        m_total = re.search(r"href=\"/" + re.escape(repo) + r"/stargazers\"[^>]*>.*?([\d,]+)\s*</a>", block, flags=re.S)
        total_stars = int(m_total.group(1).replace(",", "")) if m_total else 0
        m_forks = re.search(r"href=\"/" + re.escape(repo) + r"/forks\"[^>]*>.*?([\d,]+)\s*</a>", block, flags=re.S)
        forks = int(m_forks.group(1).replace(",", "")) if m_forks else 0
        raw_entries.append((idx, repo, desc, lang, today_stars, total_stars, forks))

    # Concurrently enrich zh descriptions so 16 repos complete in ~1.5-2.5s total!
    details_map = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futs = {
            pool.submit(enrich_github_repo_zh, repo, desc, lang, today_stars, total_stars, forks): repo
            for (_, repo, desc, lang, today_stars, total_stars, forks) in raw_entries
        }
        for fut in concurrent.futures.as_completed(futs):
            repo_key = futs[fut]
            try:
                details_map[repo_key] = fut.result()
            except Exception:
                details_map[repo_key] = {"zh_what": "", "source": "auto"}

    out = []
    for idx, repo, desc, lang, today_stars, total_stars, forks in raw_entries:
        score = int(round(min(99, max(70, 72 + max(0, 14 - idx) * 1.4 + min(10, today_stars / 250.0)))))
        detail = details_map.get(repo) or {}
        tags = ["GitHub日榜"]
        if detail.get("zh_category"):
            tags.append(detail["zh_category"])
        if lang:
            tags.append(lang)
        if today_stars > 0:
            tags.append(f"今日 +{today_stars}⭐")
        out.append(
            {
                "uid": f"github_ai:{repo}",
                "board": "github_ai",
                "board_label": BOARD_META["github_ai"]["label"],
                "item_kind": "repo",
                "platform": "github",
                "rank": idx,
                "title": repo,
                "author": repo.split("/")[0] if "/" in repo else "GitHub",
                "cover_url": "",
                "url": f"https://github.com/{repo}",
                "external_id": repo,
                "summary": desc[:320] or detail.get("zh_what") or "GitHub 今日飙升热门开源项目",
                "duration_sec": 0,
                "duration_text": "",
                "published_at": today,
                "hot_value": today_stars or total_stars,
                "like_count": total_stars,
                "fav_count": today_stars,
                "comment_count": forks,
                "coin_count": 0,
                "fav_rate": 0.0,
                "like_rate": 0.0,
                "viral_score": score,
                "badge_text": f"+{today_stars} 今日星" if today_stars else f"#{idx}",
                "tags": list(dict.fromkeys(tags))[:4],
                "detail": detail,
            }
        )
    return out


def main():
    parser = argparse.ArgumentParser(description="ClipPro Live Video & Creator Trends Radar")
    parser.add_argument("--boards", default=",".join(DEFAULT_BOARDS))
    parser.add_argument("--limit-per-board", type=int, default=16)
    parser.add_argument("--repo-detail", default="", help="Fetch deep README & metadata for a single GitHub owner/repo")
    args = parser.parse_args()

    t0 = time.time()
    if args.repo_detail:
        detail = fetch_github_repo_deep_detail(args.repo_detail)
        print(json.dumps({"ok": True, "repo": args.repo_detail, "detail": detail, "elapsed_sec": round(time.time() - t0, 2)}, ensure_ascii=False))
        return
    boards = [b.strip() for b in str(args.boards).split(",") if b.strip() in BOARD_META]
    if not boards:
        boards = list(DEFAULT_BOARDS)
    lim = max(4, min(30, int(args.limit_per_board)))

    fetchers = {
        "bili_popular": lambda: fetch_bili_popular(lim),
        "bili_tech": lambda: fetch_bili_rank(188, "bili_tech", lim),
        "bili_know": lambda: fetch_bili_rank(36, "bili_know", lim),
        "bili_film": lambda: fetch_bili_rank(181, "bili_film", lim),
        "bili_ai": lambda: fetch_bili_ai_videos(lim),
        "douyin_hot": lambda: fetch_douyin_hot(min(28, lim + 8)),
        "github_ai": lambda: fetch_github_trending(lim),
    }

    all_items = []
    board_status = {}
    for b in boards:
        try:
            items = fetchers[b]()
            all_items.extend(items)
            board_status[b] = {"ok": True, "label": BOARD_META[b]["label"], "count": len(items)}
        except Exception as e:
            board_status[b] = {"ok": False, "label": BOARD_META[b]["label"], "error": str(e)[:140]}

    print(
        json.dumps(
            {
                "ok": len(all_items) > 0,
                "synced_at": datetime.datetime.now().isoformat(),
                "board_status": board_status,
                "total": len(all_items),
                "items": all_items,
                "elapsed_sec": round(time.time() - t0, 2),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
