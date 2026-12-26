/**
 * 技能整匣弹药专属静态规则；只保存声明与查找，不参与计算。
 * 键为 `${operatorId}:${skillId}`，重复键在构建时直接拒绝。
 */
export function createSkillAmmoRules(entries) {
  const rules = Object.create(null);
  const seen = new Set();
  for (const [key, rule] of entries) {
    if (seen.has(key)) throw new Error(`技能弹药规则重复：${key}`);
    seen.add(key);
    rules[key] = Object.freeze({ ...rule });
  }
  return Object.freeze(rules);
}

const EXCU2_S3_MAGAZINE = Object.freeze({
  baseRounds: 16,
  extraInput: Object.freeze({
    type: 'number',
    key: 'char_1032_excu2:skill:sk3:laterano',
    label: '铳弹共感额外弹量',
    min: 0,
    max: 4,
    step: 1,
    unit: '发',
    hint: '每有一名拉特兰干员在场，弹药上限 +1 发，最多 4 发；整匣按 16 加额外弹量逐发结算。',
  }),
  costFirstInput: Object.freeze({
    type: 'checkbox',
    key: 'char_1032_excu2:skill:sk3:costFirst',
    label: '假设首发先耗弹再判定追加攻击',
    hint: '判定顺序待核实。开启按先耗弹再判定（首发计入 1 层叠攻与追加概率），关闭按先判定后耗弹（首发 0 层、基础概率）。',
  }),
  perStackAtkPct: Object.freeze([3, 3, 3, 4, 4, 4, 5, 5, 5, 6]),
  endScale: Object.freeze([2, 2, 2, 2, 2, 2, 2, 2, 2, 2.5]),
  maxStacksKey: 'char_1032_excu2:skill:sk3:maxStacks',
  ammoConsumedKey: 'char_1032_excu2:talent:1:ammoConsumed',
});

export const SKILL_AMMO_RULES = createSkillAmmoRules([
  ['char_4194_rmixer:sk3', {
    counterMagazineRounds: 30,
    manualTimeNote: '受击反击不按攻击间隔，整匣实际耗时需手填',
  }],
  ['char_4193_lemuen:sk2', {
    manualTimeNote: '瞄准狙击不受攻击间隔影响，整匣实际耗时需手填',
  }],
  ['char_4193_lemuen:sk3', {
    manualTimeNote: '每0.5秒耗弹锁定后轰炸，不按攻击间隔，整匣实际耗时需手填',
  }],
  ['char_1032_excu2:sk3', {
    magazine: EXCU2_S3_MAGAZINE,
  }],
  ['char_2027_wang:sk3', {
    incompleteNote: '当前只计手动放置的一枚棋子触发一次伤害；棋子数量不是攻击次数，不能据此计算整匣总伤和整匣 DPS。',
    independentReference: true,
  }],
  ['char_4226_veen:sk3', {
    incompleteNote: '当前只计所选的一次弹射和实际有效命中次数；储存与转置能量分别消耗 1 发和 3 发弹药，不能据此推出整匣轮数、总伤或 DPS。',
  }],
]);

export function skillAmmoRule(operatorId, skillId) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string') return null;
  const key = `${operatorId}:${skillId}`;
  return Object.hasOwn(SKILL_AMMO_RULES, key) ? SKILL_AMMO_RULES[key] : null;
}
