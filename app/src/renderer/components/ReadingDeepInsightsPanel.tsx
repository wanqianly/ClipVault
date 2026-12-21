import * as React from 'react';
import {
  AlertTriangle,
  BookOpenText,
  Compass,
  Copy,
  HelpCircle,
  Lightbulb,
  Link2,
  Pencil,
  ShieldCheck,
  Sparkles,
  Target,
  UserCog,
} from 'lucide-react';
import { toast } from 'sonner';
import type { ReaderProfile, VideoItem } from '@/lib/api';
import {
  buildAgentDeepFollowupPrompt,
  copyToClipboard,
  PLATFORM_META,
} from '@/lib/utils';

interface ReadingDeepInsightsPanelProps {
  item: VideoItem;
  pMeta: { code: string; label: string; desc: string };
  readerProfile?: ReaderProfile | null;
  onEditNotes: () => void;
  onJumpRelated: (id: number) => void;
  onOpenPersonalization?: () => void;
}

const DEPTH_LABELS: Record<string, string> = {
  concise: '精简速读',
  balanced: '均衡实用',
  deep: '深度拆解',
};

export function ReadingDeepInsightsPanel({
  item,
  pMeta,
  readerProfile,
  onEditNotes,
  onJumpRelated,
  onOpenPersonalization,
}: ReadingDeepInsightsPanelProps) {
  const di = item.deep_insights;
  const hasStructuredDeep = Boolean(
    di &&
      (di.core_mechanism?.trim() ||
        di.personalized_angle?.trim() ||
        (di.mental_models && di.mental_models.length > 0) ||
        (di.concepts && di.concepts.length > 0) ||
        (di.counterpoints && di.counterpoints.length > 0) ||
        (di.action_scenarios && di.action_scenarios.length > 0) ||
        (di.breadth_links && di.breadth_links.length > 0) ||
        (di.follow_up_questions && di.follow_up_questions.length > 0))
  );

  // Deduplicate penetration label (PENETRATION_META.L4.label already starts with "L4 ")
  const evidenceLabel = pMeta.label.startsWith(pMeta.code)
    ? pMeta.label
    : `${pMeta.code} ${pMeta.label}`;

  const defaultQuestions = [
    '这套方法在我的场景下有哪些隐含前提？如果只做第一步，最小可行动作是什么？',
    '有没有和视频结论相反的案例或更低成本的替代方案？',
    '把这条视频和库里相关笔记放在一起看，可以提炼出哪条通用原则？',
  ];
  const questions =
    di?.follow_up_questions && di.follow_up_questions.length > 0
      ? di.follow_up_questions
      : defaultQuestions;

  const handleCopyFollowup = async (q: string) => {
    const prompt = buildAgentDeepFollowupPrompt(item, q, readerProfile);
    const ok = await copyToClipboard(prompt);
    if (ok) toast.success('已复制追问指令，直接粘贴给你的 Agent');
  };

  const handleCopyEnrichPrompt = async () => {
    const prompt = [
      `请用 ClipVault MCP 或 CLI 为视频 id=${item.id}《${item.title}》补充「深度精读」结构化字段 deep_insights：`,
      '- core_mechanism：底层机制与核心原理（1-2 句）',
      '- mental_models：2-4 个可迁移心智模型',
      '- concepts：2-4 个核心概念白话词典（{ term, plain, analogy? }）',
      '- counterpoints：1-3 条反方视角与适用边界',
      '- action_scenarios：2-3 条落地应用场景',
      '- breadth_links：2-4 个跨界关联延展概念',
      '- follow_up_questions：2-3 个值得继续追问的好问题',
      '- personalized_angle：结合我背景的个性化解读视角',
      readerProfile?.identity
        ? `\n请结合我的读者画像来写：身份=${readerProfile.identity}，关注=${readerProfile.current_focus || '通用提升'}，深度=${DEPTH_LABELS[readerProfile.reading_depth] || readerProfile.reading_depth}，视角=${(readerProfile.preferred_lenses || []).join('/') || '全面'}。`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    const ok = await copyToClipboard(prompt);
    if (ok) toast.success('已复制深度精读补全指令，发给 Agent 即可回写');
  };

  const roleSummary = readerProfile
    ? [
        readerProfile.identity,
        readerProfile.reading_depth ? DEPTH_LABELS[readerProfile.reading_depth] : '',
        readerProfile.preferred_lenses?.length ? readerProfile.preferred_lenses.slice(0, 2).join(' · ') : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div className="space-y-3.5" data-deep-insights-panel="true">
      {/* Personalization Context Pill */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
        <div className="flex items-center gap-2 min-w-0 text-[11.5px] text-[var(--cv-ink-2)]">
          <UserCog className="w-3.5 h-3.5 text-[var(--cv-accent)] shrink-0" />
          <span className="truncate">
            {roleSummary ? `当前解读视角：${roleSummary}` : '未设置个人解读视角（通用模式）'}
          </span>
        </div>
        {onOpenPersonalization && (
          <button
            type="button"
            onClick={onOpenPersonalization}
            className="text-[11px] font-semibold text-[var(--cv-accent)] hover:underline shrink-0 cursor-pointer"
          >
            调整画像
          </button>
        )}
      </div>

      {/* Plain Explainer Card */}
      {item.plain_explainer ? (
        <section className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/70 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--cv-accent)]">
              <BookOpenText className="w-4 h-4" />
              <span>Agent 通俗解读与背景补充</span>
            </div>
            <button
              type="button"
              onClick={onEditNotes}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--cv-accent)] hover:underline cursor-pointer"
            >
              <Pencil className="w-2.5 h-2.5" />
              <span>编辑解读</span>
            </button>
          </div>
          <p className="m-0 text-[13.5px] leading-[1.75] text-[var(--cv-ink)] whitespace-pre-wrap">
            {item.plain_explainer}
          </p>
        </section>
      ) : (
        <div className="p-4 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12.5px] text-[var(--cv-ink-muted)] space-y-2">
          <div>该条目暂无通俗解读，可点右上角「编辑」补充，或一键让 Agent 生成深度拆解。</div>
          <button
            type="button"
            onClick={handleCopyEnrichPrompt}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[var(--cv-accent)]/35 bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] text-[11.5px] font-semibold cursor-pointer hover:opacity-90"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>复制指令让 Agent 生成深度精读</span>
          </button>
        </div>
      )}

      {/* Structured Deep Insights */}
      {hasStructuredDeep ? (
        <>
          {di?.core_mechanism?.trim() && (
            <section
              className="rounded-[12px] border p-3.5 space-y-1.5"
              style={{
                borderColor: 'color-mix(in oklab, var(--cv-accent) 28%, var(--cv-border))',
                backgroundColor: 'color-mix(in oklab, var(--cv-accent) 6%, var(--cv-surface))',
              }}
            >
              <div className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-[var(--cv-accent)]">
                <Lightbulb className="w-3.5 h-3.5" />
                <span>底层机制 / 核心原理</span>
              </div>
              <p className="m-0 text-[13px] leading-relaxed text-[var(--cv-ink)]">
                {di.core_mechanism}
              </p>
            </section>
          )}

          {di?.personalized_angle?.trim() && (
            <section className="rounded-[12px] border border-emerald-500/25 bg-emerald-500/6 p-3.5 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-emerald-700 dark:text-emerald-300">
                <UserCog className="w-3.5 h-3.5" />
                <span>针对你的个性化视角</span>
              </div>
              <p className="m-0 text-[12.5px] leading-relaxed text-[var(--cv-ink)]">
                {di.personalized_angle}
              </p>
            </section>
          )}

          {di?.mental_models && di.mental_models.length > 0 && (
            <section className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>可迁移心智模型</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {di.mental_models.map((m, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)]"
                  >
                    {m}
                  </span>
                ))}
              </div>
            </section>
          )}

          {di?.concepts && di.concepts.length > 0 && (
            <section className="space-y-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                <BookOpenText className="w-3.5 h-3.5 text-sky-500" />
                <span>核心概念白话词典</span>
              </div>
              <div className="space-y-1.5">
                {di.concepts.map((c, idx) => (
                  <div
                    key={idx}
                    className="rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/60 p-3 space-y-1"
                  >
                    <div className="text-[12.5px] font-bold text-[var(--cv-ink)]">{c.term}</div>
                    <div className="text-[12px] text-[var(--cv-ink-2)] leading-relaxed">{c.plain}</div>
                    {c.analogy && (
                      <div className="text-[11.5px] text-[var(--cv-accent)]">类比：{c.analogy}</div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {di?.action_scenarios && di.action_scenarios.length > 0 && (
            <section className="space-y-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                <Target className="w-3.5 h-3.5 text-sky-500" />
                <span>落地应用场景</span>
              </div>
              <div className="space-y-1.5">
                {di.action_scenarios.map((sc, idx) => (
                  <div
                    key={idx}
                    className="rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] px-3 py-2 text-[12.5px] text-[var(--cv-ink)] leading-relaxed"
                  >
                    • {sc}
                  </div>
                ))}
              </div>
            </section>
          )}

          {di?.counterpoints && di.counterpoints.length > 0 && (
            <section className="rounded-[12px] border border-amber-500/30 bg-amber-500/6 p-3.5 space-y-2">
              <div className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>反方视角与适用边界</span>
              </div>
              <ul className="m-0 pl-4 space-y-1 text-[12px] text-[var(--cv-ink-2)] leading-relaxed">
                {di.counterpoints.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </section>
          )}

          {di?.breadth_links && di.breadth_links.length > 0 && (
            <section className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                <Link2 className="w-3.5 h-3.5" />
                <span>跨界关联延展</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {di.breadth_links.map((lk, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded-full border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[11.5px] text-[var(--cv-ink)]"
                  >
                    {lk}
                  </span>
                ))}
              </div>
            </section>
          )}
        </>
      ) : item.plain_explainer ? (
        <section className="rounded-[12px] border border-dashed border-[var(--cv-border)] bg-[var(--cv-surface)] p-3 flex items-center justify-between gap-3">
          <div className="text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed">
            <span className="font-semibold text-[var(--cv-ink)]">还没有结构化深度精读？</span>
            可让 Agent 补齐「底层机制 · 心智模型 · 反方边界 · 概念词典 · 落地场景」。
          </div>
          <button
            type="button"
            onClick={handleCopyEnrichPrompt}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-[var(--cv-accent)]/35 bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] text-[11px] font-semibold shrink-0 cursor-pointer hover:opacity-90"
          >
            <Sparkles className="w-3 h-3" />
            <span>复制补全指令</span>
          </button>
        </section>
      ) : null}

      {/* Extra Notes */}
      {item.extra_notes && (
        <section className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] p-3.5 space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)]">
            补充备注
          </div>
          <p className="m-0 text-[12.5px] leading-relaxed text-[var(--cv-ink-2)] whitespace-pre-wrap">
            {item.extra_notes}
          </p>
        </section>
      )}

      {/* Penetration Evidence (fixed duplicate L4 L4!) */}
      <section className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 p-3.5 text-[12px] text-[var(--cv-ink-2)] space-y-1">
        <div className="font-semibold text-[var(--cv-ink)]">
          穿透证据：{evidenceLabel}（价值分 {item.value_score || 0}）
        </div>
        <div>{item.penetration_note || pMeta.desc}</div>
      </section>

      {/* Ask Agent Follow-up Questions */}
      <section className="space-y-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
          <HelpCircle className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
          <span>向 Agent 深度追问（点击复制提问指令）</span>
        </div>
        <div className="space-y-1.5">
          {questions.map((q, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => void handleCopyFollowup(q)}
              className="w-full text-left px-3 py-2 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] flex items-start justify-between gap-2 text-[12px] text-[var(--cv-ink)] cursor-pointer transition-colors"
            >
              <span className="leading-relaxed">{q}</span>
              <Copy className="w-3.5 h-3.5 text-[var(--cv-accent)] shrink-0 mt-0.5" />
            </button>
          ))}
        </div>
      </section>

      {/* Enhanced Related Videos with Match Reasons */}
      {item.related && item.related.length > 0 && (
        <section className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
            <Compass className="w-3.5 h-3.5" />
            <span>库内关联视频（一点直跳）</span>
          </div>
          <div className="space-y-1.5">
            {item.related.map((rel) => (
              <button
                key={rel.id}
                type="button"
                onClick={() => onJumpRelated(rel.id)}
                className="w-full text-left p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/60 hover:border-[var(--cv-accent)] flex items-start justify-between gap-2 cursor-pointer transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-[13px] font-semibold text-[var(--cv-ink)] truncate">
                    {rel.title}
                  </div>
                  <div className="text-[11.5px] text-[var(--cv-ink-muted)]">
                    @{rel.author || '未知'} · {PLATFORM_META[rel.platform]?.short || '抖音'}
                    {rel.rating > 0 ? ` · ★${rel.rating}.0` : ''}
                  </div>
                  {rel.tldr && (
                    <div className="text-[11.5px] text-[var(--cv-ink-2)] line-clamp-1">
                      {rel.tldr}
                    </div>
                  )}
                  {rel.match_reasons && rel.match_reasons.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {rel.match_reasons.map((r, i) => (
                        <span
                          key={i}
                          className="px-1.5 py-0.2 rounded bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] text-[10px] font-medium"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <span className="text-[11.5px] font-semibold text-[var(--cv-accent)] shrink-0 mt-0.5">
                  查看 →
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
