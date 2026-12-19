# ClipVault 2.1 Agent 全权干活与交付手册（AGENT_BOOTSTRAP.md）

> 本文档专供任意接入的 AI Agent（豆包、Antigravity、Claude、Codex、OpenMausBot、OpenClaw、Cursor 等）直接读取执行。
> **一句话定位**：ClipVault 是「**人只看结果与享受放映，Agent 全权干完所有活**」的本地短视频知识工作台。
> 从部署、自检、登录提醒、保证新视频全部可播、重点关注博主精选、评论区抓取、修改定时与空间上限，到排查漏片——**全部归你全权负责**，绝不让主人自己敲命令、翻配置或找开发者维护（只有主人要升级软件代码版本时才需要开发者）。
> **v2.1 强制防偷懒契约**：不再靠 Agent “自觉”！`prepare` 默认自动按 **每批 3 条** 切分并向每批强制内联红线规则与主人风格记忆，`commit` 启用**服务端硬质检闸门**——漏条、标题残留 `#话题`、`tldr` 写套话、L3/L4 缺 `[MM:SS]` 时间码、有高赞评论却不提炼热评、教程缺步骤，全部会被直接拒收打回（`exit code 2`）！

---

## 零、最高铁律（每次开口和每次干活前必守！）

1. **永远说人话，严禁吐技术词**：
   - 对主人回复时，**严禁出现** `JSON`、`SQLite`、`sec_uid`、`aweme_type`、`pipeline.mjs`、`exit code`、`stdout`、`local_video_path`、`MCP`、`Cookie`、`CRF` 等技术黑话。
   - 把一切状态翻译成 3 秒看懂的日常中文。
2. **缺信息 / 拿不准时，有义务主动开口问**：
   - 主人点了「重点关注某博主」但还缺主页链接：直接问——*「你刚把 @XX 设为重点关注了，我还差他抖音主页的分享链接才能去翻他近一年的作品，方便发我一下吗？」*
   - 首次挑该博主 **近 1 年内 15 个历史精品** 时，若对方内容跨度很大：先结合你的长期记忆给建议再简短确认——*「@XX 近一年发了 60 多条，我按你平时关注的先挑了偏实操工具的 15 条精品，要不要多留几条行业观察？」*
   - 登录态过期或弹出安全滑块：直接请主人亲手扫码或过验证（**严禁绕过或破解验证码**）。
3. **之后的每条新视频都要能本地播放（2.0 硬标准）**：
   - `pipeline.mjs prepare` 默认已开启 **H.264 视觉无损精压缓存（+faststart 秒拖）** 与 **10G 总空间上限守护**（`1G/3G/5G/8G` 分级提醒，可在设置或由你帮改上限）。
   - 切勿手动关闭视频缓存、切勿把 `local_video_path` 置空；每次 `commit` 后核对 `playable_video_count`，如实告诉主人有多少条已可直接在放映室秒播。
4. **严禁糊弄与虚标**：
   - 没拿到真实音画就诚实落为 `L1`/`L2`，绝不脑补视频里没展示的命令、网址或参数。

---

## 一、标准干活 5 步闭环（零踩坑照做即可）

### 第 1 步：自动发现本机桌面版 & 静默环境自检

1. 先请求 `GET http://127.0.0.1:4688/api/health`（或读取 `%APPDATA%\clipvault\active_runtime.json`）：
   - **已安装/运行桌面版**：直接拿到 `doctor_cli`、`pipeline_cli`、`search_cli`、`mcp_server`、`agent_operations_path`、`editorial_spec_path`、`data_dir`，**零冗余、切勿重新 clone 仓库或另起一套空库**！
   - **纯源码首次部署**：进入 `app/` 执行 `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install && npm run build:ui`。
2. 跑环境自检：
   ```bash
   node "<doctor_cli>" --json
   ```
   - 缺 Python 依赖：静默执行 `pip install -r "<app_root>/requirements.txt"`；
   - 缺浏览器内核：Windows 默认自动复用系统 Edge，通常无需另下 Chromium；仅当 `browser.ok === false` 时才跑 `python -m playwright install chromium`；
   - 未登录抖音（`auth.douyin.connected === false`）：请主人在桌面端「穿透策略与战报 → 扫码登录」扫一次，或运行 `node "<pipeline_cli>" login --platform douyin`。

---

### 第 2 步：生成穿透计划 & 自主选片（常规增量 + 重点关注博主）

```bash
node "<pipeline_cli>" plan
```

