# ClipVault 4.3 × ClipPro 2.1 Agent 执行手册（AGENT_BOOTSTRAP.md）

> 专供外部 AI Agent（豆包、腾讯 WorkBuddy、Codex、Antigravity、Claude、DeepSeek、OpenClaw、Cursor 等）直接执行。
> **核心分工**：主人只管刷精华、写个人沉淀、选对标、提需求；部署自检、依赖安装、6 大平台登录提醒、全量穿透、视频本地可播、历史热评补齐、整库 ZIP 备份、重点博主追更、复利视频工作站对标拆解、AI 剪辑工具联动与日常维护全部由你完成。

## v4.3 × ClipPro v2.1 双仓一体：连 ClipVault 即同步联通 ClipPro（52 工具 · 一键任务直连写回 + 后台全自动干重活）

> **全知入口**：首次连接请先调用 MCP 工具 **`clip_ecosystem_manifest`**，一步掌握 ClipVault + ClipPro 双端完整目录、编号规则（剪辑台短码 `S1`/`M1`/`D1` 与仓库编号 `#V`/`#S`/`#B`/`#FX`/`#M`/`#J`）、52 个工具与私有个人资产位置。
> **一键任务队列自动接单（普通用户零门槛核心）**：当主人在 ClipPro 界面点下「一键五维拆解 / 一键写稿精修 / 爆改前3秒 / 单视频数据深度解读 / 1天7天数据回采 / 按 PPT 模板站做演示 / 定制中文 Skill」时，系统会实时生成待办任务（`#J1, #J2…`）。只要主人说「把我刚点的任务做了」或日常巡检时，先调 **`clippro_list_agent_jobs`** 领取 `queued` 任务，完成后直接调用 **`clippro_complete_agent_job`** 自动把结果写回对应作品的五维拆解、定稿区、数据复盘解读或本地 Skill，并实时刷新界面！
> **7 平台分发包 + 1天/7天数据复盘闭环**：调 `clippro_list_productions` / `clippro_commit_production` / `clippro_get_dispatch_pack` / `clippro_update_dispatch_platform` 管理作品与直编 7 平台分发包；调 `clippro_list_pending_metrics_tasks` 巡检满 1 天 / 满 7 天到点作品，回采真实播放/点赞/收藏/评论/转发/完播/涨粉后调 `clippro_commit_publish_metrics` 批量写回！
> **AI 拼装出片直连**：主人在 ClipPro「AI 拼装剪辑台」把视频段（`S1`）、已裁切音乐段（`M1`，含原曲/纯音乐）、动效转场（`D1`）拼装打包后，直接调用 **`clippro_get_studio_recipe`** 即可拿到全部真实裁切好的物理文件与配方单，零歧义出片。
> **人机后台分工铁律**：音乐穿透 + **纯音乐版/人声版双轨分离（`clippro_separate_audio`）**、4 大做视频 BGM 榜与风向榜同步（`clippro_sync_hot_music` / `clippro_sync_video_trends`）、**爆款自动拆封 2–3 段精华入选择仓（`clippro_auto_unpack_fragments`）**、**对标博主深度剖析归档（`clippro_update_benchmark_creator`）**、**AI 5 题采访写回完整 4 维人设（`clippro_creator_persona`）**全部由你在后台自动完成；主人前端只负责看片感受、听感筛选、置顶收藏、手动截取心仪片段与一拖发 AI。
> **静默待命守则**：只要主人把你接到 ClipVault，你就已经同步接通了 ClipPro。如果主人当前没打开/没用 ClipPro，请把 Pro 能力先放着待命、绝不打扰日常看片整理；一旦主人提到对标拆解、复刻视频、穿透音乐、高阶动效或 ClipPro，立刻无缝接手干活！
> **定位铁律**：`ClipVault` = 知识仓库（看片 + 手动精裁），`ClipPro` = 工作仓库（AI 自动拆解工作台、纯选择片段仓、高阶原版实时动效、雾化玻璃音乐试听台、PPT 专区）+ 一拖发 AI 工作台。
> **开源与私有资产隔离**：软件开源，但主人的个人动效源码、完整原音频、纯音乐/人声分离轨、视频复刻包均只落盘在 `app/data/clippro/`（已 `.gitignore`），严禁写入开源源码目录。

1. **后台自动穿透音乐 + 分离纯音乐版与人声版（试听台）**：
   - 在常规穿透、同步 4 大做视频 BGM 榜或收到主人粘贴「急穿透音乐」视频链接时，同步识别**真实曲名**、**歌手/作者**、**完整原音频**、**发布时间**、**火爆期**、**爆火高潮秒段（如 `00:14–00:38`）**与**当前做视频推荐指数（1–100）**；
   - 对精选/高分带人声曲目，**主动在后台调 `clippro_separate_audio` 分离出「纯音乐版（伴奏）」与「人声版（干声）」**，主人前端直接一键切换试听与复制，不用自己等分离；
   - 主动帮主人初筛：适合剪辑配乐/强节奏的标 `curation_status: "keep"`，纯杂音口播/用不上的标 `curation_status: "discard"`，通过 MCP `clippro_commit_music` 入库。
