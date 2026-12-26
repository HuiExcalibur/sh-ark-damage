import { getOperatorById, getSkill, getSkillLevel } from '../data/prts-dataset.js';
import { CONTRIBUTION_TYPE } from '../mechanics/consts/contribution.js';
import { SKILL_CATEGORY } from '../mechanics/consts/skill-category.js';
import { SKILL_OUTPUT_CONTRIBUTIONS } from '../mechanics/rules/skill-output.js';
import {
  MODULE_KPI_DECLARATIONS, isPerSecondRow, skillAttackReference,
} from '../mechanics/rules/skill-reference.js';
import { skillAmmoRule } from '../mechanics/rules/skill-ammo.js';
import { skillRule } from '../mechanics/skills.js';
import { isIndependentSkillReference, skillOutputInput } from './skill-output-status.js';
import { displayMetric } from './display-metric.js';

const SKILL_OUTPUT_TYPES = new Set(Object.values(SKILL_CATEGORY));

function selectedSkillRule(state) {
  const operator = getOperatorById(state?.operator?.id);
  const skill = operator ? getSkill(operator, state?.skill?.id) : null;
  if (!operator || !skill) return null;
  const level = getSkillLevel(skill, state?.skill?.level) ?? skill.levels?.at(-1);
  return level ? skillRule(operator, skill, level.level) : null;
}

function resolveWaves(result, state) {
  const timing = result?.facts?.composition?.timing;
  if (timing) return timing === 'waves';
  return selectedSkillRule(state)?.data?.composition?.timing === 'waves';
}

function operatorSkillIds(result, state) {
  const facts = result?.facts && typeof result.facts === 'object' ? result.facts : {};
  return {
    operatorId: facts.operatorId ?? state?.operator?.id,
    skillId: facts.skillId ?? state?.skill?.id,
  };
}

function roundTotalDeclaration(operatorId, skillId) {
  if (typeof operatorId !== 'string' || !operatorId || typeof skillId !== 'string' || !skillId) return null;
  const key = `${operatorId}:${skillId}`;
  return SKILL_OUTPUT_CONTRIBUTIONS.find(item => (
    item?.key === key && item?.type === CONTRIBUTION_TYPE.ROUND_TOTAL
  )) ?? null;
}

function roundTotalRowId(operatorId, skillId) {
  return roundTotalDeclaration(operatorId, skillId)?.rowId ?? null;
}

function idSet(ids) {
  return new Set(Array.isArray(ids)
    ? ids.filter(id => typeof id === 'string' && id !== '')
    : []);
}

function resolveModuleMetric(result, permanent) {
  if (permanent) return null;
  const executions = Array.isArray(result?.executions) ? result.executions : [];
  const rows = executions.length > 1 ? executions : [];
  const independentOnly = result?.summary?.independentOnly === true;
  for (const declaration of MODULE_KPI_DECLARATIONS) {
    const row = declaration.independentOnlyFirst && independentOnly
      ? executions[0] ?? null
      : rows.find(item => item?.id === declaration.rowId) ?? null;
    if (row) return { row, label: declaration.label, unit: declaration.unit, role: declaration.role };
  }
  return null;
}

function resolveTriggerSegments(reference, result, trigger) {
  if (!trigger) return null;
  const spec = reference?.triggerDamage;
  const rowIds = Array.isArray(spec?.rowIds) ? spec.rowIds : [];
  const labels = Array.isArray(spec?.rowLabels) ? spec.rowLabels : [];
  if (!rowIds.length || rowIds.length !== labels.length) return null;
  const executions = Array.isArray(result?.executions) ? result.executions : [];
  const parts = [];
  let count = 0;
  for (let index = 0; index < rowIds.length; index += 1) {
    const rowId = rowIds[index];
    const label = labels[index];
    if (typeof rowId !== 'string' || typeof label !== 'string' || !label) return null;
    const row = executions.find(item => item?.id === rowId);
    if (!row || !Number.isFinite(row.expectedCount) || !Number.isFinite(row.total)) return null;
    const total = row.total;
    count += row.expectedCount;
    parts.push([label, { count: row.expectedCount, total }]);
  }
  return { count, parts };
}

export function skillOutputOf(result) {
  const output = result?.skillOutput;
  if (!output || typeof output !== 'object' || !SKILL_OUTPUT_TYPES.has(output.type)) return null;
  return output;
}

function finiteOrNull(value) {
  return Number.isFinite(value) ? value : null;
}

export function damageSummary(result) {
  const summary = result?.summary && typeof result.summary === 'object' ? result.summary : {};
  const executions = result?.executions;
  const rows = Array.isArray(executions) && executions.length > 1 ? executions : [];
  const finalDamage = finiteOrNull(summary.finalDamage);
  const hit = Object.hasOwn(summary, 'hitDamage')
    ? finiteOrNull(summary.hitDamage)
    : finalDamage;
  const round = Object.hasOwn(summary, 'roundDamage')
    ? finiteOrNull(summary.roundDamage)
    : (finalDamage !== null && Number.isFinite(summary.hitsPerAttack)
      ? finiteOrNull(finalDamage * summary.hitsPerAttack)
      : null);
  return {
    rows,
    hit,
    round,
    byRound: rows.slice(1).some(c => c.kind !== 'skill' && c.trigger === 'onAttack'),
  };
}

