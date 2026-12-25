import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const SKILL_CATEGORIES = [
  { id: 'dna', label: '表达 DNA', kind: 'dna' },
  { id: 'deconstruct', label: '爆款拆解', kind: 'deconstruct' },
  { id: 'script', label: '口播脚本', kind: 'rewrite' },
  { id: 'tech_review', label: '科技测评', kind: 'rewrite' },
  { id: 'motion_storyboard', label: '动效分镜', kind: 'rewrite' },
  { id: 'de_ai', label: '去 AI 味', kind: 'rewrite' },
  { id: 'analytics', label: '数据复盘', kind: 'deconstruct' },
  { id: 'prompt_eng', label: '提示词工程', kind: 'rewrite' },
];

const VALID_SKILL_CAT_IDS = new Set(SKILL_CATEGORIES.map((c) => c.id));

export function sha256Text(text = '') {
  return crypto.createHash('sha256').update(String(text || '').trim(), 'utf8').digest('hex');
}

function inferSkillCategory(meta = {}) {
  if (meta.category && VALID_SKILL_CAT_IDS.has(String(meta.category))) return String(meta.category);
  if (meta.kind === 'dna' || meta.id === 'expression_dna') return 'dna';
  const hay = `${meta.id || ''} ${meta.name || ''} ${meta.target_scene || ''}`.toLowerCase();
  if (meta.kind === 'deconstruct' || /拆解|商业|复盘/.test(hay)) return /复盘|数据/.test(hay) ? 'analytics' : 'deconstruct';
  if (/开源|github|测评|工具|tech/.test(hay)) return 'tech_review';
  if (/动效|分镜|60fps|remotion|blender|视觉/.test(hay)) return 'motion_storyboard';
  if (/去\s*ai|等长|去味|humaniz/.test(hay)) return 'de_ai';
  if (/提示词|prompt/.test(hay)) return 'prompt_eng';
  return 'script';
}

export const DEFAULT_BANNED_AI_PHRASES = [
  '家人们谁懂啊',
  '家人们',
  '颠覆认知',
  '史诗级',
  '赋能',
  '抓手',
  '不得不说',
  '综上所述',
  '总而言之',
  '毫不夸张地说',
  '堪称天花板',
  '震撼来袭',
  '划时代',
  '一文看懂',
  '闭眼冲',
  '保姆级',
  '神器来了',
  '重磅来袭',
  '不可思议的是',
  '让我们拭目以待',
];

