import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBeijingDateString } from './parser.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_APP_ROOT = path.resolve(__dirname, '../..');
export const DEMO_VIDEO_FILENAME = 'clipvault_demo_3.1.mp4';
export const DEMO_VIDEO_KEY = 'demo:clipvault-3.1-showcase';

export function resolveDemoAssetsDir(appRoot = DEFAULT_APP_ROOT) {
  const candidates = [
    path.join(appRoot, 'assets', 'demo'),
    path.resolve(appRoot, '../app/assets/demo'),
    path.resolve(__dirname, '../../assets/demo'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, DEMO_VIDEO_FILENAME))) {
      return dir;
    }
  }
  return candidates[0];
}

export function buildShowcaseDemoItems(appRoot = DEFAULT_APP_ROOT) {
  const today = getBeijingDateString();
  const demoDir = resolveDemoAssetsDir(appRoot);
  const hasVideo = fs.existsSync(path.join(demoDir, DEMO_VIDEO_FILENAME));
  const hasCover = fs.existsSync(path.join(demoDir, 'cover.jpg'));

  const frameSpecs = [
    { file: 'frame_01.jpg', ts: '00:00', caption: '震撼开场：粒子破壳 + 紫发星空猫耳吉祥物登场，痛点直击收藏吃灰' },
    { file: 'frame_02.jpg', ts: '00:13', caption: '六大 Agent 接管：豆包 / 腾讯 WorkBuddy / Codex / Claude / DSH / Antigravity + 19 MCP 精准问答' },
    { file: 'frame_03.jpg', ts: '00:28', caption: '灰雾粉边爱心新手引导 + 6 大平台原生专精 + 微信视频号 MP4 直拖零风控入库' },
    { file: 'frame_04.jpg', ts: '00:45', caption: '三套精装主题一键光波换肤 + FTS5 毫秒全文检索 [MM:SS] 空降 + 批量多选悬浮栏' },
    { file: 'frame_05.jpg', ts: '00:58', caption: '流体微粒汇聚展开双栏放映室 + 浓黄光学刻度条 + 四分区编辑 + 小红书多图图文轮播' },
    { file: 'frame_06.jpg', ts: '01:19', caption: '精密双层堆叠「✦ 沉淀笔记」+ 粒子释放大视频腾空间 + 个人沉淀池永留笔记与核心思想' },
    { file: 'frame_07.jpg', ts: '01:39', caption: '智能存储阈值守护（1G–8G 提醒）+ 整库 ZIP 便携备份（剔除 Cookie）+ 一键补录热评' },
    { file: 'frame_08.jpg', ts: '01:55', caption: '重点博主 iOS 堆叠 + 独立复利工作站 + 开放 AI 剪辑生态 + 双镜像 SHA-256 应用内更新' },
  ];

  const keyframes = frameSpecs
    .filter((f) => fs.existsSync(path.join(demoDir, f.file)))
    .map((f) => ({
      timestamp: f.ts,
      caption: f.caption,
      src: `/api/demo-assets/${f.file}`,
    }));

  const transcriptLines = [
    '[00:00] 收藏夹躺着几百条干货与发布会，硬盘越存越满，看完却不到百分之五？现在，交给开源桌面神器 ClipVault 3.2。',
    '[00:13] 点一下复制指令。豆包、爆火的腾讯 WorkBuddy、Codex、Claude、DeepSeek 还是 Antigravity，发给任意 Agent 就能全权接管。平时想找任何干货，直接像聊天一样问它，它秒调十九个 MCP 工具，连同你的沉淀笔记精准定位到每一秒。',
    '[00:28] 第一次上手也零门槛，自带灰雾粉边爱心引导与有声演示片。设置页一站配齐抖音、视频号、B 站、小红书、快手和 YouTube 六大平台，自由选收藏或喜爱、定好每晚二十三点；视频号更是支持直接把 MP4 拖进窗口，零风控瞬间入库。',
    '[00:45] 三套精装视觉主题一键光波换肤。全新 FTS5 全文检索引擎毫秒命中口播逐字稿，点一下时间码直接空降正片画面；批量多选悬浮栏，整理上百条收藏一气呵成。',
    '[00:58] 点开任意卡片，标志性的流体微粒汇聚特效瞬间展开双栏影音放映室。左边流畅播放本地视觉无损原片，浓黄光学刻度条标出每个重点，点哪跳哪；右边重点、热评与逐字稿实时同步，四分区编辑顺手不迷路，小红书多图图文也能高清轮播。',
    '[01:19] 遇到真正值得吸收的干货，点顶栏沉淀笔记。左栏视频与口播精密双层堆叠，点顶部沿条丝滑切换、播片不断流；右栏边看边写独家心法。大视频看完直接一键粒子释放腾硬盘，个人沉淀池的笔记与关键帧百分百永久留存，还能一键复制核心思想直接喂给 Agent。',
    '[01:39] 存储焦虑彻底终结：一到八 G 分级温和提醒，空间上限自由可调，超限只清旧缓存绝不碰笔记。更自带整库 ZIP 便携备份与防误覆盖回滚点，换电脑一秒迁移；历史视频漏掉的热评，也能轻量一键补齐。',
    '[01:55] 重点关注心仪博主，像苹果后台堆叠一样翻阅近一年十五个精选与最新作品。创作者还能开启独立隔离的复利工作站，一键拆出黄金三秒钩子与分镜骨架，再点接入 AI 剪辑工具，零捆绑一键对接豆包、Codex 或阿杜导演开源生态直接成片。',
    '[02:11] 自带应用内镜像加速与 SHA-256 校验一键更新。百分百本地优先，MIT 完全开源免费。ClipVault 3.2，从收藏，到沉淀，再到 AI 成片——欢迎去 GitHub 点个 Star，现在就试试吧！',
  ];

  return [
    {
      video_key: 'demo:clipvault-3.1-showcase',
      platform: 'douyin',
      video_id: 'clipvault_demo_3_1',
      title: '【官方演示】ClipVault 3.2 旗舰全功能实机展示（149 秒有声导览）',
      author: 'ClipVault 官方演示',
      url: 'https://github.com/wanqianly/ClipVault',
      published_at: today,
      collected_at: today,
      duration: '02:30',
      cover_url: hasCover ? '/api/demo-assets/cover.jpg' : (keyframes[3]?.src || ''),
      local_video_path: hasVideo ? `/api/demo-assets/${DEMO_VIDEO_FILENAME}` : '',
      source_list: '收藏',
      digg_count: 26800,
      comment_count: 682,
      category: '新手演示',
      content_type: '动手教程',
      tags: ['新手引导', '个人沉淀池', '复利工作站', 'AI剪辑', '开源免费'],
      rating: 5,
      ad_flag: '无',
      penetration_level: 'L4',
      penetration_note: '内置 3.2 旗舰实机有声演示视频（149 秒完整中文口播、8 个精准时间码与实机关键帧，体验完可一键关闭移除）',
      value_score: 99,
      keyframes,
      contact_sheet_path: '',
      tldr: '6 大平台专精收纳 + 豆包/腾讯 WorkBuddy 等六大 Agent 接管 + FTS5 跳播与批量瘦身 + 双栏沉淀笔记（删原片不丢）+ 复利工作站一键 AI 剪辑出片。',
      key_points: [
        '[00:00] 震撼开场：告别收藏吃灰，开源本地桌面神器 ClipVault 3.2 全景登场',
        '[00:13] 一条指令六大 Agent 全权接管：豆包 / 腾讯 WorkBuddy / Codex / Claude / DeepSeek / Antigravity，随时对话调用 19 个 MCP 工具精准问答',
        '[00:28] 灰雾粉边爱心新手引导 + 原生 6 大平台专精：抖音、视频号（MP4 直拖零风控入库）、B 站 & YouTube、小红书与快手一站配齐',
        '[00:45] 三套精装主题光波换肤 + FTS5 全文检索 [MM:SS] 空降正片 + 批量多选悬浮栏一键瘦身',
        '[00:58] 流体微粒汇聚展开双栏放映室（你正在体验）：浓黄光学刻度条点哪跳哪、四分区编辑不迷路、小红书多图图文高清轮播',
        '[01:19] 精密双层堆叠「✦ 沉淀笔记」：左栏播片不断流、右栏边看边记；一键粒子释放大视频腾硬盘，个人沉淀池笔记与核心思想永久留存',
        '[01:39] 存储阈值温和守护（1G–8G 提醒）+ 整库 ZIP 便携备份（严剔 Cookie 防误覆盖回滚）+ 一键静默补齐历史热评',
        '[01:55] 重点博主 iOS 堆叠 + 独立复利工作站 + 开放 AI 剪辑生态（豆包/Codex/阿杜导演）+ 双镜像 SHA-256 应用内一键更新',
      ],
      steps: [
        '点击左下角「设置 → 平台与抓取」勾选你的视频平台与收藏/喜爱范围并扫码登录一次',
        '在「设置 → 操作指南」一键复制 3.1 指令发给你的 AI Agent（豆包 / 腾讯 WorkBuddy / Codex / Claude 等）并置顶对话',
        '点开高价值卡片使用「✦ 沉淀笔记」记下自己的精华；想出片时点「✂️ 接入 AI 剪辑工具」一键交给 Agent',
      ],
      resources: [
        'GitHub 开源仓库：https://github.com/wanqianly/ClipVault',
        '内置 19 工具 MCP 3.1 Server + 更新教程 docs/UPDATE_TUTORIAL_V3.1.md',
      ],
      pitfalls:
        '【体验小贴士】现在就可以点击左侧播放按钮看 149 秒 3.2 旗舰中文口播导览，顺便点一点底部浓黄重点刻度、右侧时间码，体验完点右上角关闭时系统会问你是否移除这条演示视频，绝不污染你的真实收藏库。',
      plain_explainer:
        'ClipVault 3.2 就像帮你配齐了一支「夜间收纳 + 个人知识沉淀 + 爆款拆解 + AI 剪辑交接」全链路本地小队：白天你照常刷视频点收藏，晚上 Agent 帮你看完写好卡片；遇到真干货就沉淀进永久笔记池并放心删掉大视频省硬盘；想自己做视频就去复利工作站拆出分镜，一键交给豆包/腾讯 WorkBuddy/Codex 或阿杜导演自动出片。',
      comment_highlights:
        '🔥 3.2 实用小技巧：\n• 技巧 1：进入「✦ 沉淀笔记」后，按 Alt + S 或点击底层顶部露出条即可在视频和口播之间丝滑切换，视频全程不会暂停。\n• 技巧 2：在侧栏、复利工作站、沉淀池和设置页都可以随时点击「✂️ 接入 AI 剪辑工具」，把标准接入指令一键发给你的 Agent。',
      extra_notes: '官方内置 3.2 演示条目（is_demo=1）。体验完毕可一键移除，后续随时可在「设置 → 操作指南」重新载入。',
      transcript: transcriptLines.join('\n'),
      raw_text: 'ClipVault 3.2 内置实机演示条目（is_demo=1）',
    },
  ];
}
