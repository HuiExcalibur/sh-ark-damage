/** 四类技能输出的显式注册：元数据、求值、按需重算策略与曲线依赖声明。 */
import { SKILL_CATEGORY } from '../../mechanics/consts/skill-category.js';
import { conditionInputLayers, conditionInputOn } from '../../mechanics/condition-inputs.js';
import { setSkillSelection } from '../../state/defaults.js';
import { skillAttackReference } from '../../mechanics/rules/skill-reference.js';
import { skillAmmoRule } from '../../mechanics/rules/skill-ammo.js';
import { createSkillOutputResolver } from '../factories/skill-output.js';
import { singleMetrics, ammoMetrics, singleLoopApplicable } from '../skill-cycle.js';
import { permanentMetrics, durationMetrics, permanentReferenceState } from '../skill-sustained.js';

const NORMAL_REFERENCE_FIELDS = ['selfAtkPct', 'selfAspd', 'damageType', 'intervalAdd'];

function normalAttackReferenceState(state) {
  const normalState = setSkillSelection(state, 'normal');
  if (!normalState || normalState === state || normalState.skill?.id !== 'normal') return null;
  const skill = { ...normalState.skill };
  for (const field of NORMAL_REFERENCE_FIELDS) {
    if (state?.skill?.[field] !== undefined) skill[field] = state.skill[field];
  }
  const next = { ...normalState, skill };
  if (next.talentInputs) {
    const entries = Object.entries(next.talentInputs).filter(([key]) => !key.endsWith(':explicitCount'));
    if (entries.length) next.talentInputs = Object.fromEntries(entries);
    else delete next.talentInputs;
  }
  return next;
}

function singleRecalculate({ state, applicable, recalculate }) {
  if (!applicable || !state || state.skill?.id === 'normal') return null;
  const normalState = setSkillSelection(state, 'normal');
  if (!normalState || normalState === state || normalState.skill?.id !== 'normal') return null;
  const normal = recalculate(normalState, { inheritManual: true });
  return normal?.summary ? { normal } : null;
}

function permanentRecalculate({ state, recalculate }) {
  const operatorId = state?.operator?.id;
  const skillId = state?.skill?.id;
  const declaration = skillAttackReference(operatorId, skillId);
  if (declaration?.kind === 'active') {
    const referenceState = normalAttackReferenceState(state);
    if (!referenceState) return null;
    const normal = recalculate(referenceState);
    return normal?.summary ? { normal } : null;
  }
  const reference = permanentReferenceState(state);
  return reference ? { result: recalculate(reference) } : null;
}

function durationRecalculate({ state, recalculate }) {
  const operatorId = state?.operator?.id;
  const skillId = state?.skill?.id;
  if (skillAttackReference(operatorId, skillId)?.kind !== 'anchor') return null;
  const raw = state?.talentInputs?.[`${operatorId}:skill:${skillId}:durationSeconds`];
  const seconds = typeof raw === 'number' ? raw
    : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!(Number.isFinite(seconds) && seconds > 0)) return null;
  const referenceState = normalAttackReferenceState(state);
  if (!referenceState) return null;
  const normal = recalculate(referenceState, { inheritManual: true });
  return normal?.summary ? { normal } : null;
}

function ammoMagazineState(state, magazine, { selfAtkPct, attackScale, layers }) {
  const skill = { ...state.skill, selfAtkPct };
  if (attackScale !== undefined) skill.attackScale = attackScale;
  const talentInputs = {
    ...(state.talentInputs ?? {}),
    [magazine.maxStacksKey]: false,
    [magazine.ammoConsumedKey]: layers,
  };
  return { ...state, skill, talentInputs };
}

