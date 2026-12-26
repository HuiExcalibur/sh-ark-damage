import { getOperatorById, getSkill, getSkillLevel } from '../data/prts-dataset.js';
import { skillRule } from '../mechanics/skills.js';
import { SKILL_CATEGORY } from '../mechanics/consts/skill-category.js';
import { skillAmmoRule } from '../mechanics/rules/skill-ammo.js';
import { singleReleasePendingNote, skillOutputSingleReleaseRule } from '../mechanics/rules/skill-output.js';
import { MAX_SECONDS, SECONDS_STEP } from './consts/metrics.js';

const NEXT_HIT_KINDS = new Set(['nextHit', 'strike', 'volley', 'healingStrike', 'follow']);
const WINDOW_KINDS = new Set([
  'steady', 'fixedWindow', 'interval', 'stats', 'procWindow', 'progression', 'drone', 'scatter', 'solo',
]);
const SOURCE_NOTES = { next: '按强化下次攻击计算一次', main: '按单次主击计算，含随击', single: '按单次释放计算', cast: '按一次释放合计' };

const empty = (note, inputs = []) => ({
  totalDamage: null, dps: null, seconds: null, normalRounds: null, normalDamage: null, note, inputs,
});
const key = (operatorId, skillId, field) => `${operatorId}:skill:${skillId}:${field}`;
const inputDef = (key, label, value, min, max, step, unit, hint) => ({ key, label, value, min, max, step, unit, hint });
const fmt = value => (Number.isFinite(value) ? String(Number(value.toFixed(4))) : '—');
const round10 = value => (Number.isFinite(value) ? Number(value.toFixed(10)) : null);
const ammoInput = (key, value, hint) => inputDef(key, '整匣实际耗时', value, 0, MAX_SECONDS, SECONDS_STEP, '秒',
  hint ?? '0 按轮数 × 实际攻击间隔估算；填写后按所填耗时计算');

function readSeconds(state, inputKey) {
  const raw = state?.talentInputs?.[inputKey];
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, MAX_SECONDS) : 0;
}

function resolve(state, result) {
  const operatorId = state?.operator?.id ?? result?.facts?.operatorId ?? '';
  const skillId = state?.skill?.id ?? result?.facts?.skillId ?? '';
  const operator = getOperatorById(operatorId), skill = operator ? getSkill(operator, skillId) : null;
  const level = skill ? getSkillLevel(skill, state?.skill?.level) : null;
  return { operatorId, skillId, skill, level, rule: operator && skill && level ? skillRule(operator, skill, level.level) : null };
}

function isNextHit(rule, levelData) {
  return NEXT_HIT_KINDS.has(rule?.kind)
    || /^(?:skill\.)?(?:next-hit|strike|volley|healing-strike)$/.test(String(rule?.handler ?? ''))
    || /^(?:下次攻击|下一次攻击)/.test(String(levelData?.desc ?? '').trim());
}

// 单次释放只在“攻击回复 且 强化下一次攻击”时给出稳定循环 DPS。
function loopApplicable(facts, skill, levelData, rule) {
  const spType = String(facts?.spType ?? skill?.spType ?? '').trim();
  return spType === '攻击回复' && isNextHit(rule, levelData);
}

export function singleLoopApplicable(state, result) {
  const { skill, level: levelData, rule } = resolve(state, result);
  return loopApplicable(result?.facts ?? {}, skill, levelData, rule);
}

