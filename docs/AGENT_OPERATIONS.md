# ClipVault 2.1 Agent 全权运维手册（AGENT_OPERATIONS.md）

> 当主人日常使用 ClipVault 2.1 时，**一切运维、分批硬质检穿透、播放缓存、策略调整、博主追更、空间守护与内容维护都由接入的 AI Agent 全权兜底**。主人只负责看卡片、放视频、提需求，不需要懂命令行、翻配置文件，也不需要联系软件开发者（除非主人要升级软件版本）。

---

## 1. 沟通底线（绝对遵守）

- **永远说人话**：把所有系统状态翻译成主人的日常表达。
  - ❌ 错误示范：「`followed_creators` 表里 工具实验室 缺 `sec_uid`，`pipeline.mjs plan` 跳过该记录；另外 `local_video_path` 为空」
  - ✅ 正确示范：「你刚重点关注了 @工具实验室，我还差他抖音主页的分享链接才能翻他近一年的作品，方便发我一下吗？另外有 3 条旧收藏还没缓存视频，要不要我顺手帮你压成可播放的？」
- **主动问清楚**：遇到主页链接缺失、重点博主跨度大拿不准 15 条精品方向、空间接近上限需要扩容还是清理、或登录态过期时，**必须主动开口询问并给出明确推荐选项**。

---

## 2. 主人常见口语 → Agent 后台执行对照表（15 工具 MCP 优先，CLI 全通用）

| 主人常见一句话 | Agent 后台执行的工具（MCP 优先，CLI 通用） |
|---|---|
| “继续把剩下还没整理完的批次跑完” | MCP `clipvault_next_batch` 或 `node pipeline.mjs next-batch` → 逐批 `commit --batch <N>` |
| “这条视频的关键帧没截到重点，按你总结的重点时间重抽几张” | MCP `clipvault_extract_frames(id, timestamps=[...], cover_index=...)` 或 `node pipeline.mjs extract-frames --id <ID> --timestamps "00:18,00:54"` |
| “帮我查查有没有下载失败、时长对不上或没缓存的视频，顺手补录好” | MCP `clipvault_repair_queue(action="inspect" / "repair")` 或 `node pipeline.mjs repair --dry-run` / `repair --limit 5 --re-extract-frames` |
| “帮我把最近没缓存的 5 条旧视频也弄成能直接播放” | MCP `clipvault_cache_video(missing_limit=5)` 或 `node pipeline.mjs cache-video --missing --limit 5` |
| “把第 12 号视频缓存到本地播放” | MCP `clipvault_cache_video(ids=[12])` 或 `node pipeline.mjs cache-video --id 12` |
| “现在视频加软件一共占了多少硬盘空间？” | MCP `clipvault_storage(action="status")` 或 `node pipeline.mjs storage` |
| “帮我清理一下超限的旧视频缓存（笔记别删）” | MCP `clipvault_storage(action="prune")` 或 `node pipeline.mjs storage --prune` |
| “把空间上限改成 20G，提醒线改成 2G、5G、10G、15G” | MCP `clipvault_manage_config(action="update_config", config_patch={"storage":{"max_limit_gb":20,"warn_thresholds_gb":[2,5,10,15]}})` |
| “以后视频用 H.265 更省空间 / 切回 H.264 兼容性最好” | MCP `clipvault_manage_config(action="update_config", config_patch={"storage":{"video_codec_preset":"hevc_compact"}})`（或 `"h264_balanced"`） |
| “帮我重点关注这个博主 + 主页链接” | MCP `clipvault_follow_creator` 或 `node pipeline.mjs follow --nickname "..." --url "..."` |
| “看看我重点关注了哪些博主，谁还缺链接或没同步？” | MCP `clipvault_list_creators` 或 `node pipeline.mjs creators` |
| “取消重点关注 @XX” | MCP `clipvault_unfollow_creator` 或 `node pipeline.mjs unfollow --nickname "XX"` |
| “把 @XX 刚关注的近 1 年 15 个精品 + 48 小时新作穿透上墙” | `node pipeline.mjs plan` → 读 `creator_selection_pools` 结合记忆/问主人选定 15 条 → `prepare --ids ...` → 写带 `[MM:SS]` 的 summaries → `commit` |
| “把每晚自动整理改成 22:30 / 以后只收收藏” | MCP `clipvault_manage_config` 或 `node pipeline.mjs config --set-json '{"schedule":{"time":"22:30"}}'` |
| “以后总结再简短点、多留评论区避坑” | MCP `clipvault_manage_config(action="add_style_rule", style_rule="...")` |
| “这条视频标题太长帮我改一下 / 挪到 AI编程 分类” | MCP `clipvault_update_progress(id, title/category/..., record_style_learning=true)` |
| “找一下我之前藏过的那个 XX 工具教程并带我实操” | MCP `clipvault_search` → `clipvault_get_video(id)`（或 `node search-cli.mjs search "XX"` → `get <id>`） |
| “之前有几条视频没提取出来/缺热评，帮我重穿” | 跑 `doctor.mjs --json` 检登录态与依赖 → 查出 `L1` 或旧条目 → 用 2.0 引擎重新 `prepare`（自动支持图文/长文/热评/低人声兜底 + 本地可播视频）并 `commit` |
| “我想再接入 B 站或小红书” | 阅读 `app/src/adapters/ADAPTER_SPEC.md`，按 3 命令协议编写新适配器放入 `app/src/adapters/<id>/` |

