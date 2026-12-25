import fs from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { saveClipProSkill } from './clippro-skills-engine.mjs';

const CLI_CANDIDATES = ['claude', 'codex', 'gemini'];

function checkBinaryExists(cmd) {
  return new Promise((resolve) => {
    const finder = process.platform === 'win32' ? 'where.exe' : 'which';
    execFile(finder, [cmd], { timeout: 1500, windowsHide: true }, (err, stdout) => {
      if (err) return resolve('');
      const first = String(stdout || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean);
      resolve(first || '');
    });
  });
}

async function probeOllamaPassive(baseUrl = 'http://127.0.0.1:11434') {
  const url = `${String(baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '')}/api/tags`;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 550);
  try {
    const resp = await fetch(url, { method: 'GET', signal: ac.signal });
    if (!resp.ok) return { running: false, models: [] };
    const data = await resp.json();
    const models = Array.isArray(data?.models)
      ? data.models.map((m) => String(m?.name || '')).filter(Boolean)
      : [];
    return { running: true, models };
  } catch {
    return { running: false, models: [] };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeLocalAgentExecutors(directCfg = {}) {
  const cfg = directCfg && typeof directCfg === 'object' ? directCfg : {};
  const mode = String(cfg.mode || 'mcp_queue').trim();
  const [cliPaths, ollama] = await Promise.all([
    Promise.all(CLI_CANDIDATES.map(async (c) => [c, await checkBinaryExists(c)])),
    probeOllamaPassive(cfg.ollama_url || 'http://127.0.0.1:11434'),
  ]);
  const cliMap = Object.fromEntries(cliPaths);
  const installedClis = CLI_CANDIDATES.filter((c) => Boolean(cliMap[c]));

  const openaiBase = String(cfg.base_url || '').trim();
  const openaiModel = String(cfg.model || '').trim();
  const openaiReady = Boolean(openaiBase && openaiModel);

  const ollamaModel = String(cfg.ollama_model || ollama.models[0] || '').trim();
  const ollamaReady = Boolean(ollama.running && ollamaModel);

  const chosenCli = CLI_CANDIDATES.includes(cfg.cli_tool) ? cfg.cli_tool : installedClis[0] || '';
  const cliReady = Boolean(chosenCli && cliMap[chosenCli]);

  let directReady = false;
  let activeLabel = 'MCP 实时派单队列（接入的 Agent 自动接单写回）';
  if (mode === 'openai_compat' && openaiReady) {
    directReady = true;
    activeLabel = `直连秒跑 · ${openaiModel}`;
  } else if (mode === 'ollama' && ollamaReady) {
    directReady = true;
    activeLabel = `本机 Ollama · ${ollamaModel}`;
  } else if (mode === 'cli' && cliReady) {
    directReady = true;
    activeLabel = `本机 CLI · ${chosenCli}`;
  }

  return {
    active_mode: mode,
    direct_ready: directReady,
    active_label: activeLabel,
    executors: {
      mcp_queue: {
        ready: true,
        label: 'MCP 实时派单队列（零配置 · 适配豆包 / WorkBuddy / Antigravity / Claude / Codex）',
      },
      openai_compat: {
        ready: openaiReady,
        base_url: openaiBase,
        model: openaiModel,
        has_api_key: Boolean(String(cfg.api_key || '').trim()),
        label: openaiReady ? `OpenAI 兼容直连 (${openaiModel})` : '未配置直连模型地址',
      },
      ollama: {
        ready: ollamaReady,
        running: ollama.running,
        models: ollama.models,
        selected_model: ollamaModel,
        label: ollamaReady ? `本机 Ollama (${ollamaModel})` : ollama.running ? 'Ollama 已运行但未装模型' : '本机 Ollama 未启动',
      },
      cli: {
        ready: cliReady,
        installed: installedClis,
        paths: cliMap,
        selected_cli: chosenCli,
        label: cliReady ? `本机 CLI (${chosenCli})` : '未检测到本机 CLI Agent',
      },
    },
  };
}

export function extractJsonFromText(text = '') {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [];
  if (fenced && fenced[1]) candidates.push(fenced[1].trim());
  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(raw.slice(firstBrace, lastBrace + 1));
  }
  candidates.push(raw);
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
  }
  return null;
}

