import { skillAmmoRule } from '../mechanics/rules/skill-ammo.js';

/**
 * 判断技能输出是否缺少用户需补充的有效时长：
 * DPS 为空，且持续技能带有 :durationSeconds 输入，或弹药技能已有有限整匣总伤并带有 :ammoSeconds 输入。
 * 非完整整匣即使带有输入也不视为待输入。
 */
export function needsSkillTimeInput(output) {
  if (!output || typeof output !== 'object' || output.dps != null) return false;
  const inputs = Array.isArray(output.inputs) ? output.inputs : [];
  const hasInput = (suffix) => inputs.some((input) => (
    input && typeof input === 'object' && typeof input.key === 'string' && input.key.endsWith(suffix)
  ));
  if (output.type === 'duration') return hasInput(':durationSeconds');
  if (output.type === 'ammo') return Number.isFinite(output.totalDamage) && hasInput(':ammoSeconds');
  return false;
}

/** 按 key 后缀查找技能输出输入项。 */
export function skillOutputInput(output, suffix) {
  const inputs = Array.isArray(output?.inputs) ? output.inputs : [];
  return inputs.find((input) => typeof input?.key === 'string' && input.key.endsWith(suffix)) ?? null;
}

/** 去掉输入标签末尾的“（秒）”单位。 */
export function inputLabel(input) {
  return typeof input?.label === 'string'
    ? input.label.trim().replace(/[（(]\s*秒\s*[）)]$/, '') : '';
}

/** 查找包含“有效攻击时间”的输入标签。 */
export function effectiveAttackTimeLabel(output) {
  const inputs = Array.isArray(output?.inputs) ? output.inputs : [];
  const label = inputs.map(inputLabel).find((text) => text.includes('有效攻击时间'));
  return label || null;
}

/** 技能输出时长口径标签；单次释放默认“完整周期”，详情可传“循环时长”。 */
export function skillOutputTimeLabel(output, singleTypeLabel = '完整周期') {
  if (!output) return '完整周期';
  if (output.type === 'ammo') {
    if (!Number.isFinite(output.totalDamage)) return '估算耗时';
    const input = skillOutputInput(output, ':ammoSeconds');
    if (Number(input?.value) > 0 || needsSkillTimeInput(output)) return inputLabel(input) || '整匣实际耗时';
    return '估算耗时';
  }
  if (output.type === 'single') return singleTypeLabel;
  if (output.type === 'duration') return effectiveAttackTimeLabel(output) || '完整时长';
  return '完整周期';
}

/** 本体停攻或仅剩独立参考时，总伤与 DPS 不适用。 */
export function isIndependentSkillReference(result) {
  const output = result?.skillOutput;
  if (!output || output.totalDamage != null || output.dps != null) return false;
  if (skillAmmoRule(result?.facts?.operatorId, result?.facts?.skillId)?.independentReference === true) {
    return true;
  }
  return output.type === 'duration' && result?.facts?.primaryUnit === 'drone';
}
