/**
 * 统一展示主指标：只返回完整输出的主口径，绝不退回底层单段/单跳片段。
 * 无 skillOutput 时沿用旧 primary，保持普通攻击与未分类技能的既有展示。
 */
import { SKILL_CATEGORY } from '../mechanics/consts/skill-category.js';

const finiteOrNull = value => (typeof value === 'number' && Number.isFinite(value) ? value : null);

function legacyMetric(summary) {
  const primary = summary?.primary;
  const label = typeof primary?.label === 'string' && primary.label.trim()
    ? primary.label
    : '伤害';
  return {
    label,
    value: finiteOrNull(primary?.value),
    unit: /DPS/i.test(label) ? 'DPS' : '伤害',
  };
}

export function displayMetric(summary, output) {
  if (!output || typeof output !== 'object') return legacyMetric(summary);
  const type = output.type;
  const dpsLabel = typeof output.dpsLabel === 'string' && output.dpsLabel.trim()
    ? output.dpsLabel
    : type === SKILL_CATEGORY.PERMANENT ? '稳定 DPS'
      : type === SKILL_CATEGORY.DURATION ? '技能 DPS'
        : 'DPS';
  if (type === SKILL_CATEGORY.PERMANENT) {
    return { label: dpsLabel, value: finiteOrNull(output.dps), unit: 'DPS' };
  }
  if (type === SKILL_CATEGORY.DURATION) {
    const dps = finiteOrNull(output.dps);
    if (dps !== null) return { label: dpsLabel, value: dps, unit: 'DPS' };
    const totalDamage = finiteOrNull(output.totalDamage);
    if (totalDamage !== null) return { label: '技能总伤', value: totalDamage, unit: '伤害' };
    return { label: dpsLabel, value: null, unit: 'DPS' };
  }
  if (type === SKILL_CATEGORY.AMMO) {
    return { label: '整匣总伤', value: finiteOrNull(output.totalDamage), unit: '伤害' };
  }
  if (type === SKILL_CATEGORY.SINGLE) {
    return { label: '本次伤害', value: finiteOrNull(output.totalDamage), unit: '伤害' };
  }
  return { label: '伤害', value: null, unit: '伤害' };
}