function buildSystemPromptForJob(job) {
  const jt = String(job?.job_type || '');
  if (jt === 'deconstruct_5d') {
    return [
      '你是顶级中文短视频商业拆解顾问。请直接输出严格合法的 JSON 对象（不要任何多余寒暄），包含以下 6 个中文字段：',
      '{"audience":"人群洞察","trigger_scene":"触发场景","narrative_structure":"叙事结构","persuasion_path":"情绪与传播诱因","conversion_hook":"互动转化收口","one_line_skeleton":"一句话可复刻骨架"}',
      '每项 25–120 字，直白犀利、杜绝空话。',
    ].join('\n');
  }
  if (jt === 'generate_script') {
    return '你是顶级中文短视频编导与动效科普脚本作者。严格遵循用户提供的 Skill 规则与表达 DNA，严禁出现任何禁用 AI 套话，直接输出可开拍/可配音的干净中文终稿，不要加多余寒暄。';
  }
  if (jt === 'generate_hooks') {
    return '你是短视频前 3 秒留存专家。针对给定主题，直接输出 5 组严格 ≤ 22 字的强反差开场钩子（反常识/结果前置/直观对比/痛点刺穿/现场实验），每组附「第 1 帧画面建议」，最后标出最推荐的 1 组。';
  }
  if (jt === 'analyze_video_metrics') {
    return '你是冷静犀利的短视频多平台增长复盘顾问。结合视频定位、已挂弹药、7 平台真实数据（如暂无数据则从定位与多平台适配角度给出发布前预判与回采关注点），输出精炼的中文深度解读与 3 条可落地优化动作。绝不编造不存在的数据。';
  }
  if (jt === 'custom_skill') {
    return '你是短视频创作方法论工程师。直接输出严格合法的 JSON 对象：{"id":"英文下划线slug","name":"中文技能名称","kind":"rewrite或deconstruct","category":"script/de_ai/motion_storyboard/deconstruct/tech_review/analytics之一","target_scene":"一句话适用场景","description":"一句话白话说明","body":"完整中文 Markdown 技能执行规则"}。';
  }
  return '你是中文短视频创作与多平台增长全能 Agent。请直白、精炼、可执行地完成以下任务。';
}

async function runOpenAiCompat(cfg, systemPrompt, userPrompt, timeoutMs = 45000) {
  const base = String(cfg.base_url || '').trim().replace(/\/+$/, '');
  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  const apiKey = String(cfg.api_key || '').trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: ac.signal,
      body: JSON.stringify({
        model: String(cfg.model || '').trim(),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.65,
      }),
    });
    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`直连端点返回 HTTP ${resp.status}：${text.slice(0, 220)}`);
    }
    const data = JSON.parse(text);
    const content = String(data?.choices?.[0]?.message?.content || '').trim();
    if (!content) throw new Error('直连模型返回空内容');
    return content;
  } finally {
    clearTimeout(timer);
  }
}

async function runOllamaDirect(cfg, systemPrompt, userPrompt, timeoutMs = 45000) {
  const base = String(cfg.ollama_url || 'http://127.0.0.1:11434').trim().replace(/\/+$/, '');
  const model = String(cfg.ollama_model || '').trim();
  if (!model) throw new Error('未选择 Ollama 模型');
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const resp = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ac.signal,
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    const text = await resp.text();
    if (!resp.ok) throw new Error(`Ollama 返回 HTTP ${resp.status}：${text.slice(0, 200)}`);
    const data = JSON.parse(text);
    const content = String(data?.message?.content || '').trim();
    if (!content) throw new Error('Ollama 返回空内容');
    return content;
  } finally {
    clearTimeout(timer);
  }
}

