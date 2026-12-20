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
    { file: 'frame_01.jpg', ts: '00:01', caption: '开场破题：一条指令发给豆包 / Codex / Claude / DeepSeek / Antigravity 全权接管' },
    { file: 'frame_02.jpg', ts: '00:11', caption: '6 大平台原生专精：抖音 / 视频号 / B 站 / 小红书 / 快手 / YouTube 一站配齐' },
    { file: 'frame_03.jpg', ts: '00:25', caption: '双栏影音放映室 + 光学刻度进度条点哪跳哪 + 四分区结构化编辑' },
    { file: 'frame_04.jpg', ts: '00:36', caption: '点击「✦ 沉淀笔记」：左栏精密双层堆叠不断播，右栏边看边写个人笔记' },
    { file: 'frame_05.jpg', ts: '00:48', caption: '个人知识沉淀池：本地 Markdown + 永久关键帧，删大视频空间不丢笔记' },
    { file: 'frame_06.jpg', ts: '01:00', caption: '独立「复利视频工作站」：严格隔离不污染主库，拆出黄金 3 秒钩子与分镜' },
    { file: 'frame_07.jpg', ts: '01:10', caption: '接入 AI 剪辑工具：推荐豆包 / Codex 剪辑、阿杜导演开源生态，一键发 Agent 出片' },
    { file: 'frame_08.jpg', ts: '01:21', caption: '应用内一键直下更新 · 100% 本地优先 · MIT 开源免费' },
  ];

  const keyframes = frameSpecs
    .filter((f) => fs.existsSync(path.join(demoDir, f.file)))
    .map((f) => ({
      timestamp: f.ts,
      caption: f.caption,
      src: `/api/demo-assets/${f.file}`,
    }));

  const transcriptLines = [
    '[00:01] 收藏夹躺着几百条干货，越存越大却从不回看？ClipVault 3.1 正式开源！一条指令发给豆包、Codex、Claude、DeepSeek 或 Antigravity，全权接管你的本地知识库。',
    '[00:11] 六大平台原生专精：抖音、微信视频号本地零风控直投、B 站与 YouTube 直取官方字幕十倍速转写、小红书图文视频双模、快手无水印直出，设置页一站配齐。',
    '[00:25] 点开卡片秒进双栏放映室，本地视觉无损精压流畅播放，底部光学刻度条标出每个 AI 重点，点哪跳哪；全新四分区结构化编辑，修改顺手绝不迷路。',
    '[00:36] 遇到真正值得吸收的干货，点顶栏「沉淀笔记」！左栏视频与口播瞬间收拢为精密双层堆叠，点顶部沿条丝滑上浮切换、播片不断流；右栏边看边写你的独家思考。',
    '[00:48] 视频太大迟早要删，但精华必须留下。个人沉淀池同步落盘本地 Markdown 与永久关键帧，释放大体积视频腾出硬盘空间，你的笔记依然完好，AI 仅只读不可擅改。',
    '[01:00] 创作者专属的复利视频工作站，与主库和重点博主严格隔离绝不串味：一键拆出黄金三秒钩子、五段节奏骨架与三版换血开头，直接对照改写分镜。',
    '[01:10] 更进一步，点「接入 AI 剪辑工具」：推荐豆包、Codex 自动剪辑、阿杜导演开源生态或剪映草稿，零捆绑，一键发给 Agent 自动接入，把分镜和沉淀笔记直接剪成成片！',
    '[01:21] 更有应用内一键直下更新、三档流体微粒动效与全流程确认护栏。百分百本地优先，MIT 完全开源免费。ClipVault 3.1，从收藏，到沉淀，再到复利成片。',
  ];

  return [
    {
      video_key: 'demo:clipvault-3.1-showcase',
      platform: 'douyin',
      video_id: 'clipvault_demo_3_1',
      title: '【官方演示】ClipVault 3.1 全功能实机展示（96 秒有声导览）',
      author: 'ClipVault 官方演示',
      url: 'https://github.com/wanqianly/ClipVault',
      published_at: today,
      collected_at: today,
      duration: '01:36',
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
      penetration_note: '内置 3.1 实机有声演示视频（含完整中文口播、8 个精准时间码与实机关键帧，体验完可一键关闭移除）',
      value_score: 99,
      keyframes,
      contact_sheet_path: '',
      tldr: '6 大平台自动收纳 + 双栏精密堆叠沉淀笔记（删视频不丢）+ 复利工作站一键对接豆包/Codex/阿杜导演 AI 剪辑出片。',
      key_points: [
        '[00:01] 一条指令全权接管：复制 3.1 指令发给豆包 / Codex / Claude / DeepSeek / Antigravity，零手动折腾即可部署并开启每晚定时整理',
        '[00:11] 原生 6 大平台专精：在「设置 → 平台与抓取」一站配齐抖音、视频号（MP4 零风控直投）、B 站 & YouTube（官方字幕 10× 提速）、小红书与快手',
        '[00:25] 双栏放映室 & 四分区编辑（你正在体验）：点左侧浓黄色重点刻度或右侧蓝色时间码精准秒跳；顶部「编辑」分 4 大分区再也不迷路',
        '[00:36] 精密双层堆叠「✦ 沉淀笔记」：点击顶栏「沉淀笔记」，左栏视频与口播叠放、点顶部 52px 沿条丝滑切换不断播，右栏边看边写个人笔记',
        '[00:48] 个人知识沉淀池（删视频不丢）：同步落盘本地 Markdown 与永久关键帧，放心释放大体积原片空间，外部 Agent 仅只读不可擅改',
        '[01:00] 独立复利视频工作站：严格隔离对标博主与视频，绝不污染主库，自动拆解黄金 3 秒钩子、5 段节奏与三版换血开头',
        '[01:10] 接入 AI 剪辑工具（零捆绑）：推荐豆包 / Codex 自动剪辑、阿杜导演（.motion/MEP）或剪映草稿，一键发给 Agent 自动接入并剪出成片',
        '[01:21] 应用内一键直下更新 & MIT 开源免费：自带进度校验与取消自动推送开关，100% 本地优先守护你的隐私与资产',
      ],
      steps: [
        '点击左下角「设置 → 平台与抓取」勾选你的视频平台与收藏/喜爱范围并扫码登录一次',
        '在「设置 → 操作指南」一键复制 3.1 指令发给你的 AI Agent（豆包 / Codex / Claude 等）并置顶对话',
        '点开高价值卡片使用「✦ 沉淀笔记」记下自己的精华；想出片时点「✂️ 接入 AI 剪辑工具」一键交给 Agent',
      ],
      resources: [
        'GitHub 开源仓库：https://github.com/wanqianly/ClipVault',
        '内置 19 工具 MCP 3.1 Server + 更新教程 docs/UPDATE_TUTORIAL_V3.1.md',
      ],
      pitfalls:
        '【体验小贴士】现在就可以点击左侧播放按钮看 96 秒 3.1 中文口播导览，顺便点一点底部浓黄重点刻度、右侧时间码，体验完点右上角关闭时系统会问你是否移除这条演示视频，绝不污染你的真实收藏库。',
      plain_explainer:
        'ClipVault 3.1 就像帮你配齐了一支「夜间收纳 + 个人知识沉淀 + 爆款拆解 + AI 剪辑交接」全链路本地小队：白天你照常刷视频点收藏，晚上 Agent 帮你看完写好卡片；遇到真干货就沉淀进永久笔记池并放心删掉大视频省硬盘；想自己做视频就去复利工作站拆出分镜，一键交给豆包/Codex 或阿杜导演自动出片。',
      comment_highlights:
        '🔥 3.1 实用小技巧：\n• 技巧 1：进入「✦ 沉淀笔记」后，按 Alt + S 或点击底层顶部露出条即可在视频和口播之间丝滑切换，视频全程不会暂停。\n• 技巧 2：在侧栏、复利工作站、沉淀池和设置页都可以随时点击「✂️ 接入 AI 剪辑工具」，把标准接入指令一键发给你的 Agent。',
      extra_notes: '官方内置 3.1 演示条目（is_demo=1）。体验完毕可一键移除，后续随时可在「设置 → 操作指南」重新载入。',
      transcript: transcriptLines.join('\n'),
      raw_text: 'ClipVault 3.1 内置实机演示条目（is_demo=1）',
    },
  ];
}