function declaredScenario(declared, summary, rows) {
  const primary = rows.find(row => row?.id === 'primary');
  const extra = rows.find(row => row?.id === declared.rowId);
  const separate = declared.separateRowId ? rows.find(row => row?.id === declared.separateRowId) : null;
  const extraValid = extra && extra.kind === 'additional' && extra.trigger === 'explicitCount'
    && Number.isSafeInteger(extra.expectedCount)
    && (extra.expectedCount > 0
      || (declared.allowZero === true && extra.expectedCount === 0 && extra.total === 0));
  if (separate) {
    const totals = [primary?.total, extra?.total, separate.total];
    const scenarioTotal = summary.scenarioDamage;
    if (rows.length !== 3 || !primary || !extra || primary === extra || primary === separate
        || extra === separate || primary.kind !== 'primary' || !extraValid
        || separate.kind !== 'additional' || separate.trigger !== 'explicitCount'
        || !Number.isSafeInteger(primary.expectedCount) || primary.expectedCount <= 0
        || !Number.isSafeInteger(separate.expectedCount) || separate.expectedCount < 0
        || !totals.every(Number.isFinite) || !Number.isFinite(scenarioTotal)
        || totals.some(total => total < 0) || scenarioTotal < 0) {
      return { valid: false };
    }
    if (declared.max !== undefined && (!Number.isSafeInteger(declared.max) || declared.max <= 0
        || extra.expectedCount > declared.max)) {
      return { valid: false };
    }
    const sum = totals[0] + totals[1] + totals[2];
    if (Math.abs(sum - scenarioTotal) > 1e-6 * Math.max(1, Math.abs(scenarioTotal))) {
      return { valid: false };
    }
    return { valid: true, total: totals[0] + totals[1] };
  }
  if (rows.length === 1) {
    return primary?.kind === 'primary' && Number.isSafeInteger(primary.expectedCount)
      && primary.expectedCount > 0 && summary.scenarioDamage == null
      ? { valid: true, total: null } : { valid: false };
  }
  if (rows.length !== 2 || !primary || !extra || primary === extra
      || primary.kind !== 'primary' || !extraValid
      || !Number.isSafeInteger(primary.expectedCount)
      || primary.expectedCount <= 0 || !Number.isFinite(summary.scenarioDamage)) {
    return { valid: false };
  }
  if (declared.max !== undefined && (!Number.isSafeInteger(declared.max) || declared.max <= 0
      || extra.expectedCount > declared.max)) {
    return { valid: false };
  }
  return { valid: true, total: summary.scenarioDamage };
}

function singleRelease(operatorId, skillId, summary, facts, rule, levelData, executions) {
  const nextHit = isNextHit(rule, levelData);
  const unit = facts.primaryUnit ?? rule?.unit ?? null;
  const single = summary.singleCast === true || nextHit;
  const completeShot = unit === 'shot' && summary.singleCast === true && Number.isFinite(summary.castDamage);
  const declaration = rule?.kind === 'primary' && summary.measure === 'hit'
    && Number.isFinite(summary.roundDamage) ? skillOutputSingleReleaseRule(operatorId, skillId) : null;
  const declared = declaration && (declaration.unit ?? 'impact') === unit ? declaration : null;
  const rows = Array.isArray(executions) ? executions : [];
  const scenario = declared?.rowId ? declaredScenario(declared, summary, rows) : null;
  const preferred = singleReleasePendingNote(operatorId, skillId);
  const pending = preferred || '完整单次释放条件未齐；本次伤害待补。';
  if (facts.tickOnly === true || summary.tickOnly === true || rule?.kind === 'periodic' || unit === 'tick'
      || facts.independentOnly === true || summary.independentOnly === true
      || facts.subject != null || facts.dronePreview != null || rule?.kind === 'droneScenarios'
      || unit === 'drone' || WINDOW_KINDS.has(rule?.kind) || summary.measure !== 'hit'
      || (summary.scenarioDamage != null && scenario?.total == null)
      || (!declared && unit === 'shot' && !completeShot)
      || (!declared && !single && unit === 'impact')
      || (scenario != null && !scenario.valid)) {
    return { totalDamage: null, nextHit, note: pending };
  }
  if (Number.isFinite(summary.castDamage) && scenario?.total == null) return { totalDamage: summary.castDamage, nextHit, source: 'cast' };
  if (scenario?.total != null) return { totalDamage: scenario.total, nextHit, source: 'single', note: declared.note };
  if (Number.isFinite(summary.roundDamage)) {
    if (declared) return { totalDamage: summary.roundDamage, nextHit, source: 'single', note: declared.note };
    return { totalDamage: summary.roundDamage, nextHit,
      source: nextHit ? 'next' : summary.singleCast === true ? 'single' : 'main' };
  }
  return { totalDamage: null, nextHit, note: preferred || '缺少单次释放伤害；本次伤害待补。' };
}

