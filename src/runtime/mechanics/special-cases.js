import { SKILL_TEMPLATE } from '../../public/skill-templates.js';
import { executorMagazine, thornsCounter } from './skill-assumptions.js';
import { conditionInputLayers, conditionInputOn } from './condition-inputs.js';
import { isCurrentPackage } from './assumption-helpers.js';
import { num, periodic, tickCount } from './talent-inputs.js';
import { registerTalentPeriodicRules } from './talent-periodic.js';
import { registerTalentTriggerRules } from './talent-triggers.js';

export { windowNotes, reviewedShots } from './reviewed-shots.js';
export { SPECIAL_MODULE_RULES } from './special-modules.js';
export { SPECIAL_INTRINSIC_NOTES, SKILL_COVERAGE_DATA } from './special-coverage-data.js';

export function wisdelComponents(panel, context, mainAtkScale) {
  const { skillId, skillLevel } = context;
  const moduleStage = panel.module?.type === 'BOM-X' ? panel.moduleStage : 0;
  const hits = (moduleStage ? 2 : 1) + (skillId === 'sk1' ? 2 : 0);
  const appendAtkScale = skillId === 'sk1' ? [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.2][skillLevel - 1] : 0.5;
  const attackScale = skillId === 'sk3' ? context.skillRule.data.scale : 1;
  const bombAtkScale = [1.5, 1.5, 1.7, 1.75][moduleStage] + (panel.selectedPotential >= 5 ? 0.1 : 0);
  const common = { kind: 'additional', damageType: 'physical', trigger: { type: 'onHit' }, hits };
  return [
    { ...common, id: 'wisdel-aftershock', name: '余震', base: { ref: 'finalAtk', scale: mainAtkScale * attackScale * appendAtkScale } },
    { ...common, id: 'wisdel-bomb', name: '好礼 · 残影爆炸', prob: skillId === 'sk3' ? 1 : 0.15,
      base: { ref: 'finalAtk', scale: bombAtkScale } },
  ];
}

/** Reviewed talent-value multipliers that depend on the selected skill. */
export function skillTalentMultiplier(operatorId, talentName, skillRule) {
  return operatorId === 'char_4145_ulpia' && talentName === '血脉的哺养' && skillRule?.id === 'sk2'
    ? 2 : 1;
}

/**
 * Explicit reviewed special cases. Generic templates never branch on operator
 * ids; a deviation is registered here under its stable selection key.
 */
export const SKILL_SPECIAL_RULES = new Map([
  ['char_4220_kormr:normal', Object.freeze({
    template: SKILL_TEMPLATE.normalDouble,
    rule({ operator, skill, level }) {
      return operator.subProfession === '剑豪' && skill.id === 'normal' && Number(level) === 1
        ? { kind: 'normalDouble', handler: SKILL_TEMPLATE.normalDouble, data: [2, 1], special: 'kormr-normal-double' }
        : null;
    },
  })],
]);

export const SKILL_SPECIAL_CASES = new Map([
  ['char_4146_nymph:sk3', Object.freeze({
    coverage(ctx) {
      const phase = ctx.state.skill.damageType === 'elemental' ? '凋亡爆发期间的元素攻击'
        : ctx.state.skill.damageType === 'arts' ? '未爆发时的法术攻击' : '手动选择的伤害类型';
      return ctx.report('partial', `仅算单目标本体，按${phase}结算。高级配置可切换法术或元素。`, ['不模拟爆发时长和状态切换，不计第二目标、失魂持续元素伤害及 X 模组满层攻速']);
    },
  })],
  ['char_264_f12yin:sk3', Object.freeze({
    intervalHints: ['只算单目标双段主伤，不计推力伤害'],
  })],
  ['char_222_bpipe:sk3', Object.freeze({
    intervalHints: ['每轮三段分别扣防，不计额外目标'],
  })],
  ['char_421_crow:sk2', Object.freeze({
    intervalHints: ['未计入低生命目标的额外攻击力'],
  })],
  ['char_346_aosta:sk2', Object.freeze({
    intervalHints: ['未计入天赋追加的持续伤害'],
  })],
]);

export function skillSpecialCase(key) {
  return SKILL_SPECIAL_CASES.get(key) ?? null;
}

/** Talent rules whose behaviour is interactive or tied to one reviewed talent. */
export const SPECIAL_TALENT_RULES = new Map([
  ['char_4098_vvana', [{
    template: 'talent.arts-bonus',
    name: '燃烛施明',
    attack: 0.08,
    enhanced: 0.09,
    potential: 5,
    shareFeature: 'passives-v2',
  }]],
  ['char_437_mizuki', [{
    template: 'talent.module-scaled-component',
    name: '创伤性癔症',
    moduleType: 'AMB-X',
    baseScale: 0.5,
    scales: { 2: 0.55, 3: 0.6 },
    componentId: 'talent-trauma-arts',
    componentName: '创伤性癔症 · 额外法术伤害',
    damageType: 'arts',
    shareFeature: 'passives-v1',
  }]],
]);

const necrasKillBuff = (percent) => [
  {
    effects: [{
      type: 'attack', mode: 'directPct', value: percent / 100,
      source: `复燃 · 击杀后 10 秒内攻击力 +${percent}%`,
    }],
    omissions: ['按击杀后 10 秒加攻已生效假设；不推断击杀与持续时间，也不计召唤物生成或升级。'],
  },
  {
    effects: [{
      type: 'attack', mode: 'directPct', value: percent / 100,
      source: `复燃 · 击杀后 10 秒内攻击力 +${percent}%`,
    }],
    omissions: ['按击杀后 10 秒加攻已生效假设；不推断击杀与持续时间，也不计召唤物生成或升级。'],
  },
];
const necrasLowHp = (threshold, scale) => ({
  effects: [{
    type: 'damageScale', mode: 'mult', value: scale,
    source: `回光黯淡 · 目标生命低于 ${threshold}% 时伤害倍率 ×${scale}`,
  }],
  omissions: [`按目标生命低于 ${threshold}% 假设；不推断实际生命比例。`],
});

