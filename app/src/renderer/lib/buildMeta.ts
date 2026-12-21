export const CLIPVAULT_BUILD_META = {
  version: '3.6.1',
  gitUpdates: 17,
  gitReleases: 16,
  localIterations: 27,
  updatedDate: '2026-12-21',
} as const;

export function formatVersionIterationLabel(): string {
  return `ClipVault v${CLIPVAULT_BUILD_META.version} · GitHub 第 ${CLIPVAULT_BUILD_META.gitUpdates} 次更新 · 本机第 ${CLIPVAULT_BUILD_META.localIterations} 次迭代`;
}
