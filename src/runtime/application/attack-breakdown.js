import { getOperatorById, getSkill, getSkillLevel } from '../data/prts-dataset.js';
import { skillRule } from '../mechanics/skills.js';

const NORMAL_LABEL = '普通攻击';
const SWORDMASTER = '剑豪';

/**
 * 剑豪普攻固定两段；目前只为「同级多段下一次攻击」技能提供普攻参照，
 * 避免把会改变攻击段数、伤害类型或附加机制的技能误当成普通攻击。
 */
export function normalAttackReference(state, result) {
  if (!state?.operator?.id || !state?.skill?.id || result?.summary?.measure !== 'hit') return null;
  const operator = getOperatorById(state.operator.id);
  if (!operator || operator.subProfession !== SWORDMASTER) return null;
  const skill = getSkill(operator, state.skill.id);
  const level = skill ? getSkillLevel(skill, state.skill.level) : null;
  const rule = skill && level ? skillRule(operator, skill, level.level) : null;
  if (!rule || rule.kind !== 'volley') return null;

  const normalState = {
    ...state,
    skill: {
      ...state.skill,
      attackScale: 1,
      selfAtkPct: 0,
      selfAspd: 0,
      intervalAdd: 0,
      selfDamageScale: 1,
      flatDamage: 0,
    },
  };
  return { normalState, skill, level };
}

function side(metrics, label, extra = {}) {
  return {
    label,
    ...extra,
    damageType: metrics.damageType,
    single: metrics.finalDamage,
    round: metrics.roundDamage,
    hits: metrics.hitsPerAttack,
    expected: Boolean(metrics.proc),
  };
}

export function createAttackBreakdown(reference, skillResult, normalResult) {
  if (!reference || !skillResult?.summary || !normalResult?.summary || normalResult.coverage?.status === 'zero') return null;
  return {
    normal: side(normalResult.summary, NORMAL_LABEL),
    skill: side(skillResult.summary, reference.skill.name, {
      skillId: reference.skill.id,
      levelLabel: reference.level.label,
    }),
    note: '同一套面板、天赋、模组、盟约与外部增益下分别结算；不推算技能回转或综合 DPS。',
  };
}