SPECIAL_TALENT_RULES.set('char_450_necras', [
  {
    template: 'talent.conditional-effects',
    name: '复燃',
    applies: panel => panel.module?.type === 'SOC-X' && panel.moduleStage >= 2,
    input: {
      type: 'checkbox',
      key: 'char_450_necras:talent:1:killBuffActive',
      label: '按击杀后 10 秒加攻已生效计入',
      hint: '仅 SOC-X2/X3 有加攻。开启按当前档 +15%/+25% 计入自身攻击力；关闭不计。不推断击杀与持续时间。',
    },
    shareFeature: 'talents-v1',
    base: [{ effects: [] }, { effects: [] }],
    'SOC-X:2': necrasKillBuff(15),
    'SOC-X:3': necrasKillBuff(25),
  },
  {
    template: 'talent.conditional-effects',
    name: '回光黯淡',
    potential: 2,
    input: {
      type: 'checkbox',
      key: 'char_450_necras:talent:2:lowHpTarget',
      label: '按目标生命低于阈值计入',
      hint: '关闭按常态档不计。开启按当前潜能阈值（潜能 1 为 50%，潜能 2 起为 60%）和目标受伤倍率（140%/145%）计入；不推断实际生命比例。',
    },
    shareFeature: 'talents-v1',
    base: [necrasLowHp(50, 1.4), necrasLowHp(60, 1.45)],
  },
]);

SPECIAL_TALENT_RULES.set('char_1043_leizi2', [{
  template: 'talent.skill-attack-scale',
  name: '明断',
  potential: 5,
  shareFeature: 'talents-v1',
  base: [1.07, 1.11],
  'LIB-X:2': [1.11, 1.15],
  'LIB-X:3': [1.13, 1.17],
}]);

const veenEnergyNote = '能量生成与消耗流程未建模；仅按开关假设当前是否拥有转置能量。';
SPECIAL_TALENT_RULES.set('char_4226_veen', [{
  template: 'talent.conditional-effects',
  name: '“在挥刀之前”',
  potential: 5,
  input: {
    type: 'checkbox',
    key: 'char_4226_veen:talent:1:hasEnergy',
    label: '拥有转置能量',
    hint: '开启按拥有转置能量计入攻击力 +10%（潜能 5 +12%）；关闭按未拥有计入攻速 +15。不推断能量生成或消耗。',
  },
  inactiveNote: '按未拥有转置能量计入攻速 +15',
  shareFeature: 'talents-v1',
  base: [
    {
      effects: [{ type: 'attack', mode: 'directPct', value: 0.1, source: '在挥刀之前 · 拥有转置能量，攻击力 +10%' }],
      inactiveEffects: [{ type: 'aspd', mode: 'add', value: 15, source: '在挥刀之前 · 未拥有转置能量，攻速 +15' }],
      omissions: [veenEnergyNote],
    },
    {
      effects: [{ type: 'attack', mode: 'directPct', value: 0.12, source: '在挥刀之前 · 拥有转置能量，攻击力 +12%' }],
      inactiveEffects: [{ type: 'aspd', mode: 'add', value: 15, source: '在挥刀之前 · 未拥有转置能量，攻速 +15' }],
      omissions: [veenEnergyNote],
    },
  ],
}]);

SPECIAL_TALENT_RULES.set('char_4247_oxi', [{
  template: 'talent.conditional-effects',
  name: '绝不妥协',
  potential: 5,
  input: {
    type: 'checkbox',
    key: 'char_4247_oxi:talent:1:idleRamp',
    label: '按停攻后的满档增伤计入',
    hint: '开启按停攻 3 秒后已叠到满档的法术与元素伤害倍率计入；关闭不计。不推算实际停攻时长和每次攻击后的衰减。',
  },
  shareFeature: 'talents-v1',
  base: [15, 18].map(percent => ({
    effects: [
      {
        type: 'damageScale', mode: 'mult', value: 1 + percent / 100, skillDamageType: 'arts',
        source: `绝不妥协 · 法术伤害提升至 ${100 + percent}%`,
      },
      {
        type: 'damageScale', mode: 'mult', value: 1 + percent / 100, skillDamageType: 'elemental',
        source: `绝不妥协 · 元素伤害提升至 ${100 + percent}%`,
      },
    ],
    omissions: [`按停攻后满档 +${percent}% 假设；不推算停攻时长、伤害衰减与灼燃损伤。`],
  })),
}]);

