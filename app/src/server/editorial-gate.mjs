/**
 * ClipVault Editorial Gate & Batch Contract Module
 *
 * Pure, side-effect-free validation and batch-checklist logic shared by
 * pipeline.mjs and automated regression tests.
 */

export const LAZY_TLDR_RE =
  /^(?:本视频|这个视频|该视频|此视频|视频中?|博主|作者).{0,8}(?:主要)?(?:介绍|讲述|分享|讲解|展示|盘点)了|(?:非常实用|干货满满|建议收藏|值得一[看学]|强烈推荐|不容错过)/;

export const TIMECODE_RE = /(?:\[|【)?(\d{1,2}):([0-5]\d)(?::([0-5]\d))?(?:\]|】)?/;

export function parseDurationSeconds(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 10000 ? Math.round(raw / 1000) : Math.round(raw);
  }
  const s = String(raw || '').trim();
  if (!s) return 0;
  const parts = s.split(':').map(Number);
  if (parts.every((n) => Number.isFinite(n))) {
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  const m = s.match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

export function countSubstantiveComments(comments) {
  if (!Array.isArray(comments)) return 0;
  let count = 0;
  for (const c of comments) {
    const txt = String(typeof c === 'string' ? c : (c?.text || c?.content || '')).replace(/[\s\p{P}\p{S}]+/gu, '');
    if (txt.length >= 6) count += 1;
  }
  return count;
}

export function buildCompactStyleMemory(styleMemory) {
  const rules = Array.isArray(styleMemory?.rules) ? styleMemory.rules.slice(0, 12) : [];
  const examples = Array.isArray(styleMemory?.examples)
    ? styleMemory.examples.slice(0, 5).map((ex) => ({
        field: ex.field,
        before: String(ex.before || '').slice(0, 80),
        after: String(ex.after || '').slice(0, 80),
      }))
    : [];
  const rawProfile = styleMemory?.reader_profile && typeof styleMemory.reader_profile === 'object'
    ? styleMemory.reader_profile
    : null;
  const readerProfile = rawProfile
    ? {
        identity: String(rawProfile.identity || '').trim(),
        current_focus: String(rawProfile.current_focus || '').trim(),
        knowledge_level: rawProfile.knowledge_level || 'intermediate',
        reading_depth: rawProfile.reading_depth || 'balanced',
        preferred_lenses: Array.isArray(rawProfile.preferred_lenses) ? rawProfile.preferred_lenses.slice(0, 8) : [],
        anti_preferences: String(rawProfile.anti_preferences || '').trim(),
        custom_prompt_note: String(rawProfile.custom_prompt_note || '').trim(),
      }
    : null;
  return { rules, recent_edit_examples: examples, ...(readerProfile ? { reader_profile: readerProfile } : {}) };
}

export function buildPerItemChecklist(pack) {
  const lvl = String(pack?.penetration_level || 'L1').toUpperCase();
  const isDeep = lvl === 'L4' || lvl === 'L3';
  const mediaKind = String(pack?.media_kind || 'video');
  const durationSec = parseDurationSeconds(pack?.duration);
  const validComments = countSubstantiveComments(pack?.top_comments);
  const hasRichVideoEvidence =
    isDeep &&
    mediaKind === 'video' &&
    (String(pack?.transcript || '').trim().length >= 60 || (Array.isArray(pack?.keyframes) && pack.keyframes.length >= 2));

  return {
    video_key: pack.video_key,
    penetration_level: lvl,
    media_kind: mediaKind,
    duration_sec: durationSec,
    keyframe_count: Array.isArray(pack?.keyframes) ? pack.keyframes.length : 0,
    transcript_chars: String(pack?.transcript || '').trim().length,
    valid_comments_count: validComments,
    require_timestamps: hasRichVideoEvidence,
    min_timestamps: hasRichVideoEvidence ? (durationSec > 0 && durationSec < 25 ? 1 : 2) : 0,
    require_comment_highlights: validComments >= 2,
    require_plain_explainer: isDeep,
    require_steps_if_tutorial: true,
  };
}

export function buildInlineMandatoryRules(batchIdx, totalBatches) {
  return {
    batch_notice: `【第 ${batchIdx} / ${totalBatches} 批 · 硬质检契约】服务端 commit 会逐条强制校验，以下任何一条违规都会直接拒收打回（exit code 2），严禁偷懒或跳条！`,
    hard_gates: [
      '1. 严禁漏条：本批 required_video_keys 中的每一条都必须产出并提交，少一条直接拒收。',
      '2. title：8~24 字干净事件/主题名，彻底删除 #话题 标签与空泛感叹修饰。',
      '3. tldr：严格 10~48 字（卡片 ≤2 行记忆钩子），直击核心结论/数据/做法；严禁「本视频主要介绍了/非常实用/干货满满/建议收藏」等套话。',
      '4. category：2~8 字自然人话分类（拒绝刻板四字八股，L3/L4 严禁填「未分类」）。',
      '5. key_points 时间码：凡 require_timestamps=true 的视频，至少 2 条要点开头必须带真实 [MM:SS] 时间码（取自 transcript/keyframes，严禁编造），驱动放映室进度条高亮联动。',
      '6. comment_highlights：凡 require_comment_highlights=true（有效高赞评论 ≥2 条），必须提炼作者置顶/工具链接/网友实测避坑，严禁留空。',
      '7. steps：当 content_type="动手教程" 且为 L3/L4 时，必须给出 ≥2 条完整有序实操步骤。',
      '8. plain_explainer：L3/L4 视频必填 ≥12 字大白话补充解读，结合主人背景把难懂概念讲透。',
      '9. deep_insights（v3.6 深度与广度精读，推荐 L3/L4 必填）：填写 { core_mechanism, mental_models[], counterpoints[], concepts:[{term,plain,analogy?}], action_scenarios[], breadth_links[], follow_up_questions[], personalized_angle }，严格对齐 user_style_memory.reader_profile。',
    ],
  };
}

export function validateEditorialBatch(summaryList, packMap, expectedKeys = []) {
  const violations = [];
  const submittedKeySet = new Set();

  for (let idx = 0; idx < summaryList.length; idx++) {
    const s = summaryList[idx];
    if (!s || typeof s !== 'object') {
      violations.push({ index: idx, field: 'item', code: 'invalid_object', message: `第 ${idx + 1} 条不是合法对象` });
      continue;
    }
    const pack = packMap.get(s.video_key) || (s.video_id ? packMap.get(s.video_id) : null);
    const vKey = pack?.video_key || String(s.video_key || s.video_id || `item_${idx + 1}`);
    if (pack?.video_key) submittedKeySet.add(pack.video_key);
    if (s.video_key) submittedKeySet.add(String(s.video_key));
    if (s.video_id) submittedKeySet.add(String(s.video_id));

    const reqs = pack
      ? buildPerItemChecklist(pack)
      : {
          penetration_level: String(s.penetration_level || 'L1').toUpperCase(),
          duration_sec: parseDurationSeconds(s.duration),
          require_timestamps: false,
          min_timestamps: 0,
          require_comment_highlights: false,
          require_plain_explainer: ['L4', 'L3'].includes(String(s.penetration_level || '').toUpperCase()),
          require_steps_if_tutorial: true,
        };

    // 1. Title hygiene
    const title = String(s.title || '').trim();
    if (!title || title.length < 4) {
      violations.push({ video_key: vKey, field: 'title', code: 'title_too_short', message: '标题缺失或过短（需 8~24 字干净主题名）' });
    } else if (title.length > 36) {
      violations.push({ video_key: vKey, field: 'title', code: 'title_too_long', message: `标题过长（当前 ${title.length} 字，上限 36 字，建议 8~24 字）` });
    } else if (/#[^\s#]+/.test(title)) {
      violations.push({ video_key: vKey, field: 'title', code: 'title_has_hashtag', message: '标题中残留原始 #话题 标签，请彻底清理' });
    }

    // 2. TLDR conciseness & anti-boilerplate
    const tldr = String(s.tldr || '').trim();
    if (tldr.length < 8) {
      violations.push({ video_key: vKey, field: 'tldr', code: 'tldr_too_short', message: '记忆钩子 tldr 缺失或过短（需 10~48 字直击核心结论）' });
    } else if (tldr.length > 58) {
      violations.push({ video_key: vKey, field: 'tldr', code: 'tldr_too_long', message: `记忆钩子 tldr 过长（当前 ${tldr.length} 字，会超出卡片 2 行，请精简到 48 字内）` });
    } else if (LAZY_TLDR_RE.test(tldr)) {
      violations.push({ video_key: vKey, field: 'tldr', code: 'tldr_boilerplate', message: 'tldr 含“本视频主要介绍了/干货满满/非常实用/建议收藏”等空洞套话，请改为直接输出最有价值的结论/做法/数字' });
    }

    // 3. Category
    const category = String(s.category || '').trim();
    if (!category || category.length < 2 || category.length > 14 || (reqs.require_plain_explainer && category === '未分类')) {
      violations.push({ video_key: vKey, field: 'category', code: 'invalid_category', message: '请填写 2~8 字自然通俗的人话分类（L3/L4 严禁填「未分类」）' });
    }

    // 4. key_points & [MM:SS] timestamps for L3/L4 videos
    const kps = Array.isArray(s.key_points)
      ? s.key_points.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (reqs.require_timestamps) {
      if (kps.length < 2) {
        violations.push({ video_key: vKey, field: 'key_points', code: 'key_points_too_few', message: `L3/L4 视频至少需要 2 条核心要点（当前仅 ${kps.length} 条）` });
      } else {
        let validTc = 0;
        let outOfBound = false;
        for (const kp of kps) {
          const m = kp.match(TIMECODE_RE);
          if (m) {
            const sec = m[3] !== undefined
              ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
              : Number(m[1]) * 60 + Number(m[2]);
            if (reqs.duration_sec > 15 && sec > reqs.duration_sec + 25) {
              outOfBound = true;
            } else {
              validTc += 1;
            }
          }
        }
        if (outOfBound) {
          violations.push({ video_key: vKey, field: 'key_points', code: 'timecode_out_of_range', message: `检测到超出视频时长（${reqs.duration_sec}s）的异常时间码，请核对真实 transcript/keyframes 时间戳` });
        }
        if (validTc < reqs.min_timestamps) {
          violations.push({ video_key: vKey, field: 'key_points', code: 'missing_timecodes', message: `缺少 [MM:SS] 真实时间码（至少需 ${reqs.min_timestamps} 条带时间码，当前仅 ${validTc} 条），否则放映室无法边播边高亮` });
        }
      }
    }

    // 5. comment_highlights when substantive comments exist
    const ch = String(s.comment_highlights || '').trim();
    if (reqs.require_comment_highlights && ch.length < 8) {
      violations.push({ video_key: vKey, field: 'comment_highlights', code: 'missing_comment_highlights', message: `该视频已抓到 ${reqs.valid_comments_count} 条有效高赞评论，必须提炼评论区精华（作者置顶/工具链接/避坑纠错），不可留空` });
    }

    // 6. steps required for 动手教程 (L3/L4)
    const cType = String(s.content_type || '').trim();
    const steps = Array.isArray(s.steps)
      ? s.steps.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (reqs.require_plain_explainer && cType === '动手教程' && steps.length < 2) {
      violations.push({ video_key: vKey, field: 'steps', code: 'missing_tutorial_steps', message: '体裁为「动手教程」的深度视频必须填写 ≥2 条可执行实操步骤 steps' });
    }

    // 7. plain_explainer required for L3/L4
    const explainer = String(s.plain_explainer || '').trim();
    if (reqs.require_plain_explainer && explainer.length < 12) {
      violations.push({ video_key: vKey, field: 'plain_explainer', code: 'missing_plain_explainer', message: 'L3/L4 视频必填 ≥12 字大白话补充解读 plain_explainer，防止主人看不懂' });
    }
  }

  // 8. Missing required video keys in batch
  if (Array.isArray(expectedKeys) && expectedKeys.length > 0) {
    const missingKeys = expectedKeys.filter((k) => {
      if (submittedKeySet.has(k)) return false;
      const p = packMap.get(k);
      if (p?.video_id && submittedKeySet.has(String(p.video_id))) return false;
      return true;
    });
    if (missingKeys.length > 0) {
      violations.unshift({
        field: 'required_video_keys',
        code: 'missing_video_keys',
        missing_keys: missingKeys,
        message: `本批漏提交了 ${missingKeys.length} 条视频（${missingKeys.join(', ')}），严禁偷懒跳过！`,
      });
    }
  }

  return violations;
}
