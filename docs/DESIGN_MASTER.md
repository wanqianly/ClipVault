# ClipVault 设计系统蓝图（DESIGN_MASTER.md）

生成依据：`nextlevelbuilder/ui-ux-pro-max-skill`（`liquid-glass`、`e-ink-paper`、`editorial-grid-magazine`、`dark-mode-oled`、`shadcn` & `ux` 规范）
组件与动效技术栈：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + `shadcn/ui`（Radix UI）+ `Motion`（Framer Motion 物理弹簧引擎）+ `Lucide` 矢量图标 + `cmdk`（`Ctrl+K` 命令面板）+ `Sonner`（堆叠通知）

---

## 一、核心原则：一切视觉与动效服务于“3 秒扫读、深度吸收”

1. **内容层与装饰层物理隔离**：无论切换哪一套主题，卡片正文、核心结论、实操清单与右侧阅读区必须保持高对比度（≥ 7:1），严禁背景特效穿透干扰文字阅读。
2. **克制而精致的物理动效**：基于 `Motion` 弹簧物理（`stiffness: 380, damping: 32, mass: 0.8`），用于 `layoutId` 共享滑块、卡片进出重排、右侧抽屉与微交互反馈；严禁无意义抖动；全局支持 `prefers-reduced-motion` 与 `prefers-reduced-transparency`。
3. **矢量统一，零廉价符号**：全部按钮与状态指示采用统一 `1.75px` 描边的 `Lucide` SVG 图标，禁用 emoji 充当 UI 图标。
4. **全键盘驱动阅读**：`Ctrl+K` 唤起 Raycast/Linear 级命令面板（搜视频、切主题、切平台、改筛选、开同步），抽屉内 `J`/`K` 连刷、`S` 标星、`D` 标记已吸收、`Esc` 关闭。

---

## 二、三套精装主题规范（一键切换，即时持久化）

### 1. 苹果液态玻璃（`liquid-glass`）
- **材质分工**（遵循 Apple Liquid Glass 规范）：
  - 导航侧栏、顶栏悬浮控制条、分段滑块（`layoutId` 液态水滴胶囊）、KPI 玻璃条与弹窗边框采用多层折射材质：`backdrop-filter: blur(24px) saturate(180%)` + 顶部 `1px` 镜面折射白边高光（`inset 0 1px 0 rgba(255,255,255,0.85)`）+ 极柔和天青/暮杏流动光雾底层。
  - 内容卡片与抽屉正文区独立于高透明纯白乳玻层（`rgba(255,255,255,0.86)`），深墨字 `#0F172A`，锐利清晰绝不发灰。
- **无障碍兜底**：`@media (prefers-reduced-transparency: reduce)` 自动降级为高对比不透明表面。

### 2. 高级暖白纸感（`warm-paper`，默认深度阅读主题）
- **材质与排版**（遵循 E-Ink Paper + Editorial Magazine 规范）：
  - 亚麻暖白画布 `#F5F1E8` + 极细微 SVG `feTurbulence` 纸纤维肌理（`opacity: 0.032`）。
  - 棉白哑光卡片 `#FFFDF9` + `1px` 温灰书脊线 `#E3DBCD` + 极轻环境落影。
  - 标题使用典雅衬线体，正文与元信息使用高辨识无衬线与等宽数字；主字色温润炭黑 `#1B1815`，7 套低饱和矿物墨色（矿青/赭石/普鲁士蓝/窑陶红/梅紫/松绿/暖褐）精准区分领域。

### 3. 黑色星空（`starry-obsidian`，深夜沉浸夜览主题）
- **材质与光影**（遵循 OLED Dark + Cosmos 规范）：
  - 深邃午夜黑蓝底 `#070911` + 双层远景静态微星穹顶与极慢星云呼吸顶光（严格锁定在 `z-index: 0` 背景层，低亮度绝不抢戏）。
  - 卡片采用深空磨砂石板 `#111522`（`1px` 星光银边 `rgba(173, 198, 255, 0.12)` + 悬停微星晕提亮），柔和云白文字 `#EDF1FA`，久看零蓝光刺眼。

---

## 三、核心界面组件架构（shadcn/ui + Motion）

- `AppShell`：为 Windows 原生桌面优化的固定左栏（256px）+ 顶栏（含模拟/真实原生窗口栏预留区）+ 流畅滚动主画布。
- `ThemeSwitcher`：顶栏/侧栏一键三主题液态滑块切换（液态玻璃 / 暖白纸感 / 黑色星空），带 `Motion` `layoutId` 共享过渡。
- `CommandPalette`（`cmdk` + Radix Dialog）：`Ctrl+K` 一键搜全文、切主题、切平台（全部/抖音/B站/小红书）、过滤高分、打开平台连接或触发同步。
- `HeroDigest`：编辑部今日总览（日期 + 状态大标题 + 3 枚可点过滤 KPI 玻璃瓦片 + 84 天紧凑热力轨迹）。
- `FilterRibbon`：全部 `Motion` `layoutId` 弹簧滑块分段条（平台、来源赞/藏、时间段、三视图）+ 可换行体裁标签组（遵循 Chip Collection Reflow 规范，绝不截断溢出）。
- `CuratedCard`：双态封面（有封面图 16:9 光学微放大；无封面图展示矿物色几何纹理 + 衬线汉字水印版头）+ 一句话结论 + 实操进度条 / 可一键复制资源胶囊 + 悬停柔和浮升 + `Motion` `layout` 重排。
- `ReadingDrawer`（Radix Dialog + Motion Spring）：右侧弹簧滑出阅读工作室，支持时间码徽章、原地勾选实操清单、自动保存独立批注、逐字稿折叠阅读、库内关联推荐与 `J`/`K` 连刷。
- `PlatformHubModal` & `SyncLogsModal`：面向「一次登录 → Agent 定时整理」的平台连接与自动化状态面板（第 3 步接入真实 Electron 登录窗与定时任务引擎）。
