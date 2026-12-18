import * as React from 'react';
import { Dialog, Tabs } from 'radix-ui';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Check,
  Copy,
  FolderOpen,
  Info,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, type IntegrationInfo, type StyleMemory } from '@/lib/api';
import { cn, copyToClipboard, type ThemeId } from '@/lib/utils';
import { Button } from './ui/button';

interface DesktopBridge {
  isDesktop?: boolean;
  getAppInfo?: () => Promise<{ version: string; dataDir: string; isPackaged: boolean }>;
  openDataDir?: () => Promise<void>;
  getAutoLaunch?: () => Promise<boolean>;
  setAutoLaunch?: (enabled: boolean) => Promise<boolean>;
}

interface SettingsModalProps {
  open: boolean;
  defaultTab?: 'appearance' | 'guide' | 'memory' | 'about';
  onOpenChange: (open: boolean) => void;
  theme: ThemeId;
  onThemeChange: (t: ThemeId) => void;
  integration: IntegrationInfo | null;
}

const THEMES: Array<{
  id: ThemeId;
  name: string;
  subtitle: string;
  swatches: [string, string, string];
}> = [
  {
    id: 'liquid-glass',
    name: '苹果液态玻璃',
    subtitle: '通透折射导航栏 + 高清晰纯净卡片表面',
    swatches: ['#EBF3FE', '#FFFFFF', '#0071E3'],
  },
  {
    id: 'warm-paper',
    name: '高级暖白纸感',
    subtitle: '亚麻质感纸底 + 矿物色标，久读不累眼',
    swatches: ['#F6F1E7', '#FFFDF8', '#9A5B2C'],
  },
  {
    id: 'starry-obsidian',
    name: '黑色星空',
    subtitle: '午夜星幕 + 高对比深灰卡片，夜间沉浸阅读',
    swatches: ['#0B0F1A', '#161C2C', '#38BDF8'],
  },
];