2. **后台自动拆解视频、归纳对标博主与切出精华片段**：
   - 主人挑中的爆款或对标视频，由你在后台完成六维拆解（`clipvault_compound_commit`）、自动拆 2–3 段精华入选择仓（`clippro_auto_unpack_fragments`）、更新对标博主深度档案（`clippro_update_benchmark_creator`）、沉淀 5 幕视频蓝图（`clippro_commit_blueprint`）与导出复刻包（`clippro_export_remake_pack`）。
3. **高阶动效复刻：直接读真实源码文件，绝不瞎写低配替代品**：
   - 当主人拖入或报出 `#FX01`–`#FX99` 编号时，先调用 `clippro_get_fx_spec(code)` 获取真实本地源码文件（如 `FX01_ClipVault原版_WebGL2星尘粒子消散.tsx`、`FX02_ClipVault原版_棱镜色散极光星辉场.tsx`）或官方 React Bits MCP/shadcn 安装命令，严格按主人界面已调好的参数 JSON 精准复刻。
4. **随时配合「一句话 + 拖进对话框」**：
   - 主人从 ClipPro 拖入的文件/路径/编号均与本地文件名一一对应，收到后直接按编号调 MCP 或直接读取路径执行，不再反问路径。

---

## 3.6 新增能力：深度精读、读者画像、自由停用平台与关键帧操控

- **深度精读字段 `deep_insights`**：在 `clipvault_update_progress` / `commit` 时，尽量为高价值视频补齐 `core_mechanism`、`mental_models`、`concepts`、`counterpoints`、`action_scenarios`、`breadth_links`、`follow_up_questions`、`personalized_angle`，并参考 `style_memory.reader_profile` 贴合主人身份与关注点。
- **更新读者画像**：通过 MCP `clipvault_manage_config`（`action: "update_reader_profile"`, `reader_profile: { identity, current_focus, knowledge_level, reading_depth, preferred_lenses, anti_preferences, custom_prompt_note }`）或 `PUT /api/style-memory/profile` 更新。
- **按平台自由关闭/重开抓取**：`platforms: []` 或 `platform_scopes.<platform>: []` 表示合法暂停该平台抓取，绝不可擅自重新开启。
- **关键帧精确操作**：支持 `POST /api/items/:id/keyframes/capture`（定点截帧）、`POST /api/items/:id/keyframes/reextract`（7 信号智能重抽）、`POST /api/items/:id/keyframes/remove`（移除单帧）。

## 3.5 原生 6 大平台专精、三域强隔离与 AI 剪辑生态铁律

1. **6 大原生平台专精**：
   - `douyin`（抖音）：收藏/喜爱/重点博主、高赞热评、防错片时长校验、3 级自动寻人；
   - `channels`（微信视频号）：诚实零风控——不假装存在网页收藏 API，通过 `data/channels_inbox/` 监听 + 桌面端拖拽直传 MP4 零风控 L4 穿透 + 可选微信视频号助手扫码窗；
   - `bilibili`（哔哩哔哩）：WBI 签名 API、多收藏夹、**官方/AI 字幕秒转 `[MM:SS]` 逐字稿免 Whisper 提速 10× 升 L4**、H.264 1080P DASH 无损合流；
   - `xiaohongshu`（小红书）：保留 `xsec_token` 拦截、图文高清幻灯片 + 无水印视频双模、遇验证滑块诚实熔断；
   - `kuaishou`（快手）：GraphQL 收藏/热评/无水印原片直出；
   - `youtube`（YouTube 油管）：稍后观看（收藏）/ 点赞列表 / 频道主追踪、**官方/自动中英字幕秒转免 Whisper**、原片官方章节切分与高赞热评。
2. **三域强隔离与个人沉淀池写保护铁律**：
   - **主知识库 + 重点博主专区**：`workspace_scope = 'vault'`、`role = 'follow'`；
   - **复利视频工作站（Compound Studio）**：`workspace_scope = 'benchmark'`、`role = 'benchmark'`；凡标记为对标博主或对标视频的条目，**严禁**混入主知识库或重点关注博主专区；夜间增量穿透时对标博主新作自动归入 `workspace_scope = 'benchmark'`，绝不污染主库；
   - **个人知识沉淀池（`distilled_notes` / `data/distillery/`）**：属于主人独有长期知识资产。Agent 仅可通过 MCP `clipvault_distillery_search` **只读查阅**以辅助回答或二次创作，**严禁未经主人明确指令擅自修改、覆盖或删除沉淀笔记**。
3. **开放生态联动（接入 AI 剪辑工具 · 零捆绑）**：当主人希望把复利工作站改写好的脚本或沉淀池原创笔记直接剪成成片时，支持一键对接多款下游 AI 剪辑工具——**① 豆包 / Codex AI 自动剪辑（首推：直接用本机 FFmpeg / Python / Remotion / 字幕合成自动出片）**、**② 第三方开源项目「阿杜导演」（`github.com/adunext/adudir-open` / `.motion` / MEP）**、**③ Remotion / FFmpeg 代码剪辑管线**、**④ 剪映 / 自定义工具**。桌面端已在侧栏、工作站、沉淀池与设置页提供「接入 AI 剪辑工具」一键复制交接包。

