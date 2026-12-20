import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBeijingDateString } from './parser.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_APP_ROOT = path.resolve(__dirname, '../..');

export function resolveDemoAssetsDir(appRoot = DEFAULT_APP_ROOT) {
  const candidates = [
    path.join(appRoot, 'assets', 'demo'),
    path.resolve(appRoot, '../app/assets/demo'),
    path.resolve(__dirname, '../../assets/demo'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'clipvault_demo_2.0.mp4'))) {
      return dir;
    }
  }
  return candidates[0];
}

export function buildShowcaseDemoItems(appRoot = DEFAULT_APP_ROOT) {
  const today = getBeijingDateString();
  const demoDir = resolveDemoAssetsDir(appRoot);
  const hasVideo = fs.existsSync(path.join(demoDir, 'clipvault_demo_2.0.mp4'));
  const hasCover = fs.existsSync(path.join(demoDir, 'cover.jpg'));

  const frameSpecs = [
    { file: 'frame_01.jpg', ts: '00:01', caption: '开场破题：收藏夹躺着几百条干货与发布会，真正看完不到 5%' },
    { file: 'frame_02.jpg', ts: '00:09', caption: '一条指令通用：豆包工作 / DeepSeek / Codex / Claude / Antigravity 全权接管' },
    { file: 'frame_03.jpg', ts: '00:17', caption: '1 次扫码登录、每晚 23:00 自动穿透，本地视觉无损省 75% 空间' },
    { file: 'frame_04.jpg', ts: '00:27', caption: '卡片策展流 + 液态玻璃 / 暖白纸感 / 黑色星空三套主题一键换肤' },
    { file: 'frame_05.jpg', ts: '00:38', caption: '双栏影音放映室：左边秒播、右边重点讲解与评论热评实时同步，点哪跳哪' },
    { file: 'frame_06.jpg', ts: '00:49', caption: '重点博主 iOS 堆叠专区 + 1G–8G 温和空间守护，清旧视频永保笔记' },
    { file: 'frame_07.jpg', ts: '01:01', caption: '100% 本地优先 · MIT 完全开源免费，让收藏真正成为你的知识' },
  ];

  const keyframes = frameSpecs
    .filter((f) => fs.existsSync(path.join(demoDir, f.file)))
    .map((f) => ({
      timestamp: f.ts,
      caption: f.caption,
      src: `/api/demo-assets/${f.file}`,
    }));

  const transcriptLines = [
    '[00:01] 收藏夹躺着几百条干货与发布会，真正看完的不到百分之五？现在，交给 ClipVault 2.0。',
    '[00:09] 点一下复制指令。豆包工作、DeepSeek Harness、Codex、Claude、Antigravity，发给任意 Agent，全权接管。',
    '[00:17] 只需一次扫码登录，每晚二十三点自动整理。视频本地无损精压，体积直省百分之七十五，十二个 MCP 工具随时听命。',
    '[00:27] DeepSeek R1、GPT 6.3 Astra、Claude Opus 5.5、Gemini 4 Neon、Muse AI 与豆包 2.2 Turbo，一眼尽览。三套精装主题，一键换肤。',
    '[00:38] 点开双栏放映室，左边流畅播放本地大片，悬停进度条随时预览；右边重点讲解与评论热评实时同步，点哪跳哪。',
    '[00:49] 重点关注世界 AI，iOS 堆叠翻阅近一年十五个精选与最新作品。一到八 G 温和提醒，上限自由调节，清旧视频永保笔记。',
    '[01:01] 百分百本地优先，MIT 开源免费。ClipVault 2.0，让收藏，真正成为你的知识。',
  ];

  return [
    {
      video_key: 'demo:clipvault-2.0-showcase',
      platform: 'douyin',
      video_id: 'clipvault_demo_2_0',
      title: '【官方演示】ClipVault 1 分钟上手全功能实机展示',
      author: 'ClipVault 官方演示',
      url: 'https://github.com/wanqianly/ClipVault',
      published_at: today,
      collected_at: today,
      duration: '01:07',
      cover_url: hasCover ? '/api/demo-assets/cover.jpg' : (keyframes[3]?.src || ''),
      local_video_path: hasVideo ? '/api/demo-assets/clipvault_demo_2.0.mp4' : '',
      source_list: '收藏',
      digg_count: 12800,
      comment_count: 326,
      category: '新手演示',
      content_type: '动手教程',
      tags: ['新手引导', '双栏放映室', 'AI Agent', '开源免费'],
      rating: 5,
      ad_flag: '无',
      penetration_level: 'L4',
      penetration_note: '内置实机演示视频（带完整中文口播、7 个精准时间码与实机关键帧，体验完可一键关闭移除）',
      value_score: 99,
      keyframes,
      contact_sheet_path: '',
      tldr: '一条指令交给任意 AI Agent，一次登录每晚 23:00 自动整理收藏；左边秒播原片，右边点重点时间码秒跳。',
      key_points: [
        '[00:01] 核心痛点：收藏夹躺着几百条干货却从不回看，ClipVault 帮你把收藏变成可读、可搜、可秒跳的本地知识库',
        '[00:09] 跨平台 Agent 接管：点左下角「设置 → 操作指南」一键复制指令，发给豆包、DeepSeek、Codex、Claude 等任意 Agent 全权部署',
        '[00:17] 一次扫码自动跑：首次扫码登录抖音后，每晚 23:00 自动整理新增收藏，本地视觉无损精压省约 75% 空间',
        '[00:27] 三套主题与卡片策展：液态玻璃、暖白纸感、黑色星空一键换肤；卡片只保留 2 行记忆钩子，不制造阅读负担',
        '[00:38] 双栏放映室联动（你正在体验）：试着点击左侧光学刻度进度条上的黄色重点，或点右侧任意蓝色时间码，视频会立刻精准跳转',
        '[00:49] 重点博主专区 + 存储守护：重点关注喜欢的博主，自动挑近 1 年精选 + 48 小时新作；超过空间上限自动清理旧视频、永久保留笔记',
        '[01:01] 100% 本地优先、MIT 开源免费：数据与登录态全部留在你自己的电脑里，零云端上传',
      ],
      steps: [
        '点击左下角「设置 → 操作指南」，复制那句 1 键部署指令发给你常用的 AI Agent（如豆包 / Claude / Codex）',
        '按 Agent 提示在软件内扫码登录一次视频平台（仅需登录一次）',
        '等 Agent 首次精选完最值钱的 15 条收藏，之后每天 23:00 自动增量整理，你只管喝着咖啡刷精华',
      ],
      resources: [
        'GitHub 开源仓库：https://github.com/wanqianly/ClipVault',
        '内置 15 工具 MCP Server + 一键复制 Agent 引导指令',
      ],
      pitfalls:
        '【体验小贴士】现在就可以点击左侧播放按钮看 67 秒完整中文口播演示，顺便点一点右侧的时间码、底部胶片带或切换上方「通俗解读 / 评论热评 / 同步逐字稿」标签。体验完点右上角关闭时，系统会问你是否移除这条演示视频，绝不污染你的真实收藏库。',
      plain_explainer:
        '你可以把 ClipVault 理解成「专门雇了一位夜间私人助理」：白天你刷到好视频照常随手收藏，晚上 11 点你常用的 AI Agent 自动把视频下载精压、听写语音、截出关键画面并写好大白话笔记放进这个工作台。第二天你点开就能 10 秒看懂一条 5 分钟的视频，想核对原话就点蓝色时间码直接跳过去听。',
      comment_highlights:
        '🔥 体验指南：这里展示原视频评论区的高赞精华、作者置顶工具链接和网友实测避坑。\n• 技巧 1：播放视频时，底部的光学刻度条会把每个重点标成三根醒目的浓黄色刻度，当前位置是最高的绯红刻度。\n• 技巧 2：遇到暂时不想看的分类或已经看过的重点博主视频，可以随时一键「先收起」，默认下次打开自动恢复，绝不影响后台继续收录。',
      extra_notes: '官方内置演示条目（is_demo=1）。体验完毕可一键移除，后续随时可在「设置 → 操作指南」重新载入。',
      transcript: transcriptLines.join('\n'),
      raw_text: 'ClipVault 内置实机演示条目（is_demo=1）',
    },
  ];
}
