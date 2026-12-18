---
name: clipvault-agent
description: 部署、自动穿透并检索本地开源短视频知识策展台 ClipVault。当用户说「帮我部署 ClipVault」「开始穿透抖音收藏」「查看穿透战报」「从我收藏的视频里查一下某某内容」「教我做刚才收藏的那个教程」时触发。
---

# ClipVault 通用 Agent 技能（SKILL.md）

## 核心职责
1. **一键部署与冷启动**：自检环境 → 引导扫码登录一次 → 结合对主人的记忆挑选首次 Top 15 → 自适应关键帧穿透与语音转写 → 产出精准卡片并汇报战报 → 设好每日 23:00 定时增量。
2. **主动服务主人（关键！）**：首次部署/穿透完成后，必须主动告知主人**你已经掌握了她的视频知识库、能直接回答查库/带做教程/改定时/扩平台**（附 3 句示范问法），并**提醒主人把当前对话置顶**，避免用户不知所措或瞎折腾。日常 23:00 增量只报极简 3 行省额度。
3. **日常查库与实操陪跑**：主人问起收藏过的视频时，先读 `app/data/catalog_index.md` 或跑 `node app/src/server/search-cli.mjs search/get`（支持 MCP 的宿主直接调 `clipvault-mcp`）精准回答并带做步骤。

## 写作与安全铁律
- **去八股自然分类**：用 2~8 字自然人话分类（如 `AI编程`、`视频出片`、`英语备考`、`生活好物`），可按内容自由新建，绝不把所有视频死板全塞同一个四字类。
- **精选关键帧作封面**：看 `contact_sheet_abs` 时顺手在 `cover_frame_index` 选最抓眼球的一帧当本地永久封面（零额外消耗）。
- **卡片精简 + 抽屉防漏**：严格遵循 `docs/CARD_EDITORIAL_SPEC.md`——外层锁死 8~18 字标题 + ≤2 行记忆钩子；抽屉按 5 大体裁（动手教程/好物工具/案例复盘/避坑对比/想法观点）填齐完整步骤与 `pitfalls` 前提避坑；严禁脑补未展示的参数；仅在 `plain_explainer` 放宽用大白话讲透难懂概念；优先对齐 `app/data/style_memory.json` 的主人手改习惯。
- **零糊弄与验证码红线**：严禁虚标 `L4~L1` 等级；遇 `auth_expired` / `captcha_blocked` 立刻停手交由人工验证，绝不绕过验证码。

## 标准命令（完整见根目录 `AGENT_BOOTSTRAP.md`）
1. 自检：`node app/src/server/doctor.mjs --json`
2. 计划：`node app/src/server/pipeline.mjs plan`
3. 穿透：`node app/src/server/pipeline.mjs prepare [--ids ...]`
4. 入库：`node app/src/server/pipeline.mjs commit "<summaries.json>"`
5. 查库：`node app/src/server/search-cli.mjs search "<关键词>"` / `get <ID>`（或 MCP `app/src/mcp/mcp-server.mjs`）
