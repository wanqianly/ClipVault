import * as React from 'react';
import { findMotionTarget } from '@/lib/motionOrigin';

export interface ParticleRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RawBgraBitmap {
  width: number;
  height: number;
  bgra: Uint8Array;
}

export type ParticleMode = 'open' | 'classic-open' | 'return' | 'close' | 'trash' | 'delete' | 'flow';

function isOpenMode(mode: ParticleMode): boolean {
  return mode === 'open' || mode === 'classic-open';
}

export interface CinemaParticleTrigger {
  mode: ParticleMode;
  rect?: ParticleRect | null;
  /** Outer corner radius in CSS px so rounded dialogs dissolve cleanly without dark corner ears */
  radius?: number;
  accentHex?: string;
  isDark?: boolean;
  /** Mouse click origin coordinate in CSS px for radial surge-open burst */
  origin?: { x: number; y: number } | null;
  /** Target anchor coordinate in CSS px for return / trash / flow vortex convergence */
  target?: { x: number; y: number } | null;
  /** Optional live DOM target element tracked every frame while the user scrolls */
  targetEl?: HTMLElement | null;
  /** Optional semantic target key re-queried if targetEl disconnects mid-flight */
  targetKey?: string;
  /** Explicit swirl rotation direction (+1 CW, -1 CCW); auto-alternates when omitted */
  spinDir?: 1 | -1;
  /** Explicit swirl style (0 galaxy spiral, 1 double-helix S-curve, 2 twin-core petal vortex) */
  swirlStyle?: 0 | 1 | 2;
  /** Called once when converging particles reach the target (progress >= 0.72) */
  onImpact?: () => void;
  /** Electron native compositor BGRA bitmap (0ms JS copy, 100% real rendered pixels!) */
  rawBitmap?: RawBgraBitmap | null;
  /** Real DOM shell element whose measured sub-regions (`data-snap`) guide exact fallback painting */
  domShell?: HTMLElement | null;
  /** Optional real DOM element progressively unveiled via synced radial mask-image during 'open' */
  revealEl?: HTMLElement | null;
  /** Live <video>, <img>, or pre-captured <canvas> snapshot for non-Electron fallback */
  mediaSource?: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null;
  /** Optional cover image URL fallback when opening before <video> mounts */
  coverSrc?: string;
  /** Layout hint when neither rawBitmap nor domShell sub-regions are available */
  layout?: 'cinema' | 'modal' | 'zone';
  /** Optional custom duration override in ms */
  durationMs?: number;
}

export interface CinemaParticleHandle {
  trigger: (opts: CinemaParticleTrigger) => void;
  clear: () => void;
}

export interface CinemaParticleFieldProps {
  /** When true (fxMode === 'particle'), keeps ONE lightweight pre-warmed dormant WebGL2 context for 0ms clicks */
  enabled?: boolean;
  className?: string;
}

// ============================================================================
// Shared Wavefront Math (exact parity between Pass 1 smooth quad & Pass 2 grains)
// ============================================================================
const SHARED_WAVE_GLSL = `
float waveWarp(vec2 p, float seed) {
  float w1 = sin(p.x * 2.8 + p.y * 2.1 + seed * 1.9);
  float w2 = cos(p.x * 5.2 - p.y * 4.0 - seed * 1.3) * 0.44;
  float w3 = sin(p.x * 8.6 + p.y * 7.2 + seed * 2.6) * 0.19;
  return (w1 + w2 + w3) * 0.11;
}

// Modes: 0=open, 1=close, 2=delete, 3=return, 4=trash, 5=flow, 6=classic-open
float computeLocalT(
  vec2 uv,
  vec4 rect,
  float progress,
  float mode,
  float seed,
  vec2 originNorm,
  vec2 targetNorm,
  float grainJitter
) {
  float aspect = rect.z / max(1.0, rect.w);
  vec2 aspectUV = vec2(uv.x * aspect, uv.y);
  float warp = waveWarp(aspectUV, seed);

  if (mode > 5.5) {
    // CLASSIC-OPEN (6): v3.3.0 fixed full-page diagonal silk sand coalesce (top-left -> bottom-right)
    float waveCoord = clamp((uv.x * 0.58 + uv.y * 0.42) + warp + (grainJitter - 0.5) * 0.065, 0.0, 1.0);
    float span = 0.54;
    float endAt = 0.24 + waveCoord * 0.66;
    float startAt = max(0.0, endAt - span);
    float settle = clamp((progress - startAt) / max(0.10, endAt - startAt), 0.0, 1.0);
    return 1.0 - settle;
  }

  if (mode < 0.5) {
    // OPEN: radial wavefront surges outward from mouse click point (originNorm)
    // Frame 0 ignites cleanly at click origin; all grains land by 0.92 for graceful settle.
    vec2 origA = vec2(originNorm.x * aspect, originNorm.y);
    float dist = length(aspectUV - origA);
    float d0 = length(origA - vec2(0.0, 0.0));
    float d1 = length(origA - vec2(aspect, 0.0));
    float d2 = length(origA - vec2(0.0, 1.0));
    float d3 = length(origA - vec2(aspect, 1.0));
    float maxD = max(max(d0, d1), max(d2, d3)) + 0.05;
    float waveCoord = clamp(dist / maxD + warp * 0.45 + (grainJitter - 0.5) * 0.055, 0.0, 1.0);
    float startAt = waveCoord * 0.24;
    float endAt = 0.34 + waveCoord * 0.58;
    float flight = clamp((progress - startAt) / max(0.18, endAt - startAt), 0.0, 1.0);
    return 1.0 - flight;
  }

  if (mode > 1.5 && mode < 2.5) {
    // DELETE: burn front ignites from outer borders & bottom sweeping inward/upward
    float distToEdge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)) * 2.0;
    float waveCoord = clamp(distToEdge * 0.52 + uv.y * 0.48 + warp * 1.4 + (grainJitter - 0.5) * 0.11, 0.0, 1.0);
    float span = 0.52;
    float startAt = waveCoord * 0.42;
    return clamp((progress - startAt) / span, 0.0, 1.0);
  }

  if (mode > 2.5) {
    // RETURN (3) / TRASH (4) / FLOW (5): peel starts farthest from target & sweeps toward target
    // All grains complete convergence by 0.94 so globalEndFade finishes cleanly with zero hard cut.
    vec2 tgtA = vec2(targetNorm.x * aspect, targetNorm.y);
    float dist = length(aspectUV - tgtA);
    float d0 = length(tgtA - vec2(0.0, 0.0));
    float d1 = length(tgtA - vec2(aspect, 0.0));
    float d2 = length(tgtA - vec2(0.0, 1.0));
    float d3 = length(tgtA - vec2(aspect, 1.0));
    float maxD = max(max(d0, d1), max(d2, d3)) + 0.05;
    float waveCoord = clamp((1.0 - dist / maxD) + warp * 0.56 + (grainJitter - 0.5) * 0.068, 0.0, 1.0);
    float span = 0.50;
    float startAt = waveCoord * 0.44;
    return clamp((progress - startAt) / span, 0.0, 1.0);
  }

  // CLOSE (1): organic diagonal silk peel
  float waveCoord = clamp(((1.0 - uv.x) * 0.58 + uv.y * 0.42) + warp + (grainJitter - 0.5) * 0.065, 0.0, 1.0);
  float span = 0.52;
  float startAt = waveCoord * 0.42;
  return clamp((progress - startAt) / span, 0.0, 1.0);
}
`;

// ============================================================================
// Pass 1: Smooth Anti-Aliased Solid Surface Quad (100% ZERO-MOSAIC real pixels!)
// ============================================================================
const QUAD_VERT_SRC = `#version 300 es
precision highp float;

in vec2 a_quadUv;
uniform vec4 u_rect;
uniform vec2 u_viewport;
out vec2 v_uv;

void main() {
  v_uv = a_quadUv;
  vec2 posPx = u_rect.xy + a_quadUv * u_rect.zw;
  vec2 ndc = (posPx / u_viewport) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

const QUAD_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec4 u_rect;
uniform float u_progress;
uniform float u_mode;
uniform float u_seed;
uniform vec3 u_accent;
uniform float u_swapRB;
uniform float u_radius;
uniform vec2 u_originNorm;
uniform vec2 u_targetNorm;

out vec4 outColor;

${SHARED_WAVE_GLSL}

void main() {
  vec2 localPx = v_uv * u_rect.zw;
  vec2 halfSz = u_rect.zw * 0.5;
  float rad = min(u_radius, min(halfSz.x, halfSz.y));
  vec2 qBox = abs(localPx - halfSz) - (halfSz - vec2(rad));
  float sdf = length(max(qBox, 0.0)) + min(max(qBox.x, qBox.y), 0.0) - rad;
  float cornerMask = 1.0 - smoothstep(-0.75, 0.75, sdf);
  if (cornerMask < 0.01) discard;

  float localT = computeLocalT(v_uv, u_rect, u_progress, u_mode, u_seed, u_originNorm, u_targetNorm, 0.5);

  // Smooth dissolve front: sharp pixels remain 100% solid until the exact luminous peel edge!
  float alphaMask = 1.0 - smoothstep(0.0, 0.14, localT);
  if (alphaMask < 0.01) discard;

  vec4 texel = texture(u_tex, v_uv);
  vec3 baseCol = u_swapRB > 0.5 ? texel.bgr : texel.rgb;

  // Crisp luminous rim glow hugging the moving peel / crystallization edge (ZERO frame-0 flash!)
  float isDelete = step(1.5, u_mode) * (1.0 - step(2.5, u_mode));
  float isTrash = step(3.5, u_mode) * (1.0 - step(4.5, u_mode));
  float rimMask = smoothstep(0.0, 0.035, localT) * (1.0 - smoothstep(0.11, 0.16, localT)) * smoothstep(0.0, 0.04, u_progress);
  float rim = exp(-pow((localT - 0.065) / 0.045, 2.0)) * rimMask;
  vec3 rimCol = isDelete > 0.5
    ? vec3(1.0, 0.55, 0.14)
    : isTrash > 0.5
      ? mix(vec3(0.96, 0.36, 0.24), vec3(0.82, 0.42, 0.96), v_uv.x)
      : mix(u_accent, vec3(0.94, 0.97, 1.0), 0.45);
  vec3 rgb = mix(baseCol, rimCol, rim * mix(0.68, 0.92, isDelete));
  rgb += rimCol * rim * 0.24;

  float a = texel.a * cornerMask * alphaMask;
  outColor = vec4(rgb * a, a);
}
`;