// ---------------------------------------------------------- 2.6 棘刺 · 神经腐蚀
// 棘刺模组天赋的数值假设（按项目维护的校正项）：
// 基础 125（会远程攻击 250）；X2 125/3 层，X3 135/4 层；Δ2 200、Δ3 300，
// 神经损伤爆发期间分别 ×2、×2.5 且类型改为元素。潜能 5 各档 +15（P5/P6）。
function thornsToxin(panel) {
  const add = panel.selectedPotential >= 5 ? 15 : 0;
  const mod = panel.module?.type;
  const stage = panel.moduleStage;
  if (mod === 'LOR-Δ' && stage >= 2) {
    return stage === 2
      ? { base: 200 + add, maxLayers: 1, burstMultiplier: 2 }
      : { base: 300 + add, maxLayers: 1, burstMultiplier: 2.5 };
  }
  if (mod === 'LOR-X' && stage >= 2) {
    return stage === 2
      ? { base: 125 + add, maxLayers: 3, burstMultiplier: 1 }
      : { base: 135 + add, maxLayers: 4, burstMultiplier: 1 };
  }
  return { base: 125 + add, maxLayers: 1, burstMultiplier: 1 };
}
const THORNS_RANGED = {
  type: 'checkbox', key: 'char_293_thorns:talent:1:rangedTarget', label: '目标会远程攻击',
  hint: '勾选按会远程攻击的目标使神经腐蚀每跳伤害加倍；关闭按近战目标。不推断目标攻击方式。',
};
function thornsTickLimit(panel, context) {
  if (context.skillId === 'sk2') {
    const input = thornsCounter(context.skillLevel);
    const count = conditionInputLayers(input, null, context.talentInputs?.[input.key]);
    return Math.min(3 * count, [30,31,32,33,34,35,36,37,38,40][(context.skillLevel ?? 10) - 1]);
  }
  if (['sk1','sk3'].includes(context.skillId)) return Math.floor(context.windowDuration ?? 30);
  return 3;
}
const THORNS_TICKS = {
  type: 'number', key: 'char_293_thorns:talent:1:ticks', label: '神经腐蚀有效跳数',
  hint: '一次中毒 3 秒，每秒 1 跳。窗口默认按全程覆盖估算，反击最多每次 3 跳且不超过技能秒数。按实际有效跳数调整，填 0 关闭。',
  min: 0, max: thornsTickLimit, step: 1, unit: '跳',
};
const THORNS_LAYERS = {
  type: 'number', key: 'char_293_thorns:talent:1:layers', label: '神经腐蚀叠加层数',
  hint: 'X 模组二级最多 3 层、三级最多 4 层；每层使每跳固定伤害按层数线性增加，默认满层。',
  min: 0, max: panel => thornsToxin(panel).maxLayers, step: 1, unit: '层',
};
const THORNS_BURST = {
  type: 'checkbox', key: 'char_293_thorns:talent:1:neuralBurst', label: '目标处于神经损伤爆发期间',
  hint: 'Δ 模组二级变为 2 倍、三级 2.5 倍，且伤害类型改为元素伤害；关闭按普通法术神经腐蚀。不累计神经损伤条。',
};
SPECIAL_TALENT_RULES.set('char_293_thorns', [
  {
    name: '神经腐蚀', template: 'talent.reviewed', shareFeature: 'talents-v1',
    omissions: ['仅按输入的有效跳数汇总，不推算多次攻击刷新、叠层过程或目标移出范围。'],
    evaluate({ panel, inputs, context }) {
      const toxin = thornsToxin(panel);
      const ranged = conditionInputOn(THORNS_RANGED, inputs[THORNS_RANGED.key]);
      const bursting = toxin.burstMultiplier > 1 && conditionInputOn(THORNS_BURST, inputs[THORNS_BURST.key]);
      const ticks = conditionInputLayers(THORNS_TICKS, { max: thornsTickLimit(panel, context) }, inputs[THORNS_TICKS.key]);
      const layers = conditionInputLayers(THORNS_LAYERS, { max: toxin.maxLayers }, inputs[THORNS_LAYERS.key]);
      const missing = [];
      if (!ranged) missing.push('未勾选「目标会远程攻击」，神经腐蚀未按加倍档计入');
      if (toxin.burstMultiplier > 1 && !bursting) missing.push('未勾选「目标处于神经损伤爆发期间」，按普通法术神经腐蚀计入');
      if (!(layers > 0)) return { missing: [...missing, '神经腐蚀叠加层数为 0，未计入神经腐蚀'] };
      if (!(ticks > 0)) return { missing: [...missing, '神经腐蚀有效跳数为 0，未计入神经腐蚀'] };
      return {
        components: [{
          id: 'thorns-neurotoxin', name: '神经腐蚀', kind: 'additional',
          damageType: bursting ? 'elemental' : 'arts',
          base: {
            value: toxin.base * (ranged ? 2 : 1) * layers * (bursting ? toxin.burstMultiplier : 1),
          },
          ...(['sk1','sk2','sk3'].includes(context.skillId)
            ? { trigger: { type: 'explicitCount', count: ticks } }
            : { trigger: { type: 'onAttack' }, hits: ticks }),
        }],
        missing,
      };
    },
  },
  { name: '神经腐蚀', template: 'talent.input-only', input: THORNS_RANGED },
  { name: '神经腐蚀', template: 'talent.input-only', input: THORNS_TICKS },
  {
    name: '神经腐蚀', template: 'talent.input-only', input: THORNS_LAYERS,
    applies: panel => panel.module?.type === 'LOR-X' && panel.moduleStage >= 2,
  },
  {
    name: '神经腐蚀', template: 'talent.input-only', input: THORNS_BURST,
    applies: panel => panel.module?.type === 'LOR-Δ' && panel.moduleStage >= 2,
  },
]);

// ---------------------------------------------------------- 2.6 银灰 · 领袖（X 模组精英/领袖条件倍率）
const eliteLeaderScale = value => [{
  effects: [{
    type: 'attackScale', mode: 'mult', value: value / 100, primaryOnly: true,
    source: `领袖 · 攻击精英与领袖敌人时攻击力提升至 ${value}%`,
  }],
}];
SPECIAL_TALENT_RULES.set('char_172_svrash', [{
  template: 'talent.conditional-effects', name: '领袖', shareFeature: 'talents-v1',
  applies: panel => panel.module?.type === 'LOR-X' && panel.moduleStage >= 2,
  input: {
    type: 'checkbox', key: 'char_172_svrash:talent:1:eliteTarget', label: '目标为精英或领袖敌人',
    hint: 'X 模组二级攻击力提升至 110%，三级攻击力提升至 115%。开启按比例乘本次主击；关闭按普通敌人不计条件倍率。不推断目标类别。',
  },
  base: [{ effects: [] }],
  'LOR-X:2': eliteLeaderScale(110),
  'LOR-X:3': eliteLeaderScale(115),
}]);

