import * as React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg = error instanceof Error ? error.message : String(error || '界面渲染出现意外异常');
    return { hasError: true, message: msg };
  }

  componentDidCatch(error: unknown) {
    // Keep error visible in DevTools without crashing the whole desktop shell silently
    console.error('[ClipVault ErrorBoundary]', error);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-dvh w-full flex items-center justify-center p-6 bg-[var(--cv-bg,#f6f1e7)] text-[var(--cv-ink,#1b1815)]">
        <div className="w-full max-w-[460px] rounded-[20px] border border-[var(--cv-border-strong,#c9bdaa)] bg-[var(--cv-surface-elevated,#ffffff)] shadow-2xl p-6 space-y-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
              防白屏保护已拦截异常
            </div>
            <h1 className="font-editorial text-[20px] font-bold m-0">
              刚才的操作遇到了一点小问题
            </h1>
            <p className="text-[12.5px] text-[var(--cv-ink-muted,#6f675d)] m-0 leading-relaxed">
              你的本地视频、收藏记录与个人沉淀笔记都完好无损。可以点「尝试恢复界面」继续使用，或重新加载页面。
            </p>
          </div>
          {this.state.message && (
            <pre className="m-0 p-3 rounded-[10px] border border-[var(--cv-border,#ded6c7)] bg-[var(--cv-inset,#f6f2ea)] font-mono text-[11.5px] text-[var(--cv-ink-2,#4d463e)] whitespace-pre-wrap break-words max-h-[120px] overflow-auto">
              {this.state.message}
            </pre>
          )}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="h-9 px-3.5 rounded-[10px] border border-[var(--cv-border-strong,#c9bdaa)] bg-[var(--cv-surface,#fff)] text-[13px] font-medium hover:bg-[var(--cv-inset,#f6f2ea)] cursor-pointer"
            >
              尝试恢复界面
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="h-9 px-4 rounded-[10px] bg-[var(--cv-accent,#0071e3)] text-white text-[13px] font-semibold hover:opacity-92 cursor-pointer"
            >
              重新加载页面
            </button>
          </div>
        </div>
      </div>
    );
  }
}