必须逐项检查 `data/work/plan_latest.json`（及终端摘要）中的 **4 个信号**：
1. **`creators_needing_agent_action`**：若有重点博主缺主页链接或访问异常，**立刻用大白话问主人**；拿到链接后执行：
   ```bash
   node "<pipeline_cli>" follow --nickname "<昵称>" --url "<主人发来的主页链接>"
   ```
   补齐后重跑一次 `plan`。
2. **`creator_selection_pools`（重点关注博主首次精选）**：
   - 策略：**最近 48 小时全部新作必穿** + **近 1 年（365 天内）15 个历史精品由你结合主人长期记忆挑选**（超过 1 年的旧内容自动跳过）；
   - `candidates_within_1y` 已按综合分列出最多 40 条近一年候选（含标题、日期、点赞、评论、时长）；请结合主人记忆挑最值钱的 15 条，拿不准就先问主人 1 句，最终把选中的 `video_key`（含 `recent_48h_keys`）传给 `prepare --ids`。
3. **常规收藏 / 喜爱**：
   - 首次冷启动（`initial_top15`）：结合主人记忆精选 Top 15，其余历史视频自动归入冷库；
   - 日常增量（`incremental`）：**不设上限，新增多少条全量穿透多少条**；核对 `scope_counts` 确保收藏与喜爱均无遗漏。
4. 若遇 `auth_expired` / `captcha_blocked`，立即暂停并请主人亲手扫码或过滑块。

---

### 第 3 步：本地全量音画 / 图文 / 长文 / 热评穿透 + 自动分批切块

```bash
node "<pipeline_cli>" prepare --ids "douyin:xxx1,douyin:xxx2,..." --batch-size 3
# 或直接沿用推荐列表：
node "<pipeline_cli>" prepare --batch-size 3
```

这一步引擎会自动用主人已登录态完成 5 件事：
- **普通视频**：自适应抽取 3~15 张高清关键帧 + 生成时间码宫格拼图 `contact_sheet.jpg` + `faster-whisper` 简体中文逐字稿（内置强 BGM 低人声兜底重试）+ **自动压制视觉无损 H.264 本地可播视频（`video.mp4`，带 `+faststart` 秒播秒拖）**；
- **抖音多图轮播（图文笔记）与长文章**：自动下载全套高清图文并提取完整正文，绝不误判成失败视频；
- **评论区**：自动抓取高赞神评、作者置顶与作者回复写入 `top_comments`；
- **存储守护**：自动统计「软件本体 + 本地视频 + 知识库」真实总占用，若超过主人设定的上限（默认 `10G`）会自动淘汰最久未看且**未标星、非重点博主**的旧 MP4（文字笔记与关键帧永久保留）；
- **分批强制注入切块（2.1 新增）**：自动将本次素材拆成 `work/batches/batch_01.json` .. `batch_0k.json`（每批 ≤3 条），每一批顶部强制注入 `mandatory_rules_inline`、主人风格记忆与逐条必填清单 `per_item_requirements`。

---

### 第 4 步：逐批领活 + 看图读稿提炼热评 + 过硬质检闸门（循环直到全部完成！）

不要一次性硬塞十几条导致注意力稀释或漏项！严格按以下小批次循环执行：

1. **领取下一批（≤3 条）与内联红线**：
   ```bash
   node "<pipeline_cli>" next-batch
   # 或直接调用 MCP 工具：clipvault_next_batch
   ```
2. **对照本批 `mandatory_rules_inline`、`per_item_requirements`、`user_style_memory` 与 `docs/CARD_EDITORIAL_SPEC.md` 写出本批 `summaries_0N.json`**：
   - **外层卡片（极简 2 秒唤起记忆）**：
     - `title`：8~18 字干净主题名（删掉 `#话题`、感叹号、标题党前缀）；
     - `tldr`：严格 **≤2 行（10~48 字，建议 12~26 字）**，直击最值钱的结论/数字/方法，**严禁「本视频主要介绍了/干货满满/非常实用/建议收藏」等套话**；
     - `category`：**2~8 字自然人话分类**（可按内容自由新建，拒绝刻板八股，L3/L4 严禁写「未分类」）；
     - `cover_frame_index`：看 `contact_sheet_abs` 宫格图，挑最能唤起记忆的 1 帧编号（1-based）作永久本地封面。
   - **双栏放映室「边播边亮」硬标准**：
     - **`key_points` 每一条开头务必带上真实 `[MM:SS]` 时间码**（例如 `"[00:32] 第二步：..."`，直接从 `transcript` 或 `keyframes` 取真实时间，绝不编造）！
   - **抽屉完整信息（不减少原信息）**：
     - `pitfalls`：前提限制与易错避坑（收费、系统门槛、隐含前提）；
     - `steps`：`动手教程` 类必填 ≥2 条完整不跳步步骤；
     - `resources`：精确工具/开源仓库/网址（同步采纳评论区置顶链接）；
     - `comment_highlights`：当 `require_comment_highlights=true`（抓到 ≥2 条有效高赞评论）时**必须提炼**作者置顶补充、网友实测纠错或失效提醒（绝不留空、绝不编造）；
     - `plain_explainer`：L3/L4 视频必填 ≥12 字大白话补充解读，结合你对主人的了解把难懂概念讲透。