const STARTER_SKILLS = [
  {
    id: 'expression_dna',
    filename: 'expression_dna.md',
    name: '我的表达 DNA 与去 AI 味红线',
    kind: 'dna',
    target_scene: '全局所有脚本与文案自动注入',
    description: '定义你的说话口吻、节奏纪律与禁用 AI 营销套话词表，全工作台单一源文件。',
    banned_phrases: DEFAULT_BANNED_AI_PHRASES,
    body: `# 个人表达 DNA 与去 AI 味红线

## 1. 口吻与人设底色
- 克制、犀利、真测实干：像一个真正在写代码、做动效、实测工具的创作者直接跟同行对话，绝不端着，也不装疯卖傻。
- 先给结果或反常识事实，再拆底层逻辑，最后给一条立刻能用/能测的收口。
- 句子短、动词狠、少用修饰形容词；宁可用一个具体数字（例如「10,050 帧」「0.46 秒」「省掉 3 次手动操作」），也不用空洞夸赞。

## 2. 结构纪律
- 前 3 秒必须出现「视觉反差 / 具体结果 / 反常识提问」三者之一，严禁「大家好今天给大家分享一个……」式废话开场。
- 每一段只打透一个观点，每 15–20 秒必须给一次新信息增量或视角切换，防止观众划走。
- 结尾只留一个低门槛、自然想参与的互动问题，严禁硬求三连或出现平台违禁引流词。

## 3. 禁用 AI 套话红线（命中即亮红灯重写）
严禁在成稿中出现：家人们谁懂啊、颠覆认知、史诗级、赋能、抓手、不得不说、综上所述、总而言之、毫不夸张地说、堪称天花板、震撼来袭、划时代、一文看懂、闭眼冲、保姆级、神器来了、重磅来袭。
`,
  },
  {
    id: 'deconstruct_5d_commercial',
    filename: '01_爆款五维商业拆解.md',
    name: '爆款五维商业拆解 Skill',
    kind: 'deconstruct',
    target_scene: '对标爆款 / 高收藏干货 / 飙升项目拆解',
    description: '先搞懂为什么观众愿意点赞、收藏和转发，再拆叙事骨架与一句话可复刻公式。',
    body: `# 爆款五维商业拆解 SOP

请把输入的爆款视频逐字稿或开源项目情报，严格拆解为以下 5 个商业传播维度 + 1 句可复刻骨架：

1. **人群洞察（audience）**：这条内容精准刺中了哪类人的什么隐秘焦虑、渴望或身份认同？
2. **触发场景（trigger_scene）**：观众在什么具体时刻/痛点场景下看到前 3 秒会立刻停下来？
3. **叙事结构（narrative_structure）**：按时间顺序拆出「开场钩子 → 痛点放大 → 核心实证/反转 → 价值收口」的推进节拍。
4. **情绪与传播诱因（persuasion_path）**：为什么观众不仅看完，还愿意点赞、收藏或转发给朋友？（信息差 / 炫耀感 / 省时实操 / 情绪共鸣）
5. **互动与转化收口（conversion_hook）**：结尾如何用一句自然的话撬动评论区互动或关注？
6. **一句话可复刻骨架（one_line_skeleton）**：抽离具体题材，给出一句能套到我方新选题上的结构公式。
`,
  },
  {
    id: 'rewrite_opensource_review',
    filename: '02_开源项目反差测评脚本.md',
    name: '开源项目反差测评脚本 Skill',
    kind: 'rewrite',
    target_scene: 'GitHub 飙升项目 / AI 工具实测（60–90秒）',
    description: '适合 7 平台通发的科技/AI 测评：前 3 秒实录效果暴击 → 15 秒实测对比 → 避坑收口。',
    body: `# 开源项目反差测评脚本规则

## 节奏公式（60–90 秒，约 240–360 字）
1. **0–3 秒｜直接亮结果**：不要先念英文项目名！先用一句话说清「以前要折腾半小时的事，现在一句话/点一下就搞定」，配合实录对比画面。
2. **3–18 秒｜一针见血说清它是干什么的**：用大白话类比讲清原理，点出今日 GitHub 飙升星数作为社会认同背书。
3. **18–55 秒｜核心 3 步实测 + 真实边界**：只讲最炸裂的 2–3 个场景，同时**必须说清一个真实局限或前提**（真话最能拉满信任感与收藏率）。
4. **55–75 秒｜避坑清单与互动收口**：总结适合谁装、谁不用折腾，抛出一个具体使用场景问题引发评论区讨论。

## 硬约束
- 保持 100% 诚实技术口径，不虚构未实测的功能；
- 严禁在正文里塞网址或私信引流词（兼容抖音/小红书/视频号/西瓜/B站/知乎/快手 7 平台通发）。
`,
  },
  {
    id: 'rewrite_motion_science',
    filename: '03_硬核动效科普叙事脚本.md',
    name: '硬核动效科普叙事脚本 Skill',
    kind: 'rewrite',
    target_scene: '60fps 动效大片 / 科学哲学 / 高密度视觉科普',
    description: '把硬核知识包装成高节奏、怪诞幽默、节拍分幕的视听大片，适合搭配 #FX 与 3D 资产。',
    body: `# 硬核动效科普叙事脚本规则

## 核心手法：特洛伊木马式科普
- **反常识切口**：前 3 秒抛出一个颠覆直觉但科学严谨的日常事实（例如「你这一生从未真正碰过任何人」）。
- **三幕递进结构**：
  - 第一幕（表象冲击）：用画面和生活例子把直觉打碎；
  - 第二幕（机制升级）：拉高尺度到物理/神经/系统底层，给观众“原来如此”的爽感；
  - 第三幕（哲学/现实回响）：收束到与人自身相关的深刻一击或现场感官小实验。
- **画面感优先**：每一句口播都必须对应一个可被代码动效或 3D 镜头具象化的视觉隐喻，删掉纯抽象说教句。
- **留白与气口**：高潮转折前刻意留 0.5–1 秒节奏停顿，把情绪让给画面和 BGM 鼓点。
`,
  },
  {
    id: 'rewrite_clone_deai',
    filename: '04_口播爆款复刻与去AI味.md',
    name: '爆款框架等长复刻 + 强去 AI 味 Skill',
    kind: 'rewrite',
    category: 'de_ai',
    target_scene: '对标爆款同结构二创（严控 ±10% 字数红线）',
    description: '严格保留爆款原稿的情绪曲线、段数与节奏长度，换骨肉、去套话、直接可念。',
    body: `# 爆款框架等长复刻 + 强去 AI 味规则

## 核心原则：保骨架、换血肉、控字数
1. **严格对标字数红线**：改写后的总字数必须控制在参考原稿字数的 **-10% 到 +10% 之间**，保证拍出来的节奏和完播曲线与原爆款一致。
2. **保留结构不抄原句**：沿用原稿的开场钩子类型、转折位置、案例节奏和收口力度，但全部替换为我方真实选题、真实案例与本人语言习惯（查重体感压到 30% 以下）。
3. **口语化朗读检测**：每一句写完都按「真人一口气念出来顺不顺口」重写——砍掉长定语、书面连接词（如「此外」「不仅如此」「与此同时」）和廉价感叹句。
4. **零废话交付**：直接输出可开拍/可配音的完整纯净成稿，无需客套开场白，在结尾附一行「核心改动亮点（1 句话）」。
`,
  },
  {
    id: 'rewrite_hook_3sec',
    filename: '05_前3秒黄金钩子爆改.md',
    name: '前 3 秒黄金钩子爆改 Skill',
    kind: 'rewrite',
    category: 'script',
    target_scene: '拯救低 5 秒完播率 · 生成 5 组强反差开场方案',
    description: '针对任意选题或旧草稿，一次产出 5 种高留存前 3 秒开场（反常识 / 结果暴击 / 画面对比 / 痛点直戳 / 悬念提问）。',
    body: `# 前 3 秒黄金钩子爆改 SOP

针对输入的主题或现有草稿，先诊断原开头为什么容易被划走，再给出 **5 组严格 ≤ 22 字（口播 3 秒内念完）** 的新开场，每组必须附「同步第 1 帧画面建议」：

1. **反常识暴击型**：先颠覆观众日常直觉（例：「你活到现在，其实从未真正碰过任何东西」）。
2. **结果前置型**：第 1 秒直接亮最炸裂的成品/数据，倒逼观众问“怎么做到的？”。
3. **直观对比型**：左旧右新 / 以前 2 小时 vs 现在 10 秒，用具体数字制造信息差。
4. **痛点刺穿型**：直接说破目标人群正在烦的事，让观众觉得“你在监控我”。
5. **现场实验型**：用 1 句指令让观众立刻跟着做/盯着屏幕看，拉满停留时长。

## 铁律
- 严禁出现「大家好」「今天来聊聊」「你是不是也有这样的困扰」等废话开头；
- 最终标出你最推荐的 1 组并说明理由。
`,
  },
  {
    id: 'rewrite_7platform_dispatch',
    filename: '06_7平台差异化分发文案.md',
    name: '7 平台差异化标题、简介与置顶评论 Skill',
    kind: 'rewrite',
    category: 'script',
    target_scene: '成片发布前 · 一次产出抖/B站/小红书/视频号/快手/知乎/西瓜 7 套文案',
    description: '按 7 大平台各自算法口味差异化重写标题、正文、标签与置顶评论钩子，严守零违禁引流红线。',
    body: `# 7 平台差异化分发文案生成 SOP

输入一条已完成的视频主题/脚本/亮点，分别按以下 7 平台生态差异化撰写（绝不 7 平台照抄同一段话！）：

1. **抖音**：标题 ≤ 30 字强冲突/强情绪 + 正文极简 3 行 + 置顶评论抛低门槛站队问题 + 4–5 个精准标签。
2. **B站**：标题偏硬核/实测/原理感 + 简介带完整「分幕时间轴（00:00…）」与技术清单 + 置顶评论补硬核彩蛋。
3. **小红书**：标题带情绪价值/反差/实测感（≤ 20 字）+ 正文分段清爽可读 + 置顶评论引导收藏自用。
4. **微信视频号**：标题克制大方、适合转发朋友圈/群聊 + 正文讲清核心启发 + 置顶评论引发同龄人共鸣。
5. **快手**：标题大白话直给结果，零装腔英文词 + 正文接地气实话实说。
6. **知乎**：标题用「如何评价 / 为什么 / 实测体验」提问或结论体 + 简介补充底层逻辑与边界说明。
7. **西瓜视频**：标题信息完整、带悬念或明确干货收益 + 正文清晰概括看点。

## 全平台合规底线
- 严禁出现“私信领 / 加V / 看主页链接 / 点赞必看”等限流敏感词；
- 诚实客观，绝不夸大未实测效果。
`,
  },
  {
    id: 'rewrite_beat_edit_plan',
    filename: '07_音乐卡点与AI拼装剪辑单.md',
    name: '音乐卡点与 AI 拼装剪辑指令 Skill',
    kind: 'rewrite',
    category: 'motion_storyboard',
    target_scene: '搭配 AI 拼装剪辑台（S1/M1/D1）· 输出精准时间码出片单',
    description: '把挂载的 #FX 实时动效、#M 音乐 BPM 高潮与 #S 画面片段，编排成按拍切镜的可执行时间轴。',
    body: `# 音乐卡点与 AI 拼装剪辑指令 SOP

结合作品挂载的画面段（\`S1/S2…\`）、音乐轨（\`M1/M2…\` 及 BPM/高潮秒段）与动效编号（\`#FX / D1…\`），输出一份 **AI 与真人都能直接照着剪的精确出片单**：

1. **总节拍表**：标明主 BGM 的 BPM、1 小节（4 拍）时长、以及最关键的 2–3 个情绪爆发/切镜重拍时间点。
2. **逐段镜头时间轴（表格）**：列出「时间区间 | 对应素材(S/画面) | 动效/转场(#FX/D) | 画面重点 | 字幕与音效提示」。
3. **前 3 秒视听同步设计**：明确第 0.0s 出现什么视觉冲击，第 1 个重鼓点落在哪一帧。
4. **音频混音规范**：若含口播，标注 BGM 闪避压低区间（-14dB ~ -18dB）；高潮空镜释放回 0dB。
`,
  },
  {
    id: 'deconstruct_data_review',
    filename: '08_跨平台1天7天数据复盘归因.md',
    name: '1天/7天跨平台数据复盘归因 Skill',
    kind: 'deconstruct',
    category: 'analytics',
    target_scene: '发布满 1 天 / 7 天后 · 结合各平台播放/完播/收藏/涨粉率找增长抓手',
    description: '对比同一条片在 7 平台的表现差异与 1d→7d 长尾倍增比，输出可落地的下期选题与 Skill 迭代建议。',
    body: `# 1天 / 7天跨平台数据复盘归因 SOP

分析传入的各平台 1d（爆发期）与 7d（长尾期）真实数据，严格按以下 4 步输出复盘结论（禁止假大空鸡汤）：

1. **异常诊断（看数据说话）**：
   - 播放低但收藏/点赞率高 → **标题/封面/前 3 秒钩子拖后腿**，内容本身是好货，下期直接改钩子或换平台重推；
   - 播放高但完播/收藏低 → **标题党或中段注水**，指出第几秒开始掉人；
   - 7d / 1d 倍增比 ≥ 2.5x → **强搜索/强长尾基因**，值得做同系列合集！
2. **平台错配识别**：对比哪条内容在 B站/知乎 吃香、在抖音/小红书遇冷，总结该题材最该重仓哪 2 个平台。
3. **Skill 迭代反哺**：给出 1–2 条可以直接写进「我的表达 DNA」或对应写作 Skill 的硬规则（下次写稿自动生效）。
4. **下期顺藤摸瓜选题**：基于本次表现最好的亮点，给出 2 个下一期立刻能拍的续集/衍生选题。
`,
  },
  {
    id: 'rewrite_ppt_keynote_deck',
    filename: '09_苹果科技发布会PPT与演示分镜.md',
    name: '苹果/科技发布会级 PPT 与视觉演示分镜 Skill',
    kind: 'rewrite',
    category: 'motion_storyboard',
    target_scene: '搭配 PPT 母版与模板网站 · 输出可直接转 .pptx / Slidev / 视频的逐页高审美演示方案',
    description: '拒绝大段文字堆砌！按苹果 Keynote / 硅谷 Pitch Deck 审美规范规划每页留白、大字金句、对比图表与过场动效。',
    body: `# 苹果 / 科技发布会级 PPT 与视觉演示分镜 SOP

把输入的选题或脚本拆成 **8–14 页高审美视觉演示分镜**（可直接交给 Agent 生成 .pptx / Slidev / HTML 交互演示或录屏做视频）：

1. **单页信息密度铁律**：
   - 每一页只打 **1 个核心观点**；正文字数严控 ≤ 25 字，优先用「超大数字 / 左旧右新对比 / 极简三卡片 / 流程图」替代密密麻麻段落。
2. **高审美视觉规范**：
   - 留白占比 ≥ 40%，全套最多 1 个主强调色 + 中性深灰/磨砂玻璃底；
   - 明确标出每一页的版式（如「居中超大数字页」「双栏对比页」「Bento 网格页」「终端实录页」）。
3. **逐页交付格式**：
   - 每页输出：「页码与版式 | 屏幕大标题（≤10字）| 核心视觉元素/图表 | 建议进场动效（可绑定 #FX）| 本页口播词（15秒内）」。
`,
  },
  {
    id: 'rewrite_title_cover_ctr',
    filename: '10_高点击封面构图与标题CTR爆破.md',
    name: '高点击封面构图 + 标题 CTR 爆破 Skill',
    kind: 'rewrite',
    category: 'script',
    target_scene: '成片定稿前后 · 输出 3 套视觉封面方案 + 10 组高点击 AB 标题',
    description: '针对「内容好但没人点」的痛点，专门按横屏（B站/西瓜）与竖屏（抖音/小红书）给出强对比封面大字与点击率标题矩阵。',
    body: `# 高点击封面构图 + 标题 CTR 爆破 SOP

围绕给定成片主题与核心卖点，一次输出可直接落地制作的封面与标题包：

1. **3 套差异化封面构图方案**（明确区分 16:9 横屏 与 3:4 竖屏）：
   - 方案 A（极端对比型）：左/右或上/下直观反差（数字差 / 视觉差 / 速度差），封面大字 ≤ 8 字；
   - 方案 B（悬念结果型）：直接放成片最炸裂的一帧，配 1 句直击痛点的短标语；
   - 方案 C（极简科技高级感）：干净主视觉 + 极克制 2 行排版，主打高信任与高收藏人群。
2. **10 组 AB 备选标题**（覆盖 5 种点击心理：反常识 / 省时效率 / 真实避坑 / 极限测试 / 身份共鸣），逐条标注最适配的平台与字数。
3. **合规底线**：绝不使用廉价震惊体或平台限流词，确保标题与成片 100% 兑现不欺骗观众。
`,
  },
  {
    id: 'rewrite_oral_pacing_quotes',
    filename: '11_口播节奏断句与金句打磨.md',
    name: '口播节奏断句与金句打磨 Skill',
    kind: 'rewrite',
    category: 'de_ai',
    target_scene: '把生硬文字稿打磨成「一口气念完超顺滑、每15秒有记忆点」的提词器口播稿',
    description: '专治书面语、长难句和念着喘不上气：自动拆短句、标停顿重音、把平淡观点升级成观众愿意截图转发的金句。',
    body: `# 口播节奏断句与金句打磨 SOP

对传入草稿逐句执行「耳朵优先」口播精修（保证不丢核心事实，只提升听感与留存）：

1. **短句呼吸感改造**：把所有超过 18 字的书面长句拆成 7–14 字短句，删掉「的/地/得」堆叠和冗余连接词。
2. **节奏标点标注**：用「/」标出 0.3 秒自然换气口，用「【重音】」标出情绪上扬或反转的关键词，方便直接上提词器或 TTS 配音。
3. **每 15 秒埋 1 个记忆锚点**：识别全稿最平淡的 2–3 处过渡段，改写成带画面感或反差感的短金句，让观众忍不住暂停截图或收藏。
4. **交付结构**：直接输出「提词器可直接念的终稿」+ 底部附「本轮提炼的 3 句核心金句（可直接做封面/置顶评论）」。
`,
  },
  {
    id: 'deconstruct_benchmark_account',
    filename: '12_对标博主全账号逆向拆解.md',
    name: '对标博主全账号逆向拆解 Skill',
    kind: 'deconstruct',
    category: 'deconstruct',
    target_scene: '对标博主专区 · 一次摸透竞品账号的人设定位、选题公式与蓝海超车空位',
    description: '不只看单条视频，而是结合对标博主多条代表作，逆向拆解其稳定出爆款的选题矩阵、视觉辨识度与我们可以错位碾压的切口。',
    body: `# 对标博主全账号逆向拆解 SOP

结合对标博主的多条视频、标题、封面规律与评论区反馈，输出可直接指导我方立项的 5 维账号情报：

1. **人设锚点与稀缺性**：观众为什么专门关注他而不是别人？（身份标签 / 表达脾气 / 固定视觉符号）
2. **高频爆款选题公式（TOP 3）**：提炼他播放与收藏最稳的 3 类固定母题，给出可套用的「选题填空模板」。
3. **视觉与剪辑护城河**：拆解他的封面统一元素、前 3 秒固定套路、常用 BGM 情绪与镜头节奏。
4. **评论区未满足需求（金矿）**：观众在评论区反复追问但他没讲透、或者他做得不够极致的痛点。
5. **我方错位超车方案**：结合我方高审美动效 / 实测深度优势，直接给出 3 个「比他更炸、更适合我方拍」的新选题立项建议。
`,
  },
];