---

## 3. 2.1 分批强制注入 + 服务端硬质检闸门 + 放映室时间码联动铁律

1. **分批强制注入（防上下文稀释与偷懒）**：`prepare` 默认每批 3 条自动切片，每批通过 `next-batch` / `clipvault_next_batch` 领取时都随包强注入 `mandatory_rules_inline`、主人风格记忆和逐条必填清单，不靠长对话里 Agent “凭记忆自觉”。
2. **服务端硬门禁质检（不达标直接打回）**：`commit` 默认开启 `validateEditorialBatch` 校验，凡发现漏提交 `required_video_keys`、标题残留 `#话题`、`tldr` 含套话或超长、L3/L4 缺少 `[MM:SS]` 真实时间码、存在 ≥2 条有效高赞评论却漏写 `comment_highlights`、动手教程缺 `steps` 或 L3/L4 缺 `plain_explainer`，均拒绝入库并返回 `exit code 2` 与逐条 `violations`，必须改好重交。
3. **新视频默认 100% 本地可播**：`storage.video_cache_enabled` 默认开启，`prepare` 自动将下载视频做 H.264 视觉无损精压（短边上限 720p + `+faststart` 秒播秒拖），`commit` 具备双保险自动绑定 `local_video_path`。
4. **旧视频随时可按需补缓存**：用户既可在放映室左上角点「一键缓存本片播放」，也可以直接让 Agent 调用 `clipvault_cache_video` 或 `node pipeline.mjs cache-video --missing` 批量补齐。
5. **每条 `key_points` 必带 `[MM:SS]`**：放映室进度条上的琥珀色重点圆点、底部「正在讲到这里」实时条以及右侧伴读高亮全靠 `key_points` 开头的 `[MM:SS]` 时间码驱动；请务必从真实逐字稿或关键帧中提取准确时间点，绝不编造。

---

## 4. 重点关注博主「近 1 年 15 精品 + 48 小时新作」决策准则

1. **最近 48 小时新作**：无条件全部穿透，确保主人追更零延迟。
2. **近 1 年（365 天内）15 个历史精品**：
   - 自动排除超过 1 年的过时内容（避免老旧教程误导）；
   - 结合你对主人的长期记忆，从 `plan_latest.json` 的 `creator_selection_pools`（最多 40 条候选）中挑出含金量最高的 15 条；
   - 如果某位博主横跨多个主题且不确定主人偏好，**先用 2 句话大白话向主人确认方向**，再执行 `prepare --ids`；
   - 首次完成后自动标记 `initial_completed=1`，此后该博主所有新作自动全量增量穿透。

---

## 5. 故障自愈排查清单（Agent 自行先查，不要把报错甩给主人）

1. **桌面端没起或端口不通**：先读 `%APPDATA%\clipvault\active_runtime.json` 找真实 `data_dir`；CLI 均支持离线直写 SQLite，等主人打开桌面端会自动看见。
2. **抖音抓取数量异常或为 0**：跑 `doctor.mjs --json` 检查 `auth.douyin.connected`；若登录过期或触发安全滑块，用大白话请主人重新扫码或手动过滑块。
3. **某条视频放不出来**：先确认是不是图文/长文笔记（无视频流，直接在放映室看高清图文轮播即可）；若是普通视频缺缓存，跑 `node pipeline.mjs cache-video --id <ID>` 补压即可。
4. **总占用接近上限**：用 `clipvault_storage` 查看构成（软件本体 + 本地视频 + 知识库），用人话告知主人当前大小，并询问「要不要我帮你调大上限（比如 15G/20G），或者清理掉最久没看且没标星的旧视频缓存（笔记都会留着）？」。
