export const CLIPVAULT_BUILD_META = {
  version: '4.3.0',
  gitUpdates: 19,
  gitReleases: 18,
  localIterations: 35,
  updatedDate: '2026-12-23',
} as const;

export function formatVersionIterationLabel(): string {
  return `ClipVault v${CLIPVAULT_BUILD_META.version} · GitHub 第 ${CLIPVAULT_BUILD_META.gitUpdates} 次更新 · 本机第 ${CLIPVAULT_BUILD_META.localIterations} 次迭代`;
}