function safeSlugId(raw = '') {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean || `skill_${Date.now()}`;
}

function serializeSkillMd(meta = {}, body = '') {
  const banned = Array.isArray(meta.banned_phrases)
    ? meta.banned_phrases.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const lines = [
    '---',
    `id: ${String(meta.id || '').trim()}`,
    `name: ${String(meta.name || '未命名 Skill').replace(/\r?\n/g, ' ').trim()}`,
    `kind: ${['deconstruct', 'rewrite', 'dna'].includes(meta.kind) ? meta.kind : 'rewrite'}`,
    `category: ${inferSkillCategory(meta)}`,
    `target_scene: ${String(meta.target_scene || '').replace(/\r?\n/g, ' ').trim()}`,
    `description: ${String(meta.description || '').replace(/\r?\n/g, ' ').trim()}`,
  ];
  if (banned.length > 0) {
    lines.push(`banned_phrases: ${JSON.stringify(banned)}`);
  }
  if (meta.source_repo) lines.push(`source_repo: ${String(meta.source_repo).replace(/\r?\n/g, ' ').trim()}`);
  if (meta.source_url) lines.push(`source_url: ${String(meta.source_url).replace(/\r?\n/g, ' ').trim()}`);
  if (meta.source_html_url) lines.push(`source_html_url: ${String(meta.source_html_url).replace(/\r?\n/g, ' ').trim()}`);
  if (Number(meta.source_stars || 0) > 0) lines.push(`source_stars: ${Math.round(Number(meta.source_stars))}`);
  if (meta.upstream_hash) lines.push(`upstream_hash: ${String(meta.upstream_hash).trim()}`);
  if (meta.auto_upgrade !== undefined) lines.push(`auto_upgrade: ${meta.auto_upgrade ? 'true' : 'false'}`);
  if (meta.last_checked_at) lines.push(`last_checked_at: ${String(meta.last_checked_at).trim()}`);
  if (meta.ignored_hash) lines.push(`ignored_hash: ${String(meta.ignored_hash).trim()}`);
  lines.push(`updated_at: ${meta.updated_at || new Date().toISOString()}`);
  lines.push('---', '', String(body || '').trim(), '');
  return lines.join('\n');
}