// ---------------------------------------------------------- 2.7 艾拉 · “正中靶心”与地雷脆弱
const ELA_LANDMINE = {
  type: 'checkbox', key: 'char_4123_ela:talent:2:landmineAffected', label: '目标受到雷鸣地雷影响',
  hint: '开启按必定触发“正中靶心”，三技能另计目标 35% 脆弱；关闭按技能说明的概率取期望，不计三技能脆弱。不计算地雷实体伤害或其他目标。',
};
SPECIAL_TALENT_RULES.set('char_4123_ela', [{
  name: '“正中靶心”', template: 'talent.reviewed', shareFeature: 'talents-v1',
  evaluate({ context, inputs, panel }) {
    if (context?.skillId !== 'sk3') return {};
    if (!conditionInputOn(ELA_LANDMINE, inputs[ELA_LANDMINE.key])) {
      return { missing: ['未勾选「目标受到雷鸣地雷影响」，未计入三技能的 35% 脆弱效果'] };
    }
    return {
      effects: [{
        type: 'fragile', mode: 'namedMax', value: 0.35, scope: 'all', effectKey: '艾拉三技能 · 地雷脆弱',
        source: '“博萨克风暴” · 目标受雷鸣地雷影响，脆弱 +35%',
      }],
    };
  },
}]);

registerTalentPeriodicRules(SPECIAL_TALENT_RULES);

// ---------------------------------------------------------- 2.7 批 C：新约能天使 / 逻各斯 / 缇缇
const angel2Radio = panel => {
  const p5 = panel.selectedPotential >= 5;
  const x = panel.module?.type === 'GEE-X' && panel.moduleStage >= 2;
  if (x && panel.moduleStage === 3) return { chance: 0.35, scale: p5 ? 2.0 : 1.85 };
  if (x) return { chance: 0.30, scale: p5 ? 1.80 : 1.65 };
  return { chance: 0.25, scale: p5 ? 1.65 : 1.50 };
};
const angel2ShotCap = (_, context) => context?.skillId === 'sk3' ? 5 : 1;
const ANGEL2_SHOTS = num('char_1041_angel2:talent:1:shots', '本轮自身消耗弹药数',
  '每消耗 1 发弹药逐发判定一次 25%/30%/35% 概率（随模组档位变化）的轰击，每次成功造成 150%–200% 攻击力物理伤害。三技能每轮最多 5 发，一、二技能最多 1 发；默认取上限，可调低或填 0。只计自身消耗、当前目标可被选中。', angel2ShotCap, '发');
SPECIAL_TALENT_RULES.set('char_1041_angel2', [
  {
    name: '火力电台', template: 'talent.reviewed', shareFeature: 'talents-v1',
    omissions: ['只计自身消耗弹药且当前目标可被轰炸选中；其他友方耗弹、额外范围目标、回血与五连击段数不重复计入。'],
    evaluate({ panel, inputs, context }) {
      if (context?.skillId === 'normal') return {};
      const data = angel2Radio(panel);
      const shots = tickCount(ANGEL2_SHOTS, inputs[ANGEL2_SHOTS.key], angel2ShotCap(panel, context));
      if (!(shots > 0)) return { missing: ['本轮自身消耗弹药数为 0，未计入火力电台'] };
      return { components: [{
        id: 'angel2-radio-bombard', name: '火力电台', kind: 'additional', damageType: 'physical',
        base: { ref: 'finalAtk', scale: data.scale }, trigger: { type: 'onAttack' }, hits: shots, prob: data.chance,
      }] };
    },
  },
  { name: '火力电台', template: 'talent.input-only', input: ANGEL2_SHOTS },
]);

