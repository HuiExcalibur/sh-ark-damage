import {
  DAMAGE_TYPES, DAMAGE_TYPE_LABELS, DAMAGE_INCREASE_GROUPS, DEFAULT_DAMAGE_INCREASE_GROUP,
} from '../engine/effect-schema.js';

/**
 * 「攻击力收益 & 倍率乘区」模块的行编辑器类型。
 * 属于应用状态的表单描述：用户友好单位在这里编译成统一效果 JSON，不让引擎读取编辑器元数据。
 */

export const BUFF_TYPES = {
  atkPct: {
    label: '攻击力 · 直接乘算',
    menuLabel: '攻击力 +%',
    unit: '%',
    defaultValue: 50,
    step: 1,
    help: '与同类相加（直接乘算桶）。1000 基础攻击力吃两个 +50% → 2000，不是 2250。',
    toEffect: (value) => ({ type: 'attack', mode: 'directPct', value: value / 100 }),
  },
  atkFlat: {
    label: '攻击力 · 直接加算',
    menuLabel: '攻击力 +固定值',
    unit: '点',
    defaultValue: 50,
    step: 1,
    help: '加到基础攻击力上，之后一起吃直接乘算。',
    toEffect: (value) => ({ type: 'attack', mode: 'directAdd', value }),
  },
  atkFinalFlat: {
    label: '攻击力 · 最终加算',
    menuLabel: '最终加算 +固定值',
    unit: '点',
    defaultValue: 100,
    step: 1,
    help: '直接乘算完成后才加上的固定攻击力，例如空 / 浊心斯卡蒂的鼓舞。',
    toEffect: (value) => ({ type: 'attack', mode: 'finalAdd', value }),
  },
  atkFinalMult: {
    label: '攻击力 · 最终乘算',
    menuLabel: '最终乘算 ×倍率',
    unit: '×',
    defaultValue: 1.1,
    step: 0.01,
    help: '属性修饰器的最终乘算因子，例：0.3 = ×0.3。负因子按 +1 修正（-0.7 → 0.3）。',
    toEffect: (value) => ({ type: 'attack', mode: 'finalMult', value }),
  },
  atkScaleMult: {
    label: '攻击力倍率提升',
    menuLabel: '攻击力倍率 ×倍率',
    unit: '×',
    defaultValue: 1.2,
    step: 0.01,
    help: '「攻击力提升至 120%」是本次伤害的攻击力倍率 ×1.2；多个来源相乘。',
    toEffect: (value) => ({ type: 'attackScale', mode: 'mult', value }),
  },
  damageScaleMult: {
    label: '伤害倍率提升',
    menuLabel: '伤害倍率 ×倍率',
    unit: '×',
    defaultValue: 1.2,
    step: 0.01,
    help: '抗性后伤害再乘的倍率，例如「造成的伤害变为 1.2 倍」。',
    toEffect: (value) => ({ type: 'damageScale', mode: 'mult', value }),
  },
  damageIncrease: {
    label: '同组增伤（按来源组相加）',
    menuLabel: '同组增伤 +%',
    unit: '%',
    defaultValue: 20,
    step: 1,
    grouped: true,
    groupOptions: DAMAGE_INCREASE_GROUPS,
    defaultGroupKey: DEFAULT_DAMAGE_INCREASE_GROUP,
    help: '同一来源组内相加为 (1 + Σ)，不同组相乘。分组是工具建模选项，不是已确认的原生通用桶；独立倍率请用「伤害倍率」。',
    toEffect: (value) => ({ type: 'damageIncrease', mode: 'add', value: value / 100 }),
  },
  aspd: {
    label: '攻击速度',
    menuLabel: '攻击速度 +点',
    unit: '点',
    defaultValue: 30,
    step: 1,
    help: '直接加在 100 攻击速度上；实际间隔 = 基础间隔 ÷ (攻速 ÷ 100)，再按逻辑帧取整。',
    toEffect: (value) => ({ type: 'aspd', mode: 'add', value }),
  },
};

// 将触发方式、基数和伤害类型编码在已有的行类型中，保留旧版表单结构。
for (const trigger of ['onHit', 'onAttack']) {
  const frequency = trigger === 'onHit' ? '每主命中' : '每轮';
  for (const damageType of DAMAGE_TYPES) {
    for (const base of ['finalAttack', 'fixed']) {
      const relative = base === 'finalAttack';
      const label = `${DAMAGE_TYPE_LABELS[damageType]}附伤 · ${frequency} · ${relative ? '攻击力%' : '固定值'}`;
      BUFF_TYPES[`extra_${damageType}_${trigger}_${base}`] = {
        label,
        menuLabel: label,
        group: trigger === 'onHit' ? '附伤 · 每次主命中' : '附伤 · 每轮攻击',
        unit: relative ? '%' : '点',
        defaultValue: relative ? 60 : 500,
        step: relative ? 0.1 : 1,
        help: `${frequency}触发一次，按${relative ? '最终攻击力的百分比' : '固定数值'}独立结算。附伤不会触发其他附伤。`,
        toComponent: (value, { id, name }) => ({
          id, name, kind: 'additional', damageType,
          base: relative ? { ref: 'finalAtk', scale: value / 100 } : { value },
          trigger: { type: trigger }, hits: 1,
        }),
      };
    }
  }
}

export function isDamageComponentType(type) {
  return typeof BUFF_TYPES[type]?.toComponent === 'function';
}

export const BUFF_TYPE_ORDER = Object.keys(BUFF_TYPES);

export const BUFF_TEMPLATES = [
  { type: 'atkPct', label: '攻击力 +50%', value: 50 },
  { type: 'atkScaleMult', label: '攻击力提升至 120%', value: 1.2 },
  { type: 'aspd', label: '攻击速度 +30', value: 30 },
  {
    type: 'damageIncrease', label: '同组增伤 +20%', value: 20,
    groupKey: DEFAULT_DAMAGE_INCREASE_GROUP,
  },
  { type: 'atkFinalFlat', label: '鼓舞 +200 攻击', value: 200 },
  { type: 'extra_arts_onHit_finalAttack', label: '每次主命中 · 法术附伤', value: 60 },
  { type: 'extra_true_onAttack_fixed', label: '每轮 · 固定真伤', value: 500 },
];