function parseSkillMd(rawText = '', filePath = '', skillsDir = '') {
  const text = String(rawText || '');
  const baseId = path.basename(filePath, path.extname(filePath));
  const meta = {
    id: safeSlugId(baseId),
    name: baseId,
    kind: baseId === 'expression_dna' ? 'dna' : 'rewrite',
    category: '',
    target_scene: '',
    description: '',
    banned_phrases: [],
    source_repo: '',
    source_url: '',
    source_html_url: '',
    source_stars: 0,
    upstream_hash: '',
    auto_upgrade: false,
    last_checked_at: '',
    ignored_hash: '',
    updated_at: '',
  };
  let body = text;
  const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    const header = fmMatch[1];
    body = fmMatch[2] || '';
    for (const line of header.split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim();
      if (k === 'id' && v) meta.id = safeSlugId(v);
      else if (k === 'name' && v) meta.name = v;
      else if (k === 'kind' && ['deconstruct', 'rewrite', 'dna'].includes(v)) meta.kind = v;
      else if (k === 'category' && VALID_SKILL_CAT_IDS.has(v)) meta.category = v;
      else if (k === 'target_scene') meta.target_scene = v;
      else if (k === 'description') meta.description = v;
      else if (k === 'source_repo') meta.source_repo = v;
      else if (k === 'source_url') meta.source_url = v;
      else if (k === 'source_html_url') meta.source_html_url = v;
      else if (k === 'source_stars') meta.source_stars = Math.max(0, Number(v) || 0);
      else if (k === 'upstream_hash') meta.upstream_hash = v;
      else if (k === 'auto_upgrade') meta.auto_upgrade = v === 'true' || v === '1';
      else if (k === 'last_checked_at') meta.last_checked_at = v;
      else if (k === 'ignored_hash') meta.ignored_hash = v;
      else if (k === 'updated_at') meta.updated_at = v;
      else if (k === 'banned_phrases') {
        try {
          const arr = JSON.parse(v);
          if (Array.isArray(arr)) meta.banned_phrases = arr.map((x) => String(x || '').trim()).filter(Boolean);
        } catch {
          meta.banned_phrases = v.split(/[,，、|]/).map((x) => x.trim()).filter(Boolean);
        }
      }
    }
  }
  const cleanBody = body.trim();
  const localHash = sha256Text(cleanBody);
  const category = inferSkillCategory(meta);
  const isLocalModified = Boolean(meta.upstream_hash && localHash !== meta.upstream_hash);
  let pendingUpgrade = null;
  if (skillsDir) {
    const upFile = path.join(skillsDir, '.upgrades', `${meta.id}.upstream.json`);
    if (fs.existsSync(upFile)) {
      try {
        const up = JSON.parse(fs.readFileSync(upFile, 'utf8'));
        if (up && up.new_hash && up.new_hash !== localHash && up.new_hash !== meta.ignored_hash) {
          pendingUpgrade = up;
        }
      } catch {}
    }
  }
  return {
    ...meta,
    category,
    body: cleanBody,
    local_hash: localHash,
    is_local_modified: isLocalModified,
    pending_upgrade: pendingUpgrade,
    file_path: filePath,
    filename: path.basename(filePath),
  };
}

