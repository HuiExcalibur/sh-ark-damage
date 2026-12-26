/**
 * Reviewed stamina (坚忍) talent specs. Each spec is passed through the
 * existing compileSpecials/compileSpecTalent flow, which builds base, module
 * and potential tiers and verifies module-panel text against the talent text.
 *
 * A parsed tier is:
 *   { stat: 'attack' | 'aspd', maxBonus, lossThreshold, atCapBonus }
 * where maxBonus is +% attack or flat ASPD, lossThreshold is the lost-HP
 * percentage that reaches the maximum, and atCapBonus is extra +% attack
 * granted at the maximum (currently only 斩业星熊's X module).
 */

export const STAMINA_TEMPLATE = 'talent.stamina-stat';

const number = (text, pattern, label) => {
  const match = pattern.exec(text);
  if (!match) throw Error(`${label}：无法从原文解析数值（${text.slice(0, 80)}）`);
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) throw Error(`${label}：数值异常`);
  return value;
};
const optionalNumber = (text, pattern) => {
  const match = pattern.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value >= 0 ? value : null;
};

const staminaInput = {
  type: 'number',
  key: 'lostHpPercent',
  label: '已损失生命',
  hint: '按自身已损失生命百分比线性计入坚忍，达到所选版本的原文门槛后封顶。默认按满收益（100% 已损失生命，即满加成）；改为 0 可关闭收益。仅计攻击力/攻击速度，同文本的防御、法术抗性、技力回复等不参与伤害。',
  unit: '%',
  min: 0,
  max: 100,
  step: 1,
  default: 100,
};

/** Parse one reviewed stamina talent text (potential annotations are removed). */
export const parseStaminaTalent = text => {
  const normalized = text.replace(/（\+\d+(?:\.\d+)?%?）/g, '');
  const lossThreshold = number(normalized, /损失(\d+)%生命值时(?:达到|达)最大加成/, '坚忍门槛');
  if (!(lossThreshold > 0) || lossThreshold > 100) throw Error('坚忍门槛异常');
  const aspdBonus = optionalNumber(normalized, /最高\+(\d+)攻击速度/);
  const attackBonus = optionalNumber(normalized, /(?:最高\+)?(\d+)%攻击力的坚忍/);
  if ((aspdBonus === null) === (attackBonus === null)) {
    throw Error('坚忍伤害属性不唯一或缺失');
  }
  const bonus = attackBonus ?? aspdBonus;
  if (!(bonus > 0)) throw Error('坚忍加成数值异常');
  const atCapBonus = optionalNumber(normalized, /达到最大加成时，攻击力额外\+(\d+)[%％]/) ?? 0;
  if (atCapBonus > 0 && attackBonus === null) throw Error('坚忍满加成额外项缺少攻击力属性');
  return {
    stat: attackBonus !== null ? 'attack' : 'aspd',
    maxBonus: bonus,
    lossThreshold,
    atCapBonus,
  };
};

const stamina = (operator, talent) => ({
  operator,
  talent,
  input: staminaInput,
  parse: parseStaminaTalent,
});

export const STAMINA_SPECS = [
  stamina('赫拉格', '月盈星亏'),
  stamina('宴', '认真模式'),
  stamina('赤冬', '信影流·羽飞'),
  stamina('火龙S黑角', '坚韧'),
  stamina('摩根', '沸血先锋'),
  stamina('左乐', '秉烛照影'),
  stamina('斩业星熊', '鬼之架势'),
];

/** Assign the runtime template after compileSpecials has compiled each spec. */
export const withStaminaTemplate = rule => ({ ...rule, template: STAMINA_TEMPLATE });

/** Optional factory; pass build-passives' compileSpecials as `compile`. */
export function compileStaminaSpecials(operators, compile) {
  if (typeof compile !== 'function') throw Error('缺少 compileSpecials 函数');
  return compile(operators, STAMINA_SPECS).map(({ id, rule }) => ({
    id,
    rule: withStaminaTemplate(rule),
  }));
}
