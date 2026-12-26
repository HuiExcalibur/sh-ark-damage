/**
 * Shared browser/Node-safe skill field definitions.
 * Only pure constants and formatting helpers belong here:
 * offline parsers may import src/public/; this leaf layer never imports src/tools/ or Node built-ins.
 */

export const EMPTY_SKILL_FIELDS = Object.freeze({
  damageType: 'physical',
  selfAtkPct: 0,
  selfAspd: 0,
  intervalAdd: 0,
  attackScale: 1,
  flatDamage: 0,
  hitsPerAttack: 1,
  selfDamageScale: 1,
  windowDuration: 15,
  measure: 'window',
  firstHit: 'after',
});

export const EMPTY_COVERAGE_SIGNALS = Object.freeze({
  hasText: false,
  stopAttack: false,
  damageTypes: Object.freeze([]),
  suspiciousInterval: false,
  ammoText: false,
  complexReason: null,
  healingRatio: false,
  attackScaleMissing: false,
  compoundStatsMissing: false,
});

/** Stable map/record key shared by the offline field compiler and the runtime lookup. */
export function skillKey(operator, skill) {
  return `${operator?.id}:${skill?.id}`;
}

/** 技能等级的可读标签，供 UI 下拉框使用。 */
export function levelOptionLabel(level) {
  if (level <= 7) return `等级 ${level}`;
  return ['专精一', '专精二', '专精三'][level - 8] ?? `等级 ${level}`;
}
