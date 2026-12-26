/**
 * 统一效果协议：所有模块（内置模块、模式适配器、外部 JSON 模块）都输出
 * 同一种效果数组。数值采用「引擎单位」：百分比/比例用小数，倍率用因子，
 * 攻速用点，间隔用秒。UI 里用户填的百分比由模块编译器负责换算。
 */

import { DAMAGE_TYPES, SCOPES } from './consts/damage.js';

export { DAMAGE_TYPES, SCOPES };

export const DAMAGE_TYPE_LABELS = {
  physical: '物理',
  arts: '法术',
  true: '真实',
  elemental: '元素',
};

export const SCOPE_LABELS = {
  all: '通用',
  physical: '物理',
  arts: '法术',
  true: '真实',
  elemental: '元素',
};

export const DEFAULT_FRAGILE_EFFECT_KEY = '脆弱';

export const MAX_EFFECT_COUNT = 200;

const UNITS = {
  point: '点',
  ratio: '比例（0.5 = +50%）',
  factor: '倍率因子（1.2 = ×1.2）',
  second: '秒',
  speed: '攻速点',
};

/**
 * 增伤来源分组是工具约定，不是已确认的游戏通用增伤桶。
 * 同组比例相加，不同组相乘；independent 表示每条效果各自成为一个组。
 */
export const DAMAGE_INCREASE_GROUPS = Object.freeze([
  { key: 'common', label: '通用增伤组', hint: '同组相加；与天赋、技能、模组等来源组相乘。' },
  { key: 'talent', label: '天赋/特性组', hint: '同组相加，用于天赋、分支特性等天赋来源。' },
  { key: 'skill', label: '技能增伤组', hint: '同组相加，用于技能自身提供的增伤。' },
  { key: 'module', label: '模组/装备组', hint: '同组相加，用于模组、装备或藏品提供的增伤。' },
  { key: 'mode', label: '模式增伤组', hint: '同组相加，用于玩法模式提供的增伤。' },
  { key: 'independent', label: '独立（每行相乘）', hint: '每一条效果各自成为一个增伤组，逐行相乘。' },
]);

export const DEFAULT_DAMAGE_INCREASE_GROUP = 'common';

const DAMAGE_INCREASE_GROUP_LABELS = new Map(DAMAGE_INCREASE_GROUPS.map((item) => [item.key, item.label]));

export function normalizeDamageIncreaseGroup(value) {
  const key = typeof value === 'string' ? value.trim().slice(0, 60) : '';
  return key || DEFAULT_DAMAGE_INCREASE_GROUP;
}

export function damageIncreaseGroupLabel(key) {
  return DAMAGE_INCREASE_GROUP_LABELS.get(key) ?? `自定义组：${key}`;
}

/**
 * type（效果类型）× mode（结算方式）。
 * 这是 UI、远程 JSON 校验、文档生成与引擎共用的唯一来源。
 */
