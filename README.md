# ClipVault 2.0 · 短视频知识策展与 AI 双栏放映工作台

> **让刷到一半的收藏不再吃灰——让任意 AI Agent 替你看完、压成可播精片、按时送上门，还能点开双栏放映室边放视频边看重点讲解与热评，随时在对话框里使唤它。**

ClipVault 是一款开源、轻量、100% 本地优先的 Windows 原生短视频知识工作台。  
在 **v2.0** 中，我们把「知识卡片」全面升级为 **「AI 全权自治 + 本地可播双栏放映室 + iOS 堆叠重点博主专区」**：

1. **双栏沉浸式影音研习放映室（2.0 全新升级）**：点开卡片不再是窄边栏！左上大屏原生播放**本地视觉无损精压视频**（竖屏自带柔和流光环境背板），下方紧贴 **AI 重点章节进度条**（悬停任意位置即预览时间与画面缩略图）与 **「正在讲到这里」实时跟随条**，右侧四栏伴读（`重点讲解` / `通俗解读` / `评论热评` / `同步逐字稿`）与播放进度**双向同步高亮、点任意时间码精准秒跳**。
2. **新视频默认全部本地可播 + 智能存储阈值守护**：内置视觉无损压制引擎（默认 `H.264 CRF 24` 720p 短边保真 + `+faststart` 秒播秒拖，体积省 ~75%，可选 H.265 或仅存关键帧）；真实统计「**软件本体 + 本地精压视频 + 知识库**」总占用，支持 `1G / 3G / 5G / 8G` 分级温和提醒与可调空间上限（默认 `10G`，设置中 `1–100G` 自由调整），超限时自动清理最久未看且非标星/非重点博主的旧 MP4，**所有笔记、热评与关键帧永久保留**。
3. **重点关注博主专区（iOS 后台堆叠物理滑览 + 棱镜时间刻盘）**：一键重点关注宝藏博主，下次穿透由 Agent 自动结合主人记忆精选 **近 1 年内 15 个历史精品 + 最近 48 小时全部新作**（此后持续全量追更）；专区内支持鼠标滚轮 / 拖曳连续堆叠滑览（左新右老，居中卡片 1:1 像素锐利不发糊）与光学刻度时间盘。
4. **全能穿透引擎 2.0 + Agent 12 工具全权自治**：全面支持抖音普通视频、多图轮播笔记（`aweme_type=68`）、长图文（`aweme_type=163`）、**高赞热评与作者置顶回复抓取**、以及强 BGM 低人声兜底转写；把仓库发给任意 AI Agent（豆包、Antigravity、Claude、Codex、OpenMausBot、OpenClaw 等），**日常穿透、补缓存旧视频、博主追更、改定时/空间上限、改卡片与查库问答全部交给 Agent 用大白话搞定**。

---

## 界面预览（2.0 双栏放映室 · 重点博主专区 · 三套精装主题）

| 2.0 AI 双栏影音放映室（边播边看重点与热评） | 2.0 重点博主专区（iOS 堆叠滑览 + 光学刻盘） |
| :---: | :---: |
| ![Cinema Studio](assets/preview-drawer-keyframes.png) | ![Creator Zone](assets/preview-creator-zone.png) |

| 苹果液态玻璃（Liquid Glass） | 高级暖白纸感（Warm Paper） | 黑色星空（Starry Obsidian） |
| :---: | :---: | :---: |
| ![Liquid Glass](assets/preview-liquid-glass.png) | ![Warm Paper](assets/preview-warm-paper.png) | ![Starry Obsidian](assets/preview-starry-obsidian.png) |

---

## 核心特性一览

