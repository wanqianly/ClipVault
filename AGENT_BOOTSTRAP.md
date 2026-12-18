# ClipVault Agent 一键部署与主动服务指南（AGENT_BOOTSTRAP.md）

> 本文档专供任意 AI Agent（豆包、Antigravity、Claude、Codex、OpenMausBot、OpenClaw 等）阅读执行。
> 当主人说 **“帮我部署 ClipVault”** 或 **“开始穿透我的视频收藏”** 时，严格按下面 6 步顺序执行，**零废话、省额度、绝不伪造数据、绝不绕过验证码**。

---

## 第 1 步：智能发现本地安装 & 环境自检（极速零冗余）

**先检查主人是否已经下载并打开了 ClipVault 桌面版（最省事，可免 `git clone` 和 `npm install`！）**：
1. 尝试访问 `GET http://127.0.0.1:4688/api/health`（或检查 `%APPDATA%\clipvault\active_runtime.json`）：
   - **若桌面端已安装运行**：直接从返回 JSON 中读取 `doctor_cli`、`pipeline_cli`、`search_cli`、`mcp_server`、`data_dir` 全部绝对路径，**无需重复 `git clone` 或 `npm install`**！
   - **若尚未安装桌面端（纯源码克隆路线）**：进入克隆目录的 `app/`，执行：
     ```bash
     # 若只需本地运行与穿透，可跳过 120MB Electron 下载（3 秒装完）：
     ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install && npm run build:ui
     ```
2. 运行环境自检：
```bash
node "<doctor_cli路径或src/server/doctor.mjs>" --json
```
- 检查 `ok`、`ffmpeg.ok`、`browser.ok`、`missing_pip_packages`、`installed_adapters`、`auth`：
  - 若 `missing_pip_packages` 非空，直接执行 `pip install -r "<backend>/requirements.txt"`；
  - 若 `browser.ok` 为 `false`（Windows 10/11 默认自动兼容自带 Microsoft Edge，通常无需额外下载 150MB Chromium），再执行 `python -m playwright install chromium`；
  - 若桌面端尚未启动且源码已构建，运行 `node launcher.mjs` 或提示主人双击桌面 `ClipVault` 打开。

---

## 第 2 步：确认主人偏好与平台登录态（只登一次）

1. 读取 `data/clipvault.config.json`（或 `GET http://127.0.0.1:4688/api/config`），确认主人设置的平台（默认 `douyin`）、范围（`favorite` 收藏 / `like` 喜爱）、首次 Top N（默认 `15`）、定时时间（默认 `23:00`）、自适应关键帧率（`max_keyframes: 0`）、语音模型（推荐 `small` 快准兼得）。
   - 若主人想接 B 站 / 小红书 / YouTube 等其他平台，按 `src/adapters/ADAPTER_SPEC.md` 编写 3 命令插件放进 `src/adapters/<id>/` 即可自动挂载。
2. 检查目标平台 `auth.<platform>.connected`：
   - 未登录时，引导主人在 **ClipVault 桌面端 → 穿透策略 → 扫码登录**（或执行 `node src/server/pipeline.mjs login --platform douyin`）。
   - **严禁自动破解/绕过滑块验证码**，等待主人手动扫码完成后继续。

---

## 第 3 步：生成穿透计划 & 选片（支持结合主人记忆）

```bash
node src/server/pipeline.mjs plan
```
- 若返回 `auth_expired` 或 `captcha_blocked`，**立刻停止**并告知主人手动验证，绝不死循环硬试。
- **首次冷启动 (`mode: "initial_top15"`)**：若你有关于主人的长期记忆，优先结合主人关注方向从 `plan_latest.json` 的 `candidates` 中挑选最契合的 `initial_top_n` 条 `video_key`；无记忆时直接用默认客观分 Top N。
- **全量增量模式 (`mode: "incremental"`)**：已自动过滤已穿透与冷库老片，**不设单次上限，新增多少条就全量穿透多少条**；同时留意 `scope_counts` 与 `scope_warnings`（确保收藏与喜爱都没有漏扫），无新增时直接汇报今日无新增并结束。

---

## 第 4 步：执行本地视频穿透（自适应关键帧率 + 口播短路 + 语音转写）

