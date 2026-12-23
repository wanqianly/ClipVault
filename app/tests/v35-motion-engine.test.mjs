import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const RENDERER = path.join(APP_ROOT, 'src', 'renderer');

const read = (rel) => fs.readFileSync(path.join(RENDERER, rel), 'utf8');

test('v3.5 CinemaParticleField uses dual-pass zero-mosaic WebGL2 shaders with 6 modes', () => {
  const src = read('components/CinemaParticleField.tsx');

  // Dual-pass: crisp anti-aliased surface quad + round micro-sand point cloud
  assert.match(src, /QUAD_VERT_SRC/);
  assert.match(src, /QUAD_FRAG_SRC/);
  assert.match(src, /VERT_SRC/);
  assert.match(src, /FRAG_SRC/);

  // Critical zero-mosaic guarantee: old square lockedSize point sprites must be gone
  assert.doesNotMatch(src, /lockedSize/);

  // Click-origin surge, return target, multi-direction swirl controls
  assert.match(src, /u_originNorm/);
  assert.match(src, /u_targetNorm/);
  assert.match(src, /u_spinDir/);
  assert.match(src, /u_swirlStyle/);
  assert.match(src, /radial-gradient\(circle at/);
  assert.match(src, /onImpact/);

  // v3.5.1 start/end polish: zero frame-0 rim flash, globalEndFade, live target tracking, wheel unmask
  assert.match(src, /smoothstep\(0\.0,\s*0\.035,\s*localT\)/);
  assert.match(src, /globalEndFade/);
  assert.match(src, /targetEl\?: HTMLElement \| null/);
  assert.match(src, /targetKey\?: string/);
  assert.match(src, /onImmediateWheel/);

  // All 6 motion modes supported
  for (const mode of ["'open'", "'return'", "'close'", "'trash'", "'delete'", "'flow'"]) {
    assert.ok(src.includes(mode), `Missing particle mode ${mode}`);
  }
});

test('v3.5 motionOrigin and useParticleSurface helpers export required API', () => {
  const originSrc = read('lib/motionOrigin.ts');
  const hookSrc = read('lib/useParticleSurface.ts');

  for (const fn of [
    'installMotionOriginTracker',
    'getLastPointerOrigin',
    'rememberMotionOrigin',
    'peekMotionOrigin',
    'findMotionTarget',
    'pulseMotionElement',
    'captureRectBitmap',
    'isElementInViewport',
    'measureFinalLayoutRect',
    'computeAppleZoomDelta',
    'resolveLiveMotionOrigin',
  ]) {
    assert.match(originSrc, new RegExp(`export (?:async )?function ${fn}`));
  }

  assert.match(originSrc, /\[data-creator-zone="open"\]/);
  assert.match(hookSrc, /export function useParticleSurface/);
  assert.match(hookSrc, /requestCloseWithParticles/);
  assert.match(hookSrc, /surfaceVariants/);
  assert.match(hookSrc, /mode:\s*'open'/);
  assert.match(hookSrc, /mode:\s*'return'/);
});

test('v3.5 CreatorZoneView eliminates white-flash remounting and uses per-creator caching', () => {
  const src = read('components/CreatorZoneView.tsx');

  // Must NOT remount the entire deck container via key={deckKey}
  assert.doesNotMatch(src, /const deckKey\s*=/);
  assert.doesNotMatch(src, /key=\{deckKey\}/);

  // Per-creator cache + sync decoding near center + dark cinema backdrop
  assert.match(src, /creatorItemsCacheRef/);
  assert.match(src, /decoding=\{isNearCenter \? 'sync' : 'async'\}/);
  assert.match(src, /bg-\[#101521\]/);

  // Particle entry/exit/switch wired
  assert.match(src, /onParticleTrigger/);
  assert.match(src, /handleExitWithParticles/);
});

test('v3.5 globals.css defines Q-bounce catch/reassemble pulses and disables them in basic tier', () => {
  const css = read('styles/globals.css');

  for (const cls of [
    '.cv-origin-reassemble',
    '.cv-target-catch-trash',
    '.cv-target-catch-emerald',
    '.cv-target-catch-amber',
  ]) {
    assert.ok(css.includes(cls), `Missing CSS pulse class ${cls}`);
  }

  // Basic FX tier must suppress blur (including native dialog backdrop) and pulse animations
  assert.match(css, /:root\[data-fx="basic"\][\s\S]*dialog\.cv-native-dialog::backdrop/);
  assert.match(css, /:root\[data-fx="basic"\][\s\S]*\.cv-origin-reassemble[\s\S]*animation:\s*none\s*!important/);
});

test('v3.5 progressive tiers & semantic motion targets wired across Sidebar, VideoCard, ReadingDrawer, and modals', () => {
  const sidebar = read('components/Sidebar.tsx');
  const card = read('components/VideoCard.tsx');
  const drawer = read('components/ReadingDrawer.tsx');
  const app = read('App.tsx');

  for (const target of ['creator-zone', 'benchmark', 'distillery', 'ai-editing', 'trash', 'queues', 'settings']) {
    assert.ok(sidebar.includes(`data-motion-target="${target}"`) || sidebar.includes("'trash'"), `Missing sidebar target ${target}`);
  }
  assert.match(card, /data-video-card-id=\{item\.id\}/);
  assert.match(drawer, /handleFlowAction/);
  assert.match(drawer, /mode:\s*'return'/);
  assert.match(drawer, /drawerFx\.mode === 'particle' && onParticleTrigger/);
  assert.match(drawer, /actionFx\.mode === 'particle' && onParticleTrigger/);

  for (const file of [
    'components/CompoundStudioView.tsx',
    'components/DistilleryView.tsx',
    'components/SettingsModal.tsx',
    'components/PlatformHubModal.tsx',
    'components/ImportModal.tsx',
    'components/CommandPalette.tsx',
    'components/QuickDigestModal.tsx',
    'components/AduDirectorHandoffModal.tsx',
  ]) {
    const src = read(file);
    assert.match(src, /useParticleSurface/, `${file} should use useParticleSurface`);
    assert.match(src, /fxMode/, `${file} should accept fxMode`);
  }

  // v3.5.1+ anti-deadlock & instant scroll-after-close:
  // NEVER toggle Radix Dialog `modal={open}` while AnimatePresence is exiting (causes DialogContentModal -> DialogContentNonModal remount freeze).
  // All 7 Radix dialogs must use exit-aware MotionDialogBackdrop / MotionDialogShell (driven by useIsPresent()).
  const partsSrc = read('components/ui/MotionDialogParts.tsx');
  assert.match(partsSrc, /useIsPresent/, 'MotionDialogParts must read useIsPresent()');
  assert.match(partsSrc, /pointer-events-none/, 'MotionDialogParts must drop pointer-events on exit');
  assert.match(partsSrc, /pointerEvents:\s*'none'/, 'MotionDialogShell must set inline pointerEvents: none on exit');

  for (const modalFile of [
    'components/ReadingDrawer.tsx',
    'components/SettingsModal.tsx',
    'components/PlatformHubModal.tsx',
    'components/ImportModal.tsx',
    'components/CommandPalette.tsx',
    'components/QuickDigestModal.tsx',
    'components/AduDirectorHandoffModal.tsx',
  ]) {
    const src = read(modalFile);
    assert.doesNotMatch(src, /modal=\{open/, `${modalFile} must NOT toggle modal={open...} during exit`);
    assert.match(src, /MotionDialogBackdrop/, `${modalFile} must use MotionDialogBackdrop`);
    assert.match(src, /MotionDialogShell/, `${modalFile} must use MotionDialogShell`);
    assert.match(src, /onCloseAutoFocus=\{\(e\) => e\.preventDefault\(\)\}/, `${modalFile} must suppress close auto-focus scroll jump`);
  }
  assert.match(drawer, /stableModalRef/, 'ReadingDrawer must freeze modal prop across exit transitions');
  assert.match(drawer, /if \(!prevOpenRef\.current\)\s*\{\s*closeTokenRef\.current \+= 1;/, 'ReadingDrawer must only bump closeTokenRef on closed -> open transition');
  assert.match(read('lib/useParticleSurface.ts'), /if \(!prevOpenRef\.current\)\s*\{\s*closeTokenRef\.current \+= 1;/, 'useParticleSurface must only bump closeTokenRef on closed -> open transition');
  assert.match(read('components/AduDirectorHandoffModal.tsx'), /onClick=\{handleCloseWithMotion\}/);

  // Full-screen studios use useIsPresent to drop pointer-events immediately on exit
  for (const studioFile of [
    'components/CreatorZoneView.tsx',
    'components/CompoundStudioView.tsx',
    'components/DistilleryView.tsx',
  ]) {
    assert.match(read(studioFile), /useIsPresent/, `${studioFile} must use useIsPresent`);
  }
  assert.doesNotMatch(app, /key="cv-distillery-overlay"/);
  assert.match(app, /key="creator-zone-suspense"/);
  assert.match(app, /key="compound-studio-suspense"/);
  assert.match(app, /key="distillery-suspense"/);

  // ReadingDrawer skips initial index-0 scrollIntoView hijack while paused
  assert.match(drawer, /lastFrameScrollSkippedRef/);

  // App preserves v3.3.1 overlay isolation guardrails
  assert.match(app, /selectedIds=\{overlayOpen \|\| selectedId !== null \? \[\] : effectiveBulkSelectedIds\}/);
  assert.match(app, /rememberMotionOrigin/);
});

test('v3.5 Electron capture-rect uses balanced 768px resolution for low-latency crisp particle textures', () => {
  const mainCjs = fs.readFileSync(path.join(APP_ROOT, 'src', 'electron', 'main.cjs'), 'utf8');
  assert.match(mainCjs, /const targetW = Math\.min\(768,\s*sz\.width\);/);
});

test('v3.5.2 FX engine presets (classic stable vs experimental) & per-scene selector invariants', () => {
  const prefsSrc = read('lib/fxPreferences.ts');
  const fieldSrc = read('components/CinemaParticleField.tsx');
  const settingsSrc = read('components/SettingsModal.tsx');

  // fxPreferences exports presets, resolver, and React sync store hooks
  for (const sym of [
    'FX_PREFS_STORAGE_KEY',
    'CLASSIC_STABLE_PREFS',
    'EXPERIMENTAL_V35_PREFS',
    'normalizeFxPreferences',
    'detectFxPreset',
    'resolveSceneFx',
    'hasAnyParticleScene',
    'applyFxPreset',
    'updateSceneFx',
    'updateSmoothStyle',
    'useFxPreferencesValue',
  ]) {
    assert.ok(prefsSrc.includes(sym), `Missing fxPreferences export ${sym}`);
  }

  // CinemaParticleField classic-open ordering invariant: mode > 5.5 MUST precede mode > 2.5
  const idxClassicOpen = fieldSrc.indexOf('if (mode > 5.5)');
  const idxConverge = fieldSrc.indexOf('if (mode > 2.5)');
  assert.ok(idxClassicOpen > 0 && idxConverge > idxClassicOpen, 'classic-open branch must precede mode > 2.5');
  assert.match(fieldSrc, /'classic-open'/);
  assert.match(fieldSrc, /linear-gradient\(126deg,/);
  assert.match(fieldSrc, /float isFlow = step\(4\.5, u_mode\) \* \(1\.0 - step\(5\.5, u_mode\)\);/);

  // SettingsModal exposes stable/experimental presets and all 4 per-scene selectors
  assert.match(settingsSrc, /data-fx-customizer="true"/);
  assert.match(settingsSrc, /data-fx-preset-btn="classic"/);
  assert.match(settingsSrc, /data-fx-preset-btn="experimental"/);
  assert.match(settingsSrc, /data-fx-scene=\{scene\.key\}/);
  assert.match(settingsSrc, /经典整页 · 稳定/);
  assert.match(settingsSrc, /点击聚散 · 实验/);
  for (const sceneKey of ["key: 'drawer'", "key: 'studios'", "key: 'modals'", "key: 'actions'"]) {
    assert.ok(settingsSrc.includes(sceneKey), `Missing SettingsModal scene ${sceneKey}`);
  }
});

test('v3.5.0 unified right-rail studios, per-platform scope UI, and privacy cleanup invariants', () => {
  const compoundSrc = read('components/CompoundStudioView.tsx');
  const distillerySrc = read('components/DistilleryView.tsx');
  const settingsSrc = read('components/SettingsModal.tsx');
  const hubSrc = read('components/PlatformHubModal.tsx');

  // CompoundStudioView: unified right rail, AI editing modal fxMode wired, zero personal placeholder
  assert.match(compoundSrc, /data-compound-right-rail="true"/);
  assert.match(compoundSrc, /lg:grid-cols-\[minmax\(0,1fr\)_360px\]/);
  assert.match(compoundSrc, /<AiEditingHandoffModal[\s\S]*?fxMode=\{fxMode\}/);
  assert.equal(compoundSrc.includes('顽乾'), false, 'Personal nickname must not appear in source placeholder');

  // DistilleryView: unified right rail, Markdown live preview, unsaved cancel guard, silent refresh guard
  assert.match(distillerySrc, /data-distillery-right-rail="true"/);
  assert.match(distillerySrc, /lg:grid-cols-\[minmax\(0,1fr\)_360px\]/);
  assert.match(distillerySrc, /setPreviewDraft/);
  assert.match(distillerySrc, /guardUnsaved\('取消编辑'/);
  assert.match(distillerySrc, /hasLoadedOnceRef/);

  // Per-platform capture scope selectors in both SettingsModal and PlatformHubModal
  assert.match(settingsSrc, /data-platform-scope=\{ad\.id\}/);
  assert.match(hubSrc, /data-platform-scope=\{ad\.id\}/);
});

test('v3.6.2 portrait studio layout, frame-0 aspect sync, header zero-overlap & solid expand motion invariants', () => {
  const originSrc = read('lib/motionOrigin.ts');
  const drawerSrc = read('components/ReadingDrawer.tsx');
  const stageSrc = read('components/ReadingVideoStage.tsx');
  const headerSrc = read('components/ReadingDrawerHeader.tsx');
  const rulerSrc = read('components/CinemaTimelineRuler.tsx');
  const css = read('styles/globals.css');

  // Solid expand motion & pinned origin (no 2.5s return expiry)
  assert.match(originSrc, /export function computeSolidExpandMotion/);
  assert.match(originSrc, /pinned\?: boolean/);
  assert.match(originSrc, /origin-expand/);
  assert.match(originSrc, /edge-pop/);

  // Frame-0 portrait detection cache & zero-flash sync + fallback close live target
  assert.match(drawerSrc, /mediaAspectCache/);
  assert.match(drawerSrc, /resolveInitialMediaAspect/);
  assert.match(drawerSrc, /effectiveMediaAspect/);
  assert.match(drawerSrc, /computeSolidExpandMotion/);

  // Portrait studio with right vertical filmstrip & compact single-row controls
  assert.match(stageSrc, /isPortraitStudio/);
  assert.match(stageSrc, /data-portrait-filmstrip="true"/);
  assert.match(stageSrc, /data-portrait-rate-cycle="true"/);
  assert.match(rulerSrc, /compact\?: boolean/);

  // Header zero-overlap responsive layout
  assert.match(headerSrc, /data-header-creator-zone="true"/);
  assert.match(headerSrc, /data-header-status-select="true"/);
  assert.match(headerSrc, /data-header-actions="true"/);

  // GPU pixel-crisp modular cascade disabled cleanly under basic FX tier
  for (const cls of ['.cv-unfold-top', '.cv-unfold-left', '.cv-unfold-right', '.cv-unfold-block', '.cv-unfold-tile']) {
    assert.ok(css.includes(cls), `Missing unfold CSS class ${cls}`);
  }
  assert.match(css, /:root\[data-fx="basic"\][\s\S]*\.cv-unfold-tile[\s\S]*animation:\s*none\s*!important/);

  // Guard against WebView2 CDP Page.captureScreenshot clip.scale viewport-shrink regression
  const nativeMainPath = path.join(APP_ROOT, '..', 'native-winui', 'ClipVault.Native', 'MainWindow.xaml.cs');
  if (fs.existsSync(nativeMainPath)) {
    const cs = fs.readFileSync(nativeMainPath, 'utf8');
    assert.ok(!cs.includes('CallDevToolsProtocolMethodAsync("Page.captureScreenshot"'), 'MainWindow.xaml.cs must not call CDP Page.captureScreenshot (causes 52% WebView2 viewport shrink)');
    assert.match(cs, /CapturePreviewAsync/, 'MainWindow.xaml.cs should use passive CoreWebView2.CapturePreviewAsync');
  }
});