export const EFFECT_SCHEMA = {
  attack: {
    label: '攻击力',
    summary: '进入属性四则运算的攻击力修饰器，或最终伤害段的倍率。',
    modes: {
      directAdd: { label: '直接加算', unit: 'point', unitText: UNITS.point, note: '加到基础攻击力上' },
      directPct: { label: '直接乘算', unit: 'ratio', unitText: UNITS.ratio, note: '与同类相加，例如 0.5 = 攻击力 +50%' },
      finalAdd: { label: '最终加算', unit: 'point', unitText: UNITS.point, note: '直接乘算后加上的固定攻击（鼓舞）' },
      finalMult: { label: '最终乘算', unit: 'factor', unitText: UNITS.factor, note: '因子相乘；负因子按 +1 修正' },
    },
  },
  attackScale: {
    label: '攻击力倍率',
    summary: '本次伤害的「相当于攻击力 X%」倍率，与技能基础倍率相乘。',
    modes: {
      mult: { label: '倍率提升（乘算）', unit: 'factor', unitText: UNITS.factor, note: '多个来源逐次相乘，合并后下限 0' },
    },
  },
  attackAddition: {
    label: '原生附加攻击',
    summary: '原生 AttackInfo 的 atkAddition；只有攻击力倍率大于 0 时才加入基本伤害。',
    modes: {
      add: { label: '加算', unit: 'point', unitText: UNITS.point, note: '攻击倍率为 0 时不生效，例如 +100 点' },
    },
  },
  flatDamage: {
    label: '工具固定基数',
    summary: '计算器自身的抗性前固定基数（扩展），不依赖攻击力倍率；用于固定直接附伤，不等同于原生 atkAddition。',
    modes: {
      add: { label: '固定基数', unit: 'point', unitText: UNITS.point, note: '直接加入基本伤害，不经过原生攻击倍率门控' },
    },
  },
  damageScale: {
    label: '伤害倍率',
    summary: '技能/机制自带的伤害倍率；在抗性与 5% 保底之后结算。',
    modes: {
      mult: { label: '倍率提升（乘算）', unit: 'factor', unitText: UNITS.factor, note: '多个来源相乘' },
    },
  },
  damageIncrease: {
    label: '同组增伤（工具分组）',
    summary: '攻击方增伤：同一 groupKey 内比例相加，不同组相乘。它是便于建模的分组输入，不是原生通用增伤桶。',
    modes: {
      add: { label: '组内加算', unit: 'ratio', unitText: UNITS.ratio, note: '同 groupKey 相加后 ×(1 + 组内和)；0.2 = +20%，不同组相乘' },
    },
  },
  aspd: {
    label: '攻击速度',
    summary: '攻击速度点数，与 100 相加后参与攻击间隔计算。',
    modes: {
      add: { label: '加算', unit: 'speed', unitText: UNITS.speed, note: '例如 15 = 攻击速度 +15' },
    },
  },
  interval: {
    label: '攻击间隔变化',
    summary: '先加固定秒数，再应用直接乘算与最终乘算，最后按攻速和帧率结算。',
    modes: {
      add: { label: '加算', unit: 'second', unitText: UNITS.second, note: '例如 -0.11 = 间隔缩短 0.11 秒' },
      directPct: { label: '直接乘算', unit: 'ratio', unitText: UNITS.ratio, note: '同类相加，例如 -0.6 = 间隔缩短 60%' },
      finalMult: { label: '最终乘算', unit: 'factor', unitText: UNITS.factor, note: '独立相乘，例如 0.6 = 间隔变为 60%' },
    },
  },
  defPen: {
    label: '防御穿透',
    summary: '攻击方对目标防御力的穿透。',
    modes: {
      flat: { label: '固定穿透', unit: 'point', unitText: UNITS.point, note: '先减固定穿透，再乘 (1 − 百分比穿透)' },
      pct: { label: '百分比穿透', unit: 'ratio', unitText: UNITS.ratio, note: '0.3 = 30% 穿透' },
    },
  },
  resPen: {
    label: '法抗穿透',
    summary: '攻击方对目标法术抗性的穿透。',
    modes: {
      flat: { label: '固定穿透', unit: 'point', unitText: UNITS.point, note: '先减固定穿透，再乘 (1 − 百分比穿透)' },
      pct: { label: '百分比穿透', unit: 'ratio', unitText: UNITS.ratio, note: '0.3 = 30% 穿透' },
    },
  },
  defense: {
    label: '目标防御力',
    summary: '目标防御力的基础值、削减与穿透前处理。',
    modes: {
      base: { label: '基础值', unit: 'point', unitText: UNITS.point, note: '目标面板防御力；多个模块会相加' },
      flatReduce: { label: '固定削减', unit: 'point', unitText: UNITS.point, note: '先减固定削减' },
      pctReduce: { label: '百分比削减', unit: 'ratio', unitText: UNITS.ratio, note: '再乘 (1 − 削减比例)' },
    },
  },
  resistance: {
    label: '目标法术抗性',
    summary: '目标法术抗性的基础值、削减与穿透前处理。',
    modes: {
      base: { label: '基础值', unit: 'point', unitText: UNITS.point, note: '0–100 的目标面板法抗' },
      flatReduce: { label: '固定削减', unit: 'point', unitText: UNITS.point, note: '先减固定削减' },
      pctReduce: { label: '百分比削减', unit: 'ratio', unitText: UNITS.ratio, note: '再乘 (1 − 削减比例)' },
    },
  },
  elementResistance: {
    label: '目标元素伤害抗性（EpDamageResistance）',
    summary: '主伤害路径 CalculateDamageInternal 使用的元素抗性（0–100）；旧字段名保留兼容。',
    modes: {
      base: { label: '基础值', unit: 'point', unitText: UNITS.point, note: '对应原生 EpDamageResistance' },
      flatReduce: { label: '固定削减', unit: 'point', unitText: UNITS.point, note: '固定削减' },
      pctReduce: { label: '百分比削减', unit: 'ratio', unitText: UNITS.ratio, note: '百分比削减' },
    },
  },
  elementDirectResistance: {
    label: '目标元素抗性（EpResistance）',
    summary: '另一个原生属性，供 CalculateElementDamage 路径使用；当前元素伤害主路径不使用，保留独立字段避免串用。',
    modes: {
      base: { label: '基础值', unit: 'point', unitText: UNITS.point, note: '对应原生 EpResistance，不参与当前元素伤害主路径' },
      flatReduce: { label: '固定削减', unit: 'point', unitText: UNITS.point, note: '固定削减' },
      pctReduce: { label: '百分比削减', unit: 'ratio', unitText: UNITS.ratio, note: '百分比削减' },
    },
  },
  fragile: {
    label: '脆弱 / 受伤提升',
    summary: '目标「受到伤害提升」。工具约定：同 effectKey + scope 取最高，不同名/不同 scope 相乘；具体 Buff 的覆盖与叠乘仍需逐模板核对。',
    modes: {
      namedMax: { label: '同名取最高，异名相乘（工具约定）', unit: 'ratio', unitText: UNITS.ratio, note: '0.4 = 受到伤害 +40%；需提供 effectKey 与 scope；不是已确认的原生通用规则' },
    },
  },
  damageReduction: {
    label: '目标最终减伤',
    summary: '一个效果表示一个独立减伤来源；各来源分别乘 (1 − 减伤)，不是先求和。',
    modes: {
      final: { label: '逐来源最终乘区', unit: 'ratio', unitText: UNITS.ratio, note: '0.2 = 该来源使伤害 −20%；多来源连乘' },
    },
  },
};

