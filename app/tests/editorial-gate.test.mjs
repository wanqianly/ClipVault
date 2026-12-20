import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPerItemChecklist,
  parseDurationSeconds,
  validateEditorialBatch,
} from '../src/server/editorial-gate.mjs';

describe('Editorial Gate (validateEditorialBatch & duration parsing)', () => {
  it('parses clock strings, millisecond integers, and plain seconds accurately', () => {
    assert.equal(parseDurationSeconds('01:07'), 67);
    assert.equal(parseDurationSeconds('01:02:03'), 3723);
    assert.equal(parseDurationSeconds(67100), 67);
    assert.equal(parseDurationSeconds(45), 45);
    assert.equal(parseDurationSeconds(''), 0);
  });

  it('rejects lazy summaries, missing keys, hashtags, missing timecodes, and missing comments/steps/explainer', () => {
    const packA = {
      video_key: 'douyin:1001',
      penetration_level: 'L4',
      media_kind: 'video',
      duration: '02:10',
      transcript: '这是一段足够长的逐字稿文本用于触发时间码强制校验逻辑，包含模型参数、实测对比以及部署步骤说明。'.repeat(2),
      keyframes: [{ timestamp: '00:15' }, { timestamp: '01:05' }],
      top_comments: [
        { text: '亲测这个参数在 Windows 上必须打开 faststart 否则拖动卡顿' },
        { text: '作者置顶已经把最新脚本链接放 GitHub 了，实测有效' },
      ],
    };
    const packB = {
      video_key: 'douyin:1002',
      penetration_level: 'L3',
      media_kind: 'video',
      duration: '00:45',
      transcript: '另一段待提交视频的逐字稿内容，这里模拟 Agent 偷懒漏提。'.repeat(2),
      keyframes: [],
      top_comments: [],
    };
    const packMap = new Map([
      [packA.video_key, packA],
      [packB.video_key, packB],
    ]);

    const checklist = buildPerItemChecklist(packA);
    assert.equal(checklist.require_timestamps, true);
    assert.equal(checklist.require_comment_highlights, true);
    assert.equal(checklist.require_plain_explainer, true);

    const lazyBatch = [
      {
        video_key: 'douyin:1001',
        title: '超好用工具 #AI神器 #效率',
        tldr: '本视频主要介绍了非常实用干货满满的AI工具建议收藏',
        category: '未分类',
        content_type: '动手教程',
        key_points: ['没有时间码的一条', '依然没有时间码'],
        steps: ['只有一步'],
        comment_highlights: '',
        plain_explainer: '太短',
      },
    ];

    const violations = validateEditorialBatch(lazyBatch, packMap, ['douyin:1001', 'douyin:1002']);
    const codes = new Set(violations.map((v) => v.code));
    assert.ok(codes.has('missing_video_keys'));
    assert.ok(codes.has('title_has_hashtag'));
    assert.ok(codes.has('tldr_boilerplate'));
    assert.ok(codes.has('invalid_category'));
    assert.ok(codes.has('missing_timecodes'));
    assert.ok(codes.has('missing_comment_highlights'));
    assert.ok(codes.has('missing_tutorial_steps'));
    assert.ok(codes.has('missing_plain_explainer'));
  });

  it('accepts a complete, high-signal batch with zero violations', () => {
    const packA = {
      video_key: 'douyin:2001',
      penetration_level: 'L4',
      media_kind: 'video',
      duration: '01:30',
      transcript: '这是一段真实的口播教学逐字稿，详细讲解了配置参数与避坑细节，方便核对时间戳。'.repeat(2),
      keyframes: [{ timestamp: '00:12' }, { timestamp: '00:48' }],
      top_comments: [
        { text: 'Windows 下需要先安装 ffmpeg 并加入 PATH 环境变量' },
        { text: '实测 CRF 25 体积缩小七成且文字依然锐利' },
      ],
    };
    const packMap = new Map([[packA.video_key, packA]]);
    const goodBatch = [
      {
        video_key: 'douyin:2001',
        title: 'FFmpeg 视觉无损精压参数实测',
        tldr: '用 H.264 CRF 25 + faststart 精压 720p 视频，体积直省 75% 且秒播秒拖。',
        category: '视频出片',
        content_type: '动手教程',
        key_points: [
          '[00:12] 优先使用 libx264 + CRF 25 平衡画质与兼容性',
          '[00:48] 必须加 -movflags +faststart 才能实现进度条秒跳',
        ],
        steps: ['安装 FFmpeg 并确认终端可执行', '运行带 faststart 的压制命令并检查文件体积'],
        comment_highlights: '网友实测 CRF 25 清晰度与体积最均衡，Windows 需把 ffmpeg 加入 PATH。',
        plain_explainer: '简单说就是把动辄几十兆的原片压成几兆，但肉眼几乎看不出糊，且拖进度条不用等缓冲。',
      },
    ];

    const violations = validateEditorialBatch(goodBatch, packMap, ['douyin:2001']);
    assert.deepEqual(violations, []);
  });
});