// ============================================================================
// Pass 2: High-Density Swirling Micro-Sand Point Cloud (ZERO square mosaic blocks!)
// ============================================================================
const VERT_SRC = `#version 300 es
precision highp float;

in vec2 a_uv;
in vec4 a_rand; // x: grain jitter, y: speed mult, z: size mult, w: shimmer phase

uniform sampler2D u_tex;
uniform vec4 u_rect;       // left, top, width, height (CSS px)
uniform vec2 u_viewport;   // vw, vh (CSS px)
uniform float u_dpr;
uniform float u_progress;  // 0.0 -> 1.0
uniform float u_mode;      // 0=open, 1=close, 2=delete, 3=return, 4=trash, 5=flow
uniform float u_seed;
uniform vec3 u_accent;
uniform float u_isDark;
uniform float u_swapRB;
uniform float u_radius;
uniform vec2 u_originNorm; // click origin normalized to u_rect
uniform vec2 u_targetNorm; // target anchor normalized to u_rect
uniform float u_spinDir;   // +1.0 CW or -1.0 CCW
uniform float u_swirlStyle;// 0.0 galaxy, 1.0 double-helix S-curve, 2.0 twin-core petal

out vec4 v_color;
out float v_edgeGlow;
out float v_sparkle;

${SHARED_WAVE_GLSL}

vec2 rot2(vec2 v, float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
}

vec2 fastCurl(vec2 p, float seed) {
  vec2 vel = vec2(0.0);
  vec2 q1 = p * 1.32 + vec2(seed * 1.37, -seed * 0.91);
  vel += vec2(sin(q1.x) * cos(q1.y), -cos(q1.x) * sin(q1.y)) * 0.72;
  vec2 p2 = rot2(p, 0.645) * 2.55 + vec2(-seed * 2.13, seed * 1.69);
  vec2 c2 = vec2(sin(p2.x) * cos(p2.y), -cos(p2.x) * sin(p2.y));
  vel += rot2(c2, -0.645) * 0.34;
  vec2 p3 = rot2(p, 1.274) * 4.55 + vec2(seed * 3.07, seed * 2.41);
  vec2 c3 = vec2(sin(p3.x) * cos(p3.y), -cos(p3.x) * sin(p3.y));
  vel += rot2(c3, -1.274) * 0.14;
  return vel;
}

void main() {
  // Exact rounded rectangle clip matching Pass 1
  vec2 localPx = a_uv * u_rect.zw;
  vec2 halfSz = u_rect.zw * 0.5;
  float rad = min(u_radius, min(halfSz.x, halfSz.y));
  vec2 qBox = abs(localPx - halfSz) - (halfSz - vec2(rad));
  float sdf = length(max(qBox, 0.0)) + min(max(qBox.x, qBox.y), 0.0) - rad;
  if (sdf > 0.6) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    gl_PointSize = 0.0;
    v_color = vec4(0.0);
    return;
  }

  vec4 texel = texture(u_tex, a_uv);
  if (texel.a < 0.06) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    gl_PointSize = 0.0;
    v_color = vec4(0.0);
    return;
  }

  float localT = computeLocalT(a_uv, u_rect, u_progress, u_mode, u_seed, u_originNorm, u_targetNorm, a_rand.x);

  // CRITICAL ZERO-MOSAIC RULE:
  // Never draw square locked texels as big point sprites! Pass 1 / real DOM handles settled pixels cleanly.
  if (localT <= 0.006 || localT >= 0.996) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    gl_PointSize = 0.0;
    v_color = vec4(0.0);
    return;
  }

  vec3 baseCol = u_swapRB > 0.5 ? texel.bgr : texel.rgb;
  vec2 aspectUV = vec2(a_uv.x * (u_rect.z / max(1.0, u_rect.w)), a_uv.y);
  vec2 homePx = u_rect.xy + localPx;
  vec2 posPx = homePx;

  float isOpen = 1.0 - step(0.5, u_mode);
  float isClose = step(0.5, u_mode) * (1.0 - step(1.5, u_mode));
  float isDelete = step(1.5, u_mode) * (1.0 - step(2.5, u_mode));
  float isReturn = step(2.5, u_mode) * (1.0 - step(3.5, u_mode));
  float isTrash = step(3.5, u_mode) * (1.0 - step(4.5, u_mode));
  float isFlow = step(4.5, u_mode) * (1.0 - step(5.5, u_mode));
  float isClassicOpen = step(5.5, u_mode);
  float isAnyOpen = clamp(isOpen + isClassicOpen, 0.0, 1.0);
  float isConverge = clamp(isReturn + isTrash + isFlow, 0.0, 1.0);

  // Dynamic spin modifier for double-helix & twin-core petal swirls
  float styleSpin = u_spinDir;
  if (u_swirlStyle > 0.5 && u_swirlStyle < 1.5) {
    // Double-helix: left/right halves rotate in opposite graceful directions
    styleSpin = u_spinDir * (a_uv.x < 0.5 ? 1.0 : -1.0);
  } else if (u_swirlStyle > 1.5) {
    // Twin-core petal vortex: checkerboard quadrant counter-rotation
    float qSign = ((a_uv.x - 0.5) * (a_uv.y - 0.5) >= 0.0) ? 1.0 : -1.0;
    styleSpin = u_spinDir * qSign;
  }

  float scaleRef = min(u_rect.z, u_rect.w);

  if (isClassicOpen > 0.5) {
    // CLASSIC-OPEN: v3.3.0 full-page diagonal silk sand ribbon drift (no click origin surge/vortex)
    float flowT = localT * localT * (1.5 - 0.5 * localT);
    float driftMag = scaleRef * (0.34 + 0.065 * a_rand.y);
    vec2 breeze = vec2(-0.26, 0.18);
    vec2 advPos = aspectUV * 0.96;
    vec2 totalDisp = vec2(0.0);
    float dt = flowT / 3.0;
    for (int s = 0; s < 3; s++) {
      vec2 vel = fastCurl(advPos, u_seed) * 1.56 + breeze * (0.42 + 0.58 * float(s) / 2.0);
      totalDisp += vel * dt;
      advPos += vel * dt * 0.78;
    }
    vec2 microScatter = vec2(
      cos(a_rand.w * 6.2831 + flowT * 3.4),
      sin(a_rand.w * 6.2831 - flowT * 2.9)
    ) * (1.4 + 4.8 * a_rand.z) * pow(flowT, 1.45);
    posPx += totalDisp * driftMag + microScatter;
  } else if (isOpen > 0.5) {
    // OPEN: Surge out from mouse click point (originPx) in multi-directional spiral ribbons
    // + outer-region border-convergence crystallization so empty areas materialize solidly!
    vec2 originPx = u_rect.xy + u_originNorm * u_rect.zw;
    float flight = 1.0 - localT;
    float rem = pow(localT, 1.28);
    float arcEnv = sin(clamp(flight, 0.0, 1.0) * 3.1415926);
    float ang0 = a_rand.w * 6.283185;
    vec2 burstRing = vec2(cos(ang0), sin(ang0)) * (12.0 + 36.0 * a_rand.y) * arcEnv;
    vec2 rel = homePx - originPx;
    float distRel = length(rel);
    float swirlAngle = styleSpin * rem * (0.85 + 0.65 * a_rand.y);
    vec2 swirledHome = originPx + rot2(rel * (1.0 - rem * 0.90), swirlAngle);

    // Outer pixels blend smoothly from nearest panel edge inward to meet the radial click wavefront
    float edgeW = smoothstep(scaleRef * 0.36, scaleRef * 0.85, distRel) * step(0.42, a_rand.x);
    vec2 edgeAnchor = vec2(
      a_uv.x < 0.5 ? u_rect.x : u_rect.x + u_rect.z,
      a_uv.y < 0.5 ? u_rect.y : u_rect.y + u_rect.w
    );
    vec2 distToEdge = vec2(min(a_uv.x, 1.0 - a_uv.x), min(a_uv.y, 1.0 - a_uv.y));
    if (distToEdge.x < distToEdge.y) {
      edgeAnchor.y = homePx.y;
    } else {
      edgeAnchor.x = homePx.x;
    }
    vec2 borderCrystallize = mix(homePx, edgeAnchor, rem * 0.72);
    vec2 curl = fastCurl(aspectUV * 1.15, u_seed) * scaleRef * 0.11 * arcEnv;
    posPx = mix(swirledHome, borderCrystallize, edgeW * 0.62) + burstRing * (0.32 + 0.58 * rem) + curl;
  } else if (isConverge > 0.5) {
    // RETURN / TRASH / FLOW: Peel gracefully -> swirl along curved arc -> pinch cleanly into target center!
    vec2 targetPx = u_rect.xy + u_targetNorm * u_rect.zw;
    float pull = pow(smoothstep(0.0, 0.90, localT), 1.18);
    float sweepEnv = sin(clamp(localT / 0.90, 0.0, 1.0) * 3.1415926) * (1.0 - smoothstep(0.60, 0.90, localT));
    vec2 toTgt = targetPx - homePx;
    float distToTgt = length(toTgt);
    vec2 perp = distToTgt > 1.0 ? normalize(vec2(-toTgt.y, toTgt.x)) : vec2(0.0, -1.0);
    // Zero sideways hop when a grain is already right next to the target!
    float arcAmp = clamp(distToTgt * 0.26, 0.0, 175.0) * smoothstep(8.0, 90.0, distToTgt);
    vec2 orbitalCurve = perp * styleSpin * sweepEnv * arcAmp * (0.55 + 0.55 * a_rand.y);
    vec2 fromTarget = mix(homePx - targetPx, vec2(0.0), pull);
    float funnelAng = styleSpin * pull * (1.28 + 1.05 * a_rand.y) * (isTrash > 0.5 ? 1.42 : 1.08);
    vec2 swirledFromTgt = rot2(fromTarget, funnelAng);
    vec2 curl = fastCurl(aspectUV * 1.1, u_seed + 2.1) * scaleRef * 0.11 * sweepEnv;
    posPx = targetPx + swirledFromTgt + orbitalCurve + curl;
  } else if (isDelete > 0.5) {
    // DELETE: Molten ember incineration — strong thermal updraft + curling sparks that fully vanish!
    float flowT = localT * localT * (1.5 - 0.5 * localT);
    float driftMag = max(170.0, scaleRef * (0.55 + 0.28 * a_rand.y));
    vec2 toCenter = vec2(0.5 - a_uv.x, 0.42 - a_uv.y);
    vec2 updraft = vec2((a_rand.x - 0.5) * 0.42 + toCenter.x * 0.30, -1.08 - 0.55 * a_rand.y);
    vec2 advPos = aspectUV * 1.5;
    vec2 totalDisp = vec2(0.0);
    float dt = flowT / 3.0;
    for (int s = 0; s < 3; s++) {
      vec2 vel = fastCurl(advPos, u_seed + 4.3) * (1.05 * u_spinDir) + updraft * (0.45 + 0.55 * float(s) / 2.0);
      totalDisp += vel * dt;
      advPos += vel * dt * 0.94;
    }
    vec2 sparkJitter = vec2(
      cos(a_rand.w * 6.2831 + flowT * 9.0),
      sin(a_rand.w * 6.2831 - flowT * 7.2)
    ) * (2.5 + 9.0 * a_rand.z) * pow(flowT, 1.25);
    posPx += totalDisp * driftMag + sparkJitter;
  } else {
    // CLOSE: Cohesive HarmonyOS-style swirling silk sand drift
    float flowT = localT * localT * (1.5 - 0.5 * localT);
    float driftMag = scaleRef * (0.36 + 0.08 * a_rand.y);
    vec2 breeze = vec2(0.42 * styleSpin, -0.26);
    vec2 advPos = aspectUV * 0.96;
    vec2 totalDisp = vec2(0.0);
    float dt = flowT / 3.0;
    for (int s = 0; s < 3; s++) {
      vec2 vel = fastCurl(advPos, u_seed) * 1.62 + breeze * (0.42 + 0.58 * float(s) / 2.0);
      totalDisp += vel * dt;
      advPos += vel * dt * 0.78;
    }
    vec2 microScatter = vec2(
      cos(a_rand.w * 6.2831 + flowT * 3.8),
      sin(a_rand.w * 6.2831 - flowT * 3.1)
    ) * (1.5 + 5.2 * a_rand.z) * pow(flowT, 1.4);
    posPx += totalDisp * driftMag + microScatter;
  }

  vec2 ndc = (posPx / u_viewport) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);

  // Pure micro-dust sizing: tapers softly at BOTH ends (0 -> crisp luminous bead -> 0.7px stardust)
  float lifeEnvelope = sin(clamp(localT, 0.0, 1.0) * 3.1415926);
  float beadBoost = pow(lifeEnvelope, 0.52);
  float baseRadius = mix(1.45, 3.65, a_rand.z) * mix(1.0, 1.24, isDelete) * mix(1.0, 1.15, isAnyOpen);
  gl_PointSize = clamp((0.68 + baseRadius * beadBoost) * u_dpr, 0.7, 9.0 * u_dpr);

  float rimWave = isAnyOpen > 0.5
    ? exp(-pow((localT - 0.10) / 0.075, 2.0))
    : exp(-pow((localT - 0.12) / 0.085, 2.0));
  float arriveCore = isConverge > 0.5 ? exp(-pow((localT - 0.86) / 0.065, 2.0)) : 0.0;
  float twinkle = 0.68 + 0.32 * sin(a_rand.w * 46.0 + u_progress * mix(22.0, 34.0, isDelete));
  v_edgeGlow = rimWave * mix(1.0, 1.55, isDelete + isAnyOpen * 0.35) + arriveCore * 0.85;
  v_sparkle = twinkle * smoothstep(0.03, 0.24, isAnyOpen > 0.5 ? (1.0 - localT) : localT);

  // Rich emotional color choreography per mode
  vec3 finalRgb;
  if (isDelete > 0.5) {
    vec3 moltenGold = vec3(1.00, 0.84, 0.30);
    vec3 crimsonFlame = vec3(0.98, 0.26, 0.14);
    vec3 ashChar = u_isDark > 0.5 ? vec3(0.32, 0.24, 0.26) : vec3(0.24, 0.18, 0.20);
    float isHotSpark = step(0.56, a_rand.z);
    vec3 burnEdgeCol = mix(crimsonFlame, moltenGold, clamp(rimWave * 1.1 + a_rand.x * 0.32, 0.0, 1.0));
    vec3 coolingCol = mix(ashChar, mix(crimsonFlame, moltenGold, a_rand.y * 0.7), isHotSpark * (1.0 - smoothstep(0.46, 0.96, localT)));
    finalRgb = mix(baseCol, coolingCol, smoothstep(0.10, 0.55, localT) * 0.86);
    finalRgb = mix(finalRgb, burnEdgeCol, clamp(rimWave * 0.94, 0.0, 0.96));
    finalRgb += vec3(rimWave * 0.38, rimWave * 0.16, rimWave * 0.03);
  } else if (isTrash > 0.5) {
    vec3 amber = vec3(0.98, 0.56, 0.16);
    vec3 rose = vec3(0.94, 0.28, 0.34);
    vec3 violet = vec3(0.64, 0.36, 0.94);
    vec3 trashGrad = mix(mix(amber, rose, a_rand.x), violet, smoothstep(0.35, 0.92, localT));
    finalRgb = mix(baseCol, trashGrad, clamp(0.35 + localT * 0.55, 0.0, 0.90));
    finalRgb += rimWave * vec3(0.28, 0.12, 0.16);
  } else if (isFlow > 0.5) {
    vec3 flowBright = mix(u_accent, vec3(0.94, 1.0, 0.98), 0.38);
    vec3 flowCol = mix(u_accent, flowBright, a_rand.y * 0.65);
    finalRgb = mix(baseCol, flowCol, clamp(0.38 + localT * 0.52, 0.0, 0.92));
    finalRgb += rimWave * flowBright * 0.36;
  } else {
    // Iridescent prism ribbons for open / return / close
    vec3 prismA = vec3(0.08, 0.78, 0.96);
    vec3 prismB = vec3(0.44, 0.48, 0.98);
    vec3 prismC = vec3(0.92, 0.36, 0.74);
    vec3 prismD = vec3(0.98, 0.70, 0.18);
    float specT = fract(a_uv.x * 0.8 + a_uv.y * 0.6 + a_rand.x * 0.24 + u_progress * 0.45);
    vec3 spectral = specT < 0.33
      ? mix(prismA, prismB, specT * 3.0)
      : specT < 0.66
        ? mix(prismB, prismC, (specT - 0.33) * 3.0)
        : mix(prismC, prismD, (specT - 0.66) * 3.0);
    spectral = mix(spectral, u_accent, 0.28);

    float luma = dot(baseCol, vec3(0.299, 0.587, 0.114));
    float sat = max(baseCol.r, max(baseCol.g, baseCol.b)) - min(baseCol.r, min(baseCol.g, baseCol.b));
    float neutralLightBoost = (1.0 - smoothstep(0.08, 0.30, sat)) * smoothstep(0.60, 0.94, luma) * (1.0 - u_isDark);
    float prismMix = clamp(rimWave * (u_isDark > 0.5 ? 0.66 : 0.76) + smoothstep(0.08, 0.62, localT) * (0.28 * a_rand.z + neutralLightBoost * 0.64), 0.0, 0.90);
    finalRgb = mix(baseCol, spectral, prismMix);
    finalRgb *= 1.0 - neutralLightBoost * 0.12;
    finalRgb += vec3(rimWave * (u_isDark > 0.5 ? 0.34 : 0.16));
  }

  if (arriveCore > 0.01) {
    finalRgb += mix(u_accent, vec3(1.0, 0.98, 0.94), 0.55) * arriveCore * 0.42;
  }

  // Smooth fade-in and fade-out at both ends (zero frame-0 pop, zero hard cutoff at progress=1)
  float globalEndFade = isDelete > 0.5 || isClose > 0.5
    ? (1.0 - smoothstep(0.90, 1.0, u_progress))
    : (1.0 - smoothstep(0.92, 1.0, u_progress));
  float fadeIn;
  float fadeOut;
  if (isAnyOpen > 0.5) {
    float flight = 1.0 - localT;
    fadeIn = smoothstep(0.0, 0.09, flight);
    fadeOut = smoothstep(0.0, 0.15, localT);
  } else if (isDelete > 0.5) {
    fadeIn = smoothstep(0.006, 0.11, localT);
    fadeOut = 1.0 - smoothstep(0.56 + step(0.62, a_rand.z) * 0.14, 0.992, localT);
  } else if (isConverge > 0.5) {
    fadeIn = smoothstep(0.006, 0.11, localT);
    fadeOut = 1.0 - smoothstep(0.86, 0.992, localT);
  } else {
    fadeIn = smoothstep(0.006, 0.11, localT);
    fadeOut = 1.0 - smoothstep(0.58, 0.992, localT);
  }

  float alpha = texel.a * fadeIn * fadeOut * globalEndFade * (0.72 + 0.28 * twinkle);
  if (isAnyOpen > 0.5) {
    alpha = clamp(alpha * 1.12, 0.0, 1.0);
  }
  v_color = vec4(clamp(finalRgb, 0.0, 1.0), clamp(alpha, 0.0, 1.0));
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec4 v_color;
in float v_edgeGlow;
in float v_sparkle;

out vec4 outColor;

void main() {
  if (v_color.a < 0.012) discard;
  vec2 p = gl_PointCoord - vec2(0.5);
  float dist = length(p);
  // Always silky round luminous micro-beads — NEVER square mosaic pixels!
  float softDisc = 1.0 - smoothstep(0.14, 0.5, dist);
  float hotCore = exp(-dist * dist * 13.0) * (v_edgeGlow * 0.55 + v_sparkle * 0.22);
  vec3 rgb = v_color.rgb + vec3(hotCore);
  float a = v_color.a * softDisc;
  if (a < 0.01) discard;
  outColor = vec4(rgb * a, a);
}
`;

