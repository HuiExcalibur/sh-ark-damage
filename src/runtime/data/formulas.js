import { covenantFormulas } from './covenants.js';
/**
 * 公式清单（唯一来源）。界面的「公式手册」和 docs/formulas.md 都由这里生成。
 * status:
 *   implemented — 已接入引擎，可在计算台复现；
 *   documented  — 已核对公式与出处，供机制说明与查阅；
 *   extension   — 本计算器扩展规则的约定。
 *
 * 范围：与伤害计算相关的通用公式。重量、推拉、阻挡半径、基建、抽卡、养成等
 * 非伤害系统见 docs/formulas.md 的范围说明。
 */
export const STATUS_META = {
  implemented: { label: '可计算', tone: 'ok' },
  documented: { label: '规则参考', tone: 'muted' },
  extension: { label: '扩展规则', tone: 'violet' },
};

export const FORMULA_CATEGORIES = ['总览', '属性', '伤害', '倍率', '乘区', '时间轴', '技能循环', '元素与损伤', '卫戍协议', '扩展'];

const SRC = {
  prtsBase: { label: 'PRTS · 游戏数据基础', url: 'https://prts.wiki/w/%E6%B8%B8%E6%88%8F%E6%95%B0%E6%8D%AE%E5%9F%BA%E7%A1%80' },
  prtsRange: { label: 'PRTS · 数值范围', url: 'https://prts.wiki/w/%E6%95%B0%E5%80%BC%E8%8C%83%E5%9B%B4' },
  prtsWeishu: { label: 'PRTS · 卫戍协议', url: 'https://prts.wiki/w/%E5%8D%AB%E6%88%8D%E5%8D%8F%E8%AE%AE' },
  ngaAttr: { label: 'NGA · 单位数值运算方式与运算公式整理', url: 'https://ngabbs.com/read.php?tid=21829497' },
  ngaBreak: { label: 'NGA · 明日方舟破甲线全解', url: 'https://ngabbs.com/read.php?tid=44745669' },
  ngaFramesOld: { label: 'NGA · 补帧逻辑科普', url: 'https://ngabbs.com/read.php?tid=20278027' },
  ngaFrames: { label: 'NGA · 攻击间隔与 30 帧计算', url: 'https://ngabbs.com/read.php?tid=37969996' },
  ngaFragile: { label: 'NGA · 法术脆弱与钙质化的叠乘实测', url: 'https://ngabbs.com/read.php?tid=34658726' },
  ngaFragileNames: { label: 'NGA · 脆弱同名与异名效果', url: 'https://ngabbs.com/read.php?tid=38922221' },
  strongholdModel: { label: 'stronghold-dps · 建模说明', url: 'https://github.com/Asuka01124/stronghold-dps/blob/main/docs/modeling.md' },
  strongholdDamage: { label: 'stronghold-dps · src/damage.ts（MIT）', url: 'https://github.com/Asuka01124/stronghold-dps/blob/main/src/damage.ts' },
  // dataExample: 仅作公式说明中的数据示例，文档保留原记录，网站来源页不展示。
  prtsRoster: { label: 'PRTS · 干员页 / 干员一览（数据快照）', url: 'https://prts.wiki/w/%E5%B9%B2%E5%91%98%E4%B8%80%E8%A7%88', dataExample: true },
};

const P = [SRC.prtsBase, SRC.ngaAttr];
const STRONG = [SRC.prtsBase, SRC.strongholdModel];

