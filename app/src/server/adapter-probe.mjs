import fs from 'node:fs';
import path from 'node:path';

export const PLATFORM_DISPLAY_NAMES = {
  douyin: '抖音',
  bilibili: '哔哩哔哩 B站',
  xiaohongshu: '小红书',
  kuaishou: '快手',
  youtube: 'YouTube 油管',
  channels: '微信视频号',
};

const PLATFORM_DOMAIN_ALLOWLIST = {
  douyin: ['douyin.com', 'iesdouyin.com'],
  bilibili: ['bilibili.com', 'b23.tv'],
  xiaohongshu: ['xiaohongshu.com', 'xhslink.com'],
  kuaishou: ['kuaishou.com', 'chenzhongtech.com'],
  youtube: ['youtube.com', 'youtu.be'],
  channels: ['channels.weixin.qq.com'],
};

const VIDEO_EXT_RE = /\.(mp4|mov|mkv|webm)$/i;
let probeInFlight = false;

function isDomainAllowed(hostname, allowedRoots) {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  return allowedRoots.some((root) => host === root || host.endsWith(`.${root}`));
}

function isPrivateOrLocalHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  return false;
}

export function extractUrlFromText(rawInput = '') {
  const text = String(rawInput || '').trim();
  if (!text) return '';
  if (VIDEO_EXT_RE.test(text) && !/^https?:\/\//i.test(text)) {
    return text.replace(/^["']|["']$/g, '').trim();
  }
  const m = text.match(/https?:\/\/[^\s<>"'`\u3002\uff0c\uff01\uff1f\uff1b\uff1a\u3001\uff09\u3011\u300b]+/i);
  if (m) {
    return m[0].replace(/[.,;!?:)\]]+$/, '');
  }
  return text;
}

export function detectPlatformFromTarget(rawInput = '', { explicitPlatform = '', channelsInboxDir = '' } = {}) {
  const explicit = String(explicitPlatform || '').trim().toLowerCase();
  const extracted = extractUrlFromText(rawInput);

  // Empty URL is only valid for WeChat Channels local inbox probe
  if (!extracted) {
    if (explicit === 'channels') {
      return {
        ok: true,
        platform: 'channels',
        platform_name: PLATFORM_DISPLAY_NAMES.channels,
        clean_url: '',
        mode: 'local_inbox',
      };
    }
    return {
      ok: false,
      status: 'empty_url',
      error: '请粘贴一条短视频公开链接（支持抖音/B站/小红书/快手/YouTube 分享口令）',
    };
  }

  // Local MP4 file path check (strictly for WeChat Channels / local video inbox)
  if (VIDEO_EXT_RE.test(extracted) && !/^https?:\/\//i.test(extracted) && !/^[a-zA-Z]+:\/\//.test(extracted)) {
    const abs = path.resolve(extracted);
    const inInbox = channelsInboxDir
      ? (() => {
          const rel = path.relative(path.resolve(channelsInboxDir), abs);
          return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
        })()
      : false;
    if (inInbox && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return {
        ok: true,
        platform: 'channels',
        platform_name: PLATFORM_DISPLAY_NAMES.channels,
        clean_url: abs,
        mode: 'local_file',
      };
    }
    if (explicit === 'channels' && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return {
        ok: true,
        platform: 'channels',
        platform_name: PLATFORM_DISPLAY_NAMES.channels,
        clean_url: abs,
        mode: 'local_file',
      };
    }
    return {
      ok: false,
      status: 'unsupported_url',
      error: '本地文件路径仅支持已存在的 MP4/MOV/MKV/WEBM 文件（视频号本地收件箱模式）',
    };
  }

  let parsed;
  try {
    parsed = new URL(extracted);
  } catch {
    return {
      ok: false,
      status: 'unsupported_url',
      error: '未能识别为有效链接，请粘贴完整的 https:// 短视频链接或手机分享口令',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      status: 'unsupported_url',
      error: '仅支持 http/https 官方短视频平台公开链接（已拦截非网页协议）',
    };
  }

  if (isPrivateOrLocalHost(parsed.hostname)) {
    return {
      ok: false,
      status: 'unsupported_url',
      error: '仅支持 6 大官方短视频平台公开链接（已拦截内网或本机地址）',
    };
  }

  let matchedPlatform = '';
  for (const [platId, roots] of Object.entries(PLATFORM_DOMAIN_ALLOWLIST)) {
    if (isDomainAllowed(parsed.hostname, roots)) {
      matchedPlatform = platId;
      break;
    }
  }

  if (!matchedPlatform) {
    return {
      ok: false,
      status: 'unsupported_url',
      error: `暂不支持域名「${parsed.hostname}」，目前仅放行 6 大官方短视频平台白名单域名`,
    };
  }

  if (explicit && explicit !== 'auto' && explicit !== matchedPlatform) {
    const expName = PLATFORM_DISPLAY_NAMES[explicit] || explicit;
    const matName = PLATFORM_DISPLAY_NAMES[matchedPlatform] || matchedPlatform;
    return {
      ok: false,
      status: 'platform_mismatch',
      error: `链接属于「${matName}」，与所选平台「${expName}」不一致，请切换为自动识别或对应平台`,
    };
  }

  return {
    ok: true,
    platform: matchedPlatform,
    platform_name: PLATFORM_DISPLAY_NAMES[matchedPlatform] || matchedPlatform,
    clean_url: parsed.toString(),
    mode: 'remote_url',
  };
}

function buildProbeFailureAdvice(platform, status, reason) {
  const platName = PLATFORM_DISPLAY_NAMES[platform] || platform;
  if (status === 'captcha_blocked') {
    return {
      suggestion: `触发了${platName}安全验证（滑块/风控）。请先在设置页点「扫码登录」完成一次人工验证，稍后再测。`,
      agent_prompt: `我用 ClipVault 自测${platName}单链接时触发了安全验证（${reason || 'captcha_blocked'}），请指导我如何在不违规的前提下恢复正常抓取。`,
    };
  }
  if (status === 'auth_expired') {
    return {
      suggestion: `${platName}本地登录态可能已失效或缺失，请点击该平台卡片的「扫码登录」重新授权。`,
      agent_prompt: `我的 ClipVault ${platName}登录态好像过期了（${reason || 'auth_expired'}），请帮我检查本机 Cookie 状态并指导重新登录。`,
    };
  }
  if (status === 'dependency_missing') {
    return {
      suggestion: `本机缺少解析依赖（如 playwright 或 yt-dlp）。可前往「设置 → 操作指南 → 本机环境自检」一键补齐。`,
      agent_prompt: `ClipVault 自测${platName}时提示缺少依赖：${reason || 'dependency_missing'}，请帮我执行 doctor 自检并补齐依赖。`,
    };
  }
  return {
    suggestion: `可以核对链接是否公开可访问、是否包含完整分享参数（如小红书 xsec_token），或直接让你的 Agent 帮排查。`,
    agent_prompt: `我用 ClipVault 探测${platName}单链接失败（状态：${status}，原因：${reason || '未知'}），请帮我跑 doctor 并检查适配器输出。`,
  };
}

export async function probeAdapterUrl({
  rawInput = '',
  explicitPlatform = '',
  authDir,
  channelsInboxDir = '',
  runAdapterFn,
  timeoutMs = 42_000,
}) {
  const detected = detectPlatformFromTarget(rawInput, { explicitPlatform, channelsInboxDir });
  if (!detected.ok) {
    return {
      ok: false,
      httpStatus: 400,
      platform: '',
      platform_name: '',
      status: detected.status,
      clean_url: '',
      elapsed_ms: 0,
      auth_file_exists: false,
      checks: [{ name: '链接识别与安全校验', ok: false, detail: detected.error }],
      preview: null,
      reason: detected.error,
      suggestion: '支持直接粘贴手机 App 复制的整段分享口令，或直接点「自测视频号收件箱」。',
      agent_prompt: '',
    };
  }

  if (probeInFlight) {
    return {
      ok: false,
      httpStatus: 409,
      platform: detected.platform,
      platform_name: detected.platform_name,
      status: 'busy',
      clean_url: detected.clean_url,
      elapsed_ms: 0,
      auth_file_exists: false,
      checks: [{ name: '并发保护', ok: false, detail: '当前已有另一个平台探测任务正在执行，请稍候几秒再试' }],
      preview: null,
      reason: '当前已有平台探测正在进行，请稍候几秒',
      suggestion: '等待当前探测完成后再次点击「真实探测」。',
      agent_prompt: '',
    };
  }

  probeInFlight = true;
  const startedAt = Date.now();
  const platform = detected.platform;
  const platformName = detected.platform_name;
  const authFile = path.join(authDir, `${platform}_cookies.json`);
  let authFileExists = false;
  try {
    authFileExists = fs.existsSync(authFile) && fs.statSync(authFile).size > 20;
  } catch {}

  const checks = [
    {
      name: '链接识别与安全校验',
      ok: true,
      detail:
        detected.mode === 'local_inbox'
          ? `已切换为${platformName}本地收件箱零风控自测模式`
          : `已识别为${platformName}官方域名并通过白名单校验`,
    },
    {
      name: '本机登录态文件',
      ok: authFileExists || platform === 'channels' || platform === 'bilibili',
      detail: authFileExists
        ? `已检测到本地登录态（${path.basename(authFile)}）`
        : platform === 'channels'
          ? '视频号支持本地 MP4 零风控直通，免登录即可解析'
          : platform === 'bilibili'
            ? '未保存 Cookie，将尝试以访客公开接口探测（建议登录以获取高清流与完整字幕）'
            : `尚未检测到 ${platform}_cookies.json，部分视频可能需要先扫码登录`,
    },
  ];

  try {
    let result = await runAdapterFn(
      platform,
      ['--action', 'probe-url', '--auth-file', authFile, '--url', detected.clean_url],
      timeoutMs
    );

    const rawErr = String(result?.reason || result?.error || '');
    const probeUnsupported =
      !result?.ok &&
      (/不支持的\s*action/i.test(rawErr) || /invalid choice/i.test(rawErr) || /unrecognized arguments/i.test(rawErr));

    if (probeUnsupported) {
      checks.push({
        name: '适配器实时元数据探测',
        ok: true,
        detail: '当前自定义插件暂未实现 probe-url，已自动回退执行 check-auth 登录态校验',
      });
      result = await runAdapterFn(platform, ['--action', 'check-auth', '--auth-file', authFile], 25_000);
    }

    const elapsedMs = Date.now() - startedAt;
    if (result?.ok) {
      const preview = result.preview || (result.title || result.video_id || result.author
        ? {
            video_id: String(result.video_id || ''),
            title: String(result.title || ''),
            author: String(result.author || ''),
            duration_sec: Number(result.duration_sec || 0),
            media_kind: String(result.media_kind || 'video'),
            has_stream: Boolean(result.has_stream),
            has_official_subtitle: Boolean(result.has_official_subtitle),
            comments_available: Boolean(result.comments_available),
            slide_count: Number(result.slide_count || 0),
            chapter_count: Number(result.chapter_count || 0),
            cover_url: String(result.cover_url || ''),
          }
        : null);
      if (!probeUnsupported) {
        const detailParts = [];
        if (preview?.title) detailParts.push(`成功读取《${preview.title.slice(0, 32)}》`);
        if (preview?.has_official_subtitle) detailParts.push('含官方/AI字幕');
        if (preview?.has_stream) detailParts.push('视频流可用');
        if (preview?.media_kind === 'image_note') detailParts.push(`图文笔记(${preview.slide_count || 0}图)`);
        checks.push({
          name: '适配器实时元数据探测',
          ok: true,
          detail: detailParts.join(' · ') || String(result.reason || '适配器连通性正常'),
        });
      }
      return {
        ok: true,
        httpStatus: 200,
        platform,
        platform_name: platformName,
        status: String(result.status || 'ok'),
        clean_url: detected.clean_url,
        elapsed_ms: elapsedMs,
        auth_file_exists: authFileExists,
        checks,
        preview,
        reason: String(result.reason || ''),
        suggestion: '',
        agent_prompt: '',
      };
    }

    const status = String(result?.status || 'probe_failed');
    const reason = String(result?.reason || result?.error || '未能读取该链接的元数据');
    const advice = buildProbeFailureAdvice(platform, status, reason);
    checks.push({
      name: '适配器实时元数据探测',
      ok: false,
      detail: reason,
    });
    return {
      ok: false,
      httpStatus: 200,
      platform,
      platform_name: platformName,
      status,
      clean_url: detected.clean_url,
      elapsed_ms: elapsedMs,
      auth_file_exists: authFileExists,
      checks,
      preview: null,
      reason,
      suggestion: advice.suggestion,
      agent_prompt: advice.agent_prompt,
    };
  } finally {
    probeInFlight = false;
  }
}
