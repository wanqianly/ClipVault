# ClipVault · 短视频知识策展与 AI 自动穿透工作台

> **让刷到一半的收藏不再吃灰——让任意 AI Agent 替你看完、提纯、按时送上门，还能随时在对话框里问它。**

ClipVault 是一款开源、轻量、100% 本地优先的 Windows 原生短视频知识工作台。  
它帮你把“随手收藏、再也没看过”的短视频变成真正可检索、可执行、看得懂的知识库：

1. **让普通多模态 AI 也能无损看懂长视频**：内置本地自适应关键帧穿透引擎（按时长动态 3~15 帧、纯口播 1 帧短路、时间码宫格拼图 `Contact Sheet`、`faster-whisper` 离线简体中文语音转写），把整段视频低耗压缩成任何看图模型都能看透的资料包。
2. **一句话部署，Agent 主动服务到底**：把仓库发给任意 AI Agent（豆包、Antigravity、Claude、Codex、OpenMausBot 等），只需扫码登录一次——首次优选历史最有价值的 Top 15 条视频穿透上墙，之后每晚 `23:00` **全量增量穿透所有新增视频（新增多少穿透多少，不设上限）**并汇报 **穿透成功数与 L4/L3/L2/L1 穿透等级**，同时主动教你怎么在置顶对话里随时查库提问。

---

## 界面预览（三套阅读优先主题 + 关键帧抽屉）

| 苹果液态玻璃（Liquid Glass） | 高级暖白纸感（Warm Paper） |
| :---: | :---: |
| ![Liquid Glass](assets/preview-liquid-glass.png) | ![Warm Paper](assets/preview-warm-paper.png) |

| 黑色星空（Starry Obsidian） | AI 视觉关键帧穿透抽屉 |
| :---: | :---: |
| ![Starry Obsidian](assets/preview-starry-obsidian.png) | ![Keyframes Drawer](assets/preview-drawer-keyframes.png) |

---

## 核心特性

- **三套阅读优先精装主题**：苹果液态玻璃（Liquid Glass）/ 高级暖白纸感（Warm Paper）/ 黑色星空（Starry Obsidian），左下角一键切换。
- **自然人话分类 + 自动高级矿物色盘**：拒绝刻板八股分类；Agent 与用户均可自由新建任意 2~8 字自然分类，系统自动分配 10 色高对比度矿物色标与聚合视图。
- **本地高清关键帧作封面（永不裂图）**：穿透时由 Agent 或算法自动挑最能唤起记忆的一帧作为卡片封面，抽屉内也可悬停任意关键帧 1 键「设为封面」。
- **2 秒记忆卡片 + 防漏抽屉 + 随时编辑**：
  - 卡片正面严格克制：只留「8~18 字干净事件名 + ≤2 行记忆钩子 + 单行元信息」，零阅读负担。
  - 点开抽屉看全貌：**前提限制与易错避坑警示条** + 高清关键帧画廊（含宫格全览图）+ 可勾选实操清单 + 一键复制工具 + **通俗解读与背景补充** + 完整带 `[MM:SS]` 逐字稿；若选择保留原视频，抽屉内嵌原生播放器，**点任意时间码或关键帧直接精准秒跳播放**。
  - **直接编辑 + AI 风格学习**：抽屉右上角点「编辑」即可改成自己顺眼的样子（重导永不覆盖），后台自动沉淀「改前 → 改后」到 `style_memory.json`，下次整理越写越合你胃口。
- **自适应关键帧率 + 客观穿透等级（严禁虚标）**：
  - 短视频自动收缩至 3~4 帧不冗余，10 分钟深度教程自动放宽至 12~15 帧不漏关键步骤；
  - `L4 全息`（多帧+完整逐字稿）/ `L3 音文`（纯口播 1 帧短路省 80% 视觉消耗）/ `L2 视觉`（无口播多帧）/ `L1 轻量`（失效/私密视频诚实降级）。
- **自定义可插拔平台接口**：官方内置抖音适配器；想接 B 站 / 小红书 / YouTube 等其他平台，把 [`app/src/adapters/ADAPTER_SPEC.md`](app/src/adapters/ADAPTER_SPEC.md) 发给你的 Agent 按 3 条标准命令生成插件即可自动挂载。
- **零负担教 AI 搜你的库**：后台自动维护清晰目录 `data/catalog_index.md` + `search-cli.mjs`，并内置零依赖标准 **MCP Server**（`app/src/mcp/mcp-server.mjs`），无需在软件里塞臃肿聊天框，直接在你常用的 Agent 聊天框里查库问答。
- **Windows 原生桌面应用**：基于 Electron 45（内置 Node 24 + 原生 `node:sqlite`，免装外部 Node.js），支持托盘常驻、内置一键扫码登录窗、顶栏实时穿透进度条、可选开机静默托盘自启与桌面通知。

---

## 快速开始（2 种方式，1 分钟上手）

### 方式一：普通用户最省事（推荐 · 免 `git clone`、免 `npm install`）
1. 在 [Releases 页面](https://github.com/wanqianly/ClipVault/releases/latest) 下载并安装 **`ClipVault-Setup-1.0.2.exe`**（或绿色便携版 **`ClipVault-1.0.2-Portable.exe`**），双击打开；
2. 直接把下面这句话发给你常用的 AI Agent（豆包、Antigravity、Claude、Codex、OpenMausBot 等）：
> **「我已经打开了本地 ClipVault（`https://github.com/wanqianly/ClipVault`）：请先读取 `http://127.0.0.1:4688/api/health` 与仓库里的 `AGENT_BOOTSTRAP.md` / `docs/CARD_EDITORIAL_SPEC.md`，自检 Python 依赖、等我扫码登录抖音后穿透最有价值的 Top 15 视频并汇报穿透成功数与 L1–L4 等级，设好每晚 23:00 定时增量，完成后告诉我以后怎么在置顶对话里使唤你。」**

### 方式二：开发者源码运行与打包

```bash
cd app

# 仅本地运行与穿透（跳过 120MB Electron 二进制下载，3 秒装完）：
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

### 接入支持 MCP 的 Agent（可选）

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

- **100% 本地优先**：SQLite 数据库、登录 Cookie、关键帧与逐字稿全部保存在本机 `data/` 目录，永不上传任何第三方服务器；`.gitignore` 默认严格排除所有本地数据与鉴权文件。
- **零风控越界**：严格遵守人类节奏限速，遇到平台安全验证或验证码立刻诚实熔断交由人工验证，**绝不包含任何绕过验证码逻辑**。

---

## 合规与免责声明（Disclaimer）

- 本项目仅供个人学习、研究以及整理**本人账号下已收藏或已喜爱**的公开短视频知识笔记使用。
- 本项目完全运行于用户本地设备，采用人工扫码登录与低频人类节奏采集，不包含任何绕过验证码、破解加密接口或商业批量抓取功能。
- 使用者应自觉遵守所在国家/地区法律法规及各短视频平台的服务条款与社区规范；因违规使用产生的任何风险与后果由使用者自行承担，项目作者不承担任何担保或法律责任。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
