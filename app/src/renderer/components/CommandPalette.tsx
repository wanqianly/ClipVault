import * as React from 'react';
import { Command } from 'cmdk';
import { Dialog } from 'radix-ui';
import { AnimatePresence } from 'motion/react';
import {
  BookOpen,
  Download,
  Droplets,
  Film,
  Link2,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { FilterState, VideoItem } from '@/lib/api';
import { cn, PLATFORM_META, type ThemeId, type VisualEffectsMode } from '@/lib/utils';
import type { CinemaParticleTrigger } from './CinemaParticleField';
import { MotionDialogBackdrop, MotionDialogShell } from './ui/MotionDialogParts';
import { useParticleSurface } from '@/lib/useParticleSurface';

interface CommandPaletteProps {
  open: boolean;
  fxMode?: VisualEffectsMode;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  onOpenChange: (open: boolean) => void;
  items: VideoItem[];
  onSelectItem: (id: number) => void;
  onThemeChange: (t: ThemeId) => void;
  onUpdateFilters: (patch: Partial<FilterState>) => void;
  onOpenPlatformHub: () => void;
  onOpenImport: () => void;
  onExportMd: () => void;
}

export function CommandPalette({
  open,
  fxMode = 'smooth',
  onParticleTrigger,
  onOpenChange,
  items,
  onSelectItem,
  onThemeChange,
  onUpdateFilters,
  onOpenPlatformHub,
  onOpenImport,
  onExportMd,
}: CommandPaletteProps) {
  const isBasicFx = fxMode === 'basic';
  const isParticleFx = fxMode === 'particle';
  const { shellRef, requestCloseWithParticles, surfaceVariants, overlayTransition } = useParticleSurface<HTMLDivElement>({
    open,
    originKey: 'cmd',
    fxMode,
    onParticleTrigger,
    radius: 16,
    layout: 'modal',
  });

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? onOpenChange(true) : requestCloseWithParticles(() => onOpenChange(false)))}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <MotionDialogBackdrop
              transition={overlayTransition}
              className={cn('fixed inset-0 z-50', isBasicFx ? 'bg-black/48' : 'bg-black/40 backdrop-blur-[6px]')}
            />
            <Dialog.Content asChild aria-describedby={undefined} onCloseAutoFocus={(e) => e.preventDefault()}>
              <MotionDialogShell
                ref={shellRef}
                variants={surfaceVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="cv-chrome fixed left-1/2 top-[15vh] z-50 w-[min(600px,92vw)] -translate-x-1/2 rounded-[16px] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] shadow-2xl overflow-hidden outline-none"
              >
                <Dialog.Title className="sr-only">全局命令与快速检索面板</Dialog.Title>
                <Command className="flex flex-col w-full" label="ClipVault 全局命令">
                  <div className="flex items-center gap-2.5 px-4 border-b border-[var(--cv-border)]">
                    <Search className="w-4 h-4 text-[var(--cv-ink-muted)] shrink-0" />
                    <Command.Input
                      autoFocus
                      placeholder="搜视频标题、工具、博主，或输入指令（液态玻璃 / 星空 / 抖音 / 导出）..."
                      className="w-full h-12 bg-transparent text-[14px] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none focus:outline-none focus-visible:outline-none"
                    />
                    <kbd className="font-mono-num px-1.5 py-0.5 rounded border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[10.5px] text-[var(--cv-ink-muted)]">
                      Esc
                    </kbd>
                  </div>

                  <Command.List className="cv-scroller max-h-[360px] overflow-y-auto p-2 space-y-2">
                    <Command.Empty className="py-10 text-center text-[13px] text-[var(--cv-ink-muted)]">
                      没有找到匹配的收藏或命令
                    </Command.Empty>

                    {items.length > 0 && (
                      <Command.Group
                        heading="收藏视频直达"
                        className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:text-[var(--cv-ink-muted)]"
                      >
                        {items.slice(0, 12).map((it) => (
                          <Command.Item
                            key={it.id}
                            value={`${it.title} ${it.author} ${it.category} ${it.tldr} ${it.resources.join(' ')} ${it.tags.join(' ')}`}
                            onSelect={() => {
                              onOpenChange(false);
                              onSelectItem(it.id);
                            }}
                            className="flex items-center justify-between gap-3 px-2.5 py-2 rounded-[9px] text-[13px] text-[var(--cv-ink)] cursor-pointer data-[selected=true]:bg-[var(--cv-hover)]"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Film className="w-3.5 h-3.5 text-[var(--cv-accent)] shrink-0" />
                              <span className="truncate font-medium">{it.title}</span>
                            </span>
                            <span className="text-[11.5px] text-[var(--cv-ink-muted)] shrink-0">
                              {PLATFORM_META[it.platform]?.short} · {it.category}
                            </span>
                          </Command.Item>
                        ))}
                      </Command.Group>
                    )}

                    <Command.Group
                      heading="三套精装主题切换"
                      className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:text-[var(--cv-ink-muted)]"
                    >
                      <Command.Item
                        value="主题 苹果液态玻璃 liquid glass"
                        onSelect={() => {
                          onThemeChange('liquid-glass');
                          onOpenChange(false);
                        }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] text-[13px] cursor-pointer data-[selected=true]:bg-[var(--cv-hover)]"
                      >
                        <Droplets className="w-4 h-4 text-[#0071E3]" />
                        <span>切换主题：苹果液态玻璃（Liquid Glass）</span>
                      </Command.Item>
                      <Command.Item
                        value="主题 高级暖白纸感 warm paper 护眼"
                        onSelect={() => {
                          onThemeChange('warm-paper');
                          onOpenChange(false);
                        }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] text-[13px] cursor-pointer data-[selected=true]:bg-[var(--cv-hover)]"
                      >
                        <BookOpen className="w-4 h-4 text-[#C2410C]" />
                        <span>切换主题：高级暖白纸感（Warm Paper）</span>
                      </Command.Item>
                      <Command.Item
                        value="主题 黑色星空 starry obsidian 暗黑 夜览"
                        onSelect={() => {
                          onThemeChange('starry-obsidian');
                          onOpenChange(false);
                        }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] text-[13px] cursor-pointer data-[selected=true]:bg-[var(--cv-hover)]"
                      >
                        <Sparkles className="w-4 h-4 text-[#7DA6FF]" />
                        <span>切换主题：黑色星空（Obsidian Starfield）</span>
                      </Command.Item>
                    </Command.Group>

                    <Command.Group
                      heading="常用操作"
                      className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:text-[var(--cv-ink-muted)]"
                    >
                      <Command.Item
                        value="平台登录 定时同步 Agent 豆包"
                        onSelect={() => {
                          onOpenChange(false);
                          onOpenPlatformHub();
                        }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] text-[13px] cursor-pointer data-[selected=true]:bg-[var(--cv-hover)]"
                      >
                        <Link2 className="w-4 h-4 text-[var(--cv-done)]" />
                        <span>打开平台登录与 Agent 定时整理中心</span>
                      </Command.Item>
                      <Command.Item
                        value="只看 抖音 douyin"
                        onSelect={() => {
                          onUpdateFilters({ platform: 'douyin' });
                          onOpenChange(false);
                        }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] text-[13px] cursor-pointer data-[selected=true]:bg-[var(--cv-hover)]"
                      >
                        <Film className="w-4 h-4 text-[var(--cv-ink-muted)]" />
                        <span>仅筛选：抖音收藏</span>
                      </Command.Item>
                      <Command.Item
                        value="导出 Markdown 笔记 export"
                        onSelect={() => {
                          onOpenChange(false);
                          onExportMd();
                        }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] text-[13px] cursor-pointer data-[selected=true]:bg-[var(--cv-hover)]"
                      >
                        <Download className="w-4 h-4 text-[var(--cv-ink-muted)]" />
                        <span>导出当前视图为 Markdown 笔记</span>
                      </Command.Item>
                      <Command.Item
                        value="手动导入 补录 import"
                        onSelect={() => {
                          onOpenChange(false);
                          onOpenImport();
                        }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] text-[13px] cursor-pointer data-[selected=true]:bg-[var(--cv-hover)]"
                      >
                        <Upload className="w-4 h-4 text-[var(--cv-ink-muted)]" />
                        <span>打开备用手动补录弹窗</span>
                      </Command.Item>
                    </Command.Group>
                  </Command.List>
                </Command>
              </MotionDialogShell>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