// 逻各斯：剜魂具辞 +150/165 法伤按目标受法伤时附加，语汇演化按其概率触发。
const LOGOS_DECREE = {
  type: 'checkbox', key: 'char_4133_logos:talent:2:decreeActive', label: '目标处于剜魂具辞效果中',
  hint: '开启按目标法术抗性 -10、受到的法术伤害在攻击倍率后法抗前增加 150 点（潜能 3 起 165 点）计入；关闭不计。不推算 5 秒持续时间。',
};
const LOGOS_BURST = {
  type: 'checkbox', key: 'char_4133_logos:talent:1:necroticBurst', label: '目标处于凋亡损伤爆发期间',
  hint: 'Δ 模组二、三级：开启按目标处于凋亡损伤爆发期间追加 40%/60% 攻击力元素伤害；关闭不计元素追加段（法术额外伤害仍按概率结算）。不推算凋亡损伤积累。',
};
const logosEvolve = panel => {
  const add = panel.selectedPotential >= 5 ? 0.05 : 0;
  const mod = panel.module?.type;
  const stage = panel.moduleStage;
  if (mod === 'CCR-Δ' && stage >= 2) {
    return { chance: stage === 2 ? 0.5 : 0.6, artsScale: 0.60 + add, elementalScale: stage === 2 ? 0.40 : 0.60 };
  }
  if (mod === 'CCR-Y' && stage >= 2) {
    return { chance: 0.4, artsScale: (stage === 2 ? 0.63 : 0.65) + add, elementalScale: 0 };
  }
  return { chance: 0.4, artsScale: 0.60 + add, elementalScale: 0 };
};
const logosDecreeBonus = panel => panel.selectedPotential >= 3 ? 165 : 150;
SPECIAL_TALENT_RULES.set('char_4133_logos', [
  {
    name: '语汇演化', template: 'talent.reviewed', shareFeature: 'talents-v1',
    omissions: ['仅计唯一可选目标为当前目标时的概率期望；Y 模组的第二个随机目标、停顿与模组额外特性未计入；二技能按有效跳数汇总本等级初始倍率单跳参考，沿用单跳口径过滤语汇演化附伤，剜魂具辞按条件保留，未计锁定渐增、重锁、打断与首跳边界，不称实际完整总伤。'],
    evaluate({ panel, inputs }) {
      const data = logosEvolve(panel);
      const components = [{
        id: 'logos-evolution-arts', name: '语汇演化 · 额外法术伤害', kind: 'additional', damageType: 'arts',
        base: { ref: 'finalAtk', scale: data.artsScale }, trigger: { type: 'onAttack' }, hits: 1, prob: data.chance,
      }];
      if (conditionInputOn(LOGOS_DECREE, inputs[LOGOS_DECREE.key])) {
        components.push({
          id: 'logos-evolution-decree', name: '语汇演化 · 剜魂具辞固定加伤', kind: 'additional', damageType: 'arts',
          base: { value: logosDecreeBonus(panel) }, trigger: { type: 'onAttack' }, hits: 1, prob: data.chance,
        });
      }
      const missing = [];
      if (data.elementalScale > 0) {
        if (conditionInputOn(LOGOS_BURST, inputs[LOGOS_BURST.key])) {
          components.push({
            id: 'logos-evolution-elemental', name: '语汇演化 · 凋亡爆发元素伤害', kind: 'additional', damageType: 'elemental',
            base: { ref: 'finalAtk', scale: data.elementalScale }, trigger: { type: 'onAttack' }, hits: 1, prob: data.chance,
          });
        } else {
          missing.push('未勾选「目标处于凋亡损伤爆发期间」，语汇演化未计元素追加段');
        }
      }
      return { components, missing };
    },
  },
  {
    name: '语汇演化', template: 'talent.input-only', input: LOGOS_BURST,
    applies: panel => panel.module?.type === 'CCR-Δ' && panel.moduleStage >= 2,
  },
  {
    name: '剜魂具辞', template: 'talent.reviewed', shareFeature: 'talents-v1',
    omissions: ['按目标已处于剜魂具辞效果中计算；5 秒持续时间与刷新未推算。额外法术伤害对主击按法抗前固定加伤结算，语汇演化追加段另按其概率附固定加伤。'],
    evaluate({ panel, inputs }) {
      if (!conditionInputOn(LOGOS_DECREE, inputs[LOGOS_DECREE.key])) {
        return { missing: ['未勾选「目标处于剜魂具辞效果中」，未计入剜魂具辞的减抗与法术加伤'] };
      }
      const bonus = logosDecreeBonus(panel);
      return { effects: [
        { type: 'resistance', mode: 'flatReduce', value: 10, source: '剜魂具辞 · 目标法术抗性 -10' },
        { type: 'flatDamage', mode: 'add', value: bonus, source: `剜魂具辞 · 目标受到的法术伤害 +${bonus} 点` },
      ] };
    },
  },
  { name: '剜魂具辞', template: 'talent.input-only', input: LOGOS_DECREE },
]);

const titiValues = panel => {
  const p3 = panel.selectedPotential >= 3;
  const x = panel.module?.type === 'INC-X' && panel.moduleStage >= 2;
  if (x && panel.moduleStage === 3) return { nonMoving: p3 ? 0.31 : 0.30, sleeping: p3 ? 0.42 : 0.40 };
  if (x) return { nonMoving: p3 ? 0.21 : 0.20, sleeping: p3 ? 0.37 : 0.35 };
  return { nonMoving: p3 ? 0.16 : 0.15, sleeping: p3 ? 0.32 : 0.30 };
};
const TITI_NONMOVING = {
  type: 'checkbox', key: 'char_4056_titi:talent:1:nonMoving', label: '目标非移动',
  hint: '攻击非移动敌人时每次命中额外造成相当于攻击力 15%–31% 的法术伤害（随潜能与 INC-X 阶位）；关闭不计。不推断目标移动。',
};
const TITI_SLEEPING = {
  type: 'checkbox', key: 'char_4056_titi:talent:1:sleeping', label: '目标处于沉睡',
  hint: '在场时沉睡中的敌人每秒受到相当于攻击力 30%–42% 的法术伤害（随潜能与 INC-X 阶位）；关闭不计。不推断沉睡施加或苏醒。',
};
const TITI_TICKS = num('char_4056_titi:talent:1:ticks', '凝固的时光沉睡有效跳数',
  '沉睡目标每秒 1 跳法伤；按有效跳数（0–30）汇总，默认 30 跳，可调低或填 0。不推算沉睡持续与苏醒并发伤害。', 30, '跳');