- **双栏影音研习放映室（2.0）**：大屏本地秒播 + AI 章节进度条悬停预览 + 实时「正在讲到这里」聚焦条 + 同步滚动的关键帧胶片带（支持一键设为封面与大图灯箱）+ 四栏伴读（重点讲解 / 通俗解读 / 评论热评 / 同步逐字稿）+ 完整编辑与 AI 风格记忆。
- **视觉无损视频缓存 & 存储守护（2.0）**：新穿透视频自动压制本地可播；历史旧视频支持放映室「一键缓存本片播放」或让 Agent 批量补缓存；真实总占用仪表盘 + `1G/3G/5G/8G` 阈值提醒 + 默认 `10G` 可调上限自动守护。
- **重点关注博主专区（2.0）**：iOS 多任务堆叠动效（连续物理弹簧惯性）+ 原创 MIT 棱镜氛围光场 + 徕卡灵感光学时间刻盘 + 近 1 年 15 精品与 48h 新作智能策展。
- **极简聚焦侧栏 & 智能相关性搜索（2.0）**：左侧同位一键切换 `平常`（零干扰精简视图）/ `全部`（完整展开）；搜索按「标题 > 工具 > 博主 > 钩子 > 正文/逐字稿」加权排序，命中正文自动展示高亮摘录，筛选收窄时一键切换全库结果。
- **三套阅读优先精装主题**：苹果液态玻璃（Liquid Glass）/ 高级暖白纸感（Warm Paper）/ 黑色星空（Starry Obsidian），左下角一键切换。
- **零负担教 AI 全面接管（CLI + 12 工具 MCP 2.0）**：自动维护 `data/catalog_index.md`、`search-cli.mjs`、`pipeline.mjs`（含 `plan / prepare / commit / cache-video / storage / creators / follow / unfollow / config`），并内置零依赖标准 **MCP 2.0 Server**（12 个全权工具），直接装进常用 Agent 即可对话查库与全权运维。
- **自定义可插拔平台接口**：官方内置抖音适配器；想接 B 站 / 小红书 / YouTube 等其他平台，把 [`app/src/adapters/ADAPTER_SPEC.md`](app/src/adapters/ADAPTER_SPEC.md) 发给你的 Agent 按 3 条标准命令生成插件即可自动挂载。
- **Windows 原生桌面应用**：基于 Electron 45（内置 Node 24 + 原生 `node:sqlite`，免装外部 Node.js），支持托盘常驻、内置一键扫码登录窗、顶栏实时穿透进度条、可选开机静默托盘自启与桌面通知。

---

## 快速开始（2 种方式，1 分钟上手）

### 方式一：普通用户最省事（推荐 · 免 `git clone`、免 `npm install`）
1. 在 [Releases 页面](https://github.com/wanqianly/ClipVault/releases/latest) 下载并安装 **`ClipVault-Setup-2.0.0.exe`**（或绿色便携版 **`ClipVault-2.0.0-Portable.exe`**），双击打开；
2. 点击左下角 **「设置与存储 → 操作指南」** 一键复制 2.0 Agent 指令，或直接把下面这句话发给你常用的 AI Agent（豆包、Antigravity、Claude、Codex、OpenMausBot 等）：
> **「我已经打开了本地 ClipVault 2.0（`https://github.com/wanqianly/ClipVault`）：请先读取 `http://127.0.0.1:4688/api/health` 拿到本机路径，并通读 `AGENT_BOOTSTRAP.md`、`docs/AGENT_OPERATIONS.md` 与 `docs/CARD_EDITORIAL_SPEC.md`；帮我自检依赖、等我扫码登录抖音后穿透最有价值的 Top 15 视频（确保每条新视频都本地压制可播放、带 `[MM:SS]` 重点时间码和评论区热评），设好每晚 23:00 自动增量并接管重点关注博主与存储守护，最后用大白话汇报战果并告诉我以后怎么在置顶对话里使唤你。」**

### 方式二：开发者源码运行与打包

```bash
cd app

# 仅本地运行与穿透（跳过 Electron 二进制下载，3 秒装完）：
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install
npm run build:ui

# 安装本地穿透 Python 依赖（Windows 自带 Edge 自动兼容，通常免下 Chromium）：
pip install -r requirements.txt

# 1. 环境自检（检查 FFmpeg / Python / 浏览器内核 / 登录态）
npm run doctor

# 2. 启动桌面应用（开发态，需完整安装 Electron 时直接运行 npm install）
npm run desktop

# 3. 打包 Windows 原生安装包（NSIS）与单文件绿色便携版（Portable）
npm run dist:win
```

### 接入支持 MCP 的 Agent（12 个全权运维工具）

```json
{
  "mcpServers": {
    "clipvault": {
      "command": "node",
      "args": ["<你的路径>/ClipVault/app/src/mcp/mcp-server.mjs"]
    }
  }
}
```

---

## 隐私与安全边界

- **100% 本地优先**：SQLite 数据库、登录 Cookie、本地精压视频、关键帧与逐字稿全部保存在本机 `data/` 目录，永不上传任何第三方服务器；`.gitignore` 默认严格排除所有本地数据与鉴权文件。
- **零风控越界**：严格遵守人类节奏限速，遇到平台安全验证或验证码立刻诚实熔断交由人工验证，**绝不包含任何绕过验证码逻辑**。

---

## 合规与免责声明（Disclaimer）

- 本项目仅供个人学习、研究以及整理**本人账号下已收藏或已喜爱**的公开短视频知识笔记使用。
- 本项目完全运行于用户本地设备，采用人工扫码登录与低频人类节奏采集，不包含任何绕过验证码、破解加密接口或商业批量抓取功能。
- 使用者应自觉遵守所在国家/地区法律法规及各短视频平台的服务条款与社区规范；因违规使用产生的任何风险与后果由使用者自行承担，项目作者不承担任何担保或法律责任。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