export function ensureSkillsDir(clipproDir) {
  const skillsDir = path.join(clipproDir, 'skills');
  fs.mkdirSync(skillsDir, { recursive: true });
  const seededFile = path.join(skillsDir, '.seeded_starters.json');
  let seededIds = new Set();
  if (fs.existsSync(seededFile)) {
    try {
      const arr = JSON.parse(fs.readFileSync(seededFile, 'utf8'));
      if (Array.isArray(arr)) seededIds = new Set(arr.map((x) => String(x || '')));
    } catch {}
  } else {
    // First-time migration for existing dirs: treat already-present starter files as already seeded
    const existingFiles = new Set(fs.readdirSync(skillsDir).filter((f) => f.toLowerCase().endsWith('.md')));
    for (const sk of STARTER_SKILLS) {
      if (existingFiles.has(sk.filename)) seededIds.add(sk.id);
    }
  }
  const now = new Date().toISOString();
  let changed = false;
  for (const sk of STARTER_SKILLS) {
    if (seededIds.has(sk.id)) continue;
    const target = path.join(skillsDir, sk.filename);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, serializeSkillMd({ ...sk, updated_at: now }, sk.body), 'utf8');
    }
    seededIds.add(sk.id);
    changed = true;
  }
  if (changed || !fs.existsSync(seededFile)) {
    try {
      fs.writeFileSync(seededFile, JSON.stringify([...seededIds], null, 2), 'utf8');
    } catch {}
  }
  return skillsDir;
}

