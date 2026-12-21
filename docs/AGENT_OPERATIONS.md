# ClipVault 3.5 Agent 日常运维与故障自愈参考（AGENT_OPERATIONS.md）

> 按需查阅的参考手册（标准穿透流水线见 [AGENT_BOOTSTRAP.md](../AGENT_BOOTSTRAP.md)，术语表见 [GLOSSARY.md](../GLOSSARY.md)，升级教程见 [UPDATE_TUTORIAL_V3.1.md](UPDATE_TUTORIAL_V3.1.md)）。
> 所有维护操作优先通过 19 工具 MCP 3.2 Server 执行，无 MCP 环境等价调用 `pipeline.mjs` / `search-cli.mjs`。

---

## 1. 主人口语 → 后台执行映射表

| 主人常见一句话 | MCP 工具（优先） / CLI 命令 |
|---|---|
| “继续把剩下还没整理完的批次跑完” | `clipvault_next_batch` / `node pipeline.mjs next-batch` → 逐批 `commit --batch <N>` |
| “这条视频的关键帧没截到重点，按重点时间重抽几张” | `clipvault_extract_frames(id, timestamps=[...], cover_index=...)` / `node pipeline.mjs extract-frames --id <ID> --timestamps "00:18,00:54"` |
| “查查有没有下载失败、时长错配或弱关键帧视频并补录” | `clipvault_repair_queue(action="inspect" \| "repair")` / `node pipeline.mjs repair --dry-run` 或 `repair --limit 5 --re-extract-frames` |
| “把最近没缓存的 5 条旧视频弄成可本地播放” | `clipvault_cache_video(missing_limit=5)` / `node pipeline.mjs cache-video --missing --limit 5` |
| “把第 12 号视频缓存到本地播放” | `clipvault_cache_video(ids=[12])` / `node pipeline.mjs cache-video --id 12` |
| “现在软件加视频一共占了多少硬盘？” | `clipvault_storage(action="status")` / `node pipeline.mjs storage` |
| “清理一下超限的旧视频缓存（笔记别删）” | `clipvault_storage(action="prune")` / `node pipeline.mjs storage --prune` |
| “把空间上限改成 20G，提醒线改成 2/5/10/15G” | `clipvault_manage_config(action="update_config", config_patch={"storage":{"max_limit_gb":20,"warn_thresholds_gb":[2,5,10,15]}})` |
| “换 H.265 更省空间 / 切回 H.264 兼容性最好” | `clipvault_manage_config(action="update_config", config_patch={"storage":{"video_codec_preset":"hevc_compact" \| "h264_balanced"}})` |
| “重点关注这个博主（直接报名字即可，也可附链接）” | `clipvault_follow_creator` / `node pipeline.mjs follow --nickname "..."`（系统自动反查库内视频或站内搜人定位主页） |
| “看看重点关注了谁，有没有缺链接或未同步” | `clipvault_list_creators` / `node pipeline.mjs creators` |
| “取消重点关注 @XX” | `clipvault_unfollow_creator` / `node pipeline.mjs unfollow --nickname "XX"`（已穿透视频保留在主库，立即退出博主专区） |
| “把每晚定时改成 22:30 / 抖音只收收藏、B站收收藏+点赞” | `clipvault_manage_config` / `node pipeline.mjs config --set-json '{"platform_scopes":{"douyin":["favorite"],"bilibili":["favorite","like"]},"schedule":{"time":"22:30"}}'` |
| “以后总结再简短点、多留评论区避坑” | `clipvault_manage_config(action="add_style_rule", style_rule="...")` |
| “帮我改一下这条视频的标题或分类” | `clipvault_update_progress(id, title/category/..., record_style_learning=true)` |
| “找一下之前藏过的 XX 工具教程并带我做” | `clipvault_search` → `clipvault_get_video(id)` / `node search-cli.mjs search "XX"` → `get <id>` |
| “把这个博主加进复利工作站当对标（立即/下次拆）” | `clipvault_compound_manage(action="add_creator", platform=..., nickname=..., mode="now" \| "next")`（自动与主库和重点博主区强隔离） |
| “把第 8 号视频移进复利工作站拆解 / 移回普通库” | `clipvault_compound_manage(action="move_to_benchmark" \| "restore_to_vault", ids=[8], mode="now")` |
| “看看复利工作站里有哪些待拆解的对标视频” | `clipvault_compound_list` / `node pipeline.mjs compound-list` |
| “把深度爆款拆解（钩子/节奏/脚本骨架）提交进工作站” | `clipvault_compound_commit(id, deconstruct={...})` / `node pipeline.mjs compound-commit <file.json>` |
| “把 B站 / 小红书 / 快手 / 视频号 / YouTube 也一起打开” | `clipvault_manage_config(action="update_config", config_patch={"platforms":["douyin","channels","bilibili","xiaohongshu","kuaishou","youtube"]})`；视频号把 MP4 拖进工作站或放入 `data/channels_inbox/` 零风控入库 |
| “查一下我在个人沉淀池里写过哪些关于 XX 的笔记” | `clipvault_distillery_search(query="XX")`（严格只读！严禁未经主人确认擅改或删除任何个人沉淀笔记） |
| “把这条对标分镜或沉淀笔记直接剪成短视频成片” | 读取 `clipvault_compound_list` / `clipvault_distillery_search` 及本机素材路径，优先按主人选定的 AI 剪辑工具（豆包 / Codex 本机 FFmpeg/Remotion 自动剪辑、阿杜导演 `.motion`/MEP、或剪映草稿）完成出片 |
| “接入其他自定义视频平台” | 阅读 `app/src/adapters/ADAPTER_SPEC.md`，按 3 命令协议新增适配器 |
| “帮我补齐历史缺失的评论区热评” | 调用 `GET /api/repair/summary` 查看缺失清单，或引导主人在「设置 → 视频与存储」点击「一键静默补齐缺失评论」（抖音纯评论轻量补抓不重下视频） |
| “帮我打包备份整库 / 换电脑迁移” | 引导主人在「设置 → 视频与存储」点击「一键导出备份 ZIP」（自动剔除 Cookie 与 `auth/`，还原前自动生成回滚点） |

