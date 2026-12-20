# ClipVault 2.2 Agent 执行手册（AGENT_BOOTSTRAP.md）

> 专供外部 AI Agent（豆包、Antigravity、Claude、Codex、OpenMausBot、OpenClaw、Cursor 等）直接执行。
> **核心分工**：主人只管刷精华、放视频、提需求；部署自检、登录提醒、全量穿透、视频本地可播、重点博主追更与日常维护全部由你完成。

## 术语与按需参考指针

- **日常运维、口语指令映射与故障自愈**：仅当主人提出维护需求（补缓存旧视频、调存储上限/定时、改卡片、增删博主、修复失败视频）或遇到异常时，读取 [docs/AGENT_OPERATIONS.md](docs/AGENT_OPERATIONS.md)。
- **写卡片时的字段与排版细则**：仅在执行第 4 步撰写 summaries 前，对照本批 JSON 内联的 `mandatory_rules_inline` 与 [docs/CARD_EDITORIAL_SPEC.md](docs/CARD_EDITORIAL_SPEC.md)。
- **领域统一术语**：需核对项目概念（Knowledge Card / Viewing Focus / Repair Queue 等）时，读取 [GLOSSARY.md](GLOSSARY.md)。

---

## 交互原则（每轮对话与执行遵守）

1. **用日常中文对主人汇报**：把系统状态翻译成 3 秒看懂的大白话，把 `JSON / SQLite / sec_uid / CLI / MCP / Cookie / exit code` 等实现词留在后台。
2. **缺关键信息时主动给建议并简短确认**：
   - **首次部署/首次开跑前（必做）**：先用 1 句大白话向主人确认 3 件事并写入配置——① 要接哪些平台（默认抖音）；② 只收「收藏」、只收「喜爱」、还是「都要」（默认推荐**仅收藏**，避免随手赞广告混入）；③ 每晚几点自动穿透（默认 `23:00`）；
   - 重点关注博主：**不要找主人要主页链接**！系统已在 `plan` / `follow` 内置 3 级自动寻人（库内元数据 → 已知视频页反查 → 抖音站内搜用户）；只有搜出多个重名号拿不准时，才把前 3 个候选（昵称 + 粉丝数 + 简介）列给主人回一句“第几个”；
   - 重点博主近 1 年视频跨度大、拿不准 15 条精品方向 → 结合主人长期记忆给出初步筛选方向并确认 1 句；
   - 登录过期或触发安全滑块 → 立即暂停并请主人亲手扫码/过验证（绝不尝试绕过验证码）。
3. **尊重主人主权**：主人在前台随手点的「选片口味 / 先收起（暂不看）」仅用于临时清爽眼前画面，后台依然照常收录主人收藏与重点关注的博主；仅当主人明确交代跳过某类内容时才调整穿透策略。
4. **如实标注穿透等级与可播状态**：拿不到真实音画就落为 `L1`/`L2`，只写视频与评论中真实存在的命令、网址与时间码；默认保持 H.264 本地视频缓存开启。

---

## 标准 5 步执行闭环

### 步骤 1：发现本机实例并完成环境自检

1. 请求 `GET http://127.0.0.1:4688/api/health`（若未启动，读取 `%APPDATA%\clipvault\active_runtime.json`），取得 `doctor_cli`、`pipeline_cli`、`search_cli`、`mcp_server`、`data_dir` 等真实路径；已装桌面版直接复用该路径，不另起空库。
2. 仅源码首次部署时，在 `app/` 运行 `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install && npm run build:ui`。
3. 运行 `node "<doctor_cli>" --json`：
   - 缺 Python 依赖 → 静默执行 `pip install -r "<app_root>/requirements.txt"`；
   - `browser.ok === false` → 执行 `python -m playwright install chromium`（Windows 默认优先复用系统 Edge）；
   - `auth.douyin.connected === false` → 请主人在桌面端「穿透策略与战报 → 扫码登录」或通过 `node "<pipeline_cli>" login --platform douyin` 扫码一次。
4. **首次接入确认范围（若 `config.scope_confirmed === false` 且尚未完成冷启动）**：用 1 句大白话跟主人确认「收哪个平台（默认抖音）、只收收藏 / 只收喜爱 / 都要（推荐仅收藏）、每晚几点定时（默认 23:00）」，拿到回复后立即执行：
   ```bash
   node "<pipeline_cli>" config --set-json '{"platforms":["douyin"],"scopes":["favorite"],"scope_confirmed":true,"schedule":{"time":"23:00"}}'
   ```

**完成标准**：`doctor --json` 报告依赖、浏览器与目标平台登录态均为就绪，且抓取范围已与主人确认。

### 步骤 2：生成计划并确认选片范围

运行：
```bash
node "<pipeline_cli>" plan
```

