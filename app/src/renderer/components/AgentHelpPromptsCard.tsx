import * as React from 'react';
import { Copy, MessageCircleQuestion, Sparkles, Wrench, Compass } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';

const QUICK_ASK_PROMPTS = [
  {
    id: 'env-doctor',
    label: '自动检查并装齐环境依赖',
    hint: '缺 Python / FFmpeg / Whisper / 浏览器内核？一键让 Agent 静默装好',
    icon: Wrench,
    prompt:
      '帮我检查本机 ClipVault 的运行环境（先读 http://127.0.0.1:4688/api/health 并运行 doctor --json），缺 Python/FFmpeg/yt-dlp/Whisper 或浏览器内核的话直接帮我静默装好，用大白话告诉我结果就行。',
  },
  {
    id: 'repair-comments',
    label: '排查抓不到视频 / 补齐历史热评',
    hint: '有失败、超时或缺少热评的收藏，交给 Agent 自动排查与补齐',
    icon: Sparkles,
    prompt:
      '帮我检查一下 ClipVault 最近有没有抓取失败、超时或缺少评论区热评的视频（看 repair 队列与状态），能自动补齐的直接帮我跑完，需要我扫码或确认的用大白话告诉我。',
  },
  {
    id: 'guide-adapter',
    label: '教我上手 / 帮我扩展新平台',
    hint: '不知道能使唤它干什么，或想新增其他平台，直接发这句',
    icon: Compass,
    prompt:
      '请先读取本机 ClipVault 的 AGENT_BOOTSTRAP.md 和 ADAPTER_SPEC.md，用大白话告诉我现在都能让你帮我干哪些事；如果我想新增其他视频平台，也由你按规范帮我接好。',
  },
] as const;

async function copyPromptText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function AgentHelpPromptsCard() {
  const handleCopy = async (label: string, text: string) => {
    const ok = await copyPromptText(text);
    if (ok) {
      toast.success(`已复制「${label}」提问指令，直接粘贴发给你的 Agent 即可`);
    } else {
      toast.error('复制失败，请手动选中复制');
    }
  };

  return (
    <section className="p-4 rounded-[12px] border border-sky-500/30 bg-sky-500/[0.05] space-y-2.5">
      <div className="space-y-0.5">
        <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--cv-ink)]">
          <MessageCircleQuestion className="w-4 h-4 text-sky-500 shrink-0" />
          <span>不会装环境 / 遇到问题不知道怎么弄？直接一键问你的 Agent</span>
        </div>
        <p className="m-0 text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed">
          你不需要自己折腾 Python、FFmpeg 或命令行——点一下复制下面任意一句话，发给豆包 / 腾讯 WorkBuddy / Codex / Claude / DeepSeek / Antigravity 即可让它全权帮你搞定。
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2">
        {QUICK_ASK_PROMPTS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)]"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--cv-ink)]">
                  <Icon className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span>{item.label}</span>
                </div>
                <p className="m-0 text-[11px] text-[var(--cv-ink-muted)] leading-snug">{item.hint}</p>
              </div>
              <Button
                size="sm"
                variant="subtle"
                className="shrink-0"
                onClick={() => void handleCopy(item.label, item.prompt)}
              >
                <Copy className="w-3 h-3" />
                <span>复制提问</span>
              </Button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