SPECIAL_TALENT_RULES.set('char_4056_titi', [
  {
    name: '凝固的时光', template: 'talent.reviewed', shareFeature: 'talents-v1',
    omissions: ['仅按有效跳数汇总非移动附伤与沉睡持续法伤；不计沉睡施加/苏醒并发伤害、攻击范围外目标或二技能倍率提升。'],
    evaluate({ panel, inputs, context }) {
      const values = titiValues(panel);
      const components = [];
      const missing = [];
      if (conditionInputOn(TITI_NONMOVING, inputs[TITI_NONMOVING.key])) {
        components.push(periodic({
          id: 'titi-nonmoving', name: '凝固的时光 · 非移动附伤',
          base: { ref: 'finalAtk', scale: values.nonMoving }, ticks: 1,
        }));
      } else {
        missing.push('未勾选「目标非移动」，未计入凝固的时光的非移动附伤');
      }
      if (conditionInputOn(TITI_SLEEPING, inputs[TITI_SLEEPING.key])) {
        const ticks = tickCount(TITI_TICKS, inputs[TITI_TICKS.key], 30);
        if (ticks > 0) {
          components.push(periodic({
            id: 'titi-sleeping', name: '凝固的时光 · 沉睡持续法伤',
            base: { ref: 'finalAtk', scale: values.sleeping }, ticks,
            absolute: context?.skillId === 'sk1' || context?.skillId === 'sk3',
          }));
        } else {
          missing.push('凝固的时光沉睡有效跳数为 0，未计入沉睡持续法伤');
        }
      } else {
        missing.push('未勾选「目标处于沉睡」，未计入凝固的时光的沉睡持续法伤');
      }
      return { components, missing };
    },
  },
  { name: '凝固的时光', template: 'talent.input-only', input: TITI_NONMOVING },
  { name: '凝固的时光', template: 'talent.input-only', input: TITI_SLEEPING },
  { name: '凝固的时光', template: 'talent.input-only', input: TITI_TICKS },
]);

registerTalentTriggerRules(SPECIAL_TALENT_RULES);

// ---------------------------------------------------------- 2.7 批 F：陈 / 焰尾 / 圣约送葬人 / 焰狐龙梓兰
// 陈自身节弹概率：精英二 20%（潜能 5 为 22%），RPR-X 二级 23%/25%、三级 25%/27%；
// 模组 RPR-X 注记一级仍按基础 20%。其他狙击/远程干员受益不计。
export function chen2SpareshotChance(panel) {
  const x = panel.module?.type === 'RPR-X' && panel.moduleStage >= 2;
  const p5 = panel.selectedPotential >= 5;
  if (x && panel.moduleStage === 3) return p5 ? 0.27 : 0.25;
  if (x) return p5 ? 0.25 : 0.23;
  return p5 ? 0.22 : 0.20;
}
export function ammoTalentRounds(operatorId, skillId, panel) {
  if (operatorId !== 'char_1013_chen2' || !['sk1', 'sk2', 'sk3'].includes(skillId)) return null;
  const probability = chen2SpareshotChance(panel);
  return { name: '节约风气', probability, multiplier: 1 / (1 - probability) };
}
SPECIAL_TALENT_RULES.set('char_1013_chen2', [
  {
    name: '节约风气', template: 'talent.reviewed', shareFeature: 'talents-v1',
    omissions: ['只计自身为弹药类技能时的概率不消耗弹药；其他狙击/远程干员受益属队友增益未计入。按期望攻击次数 = 基础轮数 ÷ (1 − 概率) 放大整次释放，不推算逐发消耗顺序或余弹保底。'],
    evaluate({ panel, context }) {
      if (!['sk1', 'sk2', 'sk3'].includes(context?.skillId)) return {};
      const probability = chen2SpareshotChance(panel);
      const multiplier = 1 / (1 - probability);
      return { note: `节约风气 · 自身弹药类技能攻击时 ${Number((probability * 100).toFixed(2))}% 概率不消耗弹药：整次释放期望攻击次数 ×${Number(multiplier.toFixed(4))}` };
    },
  },
]);

// 闪避后获得一次性强化：下一次攻击额外追加一次普通近战物理伤害
// （按攻击力 × 倍率结算，默认 1.0；SOL-Y 二/三级 1.15/1.20）。
const FLAMTL_COMBO = {
  type: 'checkbox', key: 'char_420_flamtl:talent:1:evadedNextAttack', label: '本次攻击已因闪避变为二连击',
  hint: '触发闪避后下一次攻击变为二连击：追加 1 次普通近战物理伤害；SOL-Y 二/三级时该次攻击力提升至 115%/120%。开启按本次攻击已触发计入；关闭不计。只计当前目标，不推断闪避发生或多次强化攻击。',
};
SPECIAL_TALENT_RULES.set('char_420_flamtl', [
  {
    name: '前锋剑术', template: 'talent.reviewed', shareFeature: 'talents-v1',
    omissions: ['只计当前目标的一次追加普通近战物理伤害；“攻击所有阻挡的敌人”的其他目标不计，不推断闪避触发、多次强化或技能爆发。'],
    evaluate({ panel, inputs, context }) {
      if (context?.skillId === 'sk2') return { missing: ['“红松林”为技能爆发伤害，不消耗“下次攻击”二连击，未计入前锋剑术'] };
      if (!conditionInputOn(FLAMTL_COMBO, inputs[FLAMTL_COMBO.key])) {
        return { missing: ['未勾选「本次攻击已因闪避变为二连击」，未计入前锋剑术'] };
      }
      const y = panel.module?.type === 'SOL-Y' && panel.moduleStage >= 2;
      const scale = y ? (panel.moduleStage === 3 ? 1.2 : 1.15) : 1;
      return {
        components: [{
          id: 'flamtl-combo', name: '前锋剑术 · 二连击', kind: 'additional', damageType: 'physical',
          base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count: 1 }, hits: 1,
        }],
      };
    },
  },
  { name: '前锋剑术', template: 'talent.input-only', input: FLAMTL_COMBO },
]);