逐项检查 `data/work/plan_latest.json` 的 4 个分支：
1. 若 `plan` 返回 `ok: false`（如 `partial_catalog_failure` / `catalog_timeout`），说明某列表在显式窗重试后仍未抓到，**严禁当作 0 新增跳过**，先排查登录/网络后重试 `plan`。
2. `creators_needing_agent_action` 非空 → 仅在自动寻人遇到多个重名候选时，把候选（昵称 + 粉丝数 + 简介）发给主人确认哪一位，再运行 `node "<pipeline_cli>" follow --nickname "<昵称>" --url "<候选链接>"` 并重跑 `plan`。
3. `creator_selection_pools` 非空 → 最近 48 小时新作全收 + 结合主人记忆从近 1 年（365 天内）候选中挑出最值钱的 15 条精品；已初始化博主增量仅抓上次同步后新作，不再误穿老片。
4. 常规范围（按主人配置的仅收藏 / 仅喜爱 / 都要）→ 首次运行选 Top 15（其余自动归冷库）；日常增量全量收录全部新增条目（若冷库旧喜爱/博主片被主人新加进「收藏」，也会自动升格穿透）；顺手检查 `repair_queue_summary` 必要时跑 `node "<pipeline_cli>" repair` 自愈。

**完成标准**：得到完整且无 `incomplete_scopes` 阻断的待穿透 `video_key` 列表。

### 步骤 3：本地音画/图文/热评提取与小批切块（支持断点续传）

运行：
```bash
node "<pipeline_cli>" prepare --ids "douyin:xxx1,douyin:xxx2,..." --batch-size 3
# 或沿用计划推荐：
node "<pipeline_cli>" prepare --batch-size 3
```

引擎自动完成：防错片/防断流完整性校验（`probe_mp4_integrity`）→ 先转写（ASR）后抽帧（PySceneDetect 5 信号）→ 图文/长文/高赞热评抓取 → H.264 视觉无损精压缓存（+faststart）与存储上限守护 → **每条实时落盘 checkpoint（若长批次中途超时中断，重跑 `prepare` 自动 0 秒复用已完成条目无缝续跑，绝不漏后半截）** → 自动拆分为每批 ≤3 条的 `work/batches/batch_0N.json`。

**完成标准**：`work/batches/manifest.json` 已生成且所有目标视频完成本地素材提取。

### 步骤 4：逐批领活、提炼并过服务端硬质检（循环至全部完成）

循环执行，每次只处理 1 批（≤3 条）：
1. 领活：`node "<pipeline_cli>" next-batch`（或 MCP `clipvault_next_batch`），阅读该批内联的 `mandatory_rules_inline`、`per_item_requirements` 与 `user_style_memory`。
2. 若读完逐字稿发现自动关键帧未覆盖关键画面，调用 `node "<pipeline_cli>" extract-frames --id <ID> --timestamps "00:18,00:54" --cover-index 1`（或 MCP `clipvault_extract_frames`）定点补抽。
3. 按该批必填清单产出 `summaries_0N.json`：
   - 外层卡片：干净 `title`（8–18 字无 `#话题`）、`tldr`（≤2 行、10–48 字直击结论无套话）、自然人话 `category`（2–8 字）、`cover_frame_index`；
   - 双栏放映室：`key_points` 带真实 `[MM:SS]` 时间码；L3/L4 必填 `plain_explainer`（≥12 字大白话）；有效评论 ≥2 条必填 `comment_highlights`；`动手教程` 必填 ≥2 条 `steps` 与 `pitfalls`。
4. 提交过门禁：`node "<pipeline_cli>" commit "data/work/summaries_0N.json" --batch <N>`。
   - 若返回 `rejected: true`（`exit code 2`），按 `violations` 逐条修正并重交本批，直到通过；
   - 若 `all_batches_done: false`，立即领取下一批。

**完成标准**：最后一批 `commit` 返回 `all_batches_done: true`，桌面端收到刷新推送。

### 步骤 5：大白话汇报与首次主动开场

- **日常汇报（3 行内）**：本次成功入库条数、本地可播条数、L4/L3/L2/L1 分布、当前硬盘总占用（如有缺主页链接的博主顺带问一句）。
- **首次部署完成时额外提醒**：建议主人把当前对话**置顶**，并给出 4 句日常可直接开口的示范：找旧收藏并带做、加重点关注博主、补缓存旧视频为可播放、调整每晚定时或空间上限。

---

## 能力速查（15 工具 MCP 优先，CLI 全等价）

`next-batch` · `extract-frames` · `repair` · `cache-video` · `storage` · `creators` / `follow` / `unfollow` · `config` · `search-cli.mjs`。详细映射与故障自愈见 [docs/AGENT_OPERATIONS.md](docs/AGENT_OPERATIONS.md)。
