export const CLIPVAULT_BUILD_META = {
  version: '3.6.2',
  gitUpdates: 18,
  gitReleases: 17,
  localIterations: 28,
  updatedDate: '2026-12-22',
} as const;

export function formatVersionIterationLabel(): string {
  return `ClipVault v${CLIPVAULT_BUILD_META.version} · GitHub 第 ${CLIPVAULT_BUILD_META.gitUpdates} 次更新 · 本机第 ${CLIPVAULT_BUILD_META.localIterations} 次迭代`;
}
