import { skillTemplates } from './registries/skill.js';

export const SKILL_FEATURE = 'skill-rules-v1';

/** Capability keys are declared by the mechanism/template that introduces them. */
export function specificSkillShareFeature(rule) {
  if (!rule) return null;
  if (rule.basis) return 'basis-v1';
  if (rule.subject) return 'subject-v1';
  if (rule.kind === 'primary' && (rule.profile || rule.data?.defPen)) return 'primary-profile-v1';
  if (rule.kind === 'sequence' && (rule.data?.[0]?.hits ?? 0) > 1) return 'grouped-cast-v1';
  return skillTemplates.get(rule.handler)?.shareFeature ?? null;
}

/** 逐轮规则仅在 steady 窗口下提供可选分享特征；循环规则不新增能力位。 */
export function progressionShareFeature(rule, measure, progression) {
  if (rule?.kind !== 'steady' || measure !== 'window') return null;
  return progression?.shareFeature ?? null;
}