function hexToRgbNorm(hex?: string): [number, number, number] {
  const clean = (hex || '#0071E3').replace('#', '').trim();
  if (clean.length === 6) {
    const n = parseInt(clean, 16);
    if (Number.isFinite(n)) {
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }
  }
  return [0, 0.44, 0.89];
}

function modeToFloat(mode: ParticleMode): number {
  switch (mode) {
    case 'open':
      return 0.0;
    case 'close':
      return 1.0;
    case 'delete':
      return 2.0;
    case 'return':
      return 3.0;
    case 'trash':
      return 4.0;
    case 'flow':
      return 5.0;
    case 'classic-open':
      return 6.0;
  }
}

function computeDefaultCinemaRect(): ParticleRect {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(1480, vw * 0.95);
  const height = Math.min(vh * 0.92, 940);
  return {
    left: (vw - width) * 0.5,
    top: (vh - height) * 0.5,
    width,
    height,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.max(0, r));
}

function isCanvasSafeMedia(media: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null | undefined): boolean {
  if (!media || typeof window === 'undefined') return false;
  if (media instanceof HTMLCanvasElement) return true;
  if (media instanceof HTMLVideoElement) {
    const s = media.currentSrc || media.src || '';
    if (!s || s.startsWith('blob:') || s.startsWith('/')) return true;
    try {
      return new URL(s, window.location.href).origin === window.location.origin;
    } catch {
      return false;
    }
  }
  if (media instanceof HTMLImageElement) {
    const s = media.currentSrc || media.src || '';
    if (!s) return false;
    if (s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('/')) return true;
    try {
      return new URL(s, window.location.href).origin === window.location.origin;
    } catch {
      return false;
    }
  }
  return false;
}