export function singleMetrics(state, result, normal) {
  const { operatorId, skillId, skill, level: levelData, rule } = resolve(state, result);
  const summary = result.summary, facts = result.facts ?? {};
  const release = singleRelease(operatorId, skillId, summary, facts, rule, levelData, result.executions);
  const applicable = loopApplicable(facts, skill, levelData, rule);
  if (!applicable) {
    const note = release.totalDamage === null
      ? release.note
      : release.note ?? SOURCE_NOTES[release.source];
    return {
      totalDamage: release.totalDamage, dps: null, seconds: null,
      normalRounds: null, normalDamage: null, note, inputs: [],
    };
  }

  const normalSummary = normal?.summary;
  const perRound = Number.isFinite(normalSummary?.roundDamage) ? normalSummary.roundDamage : null;
  const interval = Number.isFinite(normalSummary?.actualInterval) && normalSummary.actualInterval > 0
    ? normalSummary.actualInterval : null;
  const rawCost = facts.spCost ?? levelData?.spCost;
  const spCost = Number.isFinite(rawCost) && rawCost > 0 ? rawCost : null;
  const normalRounds = spCost !== null ? spCost : null;
  const normalTotal = normalRounds !== null && perRound !== null && Number.isFinite(normalRounds * perRound)
    ? normalRounds * perRound : null;
  const seconds = spCost !== null && interval !== null ? round10((spCost + 1) * interval) : null;
  const dpsValue = release.totalDamage !== null && normalTotal !== null && seconds > 0
    ? (release.totalDamage + normalTotal) / seconds : NaN;
  const dps = Number.isFinite(dpsValue) ? dpsValue : null;

  const pending = [];
  if (release.totalDamage === null) pending.push('缺本次伤害');
  if (spCost === null) pending.push('缺技力消耗');
  if (interval === null) pending.push('缺实际攻击间隔');
  if (perRound === null) pending.push('缺普攻每轮伤害');
  if (dps === null && pending.length === 0) pending.push('循环周期无效');
  const assumption = spCost !== null
    ? `按${fmt(spCost)}轮普攻和1轮强化攻击估算。每轮普攻回复1点技力，强化攻击不回复，只计这项回技，循环时长为（${fmt(spCost)} + 1）× 实际攻击间隔。`
    : '按消耗轮数的普攻和1轮强化攻击估算。每轮普攻回复1点技力，强化攻击不回复，只计这项回技，循环时长为（消耗轮数 + 1）× 实际攻击间隔。';
  const note = [
    release.totalDamage !== null ? SOURCE_NOTES[release.source] : release.note,
    assumption,
    pending.length ? `循环 DPS 待补（${pending.join('、')}）` : '',
  ].filter(Boolean).join('；');
  return {
    totalDamage: release.totalDamage, dps, seconds, normalRounds, normalDamage: normalTotal,
    note, inputs: [],
  };
}