export function listClipProSkills(clipproDir) {
  const skillsDir = ensureSkillsDir(clipproDir);
  const files = fs.readdirSync(skillsDir).filter((f) => f.toLowerCase().endsWith('.md')).sort();
  const out = [];
  for (const fn of files) {
    const fp = path.join(skillsDir, fn);
    try {
      const stat = fs.statSync(fp);
      const raw = fs.readFileSync(fp, 'utf8');
      const parsed = parseSkillMd(raw, fp, skillsDir);
      if (!parsed.updated_at) parsed.updated_at = stat.mtime.toISOString();
      out.push(parsed);
    } catch {}
  }
  const kindOrder = { dna: 0, deconstruct: 1, rewrite: 2 };
  out.sort((a, b) => (kindOrder[a.kind] ?? 9) - (kindOrder[b.kind] ?? 9) || a.filename.localeCompare(b.filename));
  return { skills_dir: skillsDir, skills: out };
}

export function getClipProSkillById(clipproDir, id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const { skills } = listClipProSkills(clipproDir);
  return skills.find((s) => s.id === cleanId || s.filename === cleanId) || null;
}

export function getExpressionDnaSkill(clipproDir) {
  const { skills } = listClipProSkills(clipproDir);
  const dna = skills.find((s) => s.kind === 'dna' || s.id === 'expression_dna');
  if (dna) {
    return {
      ...dna,
      banned_phrases: dna.banned_phrases?.length ? dna.banned_phrases : DEFAULT_BANNED_AI_PHRASES,
    };
  }
  return {
    id: 'expression_dna',
    name: '我的表达 DNA 与去 AI 味红线',
    kind: 'dna',
    banned_phrases: DEFAULT_BANNED_AI_PHRASES,
    body: STARTER_SKILLS[0].body,
    file_path: path.join(clipproDir, 'skills', 'expression_dna.md'),
  };
}

export function saveClipProSkill(clipproDir, input = {}) {
  const skillsDir = ensureSkillsDir(clipproDir);
  const existing = input.id ? getClipProSkillById(clipproDir, input.id) : null;
  const id = existing ? existing.id : safeSlugId(input.id || input.name || `skill_${Date.now()}`);
  const kind = ['deconstruct', 'rewrite', 'dna'].includes(input.kind)
    ? input.kind
    : (existing?.kind || (id === 'expression_dna' ? 'dna' : 'rewrite'));
  const filename = existing
    ? existing.filename
    : `${id === 'expression_dna' ? 'expression_dna' : safeSlugId(input.filename || id)}.md`;
  const filePath = path.join(skillsDir, filename);
  const banned = Array.isArray(input.banned_phrases)
    ? input.banned_phrases.map((x) => String(x || '').trim()).filter(Boolean)
    : typeof input.banned_phrases === 'string'
      ? input.banned_phrases.split(/[\r\n,，、|]+/).map((x) => x.trim()).filter(Boolean)
      : (existing?.banned_phrases || (kind === 'dna' ? DEFAULT_BANNED_AI_PHRASES : []));

  const meta = {
    id,
    name: String(input.name ?? existing?.name ?? id).trim().slice(0, 80) || '未命名 Skill',
    kind,
    category: inferSkillCategory({ id, kind, name: input.name ?? existing?.name, category: input.category ?? existing?.category, target_scene: input.target_scene ?? existing?.target_scene }),
    target_scene: String(input.target_scene ?? existing?.target_scene ?? '').trim().slice(0, 100),
    description: String(input.description ?? existing?.description ?? '').trim().slice(0, 220),
    banned_phrases: banned.slice(0, 80),
    source_repo: String(input.source_repo ?? existing?.source_repo ?? '').trim(),
    source_url: String(input.source_url ?? existing?.source_url ?? '').trim(),
    source_html_url: String(input.source_html_url ?? existing?.source_html_url ?? '').trim(),
    source_stars: Math.max(0, Number(input.source_stars ?? existing?.source_stars ?? 0) || 0),
    upstream_hash: String(input.upstream_hash ?? existing?.upstream_hash ?? '').trim(),
    auto_upgrade: input.auto_upgrade !== undefined ? Boolean(input.auto_upgrade) : Boolean(existing?.auto_upgrade),
    last_checked_at: String(input.last_checked_at ?? existing?.last_checked_at ?? '').trim(),
    ignored_hash: String(input.ignored_hash ?? existing?.ignored_hash ?? '').trim(),
    updated_at: new Date().toISOString(),
  };
  const body = String(input.body ?? existing?.body ?? '').trim();
  fs.writeFileSync(filePath, serializeSkillMd(meta, body), 'utf8');
  return getClipProSkillById(clipproDir, id);
}