---

## 2. 沟通转换示范

- 内部诊断：`resolve-creator` 搜到 2 个重名候选；另有 3 条旧片 `local_video_path` 为空。
- 对主人说：「你刚重点关注了 @XX，我自动搜到 2 个重名号：1 号 15 万粉（讲 AI 剪辑）、2 号 800 粉，你是想追第 1 个吧？另外有 3 条旧收藏还没缓存视频，要不要我顺手帮你压成可直接播放的？」

---

## 3. 故障自愈排查清单（先自行诊断，再对主人汇报）

1. **桌面端未运行 / 4688 端口不通**：读取 `%APPDATA%\clipvault\active_runtime.json` 定位真实 `data_dir`；CLI 均可离线直写 SQLite，主人下次打开客户端即刻可见。
2. **抓取条数为 0 或异常偏少**：执行 `node doctor.mjs --json` 检查登录态与环境；若过期或遇安全滑块，请主人亲手扫码/过验证。
3. **单条视频无法播放**：先确认是否为图文/长文笔记（本来就无视频流，放映室展示高清图文轮播）；若是普通视频缺缓存或时长错配，跑 `repair` 或 `cache-video --id <ID>` 修复。
4. **硬盘占用接近上限**：查 `clipvault_storage` 获取「软件本体 + 本地视频 + 知识库」明细，用大白话报给主人，并给两个明确选项：「调大空间上限（如 15G/20G）」或「自动清理最久没看且未标星的旧视频缓存（文字笔记与关键帧永久保留）」。
5. **前台「选片口味 / 先收起」与后台收录隔离**：主人在桌面端临时收起某分类/博主/已看视频只影响前台展示（默认重启自动回归），绝不据此跳过后台穿透或删除数据。


## v3.6.0 运维与接口补充

- **按平台暂停抓取**：`platform_scopes[platform] = []` 或 `platforms = []` 代表主人主动暂停，`plan` 与 `classifySyncScopes` 会安全跳过（`effectiveMode: 'paused'`）。
- **读者画像更新**：`PUT /api/style-memory/profile` 或 MCP `clipvault_manage_config`（`action: "update_reader_profile"`）。
- **关键帧精修接口**：`POST /api/items/:id/keyframes/capture`、`POST /api/items/:id/keyframes/reextract`、`POST /api/items/:id/keyframes/remove`。
- **更新器并发测速**：支持官方直连 + 6 条加速节点并发测速自动选优、`<150 KB/s` 慢速自动切换与 HTTP `Range` 断点续传。
