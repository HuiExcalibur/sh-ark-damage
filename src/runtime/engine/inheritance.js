const ATTACK_BASE_TYPES = new Set(['attackScale', 'attackAddition', 'flatDamage']);
const BASIS_REPLACED_TYPES = new Set(['attack', ...ATTACK_BASE_TYPES]);

/** 独立附伤与浮游单元共享属性、抗性、乘区，但不继承主击的倍率与附加项。 */
export function inheritedByAdditionalDamage(effect) {
  return Boolean(effect) && !effect.primaryOnly
    && !ATTACK_BASE_TYPES.has(effect.type);
}

/** 独立技能段保留攻击属性等乘区，由调用方注入自己的攻击倍率。 */
export function inheritedBySkillSegment(effect) {
  return Boolean(effect) && !effect.primaryOnly
    && effect.type !== 'flatDamage' && effect.type !== 'attackAddition';
}

/** 独立基数替换最终攻击力，因此不再继承攻击属性四则运算及主击基础项。 */
export function replacedByBasis(effect) {
  return BASIS_REPLACED_TYPES.has(effect?.type);
}