## 术语与按需参考指针

- **日常运维、口语指令映射与故障自愈**：仅当主人提出维护需求（补缓存旧视频、调存储上限/定时、改卡片、增删博主、修复失败视频）或遇到异常时，读取 [docs/AGENT_OPERATIONS.md](docs/AGENT_OPERATIONS.md)。
- **写卡片时的字段与排版细则**：仅在执行第 4 步撰写 summaries 前，对照本批 JSON 内联的 `mandatory_rules_inline` 与 [docs/CARD_EDITORIAL_SPEC.md](docs/CARD_EDITORIAL_SPEC.md)。
- **领域统一术语**：需核对项目概念（Knowledge Card / Viewing Focus / Repair Queue 等）时，读取 [GLOSSARY.md](GLOSSARY.md)。

---

## 交互原则（每轮对话与执行遵守）

1. **用日常中文对主人汇报**：把系统状态翻译成 3 秒看懂的大白话，把 `JSON / SQLite / sec_uid / CLI / MCP / Cookie / exit code` 等实现词留在后台。
2. **主人不会装环境或拿不准操作时主动兜底**：由你自动跑自检并静默补齐依赖（Python / FFmpeg / yt-dlp / Whisper / 浏览器内核），随时提醒主人不懂就直接问你，不用自己折腾命令行。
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
4. **首次接入确认范围（若 `config.scope_confirmed === false` 且尚未完成冷启动）**：用 1 句大白话跟主人确认「收哪些平台（默认抖音）、**各平台分别**只收收藏 / 只收喜爱点赞 / 都要（推荐默认仅收藏；视频号仅支持本地 MP4 / 收件箱）、每晚几点定时（默认 23:00）」，拿到回复后立即写入按平台独立的 `platform_scopes`：
   ```bash
   node "<pipeline_cli>" config --set-json '{"platforms":["douyin"],"platform_scopes":{"douyin":["favorite"]},"scope_confirmed":true,"schedule":{"time":"23:00"}}'
   ```

**完成标准**：`doctor --json` 报告依赖、浏览器与目标平台登录态均为就绪，且抓取范围已与主人确认。

### 步骤 2：生成计划并确认选片范围

运行：
```bash
node "<pipeline_cli>" plan
```

逐项检查 `data/work/plan_latest.json` 的 4 个分支：
1. 若 `plan` 返回 `ok: false`（如 `partial_catalog_failure` / `catalog_timeout`），说明某列表在显式窗重试后仍未抓到，**严禁当作 0 新增跳过**，先排查登录/网络后重试 `plan`。
2. **拿不准就多问主人（必查 `requires_user_confirmation` / `agent_questions_for_user`）**：每次跑完 `plan` 后，只要 `agent_questions_for_user` 非空（涵盖：未看积压超过阈值、单次新增条数过多、新开了未初始化平台/范围、重点博主重名/精选方向拿不准、本地空间 ≥80%），请把问题合并成自然大白话并附首推方案先问主人一句，等主人拍板后再跑 `prepare`。
3. `creators_needing_agent_action` 非空 → 仅在自动寻人遇到多个重名候选时，把候选（昵称 + 粉丝数 + 简介）发给主人确认哪一位，再运行 `node "<pipeline_cli>" follow --nickname "<昵称>" --url "<候选链接>"` 并重跑 `plan`。
4. `creator_selection_pools` 非空 → 最近 48 小时新作全收 + 结合主人记忆从近 1 年（365 天内）候选中挑出最值钱的 15 条精品；已初始化博主增量仅抓上次同步后新作，不再误穿老片。
5. **常规范围与复利工作站拆解**：按 `(平台 + 范围)` 独立追踪冷启动（新开 B 站 / 小红书 / 喜爱时仅做该新源 Top 15 冷启动，老源升级绝不重算）；常规已初始化源按增量收录；同时检查 `plan_latest.json` 中的 `compound_benchmark_summary`，对「复利视频工作站」排期（`next`）或立即（`now`）的对标博主/视频完成深度爆款拆解（黄金 3 秒钩子、5 段式节奏切片、爆款成因、评论区痛点选题、一键复刻脚本骨架与分镜表），通过 `node "<pipeline_cli>" compound-commit <file.json>` 或 MCP `clipvault_compound_commit` 提交（保持 `workspace_scope='benchmark'` 隔离）。顺手检查 `repair_queue_summary` 必要时跑 `node "<pipeline_cli>" repair` 自愈。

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

## 能力速查（19 工具 MCP 3.2 优先，CLI 全等价）

`next-batch` · `extract-frames` · `repair`（含历史缺失热评补齐）· `compound-list` / `compound-commit` · `clipvault_distillery_search`（只读）· FTS5 `[MM:SS]` 全文检索 · 整库 ZIP 安全备份 · 一键复制 AI 核心思想 · `cache-video` · `storage` · `creators` / `follow` / `unfollow` · `config` · `search-cli.mjs`。详细映射与故障自愈见 [docs/AGENT_OPERATIONS.md](docs/AGENT_OPERATIONS.md)。