/** 供 JSON 协议文档 / 校验使用的扁平表。 */
export const EFFECT_MODE_INDEX = Object.freeze(
  Object.fromEntries(
    Object.entries(EFFECT_SCHEMA).flatMap(([type, def]) =>
      Object.entries(def.modes).map(([mode, modeDef]) => [`${type}.${mode}`, { type, mode, ...modeDef }]),
    ),
  ),
);

export function isKnownEffectType(type) {
  return Object.prototype.hasOwnProperty.call(EFFECT_SCHEMA, type);
}

export function isKnownEffectMode(type, mode) {
  return Boolean(EFFECT_SCHEMA[type]?.modes?.[mode]);
}

function finiteOrNull(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function clipText(value, max = 120) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * 裸计划（未经 normalizeEffect 规范化）的脆弱聚合键兼容：
 * 仅按 effectKey → source → 默认「脆弱」回退，不改变 normalizeEffect 的 name 优先语义。
 */
export function resolveFragileEffectKey(effect) {
  return effect.effectKey || effect.source || DEFAULT_FRAGILE_EFFECT_KEY;
}

/**
 * 校验并规范化一条效果。返回 null 代表无法识别（调用方决定警告还是拒绝）。
 * 注意：此函数不会做语义 clamp。
 */
export function normalizeEffect(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const type = String(raw.type ?? '');
  const mode = String(raw.mode ?? '');
  if (!isKnownEffectMode(type, mode)) return null;
  const value = finiteOrNull(raw.value);
  if (value === null) return null;

  const effect = { type, mode, value };
  const source = raw.source ?? raw.label ?? raw.name;
  effect.source = source == null || String(source).trim() === ''
    ? `${EFFECT_SCHEMA[type].label} · ${EFFECT_SCHEMA[type].modes[mode].label}`
    : clipText(source, 100);

  if (raw.id != null) effect.id = clipText(raw.id, 80);

  if (raw.skillDamageType != null) {
    if (!DAMAGE_TYPES.includes(raw.skillDamageType)) return null;
    effect.skillDamageType = raw.skillDamageType;
  }
  for (const key of ['independent', 'primaryOnly']) {
    if (raw[key] == null) continue;
    if (typeof raw[key] !== 'boolean') return null;
    effect[key] = raw[key];
  }

  if (type === 'fragile') {
    effect.effectKey = clipText(raw.effectKey ?? raw.name ?? raw.source ?? DEFAULT_FRAGILE_EFFECT_KEY, 60)
      || DEFAULT_FRAGILE_EFFECT_KEY;
    effect.scope = SCOPES.includes(raw.scope) ? raw.scope : 'all';
  }
  if (type === 'damageIncrease' && raw.groupKey != null && String(raw.groupKey).trim() !== '') {
    effect.groupKey = clipText(raw.groupKey, 60);
  }
  return effect;
}

/** 统一带默认值的对象读取；供 adapter 与外部数据使用。 */
export function normalizeEffectArray(rawList, { limit = MAX_EFFECT_COUNT } = {}) {
  if (!Array.isArray(rawList)) return { effects: [], skipped: ['effects 不是数组'] };
  const effects = [];
  const skipped = [];
  for (const raw of rawList.slice(0, limit)) {
    const normalized = normalizeEffect(raw);
    if (normalized) effects.push(normalized);
    else skipped.push(`无法识别效果：${JSON.stringify(raw).slice(0, 100)}`);
  }
  if (rawList.length > limit) skipped.push(`效果超过 ${limit} 条，其余已忽略`);
  return { effects, skipped };
}