export function ammoMetrics(state, result, normal) {
  const { operatorId, skillId, level: levelData, rule } = resolve(state, result);
  const summary = result.summary, facts = result.facts ?? {};
  const special = skillAmmoRule(operatorId, skillId);
  const secondsKey = key(operatorId, skillId, 'ammoSeconds');
  const value = readSeconds(state, secondsKey);
  const unit = facts.primaryUnit ?? rule?.unit ?? null;
  const manualTimeNote = special?.manualTimeNote ?? null;
  const hitTriggered = facts.counter === true || unit === 'impact' || rule?.unit === 'impact';
  const timeHint = manualTimeNote
    ? '填写实际耗时后按所填耗时计算'
    : hitTriggered ? '填写实际耗时；受击/命中触发按所填耗时计算'
      : '0 按轮数 × 实际攻击间隔估算；填写后按所填耗时计算';
  const inputs = [ammoInput(secondsKey, value, timeHint)];
  const magazine = special?.magazine ?? null;
  if (magazine && (!normal || !Number.isFinite(normal.totalDamage)
      || !Number.isFinite(normal.rounds) || normal.rounds <= 0)) {
    return empty('逐发重算失败或缺少释放伤害；总伤与 DPS 待补。');
  }
  const incompleteNote = magazine ? null : special?.incompleteNote ?? null;
  const incomplete = magazine ? false : (Boolean(incompleteNote)
    || facts.tickOnly === true || summary.tickOnly === true || summary.scenarioDamage != null
    || facts.independentOnly === true || summary.independentOnly === true || facts.subject != null
    || facts.dronePreview != null || rule?.kind === 'periodic' || unit === 'tick');
  const castRounds = magazine ? normal.rounds : summary.castRounds ?? facts.castRounds;
  const fullRounds = facts.counter === true
    ? Number(/装有\s*(\d+)\s*发弹药/.exec(String(levelData?.desc ?? ''))?.[1])
      || special?.counterMagazineRounds || null
    : null;
  const counterIncomplete = facts.counter === true
    && (!(fullRounds > 0) || !Number.isFinite(castRounds) || castRounds < fullRounds);
  if (counterIncomplete) {
    return empty(`已计反击 ${fmt(castRounds)} 次，整匣按 ${fmt(fullRounds)} 次计。填写本档有效反击次数与实际耗时后计算总伤与 DPS。`, inputs);
  }
  const totalDamage = magazine ? normal.totalDamage
    : !incomplete && Number.isFinite(castRounds) && castRounds > 0
      && Number.isFinite(summary.castDamage) ? summary.castDamage : null;
  if (totalDamage === null) {
    return empty(incompleteNote || '完整整匣与释放伤害待补齐；总伤与 DPS 待补。',
      incompleteNote ? [] : inputs);
  }

  const intervalValue = magazine
    ? (Number.isFinite(normal.interval) && normal.interval > 0 ? normal.interval : summary.actualInterval)
    : summary.actualInterval;
  const interval = Number.isFinite(intervalValue) && intervalValue > 0 ? intervalValue : null;
  let seconds = null, timeNote = '';
  if (value > 0) {
    seconds = value;
    timeNote = `实际耗时按手填 ${fmt(seconds)} 秒计算`;
  } else if (manualTimeNote) timeNote = manualTimeNote;
  else if (hitTriggered) timeNote = '受击/命中触发，实际耗时按手填值计算';
  else if (interval === null) timeNote = '攻击间隔缺失，实际耗时按手填值计算';
  else {
    const estimate = round10(castRounds * interval);
    if (estimate > 0) {
      seconds = estimate;
      timeNote = `实际耗时按 ${fmt(castRounds)} 轮 × 实际攻击间隔 ${fmt(interval)} 秒计算`;
    } else timeNote = '实际耗时待输入，可手填';
  }
  const dpsValue = seconds > 0 ? totalDamage / seconds : NaN;
  const dps = Number.isFinite(dpsValue) ? dpsValue : null;
  const baseNote = magazine
    ? `整匣 ${fmt(castRounds)} 发（基础 ${fmt(magazine.baseRounds)} 发 + 额外 ${fmt(normal.extra)} 发）；`
      + `逐发叠攻每层 +${fmt(normal.perStackPct)}%，追加概率按当发已耗弹层数，首发${normal.costFirst ? '先耗弹后判定' : '先判定后耗弹'}；`
      + `技能结束追加伤害 ${fmt(normal.endingDamage)}（全消耗 ${fmt(castRounds)} 层、结束倍率 ×${fmt(normal.endScale)}，仅按主击段计一次）`
    : `整匣按 ${fmt(castRounds)} 轮计`;
  const note = [baseNote, timeNote, dps === null ? '整匣 DPS 待输入' : '',
    '按单次整匣完整消耗计算'].filter(Boolean).join('；');
  return { totalDamage, dps, seconds, normalRounds: null, normalDamage: null, note, inputs };
}

/** 单次释放与整匣的通用输出口径；输入存于 state.talentInputs，result 保留底层 summary/executions。 */
export function cycleMetrics(type, state, result, normal) {
  if (type === SKILL_CATEGORY.SINGLE) return singleMetrics(state, result, normal);
  if (type === SKILL_CATEGORY.AMMO) return ammoMetrics(state, result, normal);
  return null;
}