function runCliReadOnly(cliTool, systemPrompt, userPrompt, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const combined = `${systemPrompt}\n\n---\n\n${userPrompt}`;
    let args = [];
    if (cliTool === 'claude') {
      args = ['-p', '--tools', '', '--output-format', 'text'];
    } else if (cliTool === 'codex') {
      args = ['exec', '-'];
    } else if (cliTool === 'gemini') {
      args = ['-p', '严格按标准输入中的任务要求直接输出最终中文结果，不调用外部写工具。', '-o', 'text'];
    } else {
      return reject(new Error(`不支持的本机 CLI：${cliTool}`));
    }

    const isWin = process.platform === 'win32';
    const child = spawn(cliTool, args, {
      shell: isWin,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGTERM'); } catch {}
      reject(new Error(`本机 CLI (${cliTool}) 超过 ${Math.round(timeoutMs / 1000)} 秒未响应，已自动转入 MCP 派单队列`));
    }, timeoutMs);

    child.stdout?.on('data', (d) => { stdout += String(d); });
    child.stderr?.on('data', (d) => { stderr += String(d); });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`启动 ${cliTool} 失败：${err.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const out = stdout.trim();
      const errMsg = (stderr || out).trim();
      if (code !== 0 || !out) {
        if (/not logged in|login|authentication|trust/i.test(errMsg)) {
          return reject(new Error(`本机 ${cliTool} 尚未登录或未授权目录（${errMsg.slice(0, 120)}），已保留在 MCP 待办队列供已连接的 Agent 处理`));
        }
        return reject(new Error(`本机 ${cliTool} 退出码 ${code}：${errMsg.slice(0, 220)}`));
      }
      resolve(out);
    });

    try {
      child.stdin.write(combined);
      child.stdin.end();
    } catch {}
  });
}

export async function executeDirectAgentJob({ job, directCfg = {}, timeoutMs = 45000 }) {
  const mode = String(directCfg?.mode || 'mcp_queue').trim();
  const sys = buildSystemPromptForJob(job);
  const prompt = String(job?.prompt || '').trim();
  if (!prompt) throw new Error('任务指令为空');

  const t0 = Date.now();
  let text = '';
  let executor = mode;
  if (mode === 'openai_compat') {
    text = await runOpenAiCompat(directCfg, sys, prompt, timeoutMs);
    executor = `direct:${directCfg.model || 'openai_compat'}`;
  } else if (mode === 'ollama') {
    text = await runOllamaDirect(directCfg, sys, prompt, timeoutMs);
    executor = `ollama:${directCfg.ollama_model || 'local'}`;
  } else if (mode === 'cli') {
    const cli = String(directCfg.cli_tool || 'claude').trim();
    text = await runCliReadOnly(cli, sys, prompt, timeoutMs);
    executor = `cli:${cli}`;
  } else {
    throw new Error('当前为 MCP 队列模式，未开启直连秒跑');
  }
  return {
    text,
    parsed_json: extractJsonFromText(text),
    executor,
    elapsed_ms: Date.now() - t0,
  };
}

/**
 * Shared auto-commit helper: applies results produced by EITHER Direct Fast Engine OR External MCP Agent
 * right back into the exact ClipPro production / skill / analytics record!
 */
export function applyAgentJobResult({ store, clipproDir, job, resultText = '', resultJson = null, executor = 'agent' }) {
  const jt = String(job?.job_type || '').trim();
  const targetId = Number(job?.target_id || 0);
  const text = String(resultText || '').trim();
  const jsonObj = resultJson && typeof resultJson === 'object' ? resultJson : extractJsonFromText(text);

  if (jt === 'deconstruct_5d' && targetId > 0) {
    const dec = jsonObj && typeof jsonObj === 'object'
      ? {
          audience: String(jsonObj.audience || '').trim(),
          trigger_scene: String(jsonObj.trigger_scene || '').trim(),
          narrative_structure: String(jsonObj.narrative_structure || '').trim(),
          persuasion_path: String(jsonObj.persuasion_path || '').trim(),
          conversion_hook: String(jsonObj.conversion_hook || '').trim(),
          one_line_skeleton: String(jsonObj.one_line_skeleton || '').trim(),
        }
      : { one_line_skeleton: text.slice(0, 600) };
    const updated = store.updateClipProProduction(targetId, { deconstruct_5d: dec, record_history: false });
    return {
      applied: Boolean(updated),
      target_type: 'production',
      target_id: targetId,
      summary: updated ? `已自动写回作品 ${updated.code} 的五维商业拆解面板` : '目标作品不存在',
    };
  }

  if (jt === 'generate_script' && targetId > 0 && text) {
    const updated = store.updateClipProProduction(targetId, {
      draft_script: text,
      record_history: true,
      history_label: `${executor} 自动精修前`,
    });
    return {
      applied: Boolean(updated),
      target_type: 'production',
      target_id: targetId,
      summary: updated ? `已自动写回作品 ${updated.code} 的定稿区（已保留上一版可随时撤销）` : '目标作品不存在',
    };
  }

  if (jt === 'analyze_video_metrics' && targetId > 0 && text) {
    const updated = store.updateClipProProduction(targetId, {
      review_notes: text,
      record_history: false,
    });
    return {
      applied: Boolean(updated),
      target_type: 'production',
      target_id: targetId,
      summary: updated ? `已自动写回作品 ${updated.code} 的视频详细解读与数据复盘结论` : '目标作品不存在',
    };
  }

  if (jt === 'custom_skill' && clipproDir) {
    const sk = jsonObj && jsonObj.body ? jsonObj : null;
    if (sk) {
      const saved = saveClipProSkill(clipproDir, {
        id: sk.id,
        name: sk.name || '定制中文创作 Skill',
        kind: ['dna', 'deconstruct', 'rewrite'].includes(sk.kind) ? sk.kind : 'rewrite',
        category: sk.category || 'script',
        target_scene: sk.target_scene || '',
        description: sk.description || '',
        body: sk.body,
      });
      return {
        applied: Boolean(saved),
        target_type: 'skill',
        target_id: 0,
        summary: saved ? `已自动生成并安装本地中文 Skill「${saved.name}」` : 'Skill 写入失败',
      };
    }
  }

  if (jt === 'collect_publish_metrics' && jsonObj && Array.isArray(jsonObj.entries) && jsonObj.entries.length > 0) {
    const saved = store.commitPublishMetricsBatch(jsonObj.entries, { source_agent: executor });
    return {
      applied: saved.length > 0,
      target_type: 'analytics',
      target_id: targetId,
      summary: `已自动写回 ${saved.length} 条分平台真实数据快照`,
    };
  }

  return {
    applied: Boolean(text || jsonObj),
    target_type: job?.target_type || 'general',
    target_id: targetId,
    summary: text ? 'Agent 已完成任务并保存结果（可在任务中心一键查看或复制）' : '任务已标记完成',
  };
}