function isSameOriginUrl(raw?: string): boolean {
  if (!raw || typeof window === 'undefined') return false;
  const s = raw.trim();
  if (!s) return false;
  if (s.startsWith('/') || s.startsWith('data:') || s.startsWith('blob:')) return true;
  try {
    return new URL(s, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function isOpaqueCssColor(color: string): boolean {
  if (!color || color === 'transparent' || color === 'rgba(0, 0, 0, 0)') return false;
  return true;
}

interface MeasuredRegion {
  x: number;
  y: number;
  w: number;
  h: number;
  bg: string;
  border: string;
}

interface MeasuredShellLayout {
  header?: MeasuredRegion;
  leftPane?: MeasuredRegion;
  videoStage?: MeasuredRegion;
  ruler?: MeasuredRegion;
  spotlight?: MeasuredRegion;
  filmstrip?: MeasuredRegion;
  rightPane?: MeasuredRegion;
  hookCard?: MeasuredRegion;
  tabs?: MeasuredRegion;
  noteCards: MeasuredRegion[];
}

function measureDomShell(shell: HTMLElement | null | undefined, shellRect: ParticleRect, W: number, H: number): MeasuredShellLayout | null {
  if (!shell || shellRect.width < 40 || shellRect.height < 40) return null;
  const sx = W / shellRect.width;
  const sy = H / shellRect.height;

  const toRegion = (el: Element | null): MeasuredRegion | undefined => {
    if (!el) return undefined;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return undefined;
    const cs = getComputedStyle(el);
    return {
      x: (r.left - shellRect.left) * sx,
      y: (r.top - shellRect.top) * sy,
      w: r.width * sx,
      h: r.height * sy,
      bg: cs.backgroundColor,
      border: cs.borderColor,
    };
  };

  const header = toRegion(shell.querySelector('[data-snap="header"]'));
  const leftPane = toRegion(shell.querySelector('[data-snap="left-pane"]'));
  const videoStage = toRegion(shell.querySelector('[data-snap="video-stage"]'));
  const ruler = toRegion(shell.querySelector('[data-snap="ruler"]'));
  const spotlight = toRegion(shell.querySelector('[data-snap="spotlight"]'));
  const filmstrip = toRegion(shell.querySelector('[data-snap="filmstrip"]'));
  const rightPane = toRegion(shell.querySelector('[data-snap="right-pane"]'));
  const hookCard = toRegion(shell.querySelector('[data-snap="hook-card"]'));
  const tabs = toRegion(shell.querySelector('[data-snap="tabs"]'));

  const noteCards: MeasuredRegion[] = [];
  const cardEls = shell.querySelectorAll('[data-snap="note-card"]');
  for (let i = 0; i < Math.min(cardEls.length, 6); i++) {
    const reg = toRegion(cardEls[i]);
    if (reg && reg.y < H && reg.y + reg.h > 0) noteCards.push(reg);
  }

  if (!header && !videoStage && !rightPane) return null;
  return { header, leftPane, videoStage, ruler, spotlight, filmstrip, rightPane, hookCard, tabs, noteCards };
}

function paintDomAccurateSnapshot(
  snapCanvas: HTMLCanvasElement,
  opts: CinemaParticleTrigger,
  rect: ParticleRect,
  isDark: boolean,
  loadedCover?: HTMLImageElement | null
) {
  const W = 640;
  const H = Math.max(180, Math.min(520, Math.round((W * rect.height) / Math.max(1, rect.width))));
  if (snapCanvas.width !== W || snapCanvas.height !== H) {
    snapCanvas.width = W;
    snapCanvas.height = H;
  }
  const ctx = snapCanvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, W, H);

  const rootStyle = getComputedStyle(document.documentElement);
  const surface = rootStyle.getPropertyValue('--cv-surface-elevated').trim() || (isDark ? '#1E2740' : '#FFFFFF');
  const surfaceBase = rootStyle.getPropertyValue('--cv-surface').trim() || surface;
  const inset = rootStyle.getPropertyValue('--cv-inset').trim() || (isDark ? '#0D111D' : '#F6F2EA');
  const topbar = rootStyle.getPropertyValue('--cv-topbar').trim() || surface;
  const border = rootStyle.getPropertyValue('--cv-border-strong').trim() || (isDark ? 'rgba(168,194,255,0.28)' : '#C9BDAA');
  const ink = rootStyle.getPropertyValue('--cv-ink').trim() || (isDark ? '#EEF2FA' : '#1B1815');
  const inkMuted = rootStyle.getPropertyValue('--cv-ink-muted').trim() || (isDark ? '#8E9AB8' : '#8A8175');
  const accent = opts.accentHex || rootStyle.getPropertyValue('--cv-accent').trim() || (isDark ? '#7DA6FF' : '#C2410C');

  ctx.save();
  const radiusPx = Math.round(((opts.radius ?? 20) * W) / Math.max(1, rect.width));
  drawRoundedRectPath(ctx, 0.5, 0.5, W - 1, H - 1, radiusPx);
  ctx.clip();

  ctx.fillStyle = surface;
  ctx.fillRect(0, 0, W, H);

  if (opts.layout === 'zone') {
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, isDark ? '#0B1020' : '#F2F6FC');
    bgGrad.addColorStop(0.5, surface);
    bgGrad.addColorStop(1, isDark ? '#151E34' : '#EEF1F8');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Top studio bar shimmer
    ctx.fillStyle = topbar;
    ctx.fillRect(0, 0, W, 46);
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.22;
    ctx.fillRect(20, 14, 108, 18);
    ctx.globalAlpha = 1;

    // Luminous nebula orbs tinted by domain accent
    const orb1 = ctx.createRadialGradient(W * 0.28, H * 0.42, 12, W * 0.28, H * 0.42, W * 0.34);
    orb1.addColorStop(0, accent);
    orb1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = isDark ? 0.38 : 0.24;
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, W, H);

    const orb2 = ctx.createRadialGradient(W * 0.74, H * 0.56, 12, W * 0.74, H * 0.56, W * 0.30);
    orb2.addColorStop(0, '#A855F7');
    orb2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = isDark ? 0.32 : 0.18;
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;

    // Subtle floating workspace panel silhouettes
    const cardW = W * 0.27;
    const cardH = H * 0.52;
    for (let i = 0; i < 3; i++) {
      const cx = W * 0.12 + i * (cardW * 0.88);
      const cy = H * 0.26 + (i === 1 ? -14 : 8);
      drawRoundedRectPath(ctx, cx, cy, cardW, cardH, 14);
      ctx.fillStyle = i === 1 ? accent : surfaceBase;
      ctx.globalAlpha = i === 1 ? 0.26 : 0.72;
      ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = i === 1 ? accent : border;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (opts.layout === 'modal') {
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, surface);
    bgGrad.addColorStop(1, inset);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = topbar;
    ctx.fillRect(0, 0, W, 48);
    ctx.fillStyle = border;
    ctx.fillRect(0, 48, W, 1);

    // Subtle theme-matched glass header accent bars (no jarring neon banner)
    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.28;
    drawRoundedRectPath(ctx, 24, 17, 148, 12, 6);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.24;
    drawRoundedRectPath(ctx, W - 92, 14, 68, 18, 9);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Soft glass panel cards mirroring real dialog surface
    const panelY = 66;
    const panelH = Math.round(H * 0.42);
    drawRoundedRectPath(ctx, 24, panelY, W - 48, panelH, 14);
    ctx.fillStyle = surfaceBase;
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();

    const softGlow = ctx.createRadialGradient(W * 0.5, panelY + panelH * 0.45, 8, W * 0.5, panelY + panelH * 0.45, W * 0.42);
    softGlow.addColorStop(0, accent);
    softGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = isDark ? 0.18 : 0.10;
    ctx.fillStyle = softGlow;
    ctx.fillRect(24, panelY, W - 48, panelH);
    ctx.globalAlpha = 1;

    const cardY = panelY + panelH + 16;
    const cardH = Math.max(44, H - cardY - 24);
    const cardW = (W - 76) / 3;
    for (let i = 0; i < 3; i++) {
      const cx = 24 + i * (cardW + 14);
      drawRoundedRectPath(ctx, cx, cardY, cardW, cardH, 11);
      ctx.fillStyle = i === 0 ? accent : inset;
      ctx.globalAlpha = i === 0 ? (isDark ? 0.22 : 0.14) : 0.92;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = i === 0 ? accent : border;
      ctx.globalAlpha = i === 0 ? 0.42 : 0.85;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    return;
  }

  const measured = measureDomShell(opts.domShell, rect, W, H);

  const headerR: MeasuredRegion = measured?.header || {
    x: 0,
    y: 0,
    w: W,
    h: Math.round((54 * H) / Math.max(1, rect.height)),
    bg: topbar,
    border,
  };
  const splitX = measured?.leftPane ? measured.leftPane.x + measured.leftPane.w : Math.round(W * 0.593);

  if (measured?.leftPane) {
    ctx.fillStyle = isOpaqueCssColor(measured.leftPane.bg) ? measured.leftPane.bg : inset;
    ctx.fillRect(measured.leftPane.x, measured.leftPane.y, measured.leftPane.w, measured.leftPane.h);
  } else {
    ctx.fillStyle = inset;
    ctx.fillRect(0, headerR.h, splitX, H - headerR.h);
  }

  if (measured?.rightPane) {
    ctx.fillStyle = isOpaqueCssColor(measured.rightPane.bg) ? measured.rightPane.bg : surface;
    ctx.fillRect(measured.rightPane.x, measured.rightPane.y, measured.rightPane.w, measured.rightPane.h);
  } else {
    ctx.fillStyle = surface;
    ctx.fillRect(splitX, headerR.h, W - splitX, H - headerR.h);
  }

  ctx.fillStyle = border;
  ctx.fillRect(splitX, headerR.h, 1, H - headerR.h);
  ctx.fillStyle = isOpaqueCssColor(headerR.bg) ? headerR.bg : topbar;
  ctx.fillRect(headerR.x, headerR.y, headerR.w, headerR.h);
  ctx.fillStyle = border;
  ctx.fillRect(0, headerR.y + headerR.h, W, 1);

  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.45;
  ctx.fillRect(18, headerR.y + headerR.h * 0.36, 140, Math.max(4, headerR.h * 0.28));
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.65;
  ctx.fillRect(172, headerR.y + headerR.h * 0.34, 42, Math.max(4, headerR.h * 0.32));
  ctx.globalAlpha = 1;

  const stageR = measured?.videoStage || {
    x: 16,
    y: headerR.h + 14,
    w: splitX - 32,
    h: Math.round((H - headerR.h) * 0.56),
    bg: '#080B13',
    border,
  };

  ctx.save();
  drawRoundedRectPath(ctx, stageR.x, stageR.y, stageR.w, stageR.h, 12);
  ctx.clip();

  ctx.fillStyle = '#080B13';
  ctx.fillRect(stageR.x, stageR.y, stageR.w, stageR.h);

  const rawMedia = opts.mediaSource || loadedCover || null;
  const media = rawMedia && isCanvasSafeMedia(rawMedia) ? rawMedia : null;
  if (media) {
    try {
      const mw =
        media instanceof HTMLVideoElement
          ? media.videoWidth
          : media instanceof HTMLImageElement
            ? media.naturalWidth
            : media.width;
      const mh =
        media instanceof HTMLVideoElement
          ? media.videoHeight
          : media instanceof HTMLImageElement
            ? media.naturalHeight
            : media.height;
      if (mw > 0 && mh > 0) {
        ctx.save();
        ctx.globalAlpha = 0.32;
        const fillScale = Math.max(stageR.w / mw, stageR.h / mh) * 1.15;
        const fw = mw * fillScale;
        const fh = mh * fillScale;
        ctx.drawImage(media, stageR.x + (stageR.w - fw) * 0.5, stageR.y + (stageR.h - fh) * 0.5, fw, fh);
        ctx.restore();

        const vig = ctx.createRadialGradient(
          stageR.x + stageR.w * 0.5,
          stageR.y + stageR.h * 0.5,
          stageR.h * 0.12,
          stageR.x + stageR.w * 0.5,
          stageR.y + stageR.h * 0.5,
          Math.max(stageR.w, stageR.h) * 0.65
        );
        vig.addColorStop(0, 'rgba(8, 11, 19, 0.22)');
        vig.addColorStop(1, 'rgba(6, 9, 16, 0.76)');
        ctx.fillStyle = vig;
        ctx.fillRect(stageR.x, stageR.y, stageR.w, stageR.h);

        const fitScale = Math.min(stageR.w / mw, stageR.h / mh);
        const dw = mw * fitScale;
        const dh = mh * fitScale;
        ctx.drawImage(media, stageR.x + (stageR.w - dw) * 0.5, stageR.y + (stageR.h - dh) * 0.5, dw, dh);
      }
    } catch {}
  } else {
    const grad = ctx.createLinearGradient(stageR.x, stageR.y, stageR.x + stageR.w, stageR.y + stageR.h);
    grad.addColorStop(0, '#0D1322');
    grad.addColorStop(1, '#1A2438');
    ctx.fillStyle = grad;
    ctx.fillRect(stageR.x, stageR.y, stageR.w, stageR.h);
  }
  ctx.restore();

  const rulerR = measured?.ruler || {
    x: stageR.x,
    y: stageR.y + stageR.h + 12,
    w: stageR.w,
    h: 24,
    bg: surfaceBase,
    border,
  };
  drawRoundedRectPath(ctx, rulerR.x, rulerR.y, rulerR.w, rulerR.h, 7);
  ctx.fillStyle = isOpaqueCssColor(rulerR.bg) ? rulerR.bg : surfaceBase;
  ctx.fill();
  const ticks = 44;
  for (let i = 0; i < ticks; i++) {
    const rx = rulerR.x + 8 + (i / (ticks - 1)) * Math.max(10, rulerR.w - 16);
    const isRed = i === 3;
    const isAmber = i === 13 || i === 23 || i === 33;
    const rh = isRed ? rulerR.h * 0.68 : isAmber ? rulerR.h * 0.52 : rulerR.h * 0.25;
    ctx.fillStyle = isRed ? '#E11D48' : isAmber ? '#D97706' : inkMuted;
    ctx.globalAlpha = isRed || isAmber ? 0.92 : 0.3;
    ctx.fillRect(rx, rulerR.y + rulerR.h - rh - 3, 2, rh);
  }
  ctx.globalAlpha = 1;

  if (measured?.spotlight) {
    const sp = measured.spotlight;
    drawRoundedRectPath(ctx, sp.x, sp.y, sp.w, sp.h, 7);
    ctx.fillStyle = isOpaqueCssColor(sp.bg) ? sp.bg : surfaceBase;
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(sp.x + 8, sp.y + sp.h * 0.38, sp.w * 0.55, 4);
    ctx.globalAlpha = 1;
  }
  if (measured?.filmstrip) {
    const fs = measured.filmstrip;
    ctx.fillStyle = inset;
    drawRoundedRectPath(ctx, fs.x, fs.y, fs.w, fs.h, 7);
    ctx.fill();
    if (fs.h > fs.w * 1.4) {
      // Portrait vertical filmstrip: render stacked vertical thumbnail blocks
      const pad = 4;
      const tileW = Math.max(8, fs.w - pad * 2);
      const tileH = Math.round(tileW * 1.4);
      const count = Math.min(5, Math.max(1, Math.floor((fs.h - 20) / (tileH + 4))));
      for (let i = 0; i < count; i++) {
        const ty = fs.y + 18 + i * (tileH + 4);
        if (ty + tileH > fs.y + fs.h - 2) break;
        drawRoundedRectPath(ctx, fs.x + pad, ty, tileW, tileH, 4);
        ctx.fillStyle = i === 0 ? accent : surfaceBase;
        ctx.globalAlpha = i === 0 ? 0.55 : 0.72;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
  if (measured?.hookCard) {
    const hc = measured.hookCard;
    drawRoundedRectPath(ctx, hc.x, hc.y, hc.w, hc.h, 8);
    ctx.fillStyle = isOpaqueCssColor(hc.bg) ? hc.bg : inset;
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(hc.x, hc.y + 3, 3.5, Math.max(4, hc.h - 6));
  }
  if (measured?.tabs) {
    const tb = measured.tabs;
    drawRoundedRectPath(ctx, tb.x, tb.y, tb.w, tb.h, 7);
    ctx.fillStyle = isOpaqueCssColor(tb.bg) ? tb.bg : inset;
    ctx.fill();
  }
  if (measured?.noteCards.length) {
    for (const nc of measured.noteCards) {
      drawRoundedRectPath(ctx, nc.x, nc.y, nc.w, nc.h, 8);
      ctx.fillStyle = isOpaqueCssColor(nc.bg) ? nc.bg : inset;
      ctx.fill();
      if (isOpaqueCssColor(nc.border)) {
        ctx.strokeStyle = nc.border;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

interface WebGLContextBundle {
  gl: WebGL2RenderingContext;
  // Pass 1: smooth anti-aliased surface quad
  quadProgram: WebGLProgram;
  quadVao: WebGLVertexArrayObject;
  quadBuf: WebGLBuffer;
  quadUniforms: {
    u_tex: WebGLUniformLocation | null;
    u_rect: WebGLUniformLocation | null;
    u_viewport: WebGLUniformLocation | null;
    u_progress: WebGLUniformLocation | null;
    u_mode: WebGLUniformLocation | null;
    u_seed: WebGLUniformLocation | null;
    u_accent: WebGLUniformLocation | null;
    u_swapRB: WebGLUniformLocation | null;
    u_radius: WebGLUniformLocation | null;
    u_originNorm: WebGLUniformLocation | null;
    u_targetNorm: WebGLUniformLocation | null;
  };
  // Pass 2: high-density micro-sand point cloud
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  uvBuf: WebGLBuffer;
  randBuf: WebGLBuffer;
  texture: WebGLTexture;
  vertexCount: number;
  uniforms: {
    u_tex: WebGLUniformLocation | null;
    u_rect: WebGLUniformLocation | null;
    u_viewport: WebGLUniformLocation | null;
    u_dpr: WebGLUniformLocation | null;
    u_progress: WebGLUniformLocation | null;
    u_mode: WebGLUniformLocation | null;
    u_seed: WebGLUniformLocation | null;
    u_accent: WebGLUniformLocation | null;
    u_isDark: WebGLUniformLocation | null;
    u_swapRB: WebGLUniformLocation | null;
    u_radius: WebGLUniformLocation | null;
    u_originNorm: WebGLUniformLocation | null;
    u_targetNorm: WebGLUniformLocation | null;
    u_spinDir: WebGLUniformLocation | null;
    u_swirlStyle: WebGLUniformLocation | null;
  };
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function linkProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function initWebGLBundle(canvas: HTMLCanvasElement): WebGLContextBundle | null {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  const quadProgram = linkProgram(gl, QUAD_VERT_SRC, QUAD_FRAG_SRC);
  const program = linkProgram(gl, VERT_SRC, FRAG_SRC);
  if (!quadProgram || !program) {
    if (quadProgram) gl.deleteProgram(quadProgram);
    if (program) gl.deleteProgram(program);
    return null;
  }

  // Pass 1 Quad VAO (2 triangles covering [0..1]x[0..1])
  const quadVao = gl.createVertexArray();
  const quadBuf = gl.createBuffer();
  if (!quadVao || !quadBuf) return null;
  const quadData = new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]);
  gl.bindVertexArray(quadVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, quadData, gl.STATIC_DRAW);
  const qUvLoc = gl.getAttribLocation(quadProgram, 'a_quadUv');
  gl.enableVertexAttribArray(qUvLoc);
  gl.vertexAttribPointer(qUvLoc, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  // Pass 2 Adaptive Micro-Sand Point Cloud: 43,160 grains on real GPU, 11,968 on software fallback
  let isSoftware = false;
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const ren = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      if (/swiftshader|llvmpipe|basic render|software/i.test(ren)) isSoftware = true;
    }
  } catch {}

  const cols = isSoftware ? 136 : 260;
  const rows = isSoftware ? 88 : 166;
  const vertexCount = cols * rows;

  const uvs = new Float32Array(vertexCount * 2);
  const rands = new Float32Array(vertexCount * 4);
  let p = 0;
  let q = 0;
  for (let r = 0; r < rows; r++) {
    const v = (r + 0.5) / rows;
    for (let c = 0; c < cols; c++) {
      const u = (c + 0.5) / cols;
      uvs[p++] = u;
      uvs[p++] = v;
      rands[q++] = Math.random();
      rands[q++] = Math.random();
      rands[q++] = Math.random();
      rands[q++] = Math.random();
    }
  }

  const vao = gl.createVertexArray();
  const uvBuf = gl.createBuffer();
  const randBuf = gl.createBuffer();
  if (!vao || !uvBuf || !randBuf) return null;
  gl.bindVertexArray(vao);

  const uvLoc = gl.getAttribLocation(program, 'a_uv');
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(uvLoc);
  gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 0, 0);

  const randLoc = gl.getAttribLocation(program, 'a_rand');
  gl.bindBuffer(gl.ARRAY_BUFFER, randBuf);
  gl.bufferData(gl.ARRAY_BUFFER, rands, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(randLoc);
  gl.vertexAttribPointer(randLoc, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const texture = gl.createTexture();
  if (!texture) return null;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));

  return {
    gl,
    quadProgram,
    quadVao,
    quadBuf,
    quadUniforms: {
      u_tex: gl.getUniformLocation(quadProgram, 'u_tex'),
      u_rect: gl.getUniformLocation(quadProgram, 'u_rect'),
      u_viewport: gl.getUniformLocation(quadProgram, 'u_viewport'),
      u_progress: gl.getUniformLocation(quadProgram, 'u_progress'),
      u_mode: gl.getUniformLocation(quadProgram, 'u_mode'),
      u_seed: gl.getUniformLocation(quadProgram, 'u_seed'),
      u_accent: gl.getUniformLocation(quadProgram, 'u_accent'),
      u_swapRB: gl.getUniformLocation(quadProgram, 'u_swapRB'),
      u_radius: gl.getUniformLocation(quadProgram, 'u_radius'),
      u_originNorm: gl.getUniformLocation(quadProgram, 'u_originNorm'),
      u_targetNorm: gl.getUniformLocation(quadProgram, 'u_targetNorm'),
    },
    program,
    vao,
    uvBuf,
    randBuf,
    texture,
    vertexCount,
    uniforms: {
      u_tex: gl.getUniformLocation(program, 'u_tex'),
      u_rect: gl.getUniformLocation(program, 'u_rect'),
      u_viewport: gl.getUniformLocation(program, 'u_viewport'),
      u_dpr: gl.getUniformLocation(program, 'u_dpr'),
      u_progress: gl.getUniformLocation(program, 'u_progress'),
      u_mode: gl.getUniformLocation(program, 'u_mode'),
      u_seed: gl.getUniformLocation(program, 'u_seed'),
      u_accent: gl.getUniformLocation(program, 'u_accent'),
      u_isDark: gl.getUniformLocation(program, 'u_isDark'),
      u_swapRB: gl.getUniformLocation(program, 'u_swapRB'),
      u_radius: gl.getUniformLocation(program, 'u_radius'),
      u_originNorm: gl.getUniformLocation(program, 'u_originNorm'),
      u_targetNorm: gl.getUniformLocation(program, 'u_targetNorm'),
      u_spinDir: gl.getUniformLocation(program, 'u_spinDir'),
      u_swirlStyle: gl.getUniformLocation(program, 'u_swirlStyle'),
    },
  };
}

function clearRevealMask(el: HTMLElement | null | undefined) {
  if (!el) return;
  el.style.maskImage = '';
  el.style.webkitMaskImage = '';
  el.style.opacity = '';
}

function applyRevealMask(
  el: HTMLElement,
  progress: number,
  originNorm: [number, number],
  rect: ParticleRect,
  mode: ParticleMode
) {
  if (progress <= 0.04) {
    el.style.opacity = '0';
    return;
  }

  if (mode === 'classic-open') {
    // Synchronized mathematically with v3.3.0 diagonal silk coalesce (linear-gradient 126deg)
    const frontPct = ((progress - 0.19) / 0.67) * 100;
    const solidPct = frontPct - 10;
    const edgePct = frontPct + 8;
    el.style.opacity = String(Math.min(1, (progress - 0.03) / 0.1));
    if (solidPct >= 104) {
      el.style.maskImage = 'none';
      el.style.webkitMaskImage = 'none';
      return;
    }
    const mask = `linear-gradient(126deg, #000 ${solidPct.toFixed(1)}%, transparent ${edgePct.toFixed(1)}%)`;
    el.style.maskImage = mask;
    el.style.webkitMaskImage = mask;
    return;
  }

  const oxPx = originNorm[0] * rect.width;
  const oyPx = originNorm[1] * rect.height;
  const maxR = Math.hypot(Math.max(oxPx, rect.width - oxPx), Math.max(oyPx, rect.height - oyPx)) + 24;
  const raw = Math.min(1, (progress - 0.04) / 0.84);
  const ease = 1 - Math.pow(1 - raw, 2.2);
  const outerR = ease * (maxR + 48);
  const feather = Math.max(28, Math.min(64, maxR * 0.11));
  const innerR = Math.max(0, outerR - feather);

  el.style.opacity = String(Math.min(1, (progress - 0.02) / 0.08));
  if (innerR >= maxR) {
    el.style.maskImage = 'none';
    el.style.webkitMaskImage = 'none';
    return;
  }
  const mask = `radial-gradient(circle at ${oxPx.toFixed(1)}px ${oyPx.toFixed(1)}px, #000 ${innerR.toFixed(1)}px, transparent ${outerR.toFixed(1)}px)`;
  el.style.maskImage = mask;
  el.style.webkitMaskImage = mask;
}

function toLocalNorm(point: { x: number; y: number } | null | undefined, rect: ParticleRect, fallback: [number, number]): [number, number] {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return fallback;
  return [
    (point.x - rect.left) / Math.max(1, rect.width),
    (point.y - rect.top) / Math.max(1, rect.height),
  ];
}

interface ActiveSim {
  mode: ParticleMode;
  rect: ParticleRect;
  radius: number;
  born: number;
  duration: number;
  seed: number;
  accentRgb: [number, number, number];
  isDark: boolean;
  swapRB: boolean;
  revealEl: HTMLElement | null;
  originNorm: [number, number];
  targetNorm: [number, number];
  targetEl: HTMLElement | null;
  targetKey?: string;
  lastTargetPt: { x: number; y: number };
  targetWasVisible: boolean;
  wheelCleanup?: () => void;
  spinDir: 1 | -1;
  swirlStyle: 0 | 1 | 2;
  onImpact?: () => void;
  impactFired: boolean;
}

/**
 * ClipVault v3.5 Dual-Pass Zero-Mosaic WebGL2 Particle Alchemy Engine
 * - Pass 1 renders crisp anti-aliased real surface pixels with luminous wavefront rim.
 * - Pass 2 emits up to 43,160 swirling micro-sand beads (NEVER big square mosaic blocks!).
 * - Supports click-origin radial surge (`open`), multi-direction vortex return (`return`),
 *   sidebar trash vortex (`trash`), ember incineration (`delete`), and studio flow (`flow`).
 */
export const CinemaParticleField = React.memo(
  React.forwardRef<CinemaParticleHandle, CinemaParticleFieldProps>(function CinemaParticleField(
    { enabled = false, className },
    ref
  ) {
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const snapCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const bundleRef = React.useRef<WebGLContextBundle | null>(null);
    const rafRef = React.useRef<number>(0);
    const simRef = React.useRef<ActiveSim | null>(null);
    const pendingOptsRef = React.useRef<CinemaParticleTrigger | null>(null);
    const coverLoadTokenRef = React.useRef(0);
    const spinCounterRef = React.useRef(0);
    const enabledRef = React.useRef(enabled);
    enabledRef.current = enabled;

    const [mounted, setMounted] = React.useState(Boolean(enabled));

    const disposeWebGL = React.useCallback(() => {
      const b = bundleRef.current;
      if (b) {
        try {
          if (!b.gl.isContextLost()) {
            b.gl.deleteBuffer(b.quadBuf);
            b.gl.deleteVertexArray(b.quadVao);
            b.gl.deleteProgram(b.quadProgram);
            b.gl.deleteBuffer(b.uvBuf);
            b.gl.deleteBuffer(b.randBuf);
            b.gl.deleteTexture(b.texture);
            b.gl.deleteVertexArray(b.vao);
            b.gl.deleteProgram(b.program);
          }
          b.gl.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {}
        bundleRef.current = null;
      }
    }, []);

    const parkCanvasIdle = React.useCallback(() => {
      const b = bundleRef.current;
      if (b && !b.gl.isContextLost()) {
        try {
          b.gl.bindTexture(b.gl.TEXTURE_2D, b.texture);
          b.gl.texImage2D(b.gl.TEXTURE_2D, 0, b.gl.RGBA, 1, 1, 0, b.gl.RGBA, b.gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
        } catch {}
      }
      const c = canvasRef.current;
      if (c) {
        c.dataset.cinemaParticles = 'idle';
        c.style.display = 'none';
        if (c.width !== 1 || c.height !== 1) {
          c.width = 1;
          c.height = 1;
        }
      }
    }, []);

    const stopLoop = React.useCallback(
      (forceRelease = false) => {
        coverLoadTokenRef.current += 1;
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
        }
        if (simRef.current?.wheelCleanup) {
          simRef.current.wheelCleanup();
          simRef.current.wheelCleanup = undefined;
        }
        if (simRef.current?.revealEl) {
          clearRevealMask(simRef.current.revealEl);
        }
        simRef.current = null;
        pendingOptsRef.current = null;

        const b = bundleRef.current;
        if (b && !b.gl.isContextLost()) {
          b.gl.clearColor(0, 0, 0, 0);
          b.gl.clear(b.gl.COLOR_BUFFER_BIT);
        }

        if (forceRelease || !enabledRef.current) {
          disposeWebGL();
          setMounted(false);
        } else {
          parkCanvasIdle();
        }
      },
      [disposeWebGL, parkCanvasIdle]
    );

    const drawSingleFrame = React.useCallback((sim: ActiveSim, b: WebGLContextBundle, c: HTMLCanvasElement, progress: number) => {
      if (b.gl.isContextLost()) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const tw = Math.max(1, Math.floor(vw * dpr));
      const th = Math.max(1, Math.floor(vh * dpr));
      if (c.width !== tw || c.height !== th) {
        c.width = tw;
        c.height = th;
        c.style.width = `${vw}px`;
        c.style.height = `${vh}px`;
      }

      if (isOpenMode(sim.mode) && sim.revealEl) {
        applyRevealMask(sim.revealEl, progress, sim.originNorm, sim.rect, sim.mode);
      }

      // Live target tracking while user scrolls after clicking close/trash/flow!
      if (sim.mode === 'return' || sim.mode === 'trash' || sim.mode === 'flow') {
        let liveEl: HTMLElement | null = sim.targetEl && sim.targetEl.isConnected ? sim.targetEl : null;
        if (!liveEl && sim.targetKey) {
          const hit = findMotionTarget(sim.targetKey);
          liveEl = hit?.el ?? null;
          if (liveEl) sim.targetEl = liveEl;
        }
        if (liveEl && liveEl.isConnected) {
          const tr = liveEl.getBoundingClientRect();
          const visible = tr.width >= 4 && tr.height >= 4 && tr.right > 0 && tr.bottom > 0 && tr.left < vw && tr.top < vh;
          if (visible) {
            const pt = { x: tr.left + tr.width * 0.5, y: tr.top + tr.height * 0.5 };
            sim.lastTargetPt = pt;
            sim.targetNorm = toLocalNorm(pt, sim.rect, sim.targetNorm);
            sim.targetWasVisible = true;
          } else {
            const edgeY = tr.bottom <= 0 ? -16 : tr.top >= vh ? vh + 16 : Math.max(0, Math.min(vh, tr.top + tr.height * 0.5));
            const edgeX = tr.right <= 0 ? -16 : tr.left >= vw ? vw + 16 : Math.max(0, Math.min(vw, tr.left + tr.width * 0.5));
            sim.targetNorm = toLocalNorm({ x: edgeX, y: edgeY }, sim.rect, sim.targetNorm);
            sim.targetWasVisible = false;
          }
        } else if (sim.targetEl || sim.targetKey) {
          const edgeY = sim.lastTargetPt.y < vh * 0.5 ? -16 : vh + 16;
          sim.targetNorm = toLocalNorm({ x: sim.lastTargetPt.x, y: edgeY }, sim.rect, sim.targetNorm);
          sim.targetWasVisible = false;
        }
      }

      if (!sim.impactFired && sim.onImpact && (sim.mode === 'return' || sim.mode === 'trash' || sim.mode === 'flow') && progress >= 0.78) {
        sim.impactFired = true;
        if (sim.targetWasVisible) {
          try {
            sim.onImpact();
          } catch {}
        }
      }

      const modeVal = modeToFloat(sim.mode);
      const clampedProg = Math.max(0, Math.min(1, progress));
      const { gl: g } = b;
      g.viewport(0, 0, tw, th);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);

      g.enable(g.BLEND);
      g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);

      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, b.texture);

      // PASS 1: Crisp anti-aliased real surface quad (skip when real DOM revealEl is already unveiling)
      const drawQuad = !(isOpenMode(sim.mode) && sim.revealEl);
      if (drawQuad) {
        const qu = b.quadUniforms;
        g.useProgram(b.quadProgram);
        g.bindVertexArray(b.quadVao);
        g.uniform1i(qu.u_tex, 0);
        g.uniform4f(qu.u_rect, sim.rect.left, sim.rect.top, sim.rect.width, sim.rect.height);
        g.uniform2f(qu.u_viewport, vw, vh);
        g.uniform1f(qu.u_progress, clampedProg);
        g.uniform1f(qu.u_mode, modeVal);
        g.uniform1f(qu.u_seed, sim.seed);
        g.uniform3f(qu.u_accent, sim.accentRgb[0], sim.accentRgb[1], sim.accentRgb[2]);
        g.uniform1f(qu.u_swapRB, sim.swapRB ? 1.0 : 0.0);
        g.uniform1f(qu.u_radius, sim.radius);
        g.uniform2f(qu.u_originNorm, sim.originNorm[0], sim.originNorm[1]);
        g.uniform2f(qu.u_targetNorm, sim.targetNorm[0], sim.targetNorm[1]);
        g.drawArrays(g.TRIANGLES, 0, 6);
        g.bindVertexArray(null);
      }

      // PASS 2: High-density micro-sand point cloud (always round luminous specks, zero mosaic squares)
      const u = b.uniforms;
      g.useProgram(b.program);
      g.bindVertexArray(b.vao);
      g.uniform1i(u.u_tex, 0);
      g.uniform4f(u.u_rect, sim.rect.left, sim.rect.top, sim.rect.width, sim.rect.height);
      g.uniform2f(u.u_viewport, vw, vh);
      g.uniform1f(u.u_dpr, dpr);
      g.uniform1f(u.u_progress, clampedProg);
      g.uniform1f(u.u_mode, modeVal);
      g.uniform1f(u.u_seed, sim.seed);
      g.uniform3f(u.u_accent, sim.accentRgb[0], sim.accentRgb[1], sim.accentRgb[2]);
      g.uniform1f(u.u_isDark, sim.isDark ? 1.0 : 0.0);
      g.uniform1f(u.u_swapRB, sim.swapRB ? 1.0 : 0.0);
      g.uniform1f(u.u_radius, sim.radius);
      g.uniform2f(u.u_originNorm, sim.originNorm[0], sim.originNorm[1]);
      g.uniform2f(u.u_targetNorm, sim.targetNorm[0], sim.targetNorm[1]);
      g.uniform1f(u.u_spinDir, sim.spinDir);
      g.uniform1f(u.u_swirlStyle, sim.swirlStyle);
      g.drawArrays(g.POINTS, 0, b.vertexCount);
      g.bindVertexArray(null);
    }, []);

    const startRender = React.useCallback(
      (opts: CinemaParticleTrigger) => {
        const canvas = canvasRef.current;
        if (!canvas) {
          clearRevealMask(opts.revealEl);
          return;
        }

        if (simRef.current?.wheelCleanup) {
          simRef.current.wheelCleanup();
          simRef.current.wheelCleanup = undefined;
        }
        if (simRef.current?.revealEl && simRef.current.revealEl !== opts.revealEl) {
          clearRevealMask(simRef.current.revealEl);
        }

        const isDark =
          typeof opts.isDark === 'boolean'
            ? opts.isDark
            : document.documentElement.dataset.theme === 'starry-obsidian';

        const rect =
          opts.rect && opts.rect.width > 24 && opts.rect.height > 24
            ? opts.rect
            : computeDefaultCinemaRect();

        let bundle = bundleRef.current;
        if (!bundle || bundle.gl.isContextLost()) {
          bundle = initWebGLBundle(canvas);
          bundleRef.current = bundle;
        }
        if (!bundle) {
          clearRevealMask(opts.revealEl);
          stopLoop(true);
          return;
        }

        const { gl, texture } = bundle;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);

        let swapRB = false;
        const raw = opts.rawBitmap;
        const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
        if (
          raw &&
          raw.width > 0 &&
          raw.height > 0 &&
          raw.width <= maxTexSize &&
          raw.height <= maxTexSize &&
          raw.bgra &&
          raw.bgra.byteLength === raw.width * raw.height * 4
        ) {
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, raw.width, raw.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, raw.bgra);
          swapRB = true;
        } else {
          if (!snapCanvasRef.current) snapCanvasRef.current = document.createElement('canvas');
          const safeOpts: CinemaParticleTrigger =
            opts.mediaSource && !isCanvasSafeMedia(opts.mediaSource)
              ? { ...opts, mediaSource: null }
              : opts;
          try {
            paintDomAccurateSnapshot(snapCanvasRef.current, safeOpts, rect, isDark, null);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, snapCanvasRef.current);
          } catch {
            // Recreate clean untainted canvas and retry without any media texture (never crash React!)
            try {
              snapCanvasRef.current = document.createElement('canvas');
              paintDomAccurateSnapshot(
                snapCanvasRef.current,
                { ...safeOpts, mediaSource: null, coverSrc: '' },
                rect,
                isDark,
                null
              );
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, snapCanvasRef.current);
            } catch {
              clearRevealMask(opts.revealEl);
              return;
            }
          }

          if (!safeOpts.mediaSource && safeOpts.coverSrc && isSameOriginUrl(safeOpts.coverSrc)) {
            const token = ++coverLoadTokenRef.current;
            const img = new Image();
            img.onload = () => {
              if (token !== coverLoadTokenRef.current) return;
              if (opts.domShell && !opts.domShell.isConnected) return;
              const b = bundleRef.current;
              const snap = snapCanvasRef.current;
              const sim = simRef.current;
              if (!b || b.gl.isContextLost() || !snap || !sim) return;
              try {
                paintDomAccurateSnapshot(snap, safeOpts, sim.rect, sim.isDark, img);
                b.gl.bindTexture(b.gl.TEXTURE_2D, b.texture);
                b.gl.texImage2D(b.gl.TEXTURE_2D, 0, b.gl.RGBA, b.gl.RGBA, b.gl.UNSIGNED_BYTE, snap);
              } catch {
                // Keep previous safe frame if upload fails
              }
            };
            img.src = safeOpts.coverSrc;
          }
        }

        const seq = ++spinCounterRef.current;
        const spinDir: 1 | -1 = opts.spinDir ?? (seq % 2 === 0 ? 1 : -1);
        const swirlStyle: 0 | 1 | 2 = opts.swirlStyle ?? (((seq % 3) as 0 | 1 | 2));

        const defaultDuration =
          opts.mode === 'classic-open'
            ? 660
            : opts.mode === 'open'
              ? 620
              : opts.mode === 'return'
                ? 680
                : opts.mode === 'trash'
                  ? 660
                  : opts.mode === 'flow'
                    ? 640
                    : opts.mode === 'delete'
                      ? 720
                      : 700;

        const initialTargetPt = opts.target ?? { x: rect.left + rect.width * 0.06, y: rect.top + rect.height * 0.45 };
        const sim: ActiveSim = {
          mode: opts.mode,
          rect,
          radius: opts.radius ?? 20,
          born: performance.now(),
          duration: opts.durationMs ?? defaultDuration,
          seed: Math.random() * 10 + 1,
          accentRgb: hexToRgbNorm(opts.accentHex),
          isDark,
          swapRB,
          revealEl: isOpenMode(opts.mode) ? opts.revealEl ?? null : null,
          originNorm: toLocalNorm(opts.origin, rect, [0.5, 0.5]),
          targetNorm: toLocalNorm(opts.target, rect, [0.06, 0.45]),
          targetEl: opts.targetEl ?? null,
          targetKey: opts.targetKey,
          lastTargetPt: initialTargetPt,
          targetWasVisible: true,
          spinDir,
          swirlStyle,
          onImpact: opts.onImpact,
          impactFired: false,
        };
        if (isOpenMode(sim.mode) && sim.revealEl) {
          const revealNode = sim.revealEl;
          const onImmediateWheel = () => {
            if (simRef.current === sim && sim.revealEl === revealNode) {
              clearRevealMask(revealNode);
              sim.revealEl = null;
            }
          };
          revealNode.addEventListener('wheel', onImmediateWheel, { passive: true, once: true });
          sim.wheelCleanup = () => revealNode.removeEventListener('wheel', onImmediateWheel);
        }
        simRef.current = sim;

        canvas.style.display = 'block';
        canvas.dataset.cinemaParticles = 'active';
        canvas.dataset.particleMode = opts.mode;

        drawSingleFrame(sim, bundle, canvas, 0);

        if (rafRef.current) cancelAnimationFrame(rafRef.current);

        const frame = (now: number) => {
          const curSim = simRef.current;
          const curB = bundleRef.current;
          const curC = canvasRef.current;
          if (!curSim || !curB || !curC) {
            rafRef.current = 0;
            return;
          }

          if (document.hidden) {
            if (curSim.revealEl) clearRevealMask(curSim.revealEl);
            stopLoop(false);
            return;
          }

          const progress = Math.max(0, (now - curSim.born) / curSim.duration);
          if (progress >= 1) {
            if (curSim.wheelCleanup) {
              curSim.wheelCleanup();
              curSim.wheelCleanup = undefined;
            }
            if (curSim.revealEl) clearRevealMask(curSim.revealEl);
            if (!curSim.impactFired && curSim.onImpact && (curSim.mode === 'return' || curSim.mode === 'trash' || curSim.mode === 'flow')) {
              curSim.impactFired = true;
              if (curSim.targetWasVisible) {
                try {
                  curSim.onImpact();
                } catch {}
              }
            }
            stopLoop(false);
            return;
          }

          drawSingleFrame(curSim, curB, curC, progress);
          rafRef.current = requestAnimationFrame(frame);
        };

        rafRef.current = requestAnimationFrame(frame);
      },
      [drawSingleFrame, stopLoop]
    );

    React.useEffect(() => {
      if (enabled) {
        setMounted(true);
      } else if (!simRef.current && !pendingOptsRef.current) {
        disposeWebGL();
        setMounted(false);
      }
    }, [enabled, disposeWebGL]);

    React.useEffect(() => {
      if (!mounted || !enabled) return;
      const canvas = canvasRef.current;
      if (!canvas || bundleRef.current) return;

      let cancelled = false;
      const warm = () => {
        if (cancelled || bundleRef.current || !canvasRef.current) return;
        const b = initWebGLBundle(canvasRef.current);
        if (b) {
          bundleRef.current = b;
          if (!simRef.current) parkCanvasIdle();
        }
      };

      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
        .requestIdleCallback;
      const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;

      if (typeof ric === 'function') {
        const id = ric(warm, { timeout: 600 });
        return () => {
          cancelled = true;
          cic?.(id);
        };
      }
      const tid = window.setTimeout(warm, 140);
      return () => {
        cancelled = true;
        window.clearTimeout(tid);
      };
    }, [mounted, enabled, parkCanvasIdle]);

    React.useEffect(() => {
      const canvas = canvasRef.current;
      if (!mounted || !canvas) return;
      const onLost = (e: Event) => {
        e.preventDefault();
        if (simRef.current?.revealEl) clearRevealMask(simRef.current.revealEl);
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
        }
        simRef.current = null;
        bundleRef.current = null;
        parkCanvasIdle();
      };
      const onRestored = () => {
        if (enabledRef.current && canvasRef.current && !bundleRef.current) {
          bundleRef.current = initWebGLBundle(canvasRef.current);
          parkCanvasIdle();
        }
      };
      canvas.addEventListener('webglcontextlost', onLost);
      canvas.addEventListener('webglcontextrestored', onRestored);
      return () => {
        canvas.removeEventListener('webglcontextlost', onLost);
        canvas.removeEventListener('webglcontextrestored', onRestored);
      };
    }, [mounted, parkCanvasIdle]);

    React.useLayoutEffect(() => {
      if (!mounted || !pendingOptsRef.current) return;
      const opts = pendingOptsRef.current;
      pendingOptsRef.current = null;
      startRender(opts);
    }, [mounted, startRender]);

    const trigger = React.useCallback(
      (opts: CinemaParticleTrigger) => {
        if (typeof window === 'undefined') return;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          clearRevealMask(opts.revealEl);
          return;
        }

        if (mounted && canvasRef.current) {
          startRender(opts);
          return;
        }

        pendingOptsRef.current = opts;
        setMounted(true);
      },
      [mounted, startRender]
    );

    React.useImperativeHandle(
      ref,
      () => ({
        trigger,
        clear: () => stopLoop(false),
      }),
      [trigger, stopLoop]
    );

    React.useEffect(() => {
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        if (simRef.current?.wheelCleanup) {
          simRef.current.wheelCleanup();
          simRef.current.wheelCleanup = undefined;
        }
        if (simRef.current?.revealEl) clearRevealMask(simRef.current.revealEl);
        disposeWebGL();
      };
    }, [disposeWebGL]);

    if (!mounted) return null;

    return (
      <canvas
        ref={canvasRef}
        data-cinema-particles="idle"
        aria-hidden="true"
        style={{ display: 'none' }}
        className={className ? `pointer-events-none fixed inset-0 z-[70] ${className}` : 'pointer-events-none fixed inset-0 z-[70]'}
      />
    );
  })
);