export function SettingsModal({
  open,
  defaultTab = 'appearance',
  onOpenChange,
  theme,
  onThemeChange,
  integration,
}: SettingsModalProps) {
  const [tab, setTab] = React.useState<'appearance' | 'guide' | 'memory' | 'about'>(defaultTab);
  const [styleMem, setStyleMem] = React.useState<StyleMemory>({ rules: [], examples: [] });
  const [ruleInput, setRuleInput] = React.useState('');
  const [autoLaunch, setAutoLaunch] = React.useState(false);
  const [appVersion, setAppVersion] = React.useState('1.0.1');
  const [dataDir, setDataDir] = React.useState('');

  const desktop = (window as unknown as { clipvaultDesktop?: DesktopBridge }).clipvaultDesktop;
  const isDesktop = Boolean(desktop?.isDesktop);

  const loadStyleMemory = React.useCallback(async () => {
    try {
      const data = await api.getStyleMemory();
      setStyleMem(data);
    } catch {}
  }, []);

  React.useEffect(() => {
    if (!open) return;
    setTab(defaultTab);
    void loadStyleMemory();
    if (desktop?.getAppInfo) {
      desktop.getAppInfo().then((info) => {
        if (info?.version) setAppVersion(info.version);
        if (info?.dataDir) setDataDir(info.dataDir);
      }).catch(() => {});
    }
    if (desktop?.getAutoLaunch) {
      desktop.getAutoLaunch().then((v) => setAutoLaunch(Boolean(v))).catch(() => {});
    }
  }, [open, defaultTab, loadStyleMemory, desktop]);

  const handleToggleAutoLaunch = async (checked: boolean) => {
    if (!desktop?.setAutoLaunch) return;
    try {
      const next = await desktop.setAutoLaunch(checked);
      setAutoLaunch(next);
      toast.success(next ? '已开启开机静默托盘自启' : '已关闭开机自启');
    } catch {
      toast.error('设置开机自启失败');
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = ruleInput.trim();
    if (!val) return;
    const next = await api.addStyleRule(val);
    setStyleMem(next);
    setRuleInput('');
    toast.success('已记入你的专属整理偏好，下次 Agent 整理将自动遵守');
  };

  const mcpSnippet = React.useMemo(() => {
    const script = integration?.mcp_server || '<ClipVault>/app/src/mcp/mcp-server.mjs';
    return JSON.stringify(
      {
        mcpServers: {
          clipvault: {
            command: 'node',
            args: [script],
          },
        },
      },
      null,
      2
    );
  }, [integration?.mcp_server]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[5px]"
              />
            </Dialog.Overlay>
            <Dialog.Content asChild aria-describedby={undefined}>
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 12 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="cv-chrome fixed left-1/2 top-1/2 z-50 w-[min(760px,94vw)] max-h-[86dvh] -translate-x-1/2 -translate-y-1/2 flex flex-col rounded-[18px] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] shadow-2xl overflow-hidden outline-none"
              >
                <header className="px-5 py-4 border-b border-[var(--cv-border)] flex items-center justify-between gap-4 shrink-0">
                  <div>
                    <Dialog.Title className="font-editorial text-[18px] font-bold m-0">
                      设置与操作指南
                    </Dialog.Title>
                    <p className="text-[12px] text-[var(--cv-ink-muted)] mt-0.5 mb-0">
                      主题风格、使用指南、AI 风格记忆与版本信息（ClipVault v{appVersion}）
                    </p>
                  </div>
                  <Dialog.Close asChild>
                    <Button size="icon" variant="ghost" aria-label="关闭设置">
                      <X className="w-4 h-4" />
                    </Button>
                  </Dialog.Close>
                </header>

                <Tabs.Root
                  value={tab}
                  onValueChange={(v) => setTab(v as 'appearance' | 'guide' | 'memory' | 'about')}
                  className="flex flex-col flex-1 min-h-0"
                >
                  <Tabs.List className="px-5 pt-3 pb-2 border-b border-[var(--cv-border)] flex items-center gap-2 shrink-0 bg-[var(--cv-inset)] flex-wrap">
                    {[
                      { id: 'appearance', label: '界面风格', icon: <Palette className="w-3.5 h-3.5" /> },
                      { id: 'guide', label: '操作指南', icon: <BookOpen className="w-3.5 h-3.5" /> },
                      { id: 'memory', label: 'AI 风格记忆', icon: <Sparkles className="w-3.5 h-3.5" /> },
                      { id: 'about', label: '版本与关于', icon: <Info className="w-3.5 h-3.5" /> },
                    ].map((t) => (
                      <Tabs.Trigger
                        key={t.id}
                        value={t.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[var(--cv-ink-2)] data-[state=active]:bg-[var(--cv-surface)] data-[state=active]:text-[var(--cv-ink)] data-[state=active]:font-semibold data-[state=active]:shadow-xs border border-transparent data-[state=active]:border-[var(--cv-border)] cursor-pointer transition-all"
                      >
                        {t.icon}
                        <span>{t.label}</span>
                      </Tabs.Trigger>
                    ))}
                  </Tabs.List>

                  {/* TAB 1: Appearance & Startup */}
                  <Tabs.Content value="appearance" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-5 outline-none">
                    <section className="space-y-2.5">
                      <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                        视觉主题（三套阅读优先精装风格）
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {THEMES.map((item) => {
                          const active = theme === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => onThemeChange(item.id)}
                              className={cn(
                                'p-3.5 rounded-[12px] border text-left transition-all cursor-pointer space-y-2.5',
                                active
                                  ? 'border-[var(--cv-accent)] bg-[var(--cv-accent-soft)]/45 shadow-xs'
                                  : 'border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-border-strong)]'
                              )}
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                  {item.swatches.map((hex, i) => (
                                    <span
                                      key={i}
                                      className="w-4 h-4 rounded-full border border-black/15"
                                      style={{ backgroundColor: hex }}
                                    />
                                  ))}
                                </div>
                                {active && (
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--cv-accent)]">
                                    <Check className="w-3.5 h-3.5" /> 当前
                                  </span>
                                )}
                              </div>
                              <div>
                                <div className="font-semibold text-[13.5px] text-[var(--cv-ink)]">{item.name}</div>
                                <div className="text-[11.5px] text-[var(--cv-ink-muted)] mt-0.5 leading-relaxed">
                                  {item.subtitle}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-4">
                      <div>
                        <div className="font-semibold text-[13.5px] text-[var(--cv-ink)]">
                          Windows 开机自启（静默藏在托盘）
                        </div>
                        <p className="text-[12px] text-[var(--cv-ink-muted)] m-0 mt-0.5">
                          {isDesktop
                            ? '默认关闭。开启后开机自动隐藏到右下角托盘，不弹窗口打扰，便于每日 23:00 漏跑补跑提醒。'
                            : '当前在浏览器中打开；请从桌面 ClipVault 原生应用打开即可切换开机自启。'}
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!isDesktop}
                          checked={autoLaunch}
                          onChange={(e) => handleToggleAutoLaunch(e.target.checked)}
                          className="w-4 h-4 cursor-pointer disabled:opacity-40"
                        />
                        <span className="text-[12.5px] font-medium">{autoLaunch ? '已开启' : '已关闭'}</span>
                      </label>
                    </section>
                  </Tabs.Content>

                  {/* TAB 2: User Guide */}
                  <Tabs.Content value="guide" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        {
                          step: '01 一次扫码',
                          title: '登录你选的平台',
                          desc: '点左下角「穿透策略与战报中心」→ 选抖音/范围/定时 → 点「扫码登录」一次即可长期免登。',
                        },
                        {
                          step: '02 2 秒扫卡',
                          title: '只看记忆锚点',
                          desc: '卡片正面只留「事件名 + ≤2 行核心钩子」，唤起昨天没看完的记忆；点开抽屉看完整步骤与避坑。',
                        },
                        {
                          step: '03 边改边教 AI',
                          title: '随时编辑 + 问 AI',
                          desc: '抽屉右上角点「编辑」改成你喜欢的样子，AI 自动记住你的口味；在你的 Agent 里直接搜库提问。',
                        },
                      ].map((g) => (
                        <div key={g.step} className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1">
                          <span className="font-mono-num text-[11px] font-bold text-[var(--cv-accent)]">{g.step}</span>
                          <div className="font-semibold text-[13.5px] text-[var(--cv-ink)]">{g.title}</div>
                          <p className="text-[12px] text-[var(--cv-ink-2)] m-0 leading-relaxed">{g.desc}</p>
                        </div>
                      ))}
                    </section>

                    <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2">
                      <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                        键盘快捷键
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12px]">
                        {[
                          ['Ctrl + K', '全局搜索与快捷指令'],
                          ['J / ↓', '抽屉内切下一条'],
                          ['K / ↑', '抽屉内切上一条'],
                          ['S', '标星 / 取消标星'],
                          ['D', '标记已吸收 / 恢复'],
                          ['Esc', '关闭抽屉或大图'],
                        ].map(([k, d]) => (
                          <div key={k} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--cv-surface)] border border-[var(--cv-border)]">
                            <kbd className="font-mono text-[11px] font-bold text-[var(--cv-ink)]">{k}</kbd>
                            <span className="text-[var(--cv-ink-2)]">{d}</span>
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                          教你的 Agent 随时搜我的库（目录索引 + 轻量 MCP）
                        </h3>
                        <Button
                          size="sm"
                          variant="subtle"
                          onClick={async () => {
                            await copyToClipboard(mcpSnippet);
                            toast.success('已复制 ClipVault MCP 配置 JSON');
                          }}
                        >
                          <Copy className="w-3 h-3" />
                          <span>复制 MCP 配置</span>
                        </Button>
                      </div>
                      <p className="text-[12px] text-[var(--cv-ink-2)] m-0 leading-relaxed">
                        • <strong>任意 Agent 通用（如豆包）</strong>：直接让它读本地目录索引{' '}
                        <code className="font-mono text-[11px]">{integration?.catalog_index_path || 'data/catalog_index.md'}</code>{' '}
                        或运行 <code className="font-mono text-[11px]">node search-cli.mjs search "关键词"</code>。<br />
                        • <strong>支持 MCP 的 Agent（Antigravity / Claude / Cursor / OpenMausBot）</strong>：把下方配置贴入 MCP 设置，聊天框内即可直接查库答疑。
                      </p>
                      <pre className="m-0 p-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono text-[11px] overflow-x-auto">
                        {mcpSnippet}
                      </pre>
                    </section>
                  </Tabs.Content>

                  {/* TAB 3: Style Memory (AI Learns From User Edits) */}
                  <Tabs.Content value="memory" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    <section className="space-y-2">
                      <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                        我的常驻写作偏好（直接告诉 AI 以后怎么写）
                      </h3>
                      <form onSubmit={handleAddRule} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={ruleInput}
                          onChange={(e) => setRuleInput(e.target.value)}
                          placeholder="例如：标题不要用感叹号 / 实操步骤优先写 Windows 命令 / 少用英文缩写..."
                          className="flex-1 h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                        />
                        <Button type="submit" variant="primary" size="sm" className="h-9 px-3.5">
                          <Plus className="w-3.5 h-3.5" />
                          <span>添加偏好</span>
                        </Button>
                      </form>
                      {styleMem.rules.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {styleMem.rules.map((r, i) => (
                            <div
                              key={i}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12.5px]"
                            >
                              <span>{r}</span>
                              <button
                                type="button"
                                onClick={async () => {
                                  const next = await api.deleteStyleRule(i);
                                  setStyleMem(next);
                                }}
                                className="text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] cursor-pointer p-1"
                                title="删除此偏好"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    <section className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                          从你手改卡片中自动学到的范例（改前 → 改后）
                        </h3>
                        {(styleMem.examples.length > 0 || styleMem.rules.length > 0) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              const next = await api.clearStyleMemory();
                              setStyleMem(next);
                              toast.success('已清空 AI 风格记忆');
                            }}
                          >
                            清空全部
                          </Button>
                        )}
                      </div>
                      {styleMem.examples.length === 0 ? (
                        <div className="p-5 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12px] text-[var(--cv-ink-muted)]">
                          暂无手改对照。只要你在任意卡片抽屉里点「编辑」修改标题或记忆钩子，系统会自动把“改前 → 改后”记在这里，下次 AI 整理新视频时自动对齐你的手感。
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {styleMem.examples.map((ex, idx) => (
                            <div
                              key={idx}
                              className="p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[var(--cv-accent)]">
                                  {ex.field} {ex.date ? `· ${ex.date}` : ''}
                                </span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const next = await api.deleteStyleExample(idx);
                                    setStyleMem(next);
                                  }}
                                  className="text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] cursor-pointer"
                                  title="移除此范例"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div className="text-[var(--cv-ink-muted)] line-through">{ex.before}</div>
                              <div className="text-[var(--cv-ink)] font-medium">→ {ex.after}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </Tabs.Content>

                  {/* TAB 4: Version & About */}
                  <Tabs.Content value="about" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    <div className="p-5 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center gap-4">
                      <img
                        src="./clipvault-icon.png"
                        alt="ClipVault"
                        className="w-16 h-16 rounded-[16px] shadow-md shrink-0"
                      />
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-editorial text-[20px] font-bold m-0">ClipVault</h3>
                          <span className="font-mono-num px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]">
                            v{appVersion}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-2)]">
                            MIT Open Source
                          </span>
                        </div>
                        <p className="text-[12.5px] text-[var(--cv-ink-2)] m-0">
                          轻量、纯净的本地短视频知识策展台 · 支持多模态关键帧穿透、可插拔平台接口与任意 Agent 自动定时整理。
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-1">
                        <div className="text-[var(--cv-ink-muted)]">数据隐私模式</div>
                        <div className="font-semibold text-[var(--cv-ink)]">100% 本地 SQLite · Cookie 不出本机</div>
                      </div>
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-1">
                        <div className="text-[var(--cv-ink-muted)]">当前运行形态</div>
                        <div className="font-semibold text-[var(--cv-ink)]">
                          {isDesktop ? 'Windows 原生桌面应用（托盘守护已启用）' : '本地 Web 服务模式'}
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11.5px] text-[var(--cv-ink-muted)]">本地数据与索引目录</div>
                        <code className="font-mono text-[11.5px] text-[var(--cv-ink)] block truncate mt-0.5">
                          {dataDir || integration?.config_path?.replace(/\\clipvault\.config\.json$/i, '') || 'app/data'}
                        </code>
                      </div>
                      {isDesktop && desktop?.openDataDir && (
                        <Button size="sm" variant="subtle" onClick={() => desktop.openDataDir?.()}>
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>打开目录</span>
                        </Button>
                      )}
                    </div>
                  </Tabs.Content>
                </Tabs.Root>

                <footer className="px-5 py-3 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[11.5px] text-[var(--cv-ink-muted)]">
                    ClipVault v{appVersion} · 让收藏真正为你所用，而不是制造负担
                  </span>
                  <Dialog.Close asChild>
                    <Button variant="subtle">完成</Button>
                  </Dialog.Close>
                </footer>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