export function installCommunitySkill(clipproDir, item = {}) {
  const body = String(item.body || '').trim();
  if (!body) throw new Error('拉取到的 Skill 正文为空');
  const hash = sha256Text(body);
  const slugBase = safeSlugId(item.id || item.repo || item.name || `hub_${Date.now()}`);
  const id = slugBase.startsWith('hub_') ? slugBase : `hub_${slugBase}`.slice(0, 48);
  return saveClipProSkill(clipproDir, {
    id,
    name: String(item.name || item.repo || id).trim().slice(0, 80),
    kind: ['deconstruct', 'rewrite'].includes(item.kind) ? item.kind : 'rewrite',
    category: inferSkillCategory({ category: item.category, kind: item.kind, name: item.name }),
    target_scene: String(item.target_scene || item.category_label || 'GitHub 高星社区 Skill').slice(0, 100),
    description: String(item.description || '').slice(0, 220),
    source_repo: String(item.repo || item.source_repo || '').trim(),
    source_url: String(item.source_url || '').trim(),
    source_html_url: String(item.html_url || item.source_html_url || '').trim(),
    source_stars: Math.max(0, Number(item.stars ?? item.source_stars ?? 0) || 0),
    upstream_hash: hash,
    auto_upgrade: item.auto_upgrade !== undefined ? Boolean(item.auto_upgrade) : true,
    last_checked_at: new Date().toISOString(),
    ignored_hash: '',
    body,
  });
}

export function applySkillUpstreamUpdate(clipproDir, id, fetched = {}) {
  const skillsDir = ensureSkillsDir(clipproDir);
  const current = getClipProSkillById(clipproDir, id);
  if (!current) throw new Error('本地 Skill 不存在');
  const newBody = String(fetched.body || '').trim();
  if (!newBody) throw new Error('上游内容为空');
  const newHash = sha256Text(newBody);
  const now = new Date().toISOString();
  const nextStars = Math.max(Number(current.source_stars || 0), Number(fetched.stars || 0));
  const upDir = path.join(skillsDir, '.upgrades');
  const upFile = path.join(upDir, `${current.id}.upstream.json`);

  if (newHash === current.upstream_hash || newHash === current.local_hash) {
    saveClipProSkill(clipproDir, { id: current.id, source_stars: nextStars, last_checked_at: now });
    try { if (fs.existsSync(upFile)) fs.unlinkSync(upFile); } catch {}
    return { status: 'up_to_date', id: current.id, skill: getClipProSkillById(clipproDir, current.id) };
  }

  // Case A: User NEVER locally modified this Skill + auto_upgrade enabled -> Seamless Auto Upgrade!
  if (!current.is_local_modified && current.auto_upgrade) {
    const upgraded = saveClipProSkill(clipproDir, {
      id: current.id,
      body: newBody,
      upstream_hash: newHash,
      source_stars: nextStars,
      last_checked_at: now,
      ignored_hash: '',
    });
    try { if (fs.existsSync(upFile)) fs.unlinkSync(upFile); } catch {}
    return { status: 'auto_upgraded', id: current.id, skill: upgraded };
  }

  // Case B: User locally customized this Skill (or disabled auto_upgrade) -> NEVER overwrite! Stage pending upgrade for Agent smart merge.
  fs.mkdirSync(upDir, { recursive: true });
  const pending = {
    id: current.id,
    source_repo: current.source_repo,
    source_url: fetched.source_url || current.source_url,
    source_stars: nextStars,
    new_hash: newHash,
    fetched_at: now,
    is_local_modified: current.is_local_modified,
    upstream_body: newBody,
  };
  fs.writeFileSync(upFile, JSON.stringify(pending, null, 2), 'utf8');
  saveClipProSkill(clipproDir, { id: current.id, source_stars: nextStars, last_checked_at: now });
  return { status: 'conflict_protected', id: current.id, pending_upgrade: pending, skill: getClipProSkillById(clipproDir, current.id) };
}