export const FORMULAS = [
  {
    id: 'pipeline',
    category: '总览',
    status: 'implemented',
    title: '伤害计算总顺序',
    formula: [
      '① 最终攻击力 = ((基础 + Σ直接加算) × (1 + Σ直接乘算) + Σ最终加算) × Π最终乘算',
      '② 基本伤害 = max(0, 最终攻击力 × Π攻击力倍率 + (攻击倍率>0 ? Σ原生附加攻击 : 0) + Σ工具固定基数)',
      '③ 有效防御 / 法抗 / 元素伤害抗性 = 削减后，再结算穿透（下限 0）',
      '④ 抗性后伤害 = max(5% × 基本伤害, 按伤害类型的抗性公式)',
      '⑤ 最终单段 = 抗性后伤害 × Π伤害倍率 × Π增伤组（组内 1 + Σ，组间相乘） × Π脆弱组（本计算器约定） × Π逐来源减伤',
      '⑥ 模式额外伤害修正（可选）→ 单段最终伤害',
      '⑦ 窗口总伤 = 主伤合计 + 各项附伤合计；DPS = 总伤 ÷ 窗口时长',
    ].join('\n'),
    summary: '先算单段伤害，再按攻击间隔、段数和窗口时长汇总总伤。',
    notes: [
      '5% 保底只发生在第 ④ 步（防御/抗性结算）；后面的乘区仍会把它继续压低或抬高。',
      '真实伤害直接进入第 ⑤⑥ 步的通用乘区结算；第 ③④ 步的防御与法抗结算对应物理/法术伤害。',
      '攻击速度用于第 ⑦ 步的轮数计算；单段伤害按技能/模式的倍率与乘区结算，技能/模式另有攻速转伤害机制时按该机制计入。',
      '增伤按来源组处理：同组先相加再乘，不同组分别相乘；分组只是本计算器便于建模的选项。',
      '减伤按来源逐项取 (1 − 减伤) 后相乘；同一来源的多层先合并为 r×层数，再计算 1 − r×层数。',
    ],
    sources: [SRC.prtsBase, SRC.ngaAttr, SRC.strongholdDamage],
    engine: 'src/runtime/engine/calculator.js',
  },

  // ---------------- 属性 ----------------
  {
    id: 'attribute-four-ops',
    category: '属性',
    status: 'implemented',
    title: '属性四则运算',
    formula: '最终属性 = ((基础值 + Σ直接加算) × (1 + Σ直接乘算) + Σ最终加算) × Π最终乘算',
    summary: '游戏里攻击力、防御力、法抗、攻速等属性都按同一套加成规则计算；其中攻击力是伤害计算的第一步。',
    notes: [
      '直接加算、直接乘算、最终加算各自的同类项相加；最终乘算的因子相乘。',
      '1 + Σ直接乘算 < 0 时按 0 计；最终乘算的单个因子 < 0 时，按「原数值 + 1」修正（-0.7 → 0.3）。',
      '基础值来自干员等级面板、信赖、潜能、模组等；本计算器按「最高阶段满级 + 信赖 100% + 所选潜能/模组数值」合成基础攻击力；已核对的天赋与模组特性具体数值见本次计算说明。',
      '计算结束后还要应用属性上下限：攻击力 ≥ 0，法抗 0–100，攻速按 20–600 参与间隔计算。',
    ],
    sources: [SRC.prtsBase, SRC.ngaAttr],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'attribute-ranges',
    category: '属性',
    status: 'implemented',
    title: '属性数值范围',
    formula: '攻击力 ≥ 0；防御力 ≥ 0；法术抗性 0–100；攻击速度属性下限 20；参与攻击间隔计算时 clamp(攻速, 10, 600)。',
    summary: '攻击速度属性下限 20；参与攻击间隔计算时，按实际可取的 20–600 限制。',
    notes: [
      '攻击速度属性下限为 20；攻击间隔公式里写作 clamp(攻速, 10, 600)，但属性本身已限制在 20 以上，所以实际范围是 20–600。',
      '法抗和元素伤害抗性都限制在 0–100；法术伤害按该范围内的法抗结算，法抗 0 时按 100% 计。',
    ],
    sources: [SRC.prtsRange, SRC.prtsBase],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'attack-interval',
    category: '属性',
    status: 'implemented',
    title: '实际攻击间隔（攻速换算）',
    formula: '修正间隔 = (基础攻击间隔 + 固定变化) × max(0, 1 + Σ直接乘算) × Π最终乘算\n实际攻击间隔 = 修正间隔 ÷ (clamp(攻击速度, 20, 600) ÷ 100)',
    summary: '100 点攻速 = 原速；200 点 = 间隔减半。技能里「攻击间隔缩短 X 秒」是加到基础间隔上。',
    notes: [
      '安洁莉娜 3 技能例：基础 1.9s、攻速 +7 → 1.9 ÷ 1.07 = 1.7757s → 乘 30 = 53.27 帧 → 四舍五入 53 帧。',
      '游戏实际以 30 fps 补帧，理论值还要按帧取整；本计算器把这一步单独放在时间轴里。',
      '技能说明里的缩短效果要分清直接乘算和最终乘算，例如缩短 60% 是直接乘算 -0.6，最终乘以 0.4 则属于最终乘算。手动填写非零技能间隔秒数时，会替代该技能的自动比例，其他来源照常参与计算。',
    ],
    sources: [SRC.prtsBase, SRC.ngaFramesOld, SRC.ngaFrames],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'attribute-panel',
    category: '属性',
    status: 'documented',
    title: '面板养成：等级 / 信赖 / 潜能 / 模组',
    formula: '基础面板 ≈ 精英阶段与等级插值 + 信赖加成（信赖 100% 满） + 潜能加成（多为直接加算）\n模组、天赋、符文在进入战斗前另行叠加。',
    summary: '各精英阶段的 1 级和满级属性来自干员面板，中间等级按这两个数值插值计算。',
    notes: [
      '本计算器采用满级满信赖面板，潜能与模组等级可选。已核对的常驻天赋具体数值见本次计算说明。',
      '潜能通常是直接加算；模组提供固定面板并强化天赋，都需要按具体干员和模组查表。',
    ],
    sources: [SRC.prtsBase, SRC.prtsRoster],
  },
  {
    id: 'attribute-runes',
    category: '属性',
    status: 'documented',
    title: '符文运算（关卡符文 / 藏品符文）',
    formula: '关卡符文：新原始属性 = Rt × (α + Rp)，其中 Rp = Σpi，Rt = Πti\n藏品符文：A+ = (A + Cp) × Ct × Cs，其中 Ct = 1 + Σcti（同类加算），Cs = Πcsi（后置乘算）',
    summary: '集成战略藏品与关卡符文有独立的加算/乘算层级，发生在通用属性四则运算之前。',
    notes: [
      '仅供查阅。',
    ],
    sources: [SRC.prtsBase],
  },
  {
    id: 'attribute-inspiration',
    category: '属性',
    status: 'documented',
    title: '鼓舞（吟游者）改写为「最终加算」',
    formula: '源实体提供属性时：直接加算→直接加算；直接乘算→直接加算（源值 × 系数）；最终乘算→最终加算（源值 × 修正后系数）',
    summary: '空、浊心斯卡蒂等「鼓舞」按固定数值的最终加算计入，结算位置在直接乘算之后。',
    notes: [
      '本计算器的「攻击力 · 最终加算」类型就对应这一层；它在 (1 + Σ直接乘算) 之后按固定数值加算，再参与最终乘算。',
      '空给开启真银斩的银灰 +500，则 1000×(1+200%)+500 = 3500。',
    ],
    sources: [SRC.prtsBase],
  },

  // ---------------- 伤害 ----------------
  {
    id: 'damage-basic',
    category: '伤害',
    status: 'implemented',
    title: '基本伤害',
    formula: '基本伤害 = max(0, 最终攻击力 × 攻击力倍率 + (攻击力倍率>0 ? Σ原生附加攻击 : 0) + Σ工具固定基数)',
    summary: '这是抗性结算之前的伤害基数。原生附加攻击在攻击力倍率 > 0 时计入；固定基数用于单独计入固定附伤。',
    notes: [
      '攻击力倍率、伤害倍率分别对应具体伤害类型；法术倍率作用于法术伤害，物理倍率作用于物理伤害。',
      '「相当于攻击力 X%」按攻击力倍率 ×X% 计；「攻击力提升至 X%」在本计算器里也归为攻击力倍率提升。',
      '多个攻击力倍率效果依次相乘，每次合并后不小于 0；原生附加攻击在攻击倍率 > 0 时计入。',
      '固定直接附伤单独走固定基数项，与游戏自带的附加攻击分开统计，按固定数值直接计入基本伤害。',
    ],
    sources: [SRC.prtsBase, SRC.ngaAttr],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'damage-physical',
    category: '伤害',
    status: 'implemented',
    title: '物理伤害与 5% 保底',
    formula: '有效防御 = max(0, (1 − 物理穿透%) × (目标防御力 − 物理穿透))\n物理伤害 = max(5% × 基本伤害, 基本伤害 − 有效防御)',
    summary: '物理伤害按防御直接相减：目标防御越低、单次伤害（DPH）越高，输出越占优。',
    notes: [
      '目标防御力是目标防御属性经过四则运算和削减后的结果；穿透作用于本次伤害结算，目标面板保持原值。',
      '有效防御下限为 0：公式外层 max(0, …) 保证有效防御 ≥ 0。',
      '5% 保底 = 0.05 × 基本伤害；后面仍会继续乘伤害倍率、增伤、脆弱和减伤。',
    ],
    sources: [SRC.prtsBase, SRC.ngaBreak],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'damage-arts',
    category: '伤害',
    status: 'implemented',
    title: '法术伤害与 5% 保底',
    formula: '有效法术抗性 = max(0, (1 − 法术穿透%) × (目标法术抗性 − 法术穿透))\n法术伤害 = max(5% × 基本伤害, 1% × 基本伤害 × (100 − 有效法术抗性))',
    summary: '法术是「百分比减伤」：50 法抗 = 少一半；100 法抗 = 只剩 5% 保底。',
    notes: [
      '目标法抗先按属性范围限制在 0–100，再计算削减与穿透；法抗按 0–100 范围结算。',
      '例子：基本伤害 1000，目标 50 抗 → 1000 × 1% × (100−50) = 500；95 抗以上稳定进入 5% 保底。',
      '「法术抗性 −20」这类描述通常指削减目标法抗属性，穿透按单独的穿透项结算。',
    ],
    sources: [SRC.prtsBase, SRC.ngaBreak],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'damage-elemental',
    category: '伤害',
    status: 'implemented',
    title: '元素伤害',
    formula: '元素伤害 = max(5% × 基本伤害, 1% × 基本伤害 × max(0, 100 − 有效元素伤害抗性))',
    summary: '元素伤害按元素伤害抗性结算；防御与法抗对应物理/法术伤害。',
    notes: [
      '元素伤害抗性和元素抗性是两个独立属性，本计算器分开保存；当前元素伤害只使用元素伤害抗性。',
      '元素损伤累计、爆发阈值与冷却见「元素与损伤」分类。',
    ],
    sources: [SRC.prtsBase],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'damage-true',
    category: '伤害',
    status: 'implemented',
    title: '真实伤害',
    formula: '真实伤害 = 基本伤害',
    summary: '无视防御、法抗和穿透，但仍受增伤、脆弱、最终减伤以及模式额外伤害修正等通用乘区影响。',
    notes: [
      '5% 保底位于防御/法抗结算步骤；真实伤害直接按基本伤害进入通用乘区。',
      '例如敌人有「受到伤害降低」时，真实伤害同样会降低；具体的敌方护盾或阶段减伤应按描述建模。',
    ],
    sources: [SRC.prtsBase],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'damage-healing',
    category: '伤害',
    status: 'documented',
    title: '治疗量',
    formula: '基本治疗 = 攻击力 × 攻击力倍率\n「治疗类型的伤害」= 基本伤害（仅少数特殊实现如咒愈师使用）',
    summary: '治疗是另一类生命值变化；受治疗量提升、受治疗降低等还会再叠一层。本计算器的计算对象为伤害。',
    notes: ['仅供查阅。'],
    sources: [SRC.prtsBase],
  },

  // ---------------- 倍率 ----------------
  {
    id: 'attack-scale',
    category: '倍率',
    status: 'implemented',
    title: '攻击力倍率（本次伤害）',
    formula: '基本伤害 = max(0, 攻击力 × 攻击力倍率 + (攻击力倍率>0 ? Σ原生附加攻击 : 0) + Σ工具固定基数)\n攻击力倍率 = 逐次 max(0, 当前倍率 × 新倍率因子)',
    summary: '「相当于攻击力 X%」与「攻击力提升至 X%」都是本次伤害的倍率，与攻击力属性加成属于不同乘区。',
    notes: [
      '每次伤害只有一个合并后的攻击力倍率；增益里的「攻击力倍率提升」会和技能自带倍率依次相乘，每步合并后不小于 0，负因子直接参与乘积；属性最终乘算的 f + 1 修正属于属性乘区。',
      '对应到计算器里的字段：干员模块的「攻击力倍率」（基础）加增益里的「攻击力倍率提升」（乘算）。',
      '游戏内的概率攻击倍率按两个分支取期望：主击期望 = (1 − 触发概率) × 未触发最终伤害 + 触发概率 × 触发最终伤害。两个分支各自先算攻击倍率，再分别扣抗、结算保底，并经过可选的模式额外伤害修正。',
      '山的三技能用技能给定概率替换天赋概率；红隼二技能则乘以技能比例。计算对象为单目标主击；天赋倍率按主击结算，外部附伤独立结算。',
    ],
    sources: [SRC.prtsBase, {label:'PRTS · 克洛丝',url:'https://prts.wiki/w/克洛丝',dataExample:true}, {label:'PRTS · 山',url:'https://prts.wiki/w/山',dataExample:true}],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'attack-scale-boost',
    category: '倍率',
    status: 'implemented',
    title: '攻击力倍率提升',
    formula: '最终攻击力倍率 = 逐次 max(0, 当前倍率 × 新倍率因子)',
    summary: '用于把多个「攻击力提升至」效果叠起来；每个来源作为因子依次相乘，合并结果下限 0。',
    notes: ['输入的是倍率因子：1.2 表示 ×1.2；负因子直接参与乘积，每步合并后限制在 0 以上；属性最终乘算的 f + 1 规则属于属性乘区。'],
    sources: [SRC.prtsBase],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'damage-scale',
    category: '倍率',
    status: 'implemented',
    title: '伤害倍率',
    formula: '最终单段 = 抗性后伤害 × Π伤害倍率 × 其他乘区',
    summary: '技能或机制自带的「造成的伤害变为 X 倍 / 提升至 X%」；在抗性、5% 保底之后结算。',
    notes: [
      '「伤害倍率」是独立于攻击力倍率的中间变量；不同伤害类型各有对应倍率。',
      '物理/法术最终伤害 = 基本伤害 × 伤害倍率；保底 = 0.05 × 攻击力 × 攻击力倍率 × 伤害倍率。本计算器把伤害倍率放在抗性结算之后，和「先算保底再乘」等价。',
    ],
    sources: [SRC.prtsBase, SRC.ngaAttr],
    engine: 'src/runtime/engine/calculator.js',
  },

  // ---------------- 乘区 ----------------
  {
    id: 'mod-direct-add',
    category: '乘区',
    status: 'implemented',
    title: '攻击力 · 直接加算',
    formula: '基础攻击力 + Σ直接加算',
    summary: '固定数值攻击加成，例如潜能加成、部分天赋/装备提供的固定攻击。',
    notes: ['直接加算发生在直接乘算之前，所以会被 (1 + Σ直接乘算) 放大。'],
    sources: P,
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'mod-direct-pct',
    category: '乘区',
    status: 'implemented',
    title: '攻击力 · 直接乘算（攻击力 +X%）',
    formula: '× (1 + Σ X%)',
    summary: '最常说的「攻击力 +X%」就属于这一层；同类相加，堆得越多稀释越明显。',
    notes: [
      '1000 攻击力吃两个 +50% → 1000 × (1 + 0.5 + 0.5) = 2000（直接乘算同类相加）。',
      '技能和支援效果里的攻击力百分比加成都在这里按直接乘算合并，具体叠加方式以技能机制为准。',
    ],
    sources: P,
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'mod-final-add',
    category: '乘区',
    status: 'implemented',
    title: '攻击力 · 最终加算（鼓舞）',
    formula: '((基础 + Σ直接加算) × (1 + Σ直接乘算) + Σ最终加算)',
    summary: '在直接乘算之后才加上的固定攻击；空/浊心斯卡蒂等鼓舞走这一层。',
    notes: ['最终加算在直接乘算之后加算，并参与最终乘算。空给开启真银斩的银灰 +500 → 1000×(1+200%)+500 = 3500。'],
    sources: P,
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'mod-final-mult',
    category: '乘区',
    status: 'implemented',
    title: '攻击力 · 最终乘算',
    formula: '× Π最终乘算因子（fᵢ < 0 → fᵢ + 1）',
    summary: '属性加成里最后结算的一层；例如银灰真银斩的防御力 −70% 属于最终乘算，实际因子是 0.3。',
    notes: ['以「×倍率」输入因子，负值按加 1 修正。该修正属于属性最终乘算；攻击力倍率按逐次 max(0, 当前倍率 × 新倍率因子) 合并。'],
    sources: [SRC.prtsBase],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'mod-damage-increase',
    category: '乘区',
    status: 'implemented',
    title: '同组增伤（按来源分组）',
    formula: '同组系数 = max(0, 1 + Σ 组内增伤)\n不同组分别相乘；groupKey=independent 时每条各自成组',
    summary: '攻击方增伤按分组处理：同组比例先相加，不同组分别相乘。分组是本计算器便于建模的规则；游戏通用增伤规则尚待确认。',
    notes: [
      '界面提供通用、天赋/特性、技能、模组/装备、模式等来源组，以及“独立（每行相乘）”。外部 JSON 可用分组键指定自定义组。',
      '有些效果按层数递增，结算时表现为 1 + max(0, x) × n；先把那一来源的有效层数算清楚，再作为该组的一条输入。',
      '技能说明如果给出独立命名的伤害倍率（例如「造成的伤害变为 1.2 倍」），直接用「伤害倍率 ×倍率」输入即可。',
    ],
    sources: [SRC.prtsBase],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'mod-fragile',
    category: '乘区',
    status: 'implemented',
    title: '脆弱 / 受到伤害提升',
    formula: '按 (effectKey, scope) 分组：同组取最高值\n最终系数 = Π(1 + max组)（只乘适用于当前伤害类型的组）',
    summary: '本计算器用来描述敌方易伤效果的约定模型：同名同作用类型取最高，不同名字或不同伤害类型分别相乘。',
    notes: [
      '游戏里通用的脆弱状态联动方式尚未确认；这个模型只描述常见的易伤关系，具体效果的触发、覆盖、刷新和叠层要逐项核对。',
      '法术脆弱与钙质化（塞雷娅）是叠乘；铃兰与灵知同属「脆弱」这一同名效果，取最高。',
      '本计算器用「标签 + 作用类型」判断同名：标签和作用类型都相同的两条效果只取最高；标签或作用类型不同就分别相乘。',
      '作用范围可选：通用 / 物理 / 法术 / 真实 / 元素；例如把「法术脆弱」设为法术范围后，它只作用于法术伤害。',
    ],
    sources: [SRC.ngaFragile, SRC.ngaFragileNames, SRC.strongholdDamage],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'mod-damage-reduction',
    category: '乘区',
    status: 'implemented',
    title: '目标最终减伤',
    formula: '减伤系数 = Π逐来源 max(0, 1 − clamp(该来源减伤, 0, 1))\n每个 damageReduction.final 默认代表一个独立来源',
    summary: '目标最终减伤按来源逐项取 (1 − 减伤) 后相乘。界面上的每个输入代表一条来源；外部效果或模式还可以追加其他来源。',
    notes: [
      '两个独立来源 0.2 与 0.3：1000 × (1−0.2) × (1−0.3) = 560（不同来源分别相乘）。',
      '同一来源的多层先在该来源内合并为 r×n，再计算 1−r×n；不同来源分别取 (1 − 减伤) 后相乘。',
      '综合减伤 = 1 − 各来源乘积，只用于等效展示（例如上面两个来源合起来相当于 44%）；各来源分别参与最终伤害计算。',
    ],
    sources: [SRC.prtsBase],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'mod-penetration',
    category: '乘区',
    status: 'implemented',
    title: '防御穿透 / 法抗穿透',
    formula: '有效防御 = max(0, (1 − 物理穿透%) × (减防后防御 − 物理穿透))\n有效法抗 = clamp((1 − 法术穿透%) × (减抗后法抗 − 法术穿透), 0, 100)',
    summary: '穿透作用于本次伤害计算，目标面板保持原值；先减固定穿透，再乘 (1 − 百分比穿透)。',
    notes: [
      '穿透公式即 (1 − 百分比穿透) × (目标属性 − 固定穿透)。',
      '破甲结算顺序：数值削弱 → 百分比削弱 → 数值无视 → 百分比无视；其中「无视」就是穿透。',
    ],
    sources: [SRC.prtsBase, SRC.ngaBreak],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'mod-enemy-reduction',
    category: '乘区',
    status: 'implemented',
    title: '防御 / 法抗削减（简化输入）',
    formula: '减防后 = max(0, (面板防御 − 固定削减) × (1 − 百分比削减))\n减抗后 = clamp((面板法抗 − 固定削减) × (1 − 百分比削减), 0, 100)',
    summary: '作用在目标属性上的减益，先算固定削减再算百分比削减，之后才计算攻击方的穿透。',
    notes: [
      '游戏里的减防和减抗本质上是目标属性的加成效果，不同来源可能属于直接乘算、最终乘算等不同类型；本计算器提供的是常见的简化输入顺序。',
    ],
    sources: [SRC.prtsBase, SRC.ngaBreak, SRC.strongholdDamage],
    engine: 'src/runtime/engine/calculator.js',
  },
  // ---------------- 时间轴 ----------------
  {
    id: 'timeline-frames',
    category: '时间轴',
    status: 'implemented',
    title: '帧量化与攻击轮数',
    formula: '帧间隔 = max(1, round(实际攻击间隔 × fps))\n实际间隔 = 帧间隔 ÷ fps\n一轮命中的时间 tₖ = (k + 首击偏移) × 帧间隔 ÷ fps\n轮数 = #{ k : tₖ < 窗口时长 }；主伤合计 = 轮数 × 每轮段数 × 主伤单段',
    summary: '游戏逻辑以 30 fps 运行（卫戍协议默认 20 fps），理论攻击间隔要四舍五入成整数帧；多一帧或少一帧都会影响命中次数。',
    notes: [
      '首击偏移：本计算器默认按「一个实际攻击间隔后」计算（偏保守），也可以切换为「立即命中」（t₀ = 0）。',
      '窗口为左闭右开 [0, window)：命中时间 tₖ < 窗口时长时计入。',
      '例：0.89s × 30 = 26.7 帧 → 27 帧 → 0.9s；15 秒窗口首击偏移 1 → 16 轮。',
    ],
    sources: [SRC.prtsBase, SRC.ngaFramesOld, SRC.ngaFrames, SRC.strongholdModel],
    engine: 'src/runtime/engine/calculator.js',
  },
  {
    id: 'timeline-window',
    category: '时间轴',
    status: 'implemented',
    title: '窗口总伤、DPS 与多段命中',
    formula: '主伤合计 = 攻击轮数 × 每轮主伤段数 × 主伤单段\n每项附伤 = 有效触发次数 × 每次段数 × 独立结算的单段附伤\n窗口 DPS = (主伤合计 + 各项附伤之和) ÷ 窗口时长',
    summary: '本计算器默认统计单个目标在技能窗口内的伤害；每轮段数用于能天使过载这类多段攻击，每段都独立吃全部乘区。',
    notes: [
      '技能窗口按一次释放计算：窗口内统计主伤与附伤，DPS = 总伤 ÷ 窗口时长；SP 充能/再动、初动、SP 锁和目标血量击杀见「技能循环」条目。循环 DPS 按已支持的攻击回复且强化下次攻击技能提供。本版计算对象为所选干员本体对单个目标。',
      '所选技能描述里的「同时攻击至多 N 个目标」按单目标计算。',
      '一次释放合计 = 各技能段独立结算后求和 + 附伤。赤霄·拔刀先法术后物理，各扣对应抗性；外部随击附伤只按首段主命中触发。赤霄·绝影按同一目标始终可选估算十次斩击。',
      '固定弹药：每轮消耗一发，按基础弹药全部打完且目标存活计算，分别统计各轮主击、独立段和附伤；每发按一发弹药计，多段命中分别结算。',
      '按命中推进的技能：本轮结束后会改变下轮的段数、攻速或目标防御。这类技能逐阶段重新取整帧数、扣抗并累计，窗口总伤按各阶段结果求和。',
      '浮游单元：新目标首击 20%，之后每次连续攻击同一目标增加 15 个百分点，上限 110%。FUN-X 首击 35%，FUN-Y 上限 120%。每个单元按干员攻击力单独扣法抗，并经过可选的模式额外伤害修正；锁定时按本体的实际攻击间隔攻击。',
      '澄闪：从初始 1 层起，第 n 次连续未爆后的下一次判定为 (n+1) × 1.5%，第 40 次必爆。首爆累计概率 = 1 − 各次未爆概率之积。自爆伤害按自身倍率单独结算；是否替代当次伤害按两种首轮情景对照。',
      '至简：本体和单元按各自伤害分支结算天赋期望。神工意匠的攻击倍率与单元倍率相乘；单元协同按 1 次或 2 次两种结果对照。',
      '5 连射每轮可触发 5 次随击附伤和 1 次按轮附伤；按轮附伤按轮触发结算，与单次命中分开统计。附伤各自独立结算。',
      '附伤取最终攻击力的一定比例或固定值，主攻击倍率、主段固定值与技能自身伤害倍率作用于主伤。各段独立计算抗性、保底、适用的脆弱、减伤以及可选的模式额外伤害修正。',
    ],
    sources: [SRC.strongholdModel, { label: 'PRTS · 陈（技能备注）', url: 'https://prts.wiki/w/陈', dataExample: true },
      { label: 'PRTS · 耶拉（驭械术师分支信息）', url: 'https://m.prts.wiki/w/耶拉', dataExample: true },{ label: 'PRTS · 卡达（分支与天赋）',url: 'https://prts.wiki/w/卡达', dataExample: true },
      { label:'PRTS · 澄闪（信标的愤怒）',url:'https://prts.wiki/w/澄闪', dataExample: true },{ label:'PRTS · 至简（神工意匠）',url:'https://prts.wiki/w/至简', dataExample: true }],
    engine: 'src/runtime/engine/calculator.js',
  },

  // ---------------- 技能循环 ----------------
  {
    id: 'skill-cycle',
    category: '技能循环',
    status: 'documented',
    title: '技力回复与技能回转',
    formula: '自动回复：实际 SP/s = 1 × 技力回复倍率\n攻击回复：每次攻击 +1 SP（攻速越高回得越快）\n受击回复：每次受击 +1 SP\n稳态覆盖率 ≈ 技能时长 ÷（技能时长 + SP 消耗 ÷ SP 回复速度）',
    summary: '技能窗口 DPS 按技能生效期间的伤害计算。采用攻击回复、强化下一次攻击的技能还可查看循环 DPS。',
    notes: [
      '技能实际回转还受初动、SP 锁、充能次数、阻回、自然回复倍率、攻击间隔、击杀回技等影响；稳态公式只是粗略近似。',
    ],
    sources: [SRC.prtsBase, SRC.strongholdModel],
  },
  {
    id: 'skill-sp-lock',
    category: '技能循环',
    status: 'documented',
    title: 'SP 锁、初动与充能',
    formula: '技能结束后的 SP 锁、开局初动、可充能技能的逐次回转由具体技能参数决定。',
    summary: '本计算器按所选的技能窗口或单次命中统计伤害。',
    notes: [
      '例如能天使过载（S3）的 SP 30 / 初动 20；银灰真银斩 SP 90 / 初动 75。',
      '循环 DPS 把回复技力所需的普攻和一次强化攻击算作一个周期。',
    ],
    sources: [SRC.strongholdModel],
  },

  // ---------------- 元素与损伤 ----------------
  {
    id: 'element-injury',
    category: '元素与损伤',
    status: 'documented',
    title: '元素损伤（损伤值）',
    formula: '目标损伤抵抗 = 0：基本损伤 = 攻击力\n目标损伤抵抗 > 0：基本损伤 = max(5% × 攻击力, 攻击力 × (1 − 1% × 目标损伤抵抗))',
    summary: '灼燃、凋亡、神经、侵蚀四种损伤分别累计；这条给出损伤值公式，累计、阈值与爆发可对照后续条目查阅。',
    notes: ['损伤抵抗影响损伤值，元素伤害抗性影响爆发造成的元素伤害。'],
    sources: [SRC.prtsBase],
  },
  {
    id: 'element-burst',
    category: '元素与损伤',
    status: 'documented',
    title: '元素爆发：阈值、冷却与效果',
    formula: '累计损伤达到阈值 → 触发对应爆发；任一爆发会暂停所有四种损伤的累计，冷却后清零重新累计。\n常见：灼燃降法抗；侵蚀减防；神经爆发附带伤害；凋亡持续元素伤害。',
    summary: '爆发阈值、冷却时间和伤害效果随版本与玩法变化。',
    notes: ['计算元素伤害时按直接伤害结算。'],
    sources: [SRC.prtsBase, SRC.strongholdModel],
  },

  // ---------------- 卫戍协议 ----------------
  ...covenantFormulas,

  // ---------------- 扩展 ----------------
  {
    id: 'hit-evade',
    category: '扩展',
    status: 'documented',
    title: '命中率 / 闪避',
    formula: '命中期望系数 = 1 − 对应伤害类型的闪避率（物理 / 法术各有命中率属性可叠加）',
    summary: '通用闪避作用于物理/法术命中；真实伤害按基本伤害结算。本版窗口内命中次数按全部攻击命中计算。',
    notes: ['仅供查阅。'],
    sources: [SRC.prtsBase, SRC.prtsRange],
  },

];

/** 状态统计，给手册页/文档生成使用。 */
export function formulaStats() {
  const stats = { total: FORMULAS.length, implemented: 0, documented: 0, extension: 0, categories: {} };
  for (const formula of FORMULAS) {
    stats[formula.status] = (stats[formula.status] ?? 0) + 1;
    stats.categories[formula.category] = (stats.categories[formula.category] ?? 0) + 1;
  }
  return stats;
}