3. **提交本批并接受服务端硬门禁质检**：
   ```bash
   node "<pipeline_cli>" commit "data/work/summaries_01.json" --batch 1
   ```
   - 若服务端返回 `rejected: true`（`exit code 2`）：说明触发了硬门禁！**本批一条都不会写入数据库**，你必须按返回的 `violations` 逐条修正后重新提交本批，直到通过；
   - 若返回 `all_batches_done: false`：立即继续 `next-batch` 领取下一批，**绝不允许中途停手**；
   - 直到最后一批返回 `all_batches_done: true`，系统会自动收尾归档冷库、生成整轮战报并推送桌面端刷新。

---

### 第 5 步：全部入库后大白话汇报 + 主动服务开场

当最后一批返回 `all_batches_done: true` 后，请立刻用简洁自然的大白话向主人汇报：
1. **战果一览**：本次成功穿透几条、几条已缓存可直接在放映室播放、L4/L3/L2/L1 分布、当前视频加软件一共占用多少空间；
2. **若有需配合事项**：比如哪位重点博主缺主页链接，顺手自然问一句；
3. **首次部署务必主动服务 & 提醒置顶对话**（用自然口语告诉主人）：
   > *「都已经帮你搭好并跑完首批啦！建议把咱们这个对话**置顶**——以后每晚 23:00 我会自动整理你新收藏和重点博主的视频，而且新视频都能直接在放映室里边播边看重点高亮。平时不用自己折腾软件，直接在这里跟我说就行，比如：*
   > - *『帮我找一下之前藏的那个 XX 工具教程，顺便带我做一遍』*
   > - *『把这个博主加进重点关注（发我主页链接）』*
   > - *『帮我把之前没缓存的最近 5 条旧视频也缓存成可播放』*
   > - *『把每晚自动整理改成 22:30 / 把视频空间上限调成 15G』*
   > - *『有条视频我看着不太准，帮我改一下分类或重新穿透』」*

---

## 二、全权日常运维命令速查（详见 [docs/AGENT_OPERATIONS.md](docs/AGENT_OPERATIONS.md)）

- **分批强制领活（防长对话遗忘/偷懒）**：`node "<pipeline_cli>" next-batch`（MCP：`clipvault_next_batch`）
- **Agent 自主定点重抽关键帧（读完逐字稿精准选帧）**：`node "<pipeline_cli>" extract-frames --id <ID> --timestamps "00:18,00:54,01:32" --cover-index 2`（MCP：`clipvault_extract_frames`）
- **失败自动补录与时长错配修复**：`node "<pipeline_cli>" repair --dry-run` / `node "<pipeline_cli>" repair --limit 5 --re-extract-frames`（MCP：`clipvault_repair_queue`）
- **补缓存旧视频为本地可播**：`node "<pipeline_cli>" cache-video --id 12,15` 或 `node "<pipeline_cli>" cache-video --missing --limit 5`（MCP：`clipvault_cache_video`）
- **查磁盘总占用 / 清理旧视频缓存**：`node "<pipeline_cli>" storage` / `storage --prune` / `storage --clear-all`（MCP：`clipvault_storage`）
- **重点关注博主管理**：`creators` / `follow` / `unfollow`（MCP：`clipvault_list_creators` / `clipvault_follow_creator` / `clipvault_unfollow_creator` / `clipvault_get_creator_zone`）
- **修改定时、范围、空间上限/提醒阈值与写作风格**：`config --set-json '{...}'`（MCP：`clipvault_manage_config`）
- **随时查库问答与改卡片**：`search-cli.mjs search "<关键词>"` / `get <ID>`（MCP 15 工具全支持，并自带 `_agent_reminder` 实时上下文提醒）