export function resolveSkillUpgradeConflict(clipproDir, id, action = 'backup_and_apply') {
  const skillsDir = ensureSkillsDir(clipproDir);
  const current = getClipProSkillById(clipproDir, id);
  if (!current) throw new Error('本地 Skill 不存在');
  const upFile = path.join(skillsDir, '.upgrades', `${current.id}.upstream.json`);
  if (!fs.existsSync(upFile)) {
    return { ok: true, action, skill: current, note: '当前无待处理升级' };
  }
  const pending = JSON.parse(fs.readFileSync(upFile, 'utf8'));
  if (action === 'ignore') {
    const updated = saveClipProSkill(clipproDir, { id: current.id, ignored_hash: pending.new_hash });
    try { fs.unlinkSync(upFile); } catch {}
    return { ok: true, action: 'ignore', skill: updated };
  }
  // Backup user's local customization into skills/.backups/ before applying upstream version
  const bakDir = path.join(skillsDir, '.backups');
  fs.mkdirSync(bakDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backupPath = path.join(bakDir, `${current.id}_${stamp}.md`);
  if (current.file_path && fs.existsSync(current.file_path)) {
    fs.copyFileSync(current.file_path, backupPath);
  }
  const updated = saveClipProSkill(clipproDir, {
    id: current.id,
    body: String(pending.upstream_body || current.body),
    upstream_hash: String(pending.new_hash || ''),
    source_stars: Math.max(Number(current.source_stars || 0), Number(pending.source_stars || 0)),
    ignored_hash: '',
  });
  try { fs.unlinkSync(upFile); } catch {}
  return { ok: true, action: 'backup_and_apply', backup_path: backupPath, skill: updated };
}

export function syncVoiceBankIntoExpressionDna(clipproDir, voiceItems = []) {
  const dna = getExpressionDnaSkill(clipproDir);
  const START = '<!-- CLIPPRO_VOICE_BANK_START -->';
  const END = '<!-- CLIPPRO_VOICE_BANK_END -->';
  const cleanVoice = (Array.isArray(voiceItems) ? voiceItems : []).filter((v) => v && (v.title || v.content));
  const blockLines = [START, '## 我的原声语言指纹（自动同步自「我的灵感 & 原声语言」库）'];
  if (cleanVoice.length === 0) {
    blockLines.push('- （尚未收录原声语言样本，可在 03 脚本台「我的灵感 & 原声语言」随时记下你的招牌狠话与比喻）');
  } else {
    for (const v of cleanVoice.slice(0, 40)) {
      const tags = Array.isArray(v.tags) && v.tags.length ? `[${v.tags.join('/')}] ` : '';
      const txt = v.content && v.content !== v.title ? `${v.title} —— ${v.content}` : v.title || v.content;
      blockLines.push(`- ${tags}${String(txt).replace(/\r?\n/g, ' ').trim()}`);
    }
  }
  blockLines.push(END);
  const section = blockLines.join('\n');

  let baseBody = String(dna.body || '').trim();
  const re = new RegExp(`${START}[\\s\\S]*?${END}`, 'm');
  if (re.test(baseBody)) {
    baseBody = baseBody.replace(re, section);
  } else {
    baseBody = `${baseBody}\n\n${section}`;
  }
  const saved = saveClipProSkill(clipproDir, {
    id: 'expression_dna',
    name: dna.name,
    kind: 'dna',
    category: 'dna',
    banned_phrases: dna.banned_phrases,
    body: baseBody,
  });
  return { synced_count: cleanVoice.length, dna: saved };
}

export function deleteClipProSkill(clipproDir, id) {
  const target = getClipProSkillById(clipproDir, id);
  if (!target) return { ok: false, error: 'Skill 不存在' };
  if (target.kind === 'dna' || target.id === 'expression_dna') {
    return { ok: false, error: '全局「表达 DNA」为内置红线文件，可直接编辑但不可删除' };
  }
  try {
    if (target.file_path && fs.existsSync(target.file_path)) {
      fs.unlinkSync(target.file_path);
    }
    return { ok: true, deleted_id: target.id };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

export function countSpokenWords(text = '') {
  const clean = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[[0-9]{1,2}:[0-9]{2}(?:\.[0-9]+)?\]/g, ' ')
    .replace(/[#>*_`~|\-]{2,}/g, ' ')
    .trim();
  if (!clean) return 0;
  const cjk = (clean.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latinWords = (clean.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
  return cjk + latinWords;
}

export function analyzeScriptMetrics(sourceText = '', draftText = '', bannedPhrases = DEFAULT_BANNED_AI_PHRASES) {
  const sourceWords = countSpokenWords(sourceText);
  const draftWords = countSpokenWords(draftText);
  const deltaWords = draftWords - sourceWords;
  const deltaPct = sourceWords > 0 ? Number(((deltaWords / sourceWords) * 100).toFixed(1)) : 0;
  const withinBudget = sourceWords === 0 || Math.abs(deltaPct) <= 10.0;
  const estSpokenSec = Math.round((draftWords / 240) * 60);
  const list = Array.isArray(bannedPhrases) && bannedPhrases.length ? bannedPhrases : DEFAULT_BANNED_AI_PHRASES;
  const draftLower = String(draftText || '').toLowerCase();
  const aiHits = [];
  for (const phrase of list) {
    const p = String(phrase || '').trim();
    if (!p) continue;
    if (draftLower.includes(p.toLowerCase())) {
      aiHits.push(p);
    }
  }
  return {
    source_words: sourceWords,
    draft_words: draftWords,
    delta_words: deltaWords,
    delta_pct: deltaPct,
    within_10pct: withinBudget,
    est_spoken_sec: estSpokenSec,
    ai_cliche_hits: aiHits,
    ai_cliche_count: aiHits.length,
  };
}

export function scanDispatchPackagesDir(dirPath = '') {
  const root = String(dirPath || '').trim();
  if (!root || !fs.existsSync(root)) return [];
  const results = [];
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const packDir = path.join(root, ent.name);
    const manifestPath = path.join(packDir, 'dispatch_manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const platforms = {};
      const platList = Array.isArray(m.platforms) ? m.platforms : [];
      for (const pl of platList) {
        if (!pl?.id) continue;
        platforms[pl.id] = {
          name: pl.name || pl.id,
          title: pl.title || '',
          ready: true,
          published: false,
        };
      }
      const highlights = Array.isArray(m.assets?.video?.highlights)
        ? m.assets.video.highlights.map((h) => String(h || '').trim()).filter(Boolean)
        : [];
      const theme = String(m.project?.theme || '').trim();
      const durSec = Number(m.assets?.video?.duration_sec || 0);
      const summaryParts = [];
      if (theme) summaryParts.push(`定位：${theme}`);
      if (durSec > 0) summaryParts.push(`成片 ${Math.round(durSec)}s`);
      summaryParts.push(`${Object.keys(platforms).length} 平台文案与封面就绪`);
      if (highlights.length > 0) summaryParts.push(`亮点：${highlights.slice(0, 2).join('；')}`);
      results.push({
        pack_name: String(m.package_name || ent.name),
        pack_dir: packDir,
        manifest_path: manifestPath,
        title: String(m.project?.name || m.package_name || ent.name),
        theme,
        highlights,
        created_at: String(m.created_at || ''),
        status: String(m.status || 'ready_for_dispatch'),
        duration_sec: durSec,
        video_path: m.assets?.video?.path ? path.join(packDir, m.assets.video.path) : '',
        platform_count: Object.keys(platforms).length,
        platforms,
        summary_note: summaryParts.join(' · '),
      });
    } catch {}
  }
  return results;
}