function ammoRecalculate({ state, recalculate }) {
  const operatorId = state?.operator?.id ?? '';
  const skillId = state?.skill?.id ?? '';
  const magazine = skillAmmoRule(operatorId, skillId)?.magazine;
  if (!magazine || !state?.skill) return null;
  const { baseRounds, extraInput, costFirstInput, maxStacksKey, ammoConsumedKey } = magazine;
  if (!Number.isSafeInteger(baseRounds) || !extraInput?.key || !costFirstInput?.key
      || !maxStacksKey || !ammoConsumedKey) return null;
  const level = Number(state.skill.level);
  const perStackPct = magazine.perStackAtkPct?.[level - 1];
  const endScale = magazine.endScale?.[level - 1];
  const baseAtkPct = Number(state.skill.selfAtkPct);
  if (!Number.isSafeInteger(level) || level < 1 || !Number.isFinite(perStackPct)
      || !Number.isFinite(endScale) || !Number.isFinite(baseAtkPct)) return null;
  const extra = conditionInputLayers(extraInput, null, state.talentInputs?.[extraInput.key]);
  const costFirst = conditionInputOn(costFirstInput, state.talentInputs?.[costFirstInput.key]);
  const rounds = baseRounds + extra;
  if (!Number.isSafeInteger(rounds) || rounds <= 0) return null;
  const run = (nextState) => {
    try {
      return recalculate(nextState, { inheritManual: true });
    } catch {
      return null;
    }
  };
  let shotsDamage = 0;
  let interval = null;
  for (let index = 0; index < rounds; index += 1) {
    const layers = costFirst ? index + 1 : index;
    const shot = run(ammoMagazineState(state, magazine, {
      selfAtkPct: baseAtkPct + layers * perStackPct,
      layers,
    }));
    const roundDamage = shot?.summary?.roundDamage;
    if (!Number.isFinite(roundDamage)) return null;
    shotsDamage += roundDamage;
    if (interval === null && Number.isFinite(shot.summary.actualInterval) && shot.summary.actualInterval > 0) {
      interval = shot.summary.actualInterval;
    }
  }
  const ending = run(ammoMagazineState(state, magazine, {
    selfAtkPct: baseAtkPct + rounds * perStackPct,
    attackScale: endScale,
    layers: rounds,
  }));
  const primaryTotal = ending?.executions?.find(row => row?.id === 'primary')?.total;
  if (!Number.isFinite(primaryTotal)) return null;
  if (interval === null && Number.isFinite(ending?.summary?.actualInterval) && ending.summary.actualInterval > 0) {
    interval = ending.summary.actualInterval;
  }
  return {
    normal: {
      rounds, extra, costFirst, perStackPct, endScale,
      shotsDamage, endingDamage: primaryTotal,
      totalDamage: shotsDamage + primaryTotal,
      interval,
    },
  };
}

export const SKILL_OUTPUT_BINDINGS = Object.freeze([
  Object.freeze([SKILL_CATEGORY.SINGLE, Object.freeze({
    meta: Object.freeze({ label: '单次释放', dpsLabel: '循环 DPS' }),
    metrics: singleMetrics,
    applicable: singleLoopApplicable,
    recalculate: singleRecalculate,
    curveNeedsSkillOutput: true,
  })]),
  Object.freeze([SKILL_CATEGORY.PERMANENT, Object.freeze({
    meta: Object.freeze({ label: '永续', dpsLabel: '稳定 DPS' }),
    metrics: permanentMetrics,
    recalculate: permanentRecalculate,
    curveNeedsSkillOutput: true,
  })]),
  Object.freeze([SKILL_CATEGORY.DURATION, Object.freeze({
    meta: Object.freeze({ label: '持续技能', dpsLabel: '技能 DPS' }),
    metrics: durationMetrics,
    recalculate: durationRecalculate,
    curveNeedsSkillOutput: true,
  })]),
  Object.freeze([SKILL_CATEGORY.AMMO, Object.freeze({
    meta: Object.freeze({ label: '弹药', dpsLabel: '整匣 DPS' }),
    metrics: ammoMetrics,
    recalculate: ammoRecalculate,
    curveNeedsSkillOutput: true,
  })]),
]);

export const skillOutputResolver = createSkillOutputResolver(SKILL_OUTPUT_BINDINGS);