export function isPermanentCounter(result, output) {
  return Boolean(output && output.type === SKILL_CATEGORY.PERMANENT
    && result?.facts?.primaryUnit === 'impact' && Number.isFinite(output.dps));
}

function stableRoundFrom(result, output, roundRowId) {
  if (!output || output.type !== SKILL_CATEGORY.PERMANENT || roundRowId == null) return null;
  const dps = output.dps;
  const interval = result?.summary?.actualInterval;
  if (dps == null || !Number.isFinite(dps) || interval == null || !Number.isFinite(interval) || !(interval > 0)) return null;
  const total = dps * interval;
  return Number.isFinite(total) ? total : null;
}

export function permanentStableRound(result, output, state = null) {
  if (!output || output.type !== SKILL_CATEGORY.PERMANENT) return null;
  const { operatorId, skillId } = operatorSkillIds(result, state);
  return stableRoundFrom(result, output, roundTotalRowId(operatorId, skillId));
}

/** 可选独立触发数值：保留合法 0，不并入每轮攻击或主伤。 */
export function skillOutputTrigger(output) {
  const trigger = output?.triggerDamage;
  if (!trigger || typeof trigger !== 'object') return null;
  const label = typeof trigger.label === 'string' ? trigger.label.trim() : '';
  const unit = typeof trigger.unit === 'string' ? trigger.unit.trim() : '';
  if (!label || !unit) return null;
  if (!Number.isFinite(trigger.value) || !Number.isFinite(trigger.count)) return null;
  return { label, value: trigger.value, count: trigger.count, unit };
}

function droneReferenceFrom(summary) {
  const d = summary?.drones;
  if (!d || typeof d !== 'object') return null;
  const count = Number.isFinite(d.count) ? d.count : 0;
  const stages = Array.isArray(d.stages) ? d.stages : [];
  const rounds = summary.measure === 'window'
    ? (Number.isFinite(summary.attackRounds)
      ? summary.attackRounds
      : stages.reduce((sum, stage) => sum + (Number.isFinite(stage?.rounds) ? stage.rounds : 0), 0))
    : 1;
  const hits = rounds * count;
  const proc = stages.map(stage => stage?.proc).find(Boolean) ?? summary.proc ?? null;
  return {
    ...d,
    count,
    stages,
    rounds,
    hits,
    proc,
  };
}

export function buildResultViewModel(result, state) {
  const output = skillOutputOf(result);
  const permanent = Boolean(output && output.type === SKILL_CATEGORY.PERMANENT);
  const { operatorId, skillId } = operatorSkillIds(result, state);
  const roundDeclaration = roundTotalDeclaration(operatorId, skillId);
  const roundRowId = roundDeclaration?.rowId ?? null;
  const roundName = roundDeclaration?.displayName || '额外伤害';
  const ammoRule = skillAmmoRule(operatorId, skillId);
  const partialAmmo = Boolean(
    output && output.type === SKILL_CATEGORY.AMMO
    && !Number.isFinite(output.totalDamage)
    && !isIndependentSkillReference(result)
    && ammoRule?.independentReference !== true
    && !ammoRule?.magazine
    && (skillOutputInput(output, ':ammoSeconds') || Boolean(ammoRule?.incompleteNote))
  );
  const waves = resolveWaves(result, state);
  const reference = skillAttackReference(operatorId, skillId);
  const triggerRowIds = idSet(reference?.triggerDamage?.rowIds);
  const compositionParts = result?.facts?.composition?.parts;
  const compositionPartIds = new Set(Array.isArray(compositionParts)
    ? compositionParts.map(part => part?.id).filter(id => typeof id === 'string' && id !== '')
    : []);
  const triggerStepIds = new Set([...triggerRowIds].map(rowId => `extra-${rowId}`));
  const rowUnit = (row) => {
    if (!row || typeof row !== 'object') return null;
    const id = typeof row.id === 'string' ? row.id : '';
    if (!id) return null;
    if (isPerSecondRow(id)) return 'second';
    if (triggerRowIds.has(id)) return 'trigger';
    const partId = typeof row.partId === 'string' ? row.partId : '';
    if (waves && partId && id === `${partId}-repeat` && compositionPartIds.has(partId)) return 'repeat';
    return null;
  };
  const stepUnit = (step) => {
    const id = typeof step?.id === 'string' ? step.id : '';
    if (!id) return null;
    if (id.startsWith('extra-') && isPerSecondRow(id.slice('extra-'.length))) return 'second';
    if (triggerStepIds.has(id)) return 'trigger';
    return null;
  };
  const triggerDamage = skillOutputTrigger(output);
  return {
    output,
    metric: displayMetric(result?.summary, output),
    waves,
    permanent,
    permanentImpact: isPermanentCounter(result, output),
    stableRound: stableRoundFrom(result, output, roundRowId),
    roundRowId,
    roundName,
    partialAmmo,
    triggerDamage,
    rowUnit,
    stepUnit,
    moduleMetric: resolveModuleMetric(result, permanent),
    triggerSegments: resolveTriggerSegments(reference, result, triggerDamage),
    droneReference: droneReferenceFrom(result?.summary),
    damage: damageSummary(result),
  };
}
