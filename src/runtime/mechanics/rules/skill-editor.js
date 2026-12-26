export const DEFAULT_OPERATOR_ID = 'char_103_angel';

/**
 * 技能字段专属提示的冻结静态声明：按 `${operatorId}:${skillId}` 索引，
 * 值为提示键（attackScale/windowDuration/stagedAttack）到提示文案的映射。
 * 仅保存声明与查找，由 resolveSkillFields 装配为 ui.fieldHints，不参与计算。
 */
export const SKILL_FIELD_HINTS = Object.freeze({
  'char_4082_qiubai:sk2': Object.freeze({
    attackScale: '手调「攻击力倍率」仅作用于开场法击与收尾物击参考段，持续普攻窗口按技能档位加攻与固定倍率 1 结算。',
  }),
  'char_1050_chen3:sk2': Object.freeze({
    attackScale: '手调「攻击力倍率」仅作用于开场十连斩参考段，持续窗口普攻按技能档位加攻与固定倍率 1 结算。',
  }),
  'char_1044_hsgma2:sk3': Object.freeze({
    windowDuration: '窗口代表关闭前观测上限（关闭前窗口）；关闭时点小于 32 且本窗口不小于关闭时点时，按关闭前窗口 + 关闭后 11 秒四连击追加结算，合计可超过 32 秒；默认 32 仅按原窗口二连击计算。',
  }),
  'char_017_huang:sk3': Object.freeze({
    stagedAttack: '下方技能参数仅覆盖末段爆炸，切割加攻按技能等级计算。外部加攻对全部命中生效。',
  }),
});

export function skillFieldHints(operatorId, skillId) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string') return undefined;
  const key = `${operatorId}:${skillId}`;
  return Object.hasOwn(SKILL_FIELD_HINTS, key) ? SKILL_FIELD_HINTS[key] : undefined;
}

const HIT_FIELDS = Object.freeze(['hitsPerAttack']);

/**
 * 条件输入变化时需要从技能等级重算结果同步的字段声明：
 * 按 `${operatorId}:${skillId}` 索引，exact 匹配完整输入键，prefix 匹配输入键前缀。
 */
export const SKILL_INPUT_SYNC_RULES = Object.freeze({
  'char_1014_nearl2:sk3': Object.freeze({
    exact: Object.freeze({
      'char_1014_nearl2:skill:sk3:blockedBySelf': Object.freeze(['damageType']),
    }),
  }),
  'char_4182_oblvns:sk2': Object.freeze({
    prefix: 'char_4182_oblvns:skill:sk2:',
    fields: Object.freeze(['damageType', 'selfAtkPct', 'selfAspd', 'hitsPerAttack']),
  }),
  'char_4182_oblvns:sk3': Object.freeze({
    prefix: 'char_4182_oblvns:skill:sk3:',
    fields: Object.freeze(['hitsPerAttack', 'attackScale']),
  }),
  'char_4247_oxi:sk3': Object.freeze({
    prefix: 'char_4247_oxi:skill:sk3:',
    fields: Object.freeze(['damageType']),
  }),
  'char_2024_chyue:sk1': Object.freeze({
    exact: Object.freeze({ 'char_2024_chyue:skill:sk1:maxCharged': HIT_FIELDS }),
  }),
  'char_2024_chyue:sk3': Object.freeze({
    exact: Object.freeze({ 'char_2024_chyue:skill:sk3:transformed': HIT_FIELDS }),
  }),
  'char_4098_vvana:sk1': Object.freeze({
    exact: Object.freeze({ 'char_4098_vvana:skill:sk1:charged': HIT_FIELDS }),
  }),
  'char_4121_zuole:sk1': Object.freeze({
    exact: Object.freeze({ 'char_4121_zuole:skill:sk1:extraAttacks': HIT_FIELDS }),
  }),
});

export function skillInputSyncFields(operatorId, skillId, inputKey) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string' || typeof inputKey !== 'string') return undefined;
  const key = `${operatorId}:${skillId}`;
  if (!Object.hasOwn(SKILL_INPUT_SYNC_RULES, key)) return undefined;
  const rule = SKILL_INPUT_SYNC_RULES[key];
  if (rule.exact && Object.hasOwn(rule.exact, inputKey)) return rule.exact[inputKey];
  if (rule.prefix && inputKey.startsWith(rule.prefix)) return rule.fields;
  return undefined;
}
