import { EMPTY_COVERAGE_SIGNALS, EMPTY_SKILL_FIELDS, skillKey } from '../../public/skill-fields.js';
import { SKILL_FIELDS } from '../data/active-data.js';

export const SKILL_FIELDS_MISSING = '技能字段未预编译或数据修订不一致，请重新生成运行数据。';

/** 旧数据提示前缀到稳定原因的兼容映射；只在读取边界转换一次，对外仍是字符串数组。 */
export const SKILL_HINT_REASONS = Object.freeze({
  extraArtsDamage: 'extra-arts-damage',
  intervalChange: 'interval-change',
  multipleAttackScale: 'multiple-attack-scale',
  passiveDuration: 'passive-duration',
});

const SKILL_HINT_PREFIXES = Object.freeze([
  { from: '未计入额外法术伤害', reason: SKILL_HINT_REASONS.extraArtsDamage, to: '未计入额外法术伤害' },
  { from: '描述提到攻击间隔变化', reason: SKILL_HINT_REASONS.intervalChange, to: '技能会改变攻击间隔' },
  { from: '技能描述检测到多个攻击力倍率候选', reason: SKILL_HINT_REASONS.multipleAttackScale, to: '技能有多个攻击力倍率' },
  { from: '被动技能的持续时间不固定', reason: SKILL_HINT_REASONS.passiveDuration, to: '被动技能持续时间不固定' },
]);

/** 兼容旧数据提示：按前缀替换一次并过滤声明要省略的原因，未匹配的提示原样保留。 */
export function compatSkillHints(hints, omitReasons = []) {
  const omitted = new Set(omitReasons);
  const output = [];
  for (const hint of hints) {
    const rule = typeof hint === 'string'
      ? SKILL_HINT_PREFIXES.find(item => hint.startsWith(item.from))
      : null;
    if (rule && omitted.has(rule.reason)) continue;
    output.push(rule ? rule.to + hint.slice(rule.from.length) : hint);
  }
  return output;
}

/** Runtime read of frozen parser output. Never parses descriptions or imports src/tools/. */
export function compiledSkillFields(operator, skill, levelData) {
  if (skill?.normal && levelData?.level === 1) {
    return {
      fields: { ...EMPTY_SKILL_FIELDS, measure: 'hit', damageType: skill.normal.damageType ?? 'physical', hitsPerAttack: skill.normal.hits || 1 },
      hints: [], durationInfinite: false, signals: { ...EMPTY_COVERAGE_SIGNALS, hasText: true },
      missingFields: false, ui: { lockWindow: 'always' },
    };
  }
  const record = SKILL_FIELDS.get(skillKey(operator, skill));
  const index = Number(levelData?.level) - 1;
  const slot = record?.revision === operator?.source?.revid && record.name === skill?.name && Number.isInteger(index)
    ? record.levels[index]
    : null;
  if (!slot || slot.level !== Number(levelData?.level)) {
    return {
      fields: { ...EMPTY_SKILL_FIELDS },
      hints: [SKILL_FIELDS_MISSING],
      durationInfinite: false,
      signals: { ...EMPTY_COVERAGE_SIGNALS, damageTypes: [...EMPTY_COVERAGE_SIGNALS.damageTypes] },
      missingFields: true,
    };
  }
  return {
    fields: { ...slot.fields },
    hints: [...slot.hints],
    durationInfinite: slot.durationInfinite,
    signals: slot.signals,
    missingFields: false,
  };
}
