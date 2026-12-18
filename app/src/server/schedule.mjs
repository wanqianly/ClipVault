#!/usr/bin/env node
/**
 * ClipVault 定时与漏跑补跑判定器（schedule.mjs）
 * - 读取 clipvault.config.json 中的 schedule.enabled / schedule.time / catch_up_on_boot
 * - 精准按北京时间判断是否到点或昨日漏跑需要开机补跑（同一天绝不重复触发）
 * - 可输出安全的 Windows 任务计划命令（仅输出不擅自修改系统计划，执行需主人同意）
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.mjs';
import { getBeijingDateString } from './parser.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.CLIPVAULT_DATA_DIR || path.join(APP_ROOT, 'data');
const DB_PATH = process.env.CLIPVAULT_DB || path.join(DATA_DIR, 'clipvault.db');
const CONFIG_PATH = path.join(DATA_DIR, 'clipvault.config.json');

export function getBeijingTimeParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (t) => parts.find((p) => p.type === t)?.value || '00';
  const y = pick('year');
  const m = pick('month');
  const d = pick('day');
  const hh = Number(pick('hour')) % 24;
  const mm = Number(pick('minute'));
  return {
    dateStr: `${y}-${m}-${d}`,
    hh,
    mm,
    minutesOfDay: hh * 60 + mm,
    timeStr: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
  };
}

export function evaluateScheduleStatus(store, nowDate = new Date()) {
  const config = store.getConfig();
  const sched = config.schedule || { enabled: true, time: '23:00', catch_up_on_boot: true };
  const lastRunDate = store.getSetting('last_scheduled_run_date', '');
  const lastRunAt = store.getSetting('last_scheduled_run_at', '');
  const now = getBeijingTimeParts(nowDate);
  const yesterday = getBeijingDateString(new Date(nowDate.getTime() - 86400_000));

  const [targetH = 23, targetM = 0] = String(sched.time || '23:00').split(':').map(Number);
  const targetMinutes = targetH * 60 + targetM;

  let dueNow = false;
  let reason = 'waiting_for_time';

  if (!sched.enabled) {
    dueNow = false;
    reason = 'disabled';
  } else if (lastRunDate === now.dateStr) {
    dueNow = false;
    reason = 'already_ran_today';
  } else if (now.minutesOfDay >= targetMinutes) {
    dueNow = true;
    reason = 'scheduled_time_reached';
  } else if (sched.catch_up_on_boot && lastRunDate && lastRunDate < yesterday) {
    // 昨天（或更早）没跑，今天开机还没到 23:00 -> 自动触发 1 次补跑
    dueNow = true;
    reason = 'catch_up_missed_run';
  } else if (sched.catch_up_on_boot && !lastRunDate && config.initial_completed) {
    dueNow = true;
    reason = 'catch_up_missed_run';
  }

  return {
    enabled: Boolean(sched.enabled),
    schedule_time: sched.time || '23:00',
    catch_up_on_boot: Boolean(sched.catch_up_on_boot),
    beijing_now: `${now.dateStr} ${now.timeStr}`,
    last_run_date: lastRunDate || null,
    last_run_at: lastRunAt || null,
    due_now: dueNow,
    reason,
    windows_task_example: {
      create_daily: `schtasks /Create /TN "ClipVault-Daily-Check" /TR "node \\"${path.join(__dirname, 'schedule.mjs')}\\" --status --json" /SC DAILY /ST ${sched.time || '23:00'} /F`,
      delete_daily: 'schtasks /Delete /TN "ClipVault-Daily-Check" /F',
    },
  };
}

function main() {
  const args = process.argv.slice(2);
  const store = createDatabase(DB_PATH, CONFIG_PATH);

  if (args.includes('--mark-ran')) {
    const today = getBeijingDateString();
    store.setSetting('last_scheduled_run_date', today);
    store.setSetting('last_scheduled_run_at', new Date().toISOString());
    const st = evaluateScheduleStatus(store);
    store.close();
    console.log(JSON.stringify({ ok: true, marked_date: today, ...st }, null, 2));
    return;
  }

  const st = evaluateScheduleStatus(store);
  store.close();

  if (args.includes('--json') || args.includes('--check-due') || args.includes('--status')) {
    console.log(JSON.stringify(st, null, 2));
    if (args.includes('--check-due')) {
      process.exit(st.due_now ? 0 : 2);
    }
    return;
  }

  console.log(`[ClipVault Schedule] 开关: ${st.enabled ? '开启' : '关闭'} | 设定时间: ${st.schedule_time} | 北京时间: ${st.beijing_now}`);
  console.log(`  上次运行: ${st.last_run_date || '从未'} | 当前是否应执行: ${st.due_now ? 'YES' : 'NO'} (${st.reason})`);
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirect) main();
