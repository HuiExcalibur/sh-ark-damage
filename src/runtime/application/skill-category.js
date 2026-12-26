import { getActiveDatasetVersion } from '../data/active-data.js';
import { DATASET_VERSION } from '../data/versions.js';
import { getOperatorById, getSkill, getSkillLevel } from '../data/prts-dataset.js';
import { conditionInputOn } from '../mechanics/condition-inputs.js';
import { skillRule } from '../mechanics/skills.js';
import { compiledSkillFields } from '../mechanics/skill-fields.js';
import { SKILL_CATEGORY_RULES } from '../mechanics/rules/skill-category.js';
import { createSkillClassifier } from '../mechanics/factories/skill-classifier.js';

const skillClassifier = createSkillClassifier(SKILL_CATEGORY_RULES);

// 明确的下一击/瞬时释放规则类型，不因被动触发而当作常驻。
const SINGLE_RELEASE_KINDS = new Set([
  'nextHit', 'strike', 'volley', 'burst', 'sequence', 'barrage',
  'healingStrike', 'follow', 'ammo', 'droneVolley',
]);

function secondActivationEnabled(state, operatorId, skillId) {
  const key = `${operatorId}:skill:${skillId}:secondActivation`;
  return conditionInputOn(null, state?.talentInputs?.[key]);
}

/**
 * 判断当前六星技能的阶段三输出类别：
 * single 单次释放 / permanent 永续 / duration 持续技能 / ammo 弹药。
 * 仅覆盖当前数据包；零伤、无效、不支持或非当前包返回 null。
 */
export function classifySkill(state, result) {
  if (getActiveDatasetVersion() !== DATASET_VERSION) return null;
  const operator = getOperatorById(state?.operator?.id);
  const skill = operator ? getSkill(operator, state?.skill?.id) : null;
  const level = skill ? getSkillLevel(skill, state?.skill?.level) : null;
  if (!operator || !skill || !level) return null;
  if (Number(operator.stars) !== 6 || skill.id === 'normal' || skill.normal) return null;

  const coverage = result?.coverage;
  if (coverage) {
    const status = coverage.status;
    if (coverage.invalid || status === 'zero' || status === 'unsupported') return null;
    if (!['partial', 'estimate', 'verified', 'input'].includes(status)) return null;
  }

  const key = `${operator.id}:${skill.id}`;
  const rule = skillRule(operator, skill, level.level);
  const facts = result?.facts && typeof result.facts === 'object' ? result.facts : {};
  const compiled = compiledSkillFields(operator, skill, level);
  const durationInfinite = Boolean(facts.durationInfinite ?? compiled.durationInfinite);
  const composition = facts.composition ?? rule?.data?.composition ?? null;
  const levelDuration = Number(level.duration);
  const finiteDuration = (
    (Number.isFinite(levelDuration) && levelDuration > 0)
    || Number(rule?.data?.seconds) > 0
    || Number(rule?.data?.duration) > 0
    || Number(rule?.basicHit?.seconds) > 0
    || Boolean(composition)
  );
  const measure = facts.measure ?? compiled.fields?.measure ?? null;
  const desc = String(level.desc ?? '').trim();
  const ruleUnit = rule?.unit ?? null;
  const reactivePassive = /受到攻击|受击|反击|反伤/.test(desc);
  const deploymentStrike = ruleUnit === 'impact' && !finiteDuration && !reactivePassive
    && (Number(rule?.data?.hits) > 1
      || (Array.isArray(rule?.data?.segments) && rule.data.segments.length > 0)
      || /突进|斩击|部署/.test(desc));
  const tickDamage = ruleUnit === 'tick';
  const stopAttackDuration = (compiled.signals?.stopAttack === true || /停止攻击/.test(desc))
    && /\d+(?:\.\d+)?\s*秒/.test(desc);
  const kind = rule?.kind ?? null;
  const passive = /被动/.test(`${skill.trigger ?? ''}${skill.spType ?? ''}`);
  const singleReleaseKind = SINGLE_RELEASE_KINDS.has(kind);

  return skillClassifier.classify({
    key,
    durationInfinite,
    secondActivationEnabled: secondActivationEnabled(state, operator.id, skill.id),
    finiteDuration,
    measure,
    passive,
    singleReleaseKind,
    primaryBody: kind === 'primary' && ruleUnit === 'body',
    deploymentStrike,
    tickDamage,
    stopAttackDuration,
  });
}
