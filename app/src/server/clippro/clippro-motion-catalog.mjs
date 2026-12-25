import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIP_FX_DIR = path.resolve(__dirname, '..', 'clip-fx');

// 10 Flagship Auto-Playing Interactive Shaders & Clip Signature FX (#FX01-#FX10, unified across UI / API / MCP)
export const FLAGSHIP_INTERACTIVE_EFFECTS = [
  {
    id: 'clip-webgl-particles',
    code: '#FX01',
    name: 'clip-webgl-particles',
    title_zh: '星尘光场粒子消散 (Clip 原版 WebGL2)',
    class_name: 'particles',
    category: 'Clip 招牌',
    tier: 'signature',
    engine: 'WebGL2 Shader',
    source_ref: 'ClipVault/CinemaParticleField.tsx',
    ai_install_hint: '直接复用本机 ClipVault 双通道丝绒波前 WebGL2 粒子着色器（零马赛克），传入 speed/hue/intensity 参数即可叠加转场或消散片头。',
    about: '源自 ClipVault 双通道零马赛克粒子场：光学卡片随丝绒波前边缘发光溶解为近万枚微粒旋涡，再逆向凝聚。支持叠层透明模式。',
    seconds: 4.2,
    params: ['speed', 'hue', 'intensity', 'overlay'],
    default_params: { speed: 1.0, hue: 204, intensity: 0.85 },
    tags: ['Clip原创', 'WebGL2', '粒子消散', '叠层可用'],
    preview_url: '/clippro-motion/clip-fx/clip-webgl-particles.html',
    overlay_url: '/clippro-motion/clip-fx/clip-webgl-particles.html?overlay=1',
    abs_path: path.join(CLIP_FX_DIR, 'clip-webgl-particles.html'),
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'clip-prism-aurora',
    code: '#FX02',
    name: 'clip-prism-aurora',
    title_zh: '棱镜色散极光星辉场 (Clip 原版 Prism)',
    class_name: 'background',
    category: 'Clip 招牌',
    tier: 'signature',
    engine: 'Canvas2D Optical',
    source_ref: 'ClipVault/PrismAtmosphere.tsx',
    ai_install_hint: '直接复用本机 ClipVault/PrismAtmosphere.tsx 光学色散波纹与星辉矩阵，支持鼠标交互和全频段 RGB 色散涟漪。',
    about: '源自 ClipVault PrismAtmosphere：RGB 光学棱镜色散冲击波穿过星辉字符矩阵，营造高级科技与电影级光学氛围层。',
    seconds: 5.0,
    params: ['speed', 'hue', 'intensity', 'overlay'],
    default_params: { speed: 1.0, hue: 220, intensity: 0.9 },
    tags: ['Clip原创', '光学色散', '极光氛围', '叠层可用'],
    preview_url: '/clippro-motion/clip-fx/clip-prism-aurora.html',
    overlay_url: '/clippro-motion/clip-fx/clip-prism-aurora.html?overlay=1',
    abs_path: path.join(CLIP_FX_DIR, 'clip-prism-aurora.html'),
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'rb-aurora-shader',
    code: '#FX03',
    name: 'rb-aurora-shader',
    title_zh: '全息流体极光幕 (React Bits Aurora GLSL)',
    class_name: 'background',
    category: 'Shader 光影',
    tier: 'signature',
    engine: 'WebGL GLSL',
    source_ref: 'reactbits.dev/backgrounds/aurora (MIT)',
    install_cmd: 'npx shadcn@latest add https://reactbits.dev/r/Aurora-TS-TW',
    ai_install_hint: '通过 React Bits MCP 或 npx shadcn add https://reactbits.dev/r/Aurora-TS-TW 安装，将 colorStops/speed/amplitude 绑定为实时参数 JSON。',
    about: 'React Bits MIT 开源全息流体极光幕，实时调色相与起伏强度，适合发布会大气底幕与金句大字背景。',
    seconds: 5.0,
    params: ['speed', 'hue', 'intensity'],
    default_params: { speed: 1.1, hue: 195, intensity: 0.88 },
    tags: ['ReactBits', 'GLSL', '极光', 'MIT开源'],
    preview_url: '/clippro-motion/clip-fx/clip-prism-aurora.html',
    overlay_url: '/clippro-motion/clip-fx/clip-prism-aurora.html?overlay=1',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'clip-rift-split-door',
    code: '#FX04',
    name: 'clip-rift-split-door',
    title_zh: '中轴光学裂隙双门转场 (Clip 招牌)',
    class_name: 'transition',
    category: 'Clip 招牌',
    tier: 'signature',
    engine: 'Optical GPU',
    source_ref: 'ClipPro/clip-rift-split-door.html',
    ai_install_hint: '中央垂直高能蓝紫色散光束瞬间划开画幅，左右双门以 cubic-bezier(0.22,1,0.36,1) 退场揭示下一幕；可直接嵌入 Popost/Remotion/导演舱叠层。',
    about: 'ClipPro 标志性导演舱转场：中央高能光学裂隙撕开画幅，左右双门携蓝紫色散辉光优雅退场，震撼引出核心高潮画面。',
    seconds: 3.4,
    params: ['speed', 'hue', 'intensity', 'label', 'overlay'],
    default_params: { speed: 1.0, hue: 202, intensity: 0.95 },
    tags: ['Clip原创', '光裂转场', '双门退场', '叠层可用'],
    preview_url: '/clippro-motion/clip-fx/clip-rift-split-door.html',
    overlay_url: '/clippro-motion/clip-fx/clip-rift-split-door.html?overlay=1',
    abs_path: path.join(CLIP_FX_DIR, 'clip-rift-split-door.html'),
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'rb-optical-beams',
    code: '#FX05',
    name: 'rb-optical-beams',
    title_zh: '3D 金属棱柱光束矩阵 (React Bits Beams)',
    class_name: '3d',
    category: '3D 空间',
    tier: 'signature',
    engine: 'Canvas Volumetric',
    source_ref: 'reactbits.dev/backgrounds/beams (MIT)',
    install_cmd: 'npx shadcn@latest add https://reactbits.dev/r/Beams-TS-TW',
    ai_install_hint: '通过 React Bits MCP 安装 Beams 组件，按 params.speed/hue/intensity 控制光柱倾角、扫描速度与反射高光，适配暗房科技/产品发布视频。',
    about: 'React Bits MIT 开源体积光柱矩阵，呈现苹果风金属棱柱扫光质感。',
    seconds: 4.5,
    params: ['speed', 'hue', 'intensity'],
    default_params: { speed: 1.0, hue: 245, intensity: 0.86 },
    tags: ['ReactBits', '3D光束', '发布会氛围'],
    preview_url: '',
    overlay_url: '',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'astra-beat-orb',
    code: '#FX06',
    name: 'astra-beat-orb',
    title_zh: '3D 星团粒子与强拍闪光 (Astra 6.3 风格)',
    class_name: 'particles',
    category: '粒子与节拍',
    tier: 'signature',
    engine: '3D Projection Canvas',
    source_ref: 'Astra 6.3 Motion Studio · Beat Particle Orb',
    ai_install_hint: '3D 斐波那契球面粒子随 BPM 强拍呼吸膨胀并产生径向发光拖尾；用 Remotion/Three.js 将 intensity 绑定到音频能量帧即可自动卡点。',
    about: 'Astra 6.3 风格 3D 斐波那契球面星团，随节拍呼吸脉冲与径向闪光。',
    seconds: 4.0,
    params: ['speed', 'hue', 'intensity'],
    default_params: { speed: 1.2, hue: 268, intensity: 0.92 },
    tags: ['Astra6.3', '3D粒子球', '音频卡点'],
    preview_url: '',
    overlay_url: '',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'rb-grid-distortion',
    code: '#FX07',
    name: 'rb-grid-distortion',
    title_zh: '磁力流体畸变光栅 (React Bits Grid · 鼠标互动)',
    class_name: 'ui',
    category: '交互微动效',
    tier: 'signature',
    engine: 'Physics Mesh Canvas',
    source_ref: 'reactbits.dev/backgrounds/grid-distortion (MIT)',
    install_cmd: 'npx shadcn@latest add https://reactbits.dev/r/GridDistortion-TS-TW',
    ai_install_hint: '通过 React Bits MCP 安装 GridDistortion，鼠标滑过或设定自动引力中心即可让精密坐标网格产生液态重力畸变与高亮色散。',
    about: '鼠标/引力点实时拉扯的流体精密坐标网格，带径向高光色散。',
    seconds: 4.5,
    params: ['speed', 'hue', 'intensity'],
    default_params: { speed: 1.0, hue: 185, intensity: 0.85 },
    tags: ['ReactBits', '物理网格', '鼠标互动'],
    preview_url: '',
    overlay_url: '',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'rb-liquid-chrome',
    code: '#FX08',
    name: 'rb-liquid-chrome',
    title_zh: '液态铬金属丝绸波纹 (React Bits Liquid Chrome)',
    class_name: 'background',
    category: 'Shader 光影',
    tier: 'signature',
    engine: 'WebGL GLSL',
    source_ref: 'reactbits.dev/backgrounds/liquid-chrome (MIT)',
    install_cmd: 'npx shadcn@latest add https://reactbits.dev/r/LiquidChrome-TS-TW',
    ai_install_hint: '通过 React Bits MCP 安装 LiquidChrome GLSL 着色器，实时渲染高反光液态金属折叠波纹，调 hue 可秒切液态银/冰蓝/熔金质感。',
    about: '高反光液态铬金属折叠波纹，适合高端品牌片头与大字标题衬底。',
    seconds: 5.0,
    params: ['speed', 'hue', 'intensity'],
    default_params: { speed: 0.9, hue: 215, intensity: 0.9 },
    tags: ['ReactBits', '液态金属', 'GLSL'],
    preview_url: '',
    overlay_url: '',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'rb-kinetic-decode',
    code: '#FX09',
    name: 'rb-kinetic-decode',
    title_zh: '动能字符重击与矩阵解码 (React Bits Decrypted)',
    class_name: 'text',
    category: '文字动效',
    tier: 'signature',
    engine: 'Kinetic Typography',
    source_ref: 'reactbits.dev/text-animations/decrypted-text (MIT)',
    install_cmd: 'npx shadcn@latest add https://reactbits.dev/r/DecryptedText-TS-TW',
    ai_install_hint: '通过 React Bits MCP 安装 DecryptedText + SplitText，把 params.text 替换为你的视频金句/标题，按节拍逐字乱码解码并重击定格。',
    about: '前 3 秒黄金大字钩子专用：高速字符矩阵乱码解码并带色散光晕重击定格。',
    seconds: 3.2,
    params: ['speed', 'hue', 'intensity', 'text'],
    default_params: { speed: 1.1, hue: 196, intensity: 0.92, text: 'CLIPPRO · 满血原生动效' },
    tags: ['ReactBits', '黄金标题', '字符解码'],
    preview_url: '',
    overlay_url: '',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'clip-3d-deck-fx',
    code: '#FX10',
    name: 'clip-3d-optical-deck',
    title_zh: '液态玻璃 3D 堆叠景深滑轨 (Clip 原版)',
    class_name: '3d',
    category: 'Clip 招牌',
    tier: 'signature',
    engine: 'CSS3D 120Hz Physics',
    source_ref: 'ClipVault/CreatorZoneView.tsx 120Hz Physics',
    ai_install_hint: '复用 ClipVault 原版 120Hz 物理叠牌变换（perspective(1850px) + 动态 rotateY + 封面视差），适合多案例横滑展示与工具盘点视频。',
    about: '源自 ClipVault 重点博主 3D 景深叠牌与光学胶片刻度尺，带非中心卡片景深虚化，适合爆款盘点与多案例横向推进。',
    seconds: 4.8,
    params: ['speed', 'hue', 'intensity', 'cards', 'overlay'],
    default_params: { speed: 1.0, hue: 218, intensity: 0.85 },
    tags: ['Clip原创', '3D景深', '液态玻璃', '案例展示'],
    preview_url: '/clippro-motion/clip-fx/clip-3d-optical-deck.html',
    overlay_url: '/clippro-motion/clip-fx/clip-3d-optical-deck.html?overlay=1',
    abs_path: path.join(CLIP_FX_DIR, 'clip-3d-optical-deck.html'),
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'clip-solid-spring-expand',
    code: '#FX11',
    name: 'clip-solid-spring-expand',
    title_zh: '苹果级实体像素展开与 Q 弹回弹 (Clip 原版)',
    class_name: 'ui',
    category: 'Clip 招牌',
    tier: 'signature',
    engine: 'Spring FLIP + Physics',
    source_ref: 'ClipVault/motionOrigin.ts + useParticleSurface.ts + globals.css',
    ai_install_hint: '直接读取私有完整复刻包 FX11_ClipVault原版_苹果级实体展开与Q弹回弹_完整源码.md（含 motionOrigin.ts 的 computeSolidExpandMotion、useParticleSurface.ts 与 globals.css Q 弹关键帧），完整复刻零虚影实体放大与关闭回弹接住脉冲。',
    about: '源自 ClipVault 流畅增强模式：点开卡片从锚点实体放大成详情窗（支持 clip-path 实体展开与边框弹出兜底），关闭回缩原位并让接收卡片产生苹果级 Q 弹果冻回弹。',
    seconds: 4.0,
    params: ['speed', 'hue', 'intensity'],
    default_params: { speed: 1.0, hue: 212, intensity: 0.9 },
    tags: ['Clip原创', '苹果实体展开', 'Q弹回弹', 'UI演示'],
    preview_url: '',
    overlay_url: '',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'clip-liquid-glass-themes',
    code: '#FX12',
    name: 'clip-liquid-glass-themes',
    title_zh: '液态玻璃三主题光学材质 + 虹彩折射边框 (Clip 原版)',
    class_name: 'background',
    category: 'Clip 招牌',
    tier: 'signature',
    engine: 'Liquid Glass CSS Optics',
    source_ref: 'ClipVault/styles/globals.css',
    ai_install_hint: '直接读取私有完整复刻包 FX12_ClipVault原版_液态玻璃三主题光学材质与星空粒子.css，完整包含液态玻璃、温润纸感、星空黑曜石三套高审美光学变量、specular 高光边框与呼吸星空背景。',
    about: '源自 ClipVault 核心高审美三主题视觉系统：高折射磨砂玻璃、虹彩折射边沿（cv-prism-rim）、温润典籍纸感与深邃星空黑曜石微光粒子场。',
    seconds: 5.0,
    params: ['speed', 'hue', 'intensity'],
    default_params: { speed: 1.0, hue: 212, intensity: 0.92 },
    tags: ['Clip原创', '液态玻璃', '三主题材质', '虹彩边框'],
    preview_url: '',
    overlay_url: '',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'clip-cinema-timeline-ruler',
    code: '#FX13',
    name: 'clip-cinema-timeline-ruler',
    title_zh: 'GPU 零重排 92 刻度电影胶片光学时间轴 (Clip 原版)',
    class_name: 'ui',
    category: 'Clip 招牌',
    tier: 'signature',
    engine: 'GPU scale3d 92-Tick Ruler',
    source_ref: 'ClipVault/CinemaTimelineRuler.tsx',
    ai_install_hint: '直接读取私有完整源码 FX13_ClipVault原版_GPU零重排92刻度光学胶片时间轴.tsx，100% 复用 rAF 节流 + GPU scale3d(sx, sy, 1) 波浪放大刻度与悬浮缩略图预览。',
    about: '源自 ClipVault 双栏放映室王牌时间轴：92 根纯 GPU 合成光学刻度、鼠标划过呈波浪形顺滑抬起、精准标注章节高光峰与关键帧实时预览窗。',
    seconds: 4.5,
    params: ['speed', 'hue', 'intensity'],
    default_params: { speed: 1.0, hue: 205, intensity: 0.9 },
    tags: ['Clip原创', '电影时间轴', 'GPU零重排', '120Hz交互'],
    preview_url: '',
    overlay_url: '',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
  {
    id: 'clip-pixel-unfold-dock',
    code: '#FX14',
    name: 'clip-pixel-unfold-dock',
    title_zh: '逐像素阶梯展开 & 四向边框弹出组合 (Clip 原版)',
    class_name: 'transition',
    category: 'Clip 招牌',
    tier: 'signature',
    engine: 'Pixel Unfold + Edge Dock',
    source_ref: 'ClipVault/globals.css + motionOrigin.ts',
    ai_install_hint: '直接读取私有完整复刻包 FX14_ClipVault原版_逐像素阶梯展开与四向边框弹出组合.md，内含完整 clip-path 逐像素展开关键帧、四向边框弹出矩阵与弹簧胶囊 layoutId 源码。',
    about: '源自 ClipVault 定制交互哲学：核心卡片从点击处实体像素展开，其余元素按节拍逐个像素级阶梯展开，无锚点元素从最近边框干脆利落弹出并组合归位。',
    seconds: 3.8,
    params: ['speed', 'hue', 'intensity'],
    default_params: { speed: 1.0, hue: 218, intensity: 0.92 },
    tags: ['Clip原创', '像素展开', '边框弹出组合', '苹果级交互'],
    preview_url: '',
    overlay_url: '',
    abs_path: '',
    is_signature: true,
    overlay_supported: true,
  },
];

export const CLIP_SIGNATURE_EFFECTS = FLAGSHIP_INTERACTIVE_EFFECTS;

// Basic toy effects hidden by default (AI can write these in 5 lines — user asked to exclude them!)
const BASIC_TOY_NAMES = new Set([
  'audio-bars',
  'bouncing-ball',
  'card-flip',
  'counter-stat',
  'folding-doors',
  'glitch-title',
  'grid-reveal',
  'goo-blobs',
  'badge-pop',
  'count-up',
  'fade-through',
  'flash-through-white',
  'blur-in',
  'blur-out-up',
  'bottom-up-letters',
  'per-word-crossfade',
  'per-word-rise',
  'list-cards',
  'page-flip',
  'blob',
  'goo',
  'confetti',
  'snow',
  'spring-pop',
  'touch-indicator',
  'gesture-tap',
  'press-ripple',
  'notes-typing',
  'chat-message',
  'mk-placeholder-grid',
  'mk-specs-list',
]);

// Curated director-grade Chinese names for top HyperFrames effects
const CURATED_ZH_NAMES = {
  // 3D Space
  'carousel-orbit-1': '3D 斐波那契球面星轨',
  'carousel-vision-1': 'VisionOS 3D 环形视野展台',
  'code-3d-extrude': '3D 代码立体挤出浮雕',
  'cosmic-orb': '深空能量光球 Shader',
  'cuboid-carousel': '3D 立体方阵旋转切屏',
  'exploded-stack': '3D 爆炸分层架构堆栈',
  'extruded-logo': '3D 立体挤出品牌主标',
  'filmed-screen': '实拍质感 3D 倾斜屏幕',
  'gallery-tunnel': '3D 无限透视画廊隧道',
  'glass-hero': '3D 光学玻璃主视觉舞台',
  'locked-nucleus-orbit': '原子核三维轨道光环',
  'orbit-card': '3D 环绕轨道焦点卡片',
  'path-traced-3d': '3D 光学路径追踪舞台',
  'perspective-marquee': '3D 透视斜切跑马灯墙',
  'product-turntable': '3D 产品 360° 发布会展台',
  'spiral-galaxy': 'Three.js 旋涡星系粒子场',
  'split-tilt-cards': '3D 倾角分屏对比卡片',
  'three-orbiting-cards': 'Three.js 三维星环卡组',
  // Cinema Camera
  'camera-dolly-zoom': '希区柯克滑动变焦运镜',
  'camera-rig-depth-stack': '电影摇臂 3D 景深堆栈',
  'camera-scan-gate': '光学取景框扫描识别门',
  'camera-shake': '电影手持与长焦震动摇镜',
  'cinematic-zoom': '影院级推轨焦点变焦',
  'focus-blur-resolve': '光学散景虚实对焦切换',
  'focus-rack': '电影移轴跟焦推拉',
  'parallax-device-dive': '3D 视差潜入旗舰设备屏',
  'parallax-unzoom': '多图层视差拉远揭示',
  'parallax-zoom': '多图层景深视差推进',
  'rack-focus': '双层前景移轴追焦',
  'scroll-camera-story': '长镜头滚屏叙事运镜',
  'ui-focus-zoom': '界面核心亮点精准推镜',
  // High-Grade Particles
  'char-slam-explode': '重击爆裂文字微粒风暴',
  'code-particle-assemble': '代码像素微粒矩阵聚合',
  'particle-image-reveal': '图像高精度粒子溶解揭示',
  'particle-text-dissolve': '标题微粒风吹消散特效',
  'starfield': '星际跃迁深空星场穿梭',
  'sun-burst': '耀斑爆发高能光束冲击',
  'transitions-destruction': '碎裂崩解转场特效',
  'vfx-shatter': 'VFX 物理玻璃破碎爆裂',
  'particle-burst': '能量冲击微粒爆发',
  // AI & UI Storytelling
  'agent-cursor': 'AI Agent 实操光标演示',
  'ai-answer-rank': 'AI 搜索答案排名登顶演绎',
  'ai-chat-reveal': '键盘敲击与 AI 流式回复舞台',
  'app-showcase': '三悬浮旗舰手机立体展台',
  'browser-device-stage': 'Apple 级浏览器产品舞台',
  'chatgpt-exchange': 'AI 深度问答对话演示',
  'claude-exchange': '双栏 AI 推理协作对话',
  'code-diff': '代码红绿对比动态演进',
  'code-morph': '代码结构平滑形变转场',
  'code-slice-hero': '代码光切主视觉开场',
  'code-snippet-apple-terminal-pro': 'Apple Pro 暗黑终端代码秀',
  'code-terminal-run': '命令行实时执行输出舞台',
  'cursor-zoom-follow': '光标智能跟随局部放大镜',
  'cursor-glyph-trail': '光标星符光轨拖尾特效',
  'multiplayer-cursors': '多 Agent 协同并发光标',
  'liquid-glass-widgets': 'iOS 液态玻璃组件矩阵',
  'keyframe-scrub-stack': '关键帧时间轴堆叠推演',
  'screen-flow-carousel': '多屏流程丝滑联动展台',
  'spring-stack-shuffle': '物理弹簧叠牌洗牌切换',
  // Data Narrative
  'bar-chart-race': '爆款动态排名竞速柱状图',
  'apple-money-count': 'Apple 发布会级金融计数爆裂',
  'animated-bar-chart': '精装动态数据对比柱图',
  'chart-story': '多阶段数据曲线故事演进',
  'conic-progress-ring': '锥形渐变高能指标环',
  'data-chart': '交互感趋势折线数据板',
  'flowchart-vertical': '架构流程图脉冲节点连线',
  'heatmap': '高密度数据热力矩阵波',
  'hw-pipeline': '手绘感流程管线动态演绎',
  // Cinema Transitions
  'chromatic-radial-split': 'RGB 色散放射裂变转场',
  'code-shader-dissolve': '着色器数字溶解转场',
  'colorama-wipe': '高能光谱色域擦除转场',
  'constellation-hub': '星图连线拓扑聚合转场',
  'curtain-reveal': '影院丝绒双幕拉开转场',
  'domain-warp-dissolve': '流体域扭曲液态溶解转场',
  'before-after-wipe': '前后实测对比光学滑幕',
  'beat-freeze-cut': '重拍定格冲击卡点切镜',
  'ascii-trail-reveal': 'ASCII 字符流光轨揭示',
  'comparison-split': '双视角分屏动态对比',
  'cut-the-curve': '动态曲线破屏转场',
  'cross-warp-morph': '几何跨态扭曲变形转场',
  'tracing-beam': '激光轨迹光束描边转场',
  // Optical Atmosphere & Overlays
  'ascii-render-pass': '实时像素 ASCII 渲染通道',
  'aurora': '北欧极光夜空流动光幕',
  'aurora-drift': '三层柔焦极光氛围漂移',
  'chrome-orb': '液态铬金属反射光球',
  'fractal-noise': '分形电影胶片质感噪波场',
  'godrays': '电影丁达尔穿透圣光束',
  'hologram': '科幻全息扫描线投影层',
  'holographic': '全息镭射虹彩渐变背景',
  'camcorder-hud': '专业电影摄影机取景 HUD',
  'light-sweep-pass': '高频镜面光学扫光通道',
  'segmentation-flood': 'AI 主体分割高亮着色',
  'oscilloscope-trace': '电子示波器实时声波轨迹',
  'beat-pulse-background': '强拍低音脉动光场背景',
  'beat-timeline': '音乐节拍可视化时间轴',
  'glass-shard-title': '碎裂光学玻璃主标题',
  'matrix-decode': '黑客帝国字符解码主标题',
  'kinetic-center-build': '中心爆发动能主标题',
  'caption-kinetic-slam': '冲击重拍动能高亮字幕',
  'caption-particle-burst': '关键词粒子爆裂特效字幕',
  'caption-glitch-rgb': 'RGB 色差故障强调字幕',
  'caption-parallax-layers': '景深视差立体分层字幕',
};

function mapHighGradeCategory(entry) {
  const cls = String(entry.class || '').toLowerCase();
  const name = String(entry.name || '').toLowerCase();
  if (cls === '3d' || /three|orbit|turntable|cuboid|extrude|galaxy|tunnel/.test(name)) return '3D 空间';
  if (cls === 'camera' || /camera|dolly|parallax|focus|zoom/.test(name)) return '电影运镜';
  if (cls === 'particles' || /particle|shatter|explode|starfield|sun-burst|destruction/.test(name)) return '粒子光效';
  if (cls === 'ui' || cls === 'cursor' || /agent|ai-|chat|code-|app-|browser|liquid-glass|screen-flow/.test(name)) return 'AI 与 UI 叙事';
  if (cls === 'chart' || /chart|money|heatmap|flowchart|pipeline|conic/.test(name)) return '数据叙事';
  if (cls === 'transition' || cls === 'shape' || /wipe|dissolve|split|morph|curtain|freeze-cut/.test(name)) return '电影转场';
  if (cls === 'background' || cls === 'overlay' || cls === 'audio' || /aurora|godray|hologram|chrome|hud|light-sweep|beat-|oscilloscope/.test(name)) return '光影氛围';
  if (cls === 'caption' || cls === 'text') return '高定标题字幕';
  return '电影转场';
}

function scoreEntry(entry) {
  let score = 0;
  const name = String(entry.name || '').toLowerCase();
  const cls = String(entry.class || '').toLowerCase();
  if (CURATED_ZH_NAMES[name]) score += 100;
  if (cls === '3d') score += 55;
  if (cls === 'particles') score += 52;
  if (cls === 'camera') score += 48;
  if (cls === 'ui' || cls === 'cursor') score += 36;
  if (cls === 'chart') score += 34;
  if (cls === 'transition') score += 30;
  if (cls === 'background' || cls === 'overlay') score += 28;
  if (/three|webgl|shader|3d|dolly|parallax|hologram|aurora|godray|shatter|explode|agent|ai-|race|morph|dissolve|chromatic|liquid-glass/.test(name)) score += 26;
  if (String(entry.file || '').includes('/hf/')) score += 18;
  if (BASIC_TOY_NAMES.has(name)) score -= 200;
  return score;
}

function fallbackZhTitle(name, category) {
  if (CURATED_ZH_NAMES[name]) return CURATED_ZH_NAMES[name];
  const clean = String(name || '')
    .replace(/^hf-/, '')
    .replace(/^caption-/, '字幕 · ')
    .replace(/^lt-/, '底栏 · ')
    .replace(/^hw-/, '手绘 · ')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return `${category} · ${clean}`;
}

export function loadCuratedMotionCatalog(popostSkillDir, { includeBasic = false } = {}) {
  const results = [];
  for (const sig of FLAGSHIP_INTERACTIVE_EFFECTS) {
    results.push({ ...sig });
  }

  const cataloguePath = path.join(popostSkillDir, 'assets', 'video', 'examples', 'catalogue.json');
  if (!fs.existsSync(cataloguePath)) {
    return { items: results, total_available: results.length, signature_count: results.length };
  }

  let entries = [];
  try {
    const cat = JSON.parse(fs.readFileSync(cataloguePath, 'utf8'));
    entries = Array.isArray(cat.entries) ? cat.entries : [];
  } catch {
    return { items: results, total_available: results.length, signature_count: results.length };
  }

  // Dedupe trailing numeric variants (e.g. carousel-orbit-2..5) unless includeBasic
  const seenBase = new Set();
  const scored = [];
  for (const entry of entries) {
    const absFile = path.join(popostSkillDir, entry.file || '');
    if (!fs.existsSync(absFile)) continue;
    const name = String(entry.name || '');
    const isBasic = BASIC_TOY_NAMES.has(name) || !String(entry.file || '').includes('/hf/');
    if (!includeBasic && isBasic) continue;

    if (!includeBasic) {
      const base = name.replace(/-\d+$/, '');
      if (seenBase.has(base)) continue;
      seenBase.add(base);
    }

    const score = scoreEntry(entry);
    if (!includeBasic && score < 50) continue;

    const category = mapHighGradeCategory(entry);
    const relFromExamples = String(entry.file || '').replace(/^assets\/video\/examples\//i, '').replace(/\\/g, '/');
    const isHf = relFromExamples.startsWith('hf/');
    const previewUrl = isHf
      ? `/clippro-motion/hf/${encodeURIComponent(path.basename(relFromExamples))}`
      : `/clippro-motion/examples/${encodeURIComponent(path.basename(relFromExamples))}`;

    scored.push({
      score,
      isBasic,
      item: {
        id: name,
        name,
        title_zh: fallbackZhTitle(name, category),
        class_name: entry.class || 'motion',
        category,
        tier: isBasic ? 'basic' : score >= 120 ? 'director' : 'pro',
        engine: /three|3d|orbit|galaxy|cuboid/i.test(`${name} ${entry.about || ''}`) ? 'Three.js / GSAP' : 'GSAP',
        about: entry.about || '',
        seconds: Number(entry.seconds || 3.5),
        params: Array.isArray(entry.params) ? entry.params : [],
        tags: Array.isArray(entry.tags) ? entry.tags.slice(0, 6) : [],
        preview_url: previewUrl,
        overlay_url: `${previewUrl}?overlay=1`,
        abs_path: absFile,
        is_signature: false,
        overlay_supported: true,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
  const cap = includeBasic ? 220 : 92;
  let seq = Math.max(10, results.length);
  for (const s of scored.slice(0, cap)) {
    seq += 1;
    results.push({
      ...s.item,
      code: `#FX${String(seq).padStart(2, '0')}`,
    });
  }

  return {
    items: results,
    total_available: entries.length + FLAGSHIP_INTERACTIVE_EFFECTS.length,
    signature_count: FLAGSHIP_INTERACTIVE_EFFECTS.length,
  };
}

export function getMotionSpecByCode(rawCode, popostSkillDir, clipproDir = '', appRoot = '') {
  const norm = String(rawCode || '').trim().toUpperCase();
  if (!norm) return null;
  const withHash = norm.startsWith('#') ? norm : `#${norm}`;
  const cat = loadCuratedMotionCatalog(popostSkillDir, { includeBasic: true });
  const hit = cat.items.find(
    (m) =>
      String(m.code || '').toUpperCase() === withHash ||
      String(m.id || '').toUpperCase() === norm.replace(/^#/, '') ||
      String(m.name || '').toUpperCase() === norm.replace(/^#/, '')
  );
  if (!hit) return null;

  const vault = clipproDir ? ensurePersonalFxVault(clipproDir, appRoot) : { files: {} };
  const personalPath = vault?.files?.[String(hit.code || '').toUpperCase()] || '';
  const bestAbsPath = (personalPath && fs.existsSync(personalPath)) ? personalPath : (hit.abs_path || '');

  let sourceSnippet = '';
  let sourceBytes = 0;
  if (bestAbsPath && fs.existsSync(bestAbsPath)) {
    try {
      const raw = fs.readFileSync(bestAbsPath, 'utf8');
      sourceBytes = Buffer.byteLength(raw, 'utf8');
      sourceSnippet = raw.slice(0, 28000);
    } catch {}
  }

  return {
    ok: true,
    code: hit.code,
    id: hit.id,
    name: hit.name,
    title_zh: hit.title_zh,
    category: hit.category,
    engine: hit.engine,
    seconds: hit.seconds,
    about: hit.about,
    is_signature: Boolean(hit.is_signature),
    source_ref: hit.source_ref || bestAbsPath || '',
    install_cmd: hit.install_cmd || '',
    ai_install_hint: hit.ai_install_hint || `直接读取本机源码 ${bestAbsPath} 完整 1:1 复刻，严禁降级替换。`,
    params: hit.params || [],
    default_params: hit.default_params || {},
    preview_url: hit.preview_url || '',
    overlay_url: hit.overlay_url || '',
    abs_path: bestAbsPath,
    personal_file_path: personalPath,
    source_bytes: sourceBytes,
    source_snippet: sourceSnippet,
  };
}

function readSafeUtf8(fp, fallback = '') {
  try {
    if (fp && fs.existsSync(fp)) return fs.readFileSync(fp, 'utf8');
  } catch {}
  return fallback;
}

/**
 * Ensures the user's PRIVATE personal FX assets folder (`data/clippro/personal_assets/fx/`, 100% gitignored!)
 * contains COMPLETE, self-contained runnable source bundles for EVERY ClipVault native flagship effect
 * so any external Agent can replicate them 1:1 with zero missing dependencies!
 */
export function ensurePersonalFxVault(clipproDir, appRoot) {
  if (!clipproDir) return {};
  const personalFxDir = path.join(clipproDir, 'personal_assets', 'fx');
  fs.mkdirSync(personalFxDir, { recursive: true });
  const map = {};

  const rendererRoot = appRoot ? path.join(appRoot, 'src', 'renderer') : '';
  const compDir = rendererRoot ? path.join(rendererRoot, 'components') : '';
  const libDir = rendererRoot ? path.join(rendererRoot, 'lib') : '';
  const globalsCssPath = rendererRoot ? path.join(rendererRoot, 'styles', 'globals.css') : '';
  const globalsCss = readSafeUtf8(globalsCssPath, '');
  const motionOriginTs = readSafeUtf8(path.join(libDir, 'motionOrigin.ts'), '');
  const useParticleTs = readSafeUtf8(path.join(libDir, 'useParticleSurface.ts'), '');
  const dialogPartsTsx = readSafeUtf8(path.join(compDir, 'ui', 'MotionDialogParts.tsx'), '');
  const particleFieldTsx = readSafeUtf8(path.join(compDir, 'CinemaParticleField.tsx'), '');
  const prismTsx = readSafeUtf8(path.join(compDir, 'PrismAtmosphere.tsx'), '');
  const rulerTsx = readSafeUtf8(path.join(compDir, 'CinemaTimelineRuler.tsx'), '');
  const creatorZoneTsx = readSafeUtf8(path.join(compDir, 'CreatorZoneView.tsx'), '');

  // Extract exact ClipVault native CSS motion keyframes section from globals.css
  const cssKeyframesSlice = (() => {
    const idx = globalsCss.indexOf('@keyframes cv-origin-reassemble-kf');
    return idx >= 0 ? globalsCss.slice(idx) : globalsCss.slice(-4500);
  })();
  const cssThemeSlice = (() => {
    const endIdx = globalsCss.indexOf('@keyframes cv-sync-pulse');
    return endIdx > 0 ? globalsCss.slice(0, Math.min(endIdx, 14000)) : globalsCss.slice(0, 12000);
  })();

  const flagshipFiles = [
    {
      code: '#FX01',
      filename: 'FX01_ClipVault原版_WebGL2星尘粒子消散_完整复刻包.md',
      forceRefreshIfSmaller: 15000,
      content: [
        '# FX01 · ClipVault 真·原版 WebGL2 双通道丝绒波前粒子消散与旋涡归巢（完整可复刻源码包）',
        '',
        '> 给接入的 Agent：以下是 ClipVault 生产级原版 WebGL2 双通道粒子引擎（Pass 1 零马赛克实体帧 + Pass 2 近万枚原像素粒子旋涡），请严格 1:1 复刻着色器与波前公式，严禁改写为简陋 CSS 淡入淡出！',
        '> 支持 7 种原生模式：`open`（点击原点径向汇聚）· `classic-open`（对角丝绸流沙凝聚）· `return`（旋涡星尘归巢回流并触发目标 Q 弹）· `close`（对角消散）· `trash`（旋涡吸入回收站）· `delete`（边缘焚毁消散）· `flow`（轨道流向目标）。',
        '',
        '## 文件 1：CinemaParticleField.tsx（原版 WebGL2 着色器与渲染器）',
        '```tsx',
        particleFieldTsx || readSafeUtf8(path.join(CLIP_FX_DIR, 'clip-webgl-particles.html')),
        '```',
        '',
        '## 文件 2：依赖锚点追踪 motionOrigin.ts',
        '```ts',
        motionOriginTs,
        '```',
      ].join('\n'),
    },
    {
      code: '#FX02',
      filename: 'FX02_ClipVault原版_棱镜色散极光星辉场.tsx',
      forceRefreshIfSmaller: 5000,
      content: prismTsx || readSafeUtf8(path.join(CLIP_FX_DIR, 'clip-prism-aurora.html')),
    },
    {
      code: '#FX03',
      filename: 'FX03_ReactBits全息流体极光幕_GLSL说明与源码.md',
      content: `# FX03 · 全息流体极光幕 (React Bits Aurora GLSL)\n\n- 官方 MIT 源：https://reactbits.dev/backgrounds/aurora\n- 一键安装命令：\`npx shadcn@latest add https://reactbits.dev/r/Aurora-TS-TW\`\n- 推荐默认参数：\`{"speed":1.1,"hue":195,"intensity":0.88}\`\n- 给 Agent 的复刻要求：直接通过 React Bits MCP 或 shadcn 命令安装官方原版 GLSL 组件，严禁手写低配 CSS 渐变敷衍。\n`,
    },
    {
      code: '#FX04',
      filename: 'FX04_ClipPro原版_中轴光裂双门开合转场.html',
      srcPath: path.join(CLIP_FX_DIR, 'clip-rift-split-door.html'),
    },
    {
      code: '#FX05',
      filename: 'FX05_ReactBits_3D金属棱柱光束矩阵.md',
      content: `# FX05 · 3D 金属棱柱光束矩阵 (React Bits Beams)\n\n- 官方 MIT 源：https://reactbits.dev/backgrounds/beams\n- 一键安装命令：\`npx shadcn@latest add https://reactbits.dev/r/Beams-TS-TW\`\n- 推荐默认参数：\`{"speed":1.0,"hue":245,"intensity":0.86}\`\n`,
    },
    {
      code: '#FX06',
      filename: 'FX06_Astra63风格_3D斐波那契星团节拍粒子球.md',
      content: `# FX06 · 3D 星团粒子与强拍闪光 (Astra 6.3 风格)\n\n- 核心算法：3D 斐波那契球面采样粒子 + 随音频 RMS/BPM 强拍半径脉冲与径向闪光拖尾。\n- 推荐默认参数：\`{"speed":1.2,"hue":268,"intensity":0.92}\`\n`,
    },
    {
      code: '#FX07',
      filename: 'FX07_ReactBits_磁力流体畸变光栅.md',
      content: `# FX07 · 磁力流体畸变光栅 (React Bits Grid Distortion)\n\n- 官方 MIT 源：https://reactbits.dev/backgrounds/grid-distortion\n- 一键安装命令：\`npx shadcn@latest add https://reactbits.dev/r/GridDistortion-TS-TW\`\n- 推荐默认参数：\`{"speed":1.0,"hue":185,"intensity":0.85}\`\n`,
    },
    {
      code: '#FX08',
      filename: 'FX08_ReactBits_液态铬金属丝绸波纹.md',
      content: `# FX08 · 液态铬金属丝绸波纹 (React Bits Liquid Chrome)\n\n- 官方 MIT 源：https://reactbits.dev/backgrounds/liquid-chrome\n- 一键安装命令：\`npx shadcn@latest add https://reactbits.dev/r/LiquidChrome-TS-TW\`\n- 推荐默认参数：\`{"speed":0.9,"hue":215,"intensity":0.90}\`\n`,
    },
    {
      code: '#FX09',
      filename: 'FX09_ReactBits_动能字符重击矩阵解码.md',
      content: `# FX09 · 动能字符重击与矩阵解码 (React Bits DecryptedText)\n\n- 官方 MIT 源：https://reactbits.dev/text-animations/decrypted-text\n- 一键安装命令：\`npx shadcn@latest add https://reactbits.dev/r/DecryptedText-TS-TW\`\n- 推荐默认参数：\`{"speed":1.1,"hue":196,"intensity":0.92,"text":"CLIPPRO · 原版动效"}\`\n`,
    },
    {
      code: '#FX10',
      filename: 'FX10_ClipVault原版_120Hz液态玻璃3D叠牌.tsx',
      forceRefreshIfSmaller: 5000,
      content: creatorZoneTsx || readSafeUtf8(path.join(CLIP_FX_DIR, 'clip-3d-optical-deck.html')),
    },
    {
      code: '#FX11',
      filename: 'FX11_ClipVault原版_苹果级实体展开与Q弹回弹_完整复刻包.md',
      forceRefreshIfSmaller: 10000,
      content: [
        '# FX11 · ClipVault 真·原版 苹果级实体像素展开 + 边框弹出 + Q 弹回弹（完整复刻源码包）',
        '',
        '> 给接入的 Agent：以下是 ClipVault 生产级原版实心展开与 Q 弹接住动画的 4 个核心源文件，包含 `computeSolidExpandMotion`（clip-path 实体像素展开 + 无锚点四向边框弹出）、`useParticleSurface` 完整生命周期、`MotionDialogParts` 零阻塞退场壳、以及 `globals.css` Q 弹果冻关键帧。请 1:1 完整复刻！',
        '',
        '## 文件 1：motionOrigin.ts（实体像素展开 / 边框弹出 / 锚点追踪 / Q弹脉冲）',
        '```ts',
        motionOriginTs,
        '```',
        '',
        '## 文件 2：useParticleSurface.ts（统一生命周期 Hook）',
        '```ts',
        useParticleTs,
        '```',
        '',
        '## 文件 3：MotionDialogParts.tsx（0ms 指针解锁退场壳）',
        '```tsx',
        dialogPartsTsx,
        '```',
        '',
        '## 文件 4：globals.css 关键帧（cv-origin-reassemble / cv-target-catch / cv-pixel-unfold-up）',
        '```css',
        cssKeyframesSlice,
        '```',
      ].join('\n'),
    },
    {
      code: '#FX12',
      filename: 'FX12_ClipVault原版_液态玻璃三主题光学材质与星空粒子.css',
      forceRefreshIfSmaller: 4000,
      content: [
        '/* FX12 · ClipVault 原版液态玻璃 / 温润纸感 / 星空黑曜石三主题光学材质 + 虹彩折射边框完整 CSS 源码 */',
        cssThemeSlice,
      ].join('\n\n'),
    },
    {
      code: '#FX13',
      filename: 'FX13_ClipVault原版_GPU零重排92刻度光学胶片时间轴.tsx',
      forceRefreshIfSmaller: 4000,
      content: rulerTsx,
    },
    {
      code: '#FX14',
      filename: 'FX14_ClipVault原版_逐像素阶梯展开与四向边框弹出组合_完整复刻包.md',
      forceRefreshIfSmaller: 4000,
      content: [
        '# FX14 · ClipVault 真·原版 逐像素阶梯展开 & 四向边框弹出组合（完整复刻源码包）',
        '',
        '> 核心交互理念：有锚点卡片从原位做实体像素展开（拒绝虚化淡入），周围辅助模块按节拍逐个像素级阶梯展开（`cv-pixel-unfold-up` / `cv-film-tile-pop`），无锚点面板从最近屏幕边缘干脆利落弹出并组合归位（`cv-dock-top/left/right-in` + `computeSolidExpandMotion` `edge-pop`）。',
        '',
        '## 完整 CSS 关键帧与停靠类（来自 ClipVault globals.css）',
        '```css',
        cssKeyframesSlice,
        '```',
        '',
        '## 完整锚点展开与最近边框探测算法（来自 ClipVault motionOrigin.ts）',
        '```ts',
        motionOriginTs,
        '```',
      ].join('\n'),
    },
  ];

  for (const f of flagshipFiles) {
    const dest = path.join(personalFxDir, f.filename);
    try {
      const existingSize = fs.existsSync(dest) ? fs.statSync(dest).size : -1;
      const needsRefresh = existingSize < 0 || (f.forceRefreshIfSmaller && existingSize < f.forceRefreshIfSmaller);
      if (needsRefresh) {
        if (f.srcPath && fs.existsSync(f.srcPath)) {
          fs.copyFileSync(f.srcPath, dest);
        } else if (f.fallbackPath && fs.existsSync(f.fallbackPath)) {
          fs.copyFileSync(f.fallbackPath, dest);
        } else if (f.content) {
          fs.writeFileSync(dest, f.content, 'utf8');
        }
      }
      if (fs.existsSync(dest)) map[f.code] = dest;
    } catch {}
  }

  return { personal_fx_dir: personalFxDir, files: map };
}

function injectResponsiveMotionDriver(html, { isOverlay = false } = {}) {
  const driver = `
<style id="clippro-fit-style">
  html {
    overflow: hidden !important;
    background: ${isOverlay ? 'transparent' : '#070B16'} !important;
    width: 100vw !important;
    height: 100vh !important;
  }
  body {
    position: fixed !important;
    left: 0 !important;
    top: 0 !important;
    transform-origin: 0 0 !important;
    ${isOverlay ? 'background: transparent !important;' : ''}
  }
</style>
<script id="clippro-motion-driver">
(function () {
  var isOverlay = ${isOverlay ? 'true' : 'false'};
  var metaVp = document.querySelector('meta[name="viewport"]');
  var vpContent = metaVp ? (metaVp.getAttribute('content') || '') : '';
  var mw = /width\\s*=\\s*(\\d+)/i.exec(vpContent);
  var mh = /height\\s*=\\s*(\\d+)/i.exec(vpContent);
  var cw = mw ? Number(mw[1]) : 0;
  var ch = mh ? Number(mh[1]) : 0;
  if (!cw || !ch) {
    var styles = Array.prototype.map.call(document.querySelectorAll('style'), function (s) { return s.textContent || ''; }).join('\\n');
    var m = /width:\\s*(\\d+)px;[\\s\\S]{0,40}?height:\\s*(\\d+)px;/i.exec(styles);
    if (m) { cw = Number(m[1]); ch = Number(m[2]); }
  }
  if (!cw || cw < 200) cw = 1280;
  if (!ch || ch < 200) ch = 720;

  function fit() {
    var vw = window.innerWidth || 320;
    var vh = window.innerHeight || 180;
    var sc = Math.min(vw / cw, vh / ch);
    var ox = Math.round((vw - cw * sc) / 2);
    var oy = Math.round((vh - ch * sc) / 2);
    document.body.style.width = cw + 'px';
    document.body.style.height = ch + 'px';
    document.body.style.transform = 'translate(' + ox + 'px,' + oy + 'px) scale(' + sc + ')';
    if (!isOverlay) {
      var bg = getComputedStyle(document.body).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        document.documentElement.style.background = bg;
      }
    }
  }
  window.addEventListener('resize', fit);
  fit();

  var dur = 3.6;
  try {
    var p = JSON.parse((document.getElementById('popost-params') || {}).textContent || '{}');
    if (p && Number(p.seconds) > 0) dur = Number(p.seconds);
  } catch (e) {}
  var cycle = dur + 0.55;
  var startOffset = Math.min(dur * 0.36, 1.0);
  var t0 = performance.now();
  var manualSeekMode = false;

  function renderAt(sec) {
    try {
      if (window.__popostScene && typeof window.__popostScene.render === 'function') {
        window.__popostScene.render(sec, 60);
      } else if (typeof window.render === 'function') {
        window.render(sec, 60);
      } else if (window.gsap && window.gsap.globalTimeline) {
        window.gsap.globalTimeline.pause().time(sec);
      }
    } catch (e) {}
  }

  window.addEventListener('message', function (ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'clippro:seek') {
      manualSeekMode = true;
      renderAt(Math.max(0, Number(d.sec || 0) % Math.max(0.5, dur)));
    } else if (d.type === 'clippro:resume') {
      manualSeekMode = false;
      t0 = performance.now();
    }
  });

  renderAt(startOffset);
  function tick(now) {
    if (!manualSeekMode) {
      var elapsed = ((now - t0) / 1000 + startOffset) % cycle;
      renderAt(Math.min(dur, elapsed));
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
</script>`;
  return html.includes('</body>') ? html.replace('</body>', `${driver}\n</body>`) : `${html}\n${driver}`;
}

export function handleMotionRuntimeRequest({ pathname, urlObj, res, clipproPluginsDir }) {
  if (!pathname.startsWith('/clippro-motion/')) return false;

  const popostRoot = path.join(clipproPluginsDir, 'popost');
  const popostSkillDir = path.join(popostRoot, 'skills', 'popost');
  const isOverlay = urlObj?.searchParams?.get('overlay') === '1';

  // Resolve any ../lib/<name>.js request from /clippro-motion/lib/, /clippro-motion/examples/lib/, or /clippro-motion/hf/lib/
  const libMatch = pathname.match(/^\/clippro-motion\/(?:(?:examples|hf)\/)?lib\/([a-zA-Z0-9._-]+\.js)$/);
  if (libMatch) {
    const libName = libMatch[1];
    const libMap = {
      'popost-motion.js': path.join(popostSkillDir, 'assets', 'video', 'motion.js'),
      'three.min.js': path.join(popostRoot, 'node_modules', 'three', 'build', 'three.min.js'),
      'gsap.min.js': path.join(popostRoot, 'node_modules', 'gsap', 'dist', 'gsap.min.js'),
      'CustomEase.min.js': path.join(popostRoot, 'node_modules', 'gsap', 'dist', 'CustomEase.min.js'),
      'MotionPathPlugin.min.js': path.join(popostRoot, 'node_modules', 'gsap', 'dist', 'MotionPathPlugin.min.js'),
      'Flip.min.js': path.join(popostRoot, 'node_modules', 'gsap', 'dist', 'Flip.min.js'),
      'DrawSVGPlugin.min.js': path.join(popostRoot, 'node_modules', 'gsap', 'dist', 'DrawSVGPlugin.min.js'),
    };
    const absLib = libMap[libName] || path.join(popostRoot, 'node_modules', 'gsap', 'dist', libName);
    if (!absLib || !fs.existsSync(absLib)) {
      res.writeHead(404);
      res.end('Lib Not Found');
      return true;
    }
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    res.end(fs.readFileSync(absLib));
    return true;
  }

  // 1. Original Clip Signature FX
  if (pathname.startsWith('/clippro-motion/clip-fx/')) {
    const fileName = path.basename(decodeURIComponent(pathname.slice('/clippro-motion/clip-fx/'.length)));
    if (!fileName.endsWith('.html')) {
      res.writeHead(400);
      res.end('Bad Request');
      return true;
    }
    const htmlPath = path.join(CLIP_FX_DIR, fileName);
    if (!fs.existsSync(htmlPath)) {
      res.writeHead(404);
      res.end('Not Found');
      return true;
    }
    const html = injectResponsiveMotionDriver(fs.readFileSync(htmlPath, 'utf8'), { isOverlay });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(html);
    return true;
  }

  // 2. HyperFrames Director-Grade FX (/clippro-motion/hf/:file)
  if (pathname.startsWith('/clippro-motion/hf/')) {
    const fileName = path.basename(decodeURIComponent(pathname.slice('/clippro-motion/hf/'.length)));
    if (!fileName.endsWith('.html')) {
      res.writeHead(400);
      res.end('Bad Request');
      return true;
    }
    const htmlPath = path.join(popostSkillDir, 'assets', 'video', 'examples', 'hf', fileName);
    if (!fs.existsSync(htmlPath)) {
      res.writeHead(404);
      res.end('Not Found');
      return true;
    }
    const html = injectResponsiveMotionDriver(fs.readFileSync(htmlPath, 'utf8'), { isOverlay });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(html);
    return true;
  }

  // 3. Classic Popost Examples (/clippro-motion/examples/:file)
  if (pathname.startsWith('/clippro-motion/examples/')) {
    const fileName = path.basename(decodeURIComponent(pathname.slice('/clippro-motion/examples/'.length)));
    if (!fileName.endsWith('.html')) {
      res.writeHead(400);
      res.end('Bad Request');
      return true;
    }
    const htmlPath = path.join(popostSkillDir, 'assets', 'video', 'examples', fileName);
    if (!fs.existsSync(htmlPath)) {
      res.writeHead(404);
      res.end('Not Found');
      return true;
    }
    const html = injectResponsiveMotionDriver(fs.readFileSync(htmlPath, 'utf8'), { isOverlay });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(html);
    return true;
  }

  res.writeHead(404);
  res.end('Not Found');
  return true;
}