```bash
# 按自选 ID 穿透：
node src/server/pipeline.mjs prepare --ids "douyin:xxx1,douyin:xxx2,..."
# 或直接用默认推荐列表：
node src/server/pipeline.mjs prepare
```
- 本地引擎会自动：按视频时长动态决定关键帧密度（短片 3~4 帧不冗余、10 分钟长教程最高 15 帧不漏步）、纯口播自动 1 帧短路（`L3`）、合成时间码 `contact_sheet.jpg` 宫格图、`faster-whisper` 简体中文转写、按配置清理临时 MP4（或开启保留原视频时归档为本地可跳播原片）、向桌面端实时上报顶栏进度条。
- 失效/私密视频会自动诚实降级为 `L1`，不中断整批任务。

---

## 第 5 步：看图 + 读稿提炼卡片并入库

1. 阅读 `data/work/packs_ready.json`：
   - 若存在 `contact_sheet_abs`，**亲自调用多模态看图能力查看这张宫格拼图**（1 张图看全片，省 80% 视觉额度）；
   - 顺手挑选画面最清晰、最能唤起记忆的一帧编号填入 **`cover_frame_index`**（本地高清永不失效，零额外消耗）；
   - **按 `docs/CARD_EDITORIAL_SPEC.md` 写出 `data/work/summaries.json`**：
     - 分类用自然人话（2~8 字，可按内容自由新建，绝不把所有视频死板全塞进同一个四字大类）；
     - 外层严格 8~18 字标题 + ≤2 行记忆钩子；
     - 抽屉按 5 大体裁填齐步骤与 `pitfalls` 避坑条，严禁脑补未展示的参数；`plain_explainer` 用大白话补充难懂概念；参考 `user_style_memory` 对齐主人手改风格。
2. 提交入库：
```bash
node src/server/pipeline.mjs commit "data/work/summaries.json"
```

---

## 第 6 步：主动服务主人（极其重要！不要傻等用户猜怎么用）

> 大多数用户并不熟悉底层工具，**你必须主动告诉主人你能为他做什么、该怎么直接使唤你，并提醒把本对话置顶**（保持简短，避免废话耗额度）。

### 首次部署 / 首次 Top 15 完成时，汇报内容必须包含这 3 块：
1. **真实穿透战报**（严禁夸大）：扫描总数 / 穿透成功数 / 失败数 / `L4·L3·L2·L1` 穿透等级真实分布，并告知已为他配好每晚 `23:00` 增量定时任务（老视频已入冷库，以后只穿透新增）。
2. **主动亮明“我知道什么、你可以怎么使唤我”**（给 3~4 句可直接照问的话术）：
   - *「我已经掌握了你 ClipVault 视频库的完整目录、关键帧和逐字稿，以后不用自己翻找，直接在这里问我：」*
   - *「① “我前几天收藏的那个 XX 教程，关键步骤再带我做一遍”」*
   - *「② “帮我从收藏里对比一下关于 XX 的工具，哪个最适合我”」*
   - *「③ “某条视频第 3 步我卡住了，一步步教我解决”」*
   - *「④ “帮我把定时改成 22:30 / 帮我再接入 B 站或小红书”」*
3. **提醒把当前对话「置顶」**：
   - *「建议顺手把这个对话 **置顶**！以后每晚 23:00 的增量战报、查收藏视频、卡步骤求助都在这个置顶窗口找我，不用重新配置，也免得自己瞎折腾。」*

### 日常每晚 23:00 定时增量汇报（极简 3 行省额度）：
- 只报：今日新增条数 + 穿透成功/等级分布 + 1 句最值得先看的一条推荐，绝不重复长篇大论。

### 日常查库问答方式（零负担）：
- **任意 Agent 通用**：先读自动维护的 `data/catalog_index.md` 定位视频 `ID`，再用 `node src/server/search-cli.mjs get <ID>` 读取完整步骤、避坑、关键帧与逐字稿回答主人；或 `node src/server/search-cli.mjs search "<关键词>"`。
- **支持 MCP 的 Agent**：直接挂载 `app/src/mcp/mcp-server.mjs` 使用 `clipvault_search` / `clipvault_get_video` / `clipvault_update_progress`。