// 基础概率 20%（潜能 5 为 23%）、REA-X 二/三级 30%/35%（潜能 5 为 33%/38%），每消耗 1 发弹药额外 +5%。
const excu2BaseChance = panel => {
  const x = panel.module?.type === 'REA-X' && panel.moduleStage >= 2;
  const p5 = panel.selectedPotential >= 5;
  if (x && panel.moduleStage === 3) return p5 ? 0.38 : 0.35;
  if (x) return p5 ? 0.33 : 0.30;
  return p5 ? 0.23 : 0.20;
};
const EXCU2_EXTRA = {
  type: 'checkbox', key: 'char_1032_excu2:talent:1:extraAttack', label: '按受选之人额外攻击计入',
  hint: '攻击时有 20%/23%（潜能 5）几率额外攻击一次（REA-X 二/三级为 30%/35%，潜能 5 33%/38%），技能期间每消耗 1 弹药 +5%，上限 100%。开启按期望额外一击计入；关闭不计。不推断逐击耗弹次序。',
};
const EXCU2_AMMO = {
  ...num('char_1032_excu2:talent:1:ammoConsumed', '技能期间已消耗弹药数', '', 16, '发'),
  get hint() {
    return isCurrentPackage()
      ? '每消耗 1 发弹药额外一击概率 +5%，最高 100%；仅影响单发参考。遗嘱执行、近身铳斗、圣约决裁分别按基础弹量 8、12、16 发截断；当前包圣约决裁整匣逐发计算另按铳弹共感与先耗弹假设重算。'
      : '每消耗 1 发弹药额外一击概率 +5%，最高 100%；仅用于单发参考。遗嘱执行、近身铳斗、圣约决裁分别按基础弹量 8、12、16 发截断；整匣计算另按铳弹共感和有效补弹调整。';
  },
};
const excu2MaxAmmo = skillId => skillId === 'sk1' ? 8 : skillId === 'sk2' ? 12 : skillId === 'sk3' ? 16 : 0;
SPECIAL_TALENT_RULES.set('char_1032_excu2', [
  {
    name: '受选之人', template: 'talent.reviewed', shareFeature: 'talents-v1',
    omissions: ['额外攻击不再耗弹。额外一击按 100% 最终攻击力独立物理结算，不继承仅主击的技能固定穿防（如遗嘱执行 400）。'],
    evaluate({ panel, inputs, context }) {
      if (!conditionInputOn(EXCU2_EXTRA, inputs[EXCU2_EXTRA.key])) {
        return { missing: ['未勾选「按受选之人额外攻击计入」，未计入受选之人'] };
      }
      const cap = excu2MaxAmmo(context?.skillId);
      const consumed = Math.min(cap, tickCount(EXCU2_AMMO, inputs[EXCU2_AMMO.key], EXCU2_AMMO.max));
      const magazine = executorMagazine(context?.skillId, inputs);
      const base = Math.round(excu2BaseChance(panel) * 100);
      // 等差部分逐发 +5 个百分点，封顶后每发只追加一次。额外一击基数相同，可用平均概率。
      let chance = Math.min(100, base + 5 * consumed) / 100;
      if (magazine?.rounds) {
        const start = base + (magazine.costFirst ? 5 : 0);
        const n = Math.min(magazine.rounds, Math.ceil((100 - start) / 5));
        const sum = n * (2 * start + 5 * (n - 1)) / 2 + 100 * (magazine.rounds - n);
        chance = sum / (100 * magazine.rounds);
      }
      const reaX = panel.module?.type === 'REA-X' && panel.moduleStage >= 2;
      const penetration = panel.moduleStage === 3 ? 300 : 150;
      return {
        components: [{
          id: 'excu2-chosen-extra', name: '受选之人 · 额外攻击', kind: 'additional', damageType: 'physical',
          base: { ref: 'finalAtk', scale: 1 }, trigger: { type: 'onHit' }, hits: 1, prob: chance,
          ...(reaX ? { effects: [{ type: 'defPen', mode: 'flat', value: penetration, source: `REA-X ${panel.moduleStage} 级 · 额外一击无视 ${penetration} 防御` }] } : {}),
        }],
      };
    },
  },
  { name: '受选之人', template: 'talent.input-only', input: EXCU2_AMMO,
    applies: (_, context) => !executorMagazine(context.skillId, context.talentInputs)?.rounds },
  { name: '受选之人', template: 'talent.input-only', input: EXCU2_EXTRA },
]);

// 首次开技后最多 50 次强化攻击，精英二倍率 115%（潜能 5 为 120%）；
// 剩余次数 >0 时以该倍率覆盖本次攻击倍率与弹道倍率，本次强化攻击触发后扣减一次计数。
const ORCHD2_FIRST = {
  type: 'checkbox', key: 'char_1048_orchd2:talent:1:firstSkill', label: '已首次开启技能',
  hint: '部署后首次开启技能时，接下来 50 次攻击攻击力提升至 115%（潜能 5 120%），逐击消耗；开启按已首次开启技能计入本次攻击；关闭不计。不推断开技次数或多次攻击消耗顺序。',
};
const ORCHD2_REMAIN = num('char_1048_orchd2:talent:1:remainingAttacks', '强击瓶专家剩余强化攻击次数',
  '首次开技后最多 50 次攻击享受强化，逐击消耗；本次计算按当前攻击是否仍在 50 次内判断（大于 0 时乘本次主击，填 0 不计）。默认按 50 次满收益；多箭/多段技能只按当前已计主击。',
  50, '次');
