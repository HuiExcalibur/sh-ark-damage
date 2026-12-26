/**
 * 技能逐轮推进静态规则；只保存声明与查找，不参与计算。
 * 键为 `${operatorId}:${skillId}`，application/模板仅按键查询。
 */
const SKILL_PROGRESSION_RULES = Object.freeze({
  'char_4082_qiubai:sk3': Object.freeze({
    kind: 'stack',
    shareFeature: 'progression-v1',
  }),
  'char_1029_yato2:sk1': Object.freeze({
    kind: 'cycle',
    hits: Object.freeze([2, 2, 4, 2]),
  }),
});

export function progressionRule(operatorId, skillId) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string') return null;
  const key = `${operatorId}:${skillId}`;
  return Object.hasOwn(SKILL_PROGRESSION_RULES, key) ? SKILL_PROGRESSION_RULES[key] : null;
}