SPECIAL_TALENT_RULES.set('char_1048_orchd2', [
  {
    name: '强击瓶专家', template: 'talent.reviewed', shareFeature: 'talents-v1',
    omissions: ['只按当前一次攻击的主击判断是否处于前 50 次强化内，不推算 50 次逐击消耗顺序、多箭数量或后续法伤段；ARC-X 只改第二天赋与面板。'],
    evaluate({ panel, inputs }) {
      if (!conditionInputOn(ORCHD2_FIRST, inputs[ORCHD2_FIRST.key])) {
        return { missing: ['未勾选「已首次开启技能」，未计入强击瓶专家'] };
      }
      const remaining = tickCount(ORCHD2_REMAIN, inputs[ORCHD2_REMAIN.key], ORCHD2_REMAIN.max);
      if (!(remaining > 0)) return { missing: ['强击瓶专家剩余强化攻击次数为 0，未计入强击瓶专家'] };
      const scale = panel.selectedPotential >= 5 ? 1.2 : 1.15;
      return {
        effects: [{
          type: 'attackScale', mode: 'mult', value: scale, primaryOnly: true,
          source: `强击瓶专家 · 首次开技后 50 次攻击内，攻击力提升至 ${Math.round(scale * 100)}%`,
        }],
      };
    },
  },
  { name: '强击瓶专家', template: 'talent.input-only', input: ORCHD2_REMAIN },
  { name: '强击瓶专家', template: 'talent.input-only', input: ORCHD2_FIRST },
]);

const shellDamage = percent => ({
  components: [{
    id: 'ceobe-shell', name: `剥壳 · 目标防御力 ${percent}%`, kind: 'additional', damageType: 'arts',
    base: { ref: 'defAfterReduce', scale: percent / 100 }, trigger: { type: 'onHit' }, hits: 1,
  }],
});
const shellLayers = [0, 1, 2, 3, 4, 5];
const shellStage = percent => [percent, percent + 4].map(base => ({
  options: Object.fromEntries(shellLayers.map(layers => [String(layers), shellDamage(base + layers * 5)])),
}));
const hasShellStacks = panel => panel.module?.type === 'CCR-X' && panel.moduleStage >= 2;
SPECIAL_TALENT_RULES.set('char_2013_cerber', [
  {
    template: 'talent.conditional-effects', name: '剥壳', potential: 5, shareFeature: 'talents-v1',
    applies: panel => !hasShellStacks(panel), base: [shellDamage(40), shellDamage(44)],
  },
  {
    template: 'talent.conditional-effects', name: '剥壳', potential: 5, shareFeature: 'talents-v1',
    applies: hasShellStacks,
    input: {
      type: 'select', key: 'char_2013_cerber:talent:1:layers', label: '剥壳 · 连续攻击同一目标',
      default: '5', conservative: '0',
      options: shellLayers.map(layers => ({ value: String(layers), label: layers ? `${layers} 层（+${layers * 5} 个百分点）` : '首击（0 层）' })),
      hint: '按所选层数计算整个窗口，不逐击叠层。取减防后、物理穿透前的目标防御力。',
    },
    'CCR-X:2': shellStage(45), 'CCR-X:3': shellStage(50),
  },
]);

const trainingStage = (percent, speed) => {
  const attack = { type: 'attack', mode: 'directPct', value: percent / 100, source: `严酷训练 · 在场满 30 秒攻击力 +${percent}%` };
  return [{ options: {
    before30: { effects: [] },
    from30: { effects: [attack] },
    from45: { effects: [attack, { type: 'aspd', mode: 'add', value: speed, source: `严酷训练 · 在场满 45 秒攻速 +${speed}` }] },
  } }];
};

SPECIAL_TALENT_RULES.set('char_017_huang', [{
  template: 'talent.conditional-effects', name: '严酷训练', shareFeature: 'talents-v1',
  applies: panel => panel.module?.type === 'CEN-X' && panel.moduleStage >= 2,
  input: {
    key: 'char_017_huang:talent:2:training', type: 'select', label: '在场时间',
    default: 'from45', conservative: 'before30',
    options: [
      { value: 'before30', label: '不足 30 秒' },
      { value: 'from30', label: '满 30 秒，不足 45 秒' },
      { value: 'from45', label: '满 45 秒' },
    ],
    hint: '按当前在场档位计算，不模拟跨档。满 30 秒加攻击，满 45 秒再加攻速。',
  },
  'CEN-X:2': trainingStage(4, 7),
  'CEN-X:3': trainingStage(6, 12),
}]);

const armorStage = (seconds, percent) => [{ effects: [{
  type: 'attack', mode: 'directPct', value: percent / 100,
  source: `战术装甲 · 成功抵挡后 ${seconds} 秒内攻击力 +${percent}%`,
}] }];
SPECIAL_TALENT_RULES.set('char_136_hsguma', [{
  template: 'talent.conditional-effects', name: '战术装甲', shareFeature: 'talents-v1',
  applies: panel => panel.module?.type === 'PRO-Y' && panel.moduleStage >= 2,
  input: {
    key: 'char_136_hsguma:talent:1:guarded', type: 'checkbox', label: '成功抵挡后的加攻生效中',
    hint: '二级为 3 秒内 +20%，三级为 5 秒内 +35%。按当前状态计算，不叠加。',
  },
  'PRO-Y:2': armorStage(3, 20),
  'PRO-Y:3': armorStage(5, 35),
}]);

const emberStage = speed => [{ effects: [{
  type: 'aspd', mode: 'add', value: speed, source: `余烬 · 攻速 +${speed}`,
}] }];
SPECIAL_TALENT_RULES.set('char_350_surtr', [{
  template: 'talent.conditional-effects', name: '余烬', shareFeature: 'talents-v1',
  applies: panel => panel.module?.type === 'AFT-Y' && panel.moduleStage >= 2,
  input: {
    key: 'char_350_surtr:talent:2:ember', type: 'checkbox', label: '处于余烬状态',
    hint: '二级攻速 +20，三级 +30。按所选窗口全程生效估算，不推演退场。',
  },
  'AFT-Y:2': emberStage(20),
  'AFT-Y:3': emberStage(30),
}]);
