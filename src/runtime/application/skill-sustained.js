import { getOperatorById, getSkill, getSkillLevel } from '../data/prts-dataset.js';
import { countRoundsBefore } from '../engine/timing.js';
import { SKILL_CATEGORY } from '../mechanics/consts/skill-category.js';
import { createContributionRegistry } from '../mechanics/factories/contribution.js';
import {
  DURATION_TEXT_PATTERNS, SKILL_OUTPUT_CONTRIBUTIONS, SKILL_OUTPUT_REFERENCES,
} from '../mechanics/rules/skill-output.js';
import { pendingSkillNote, skillAttackReference } from '../mechanics/rules/skill-reference.js';
import { MAX_SECONDS, SECONDS_STEP } from './consts/metrics.js';

const CONTRIBUTIONS = createContributionRegistry(SKILL_OUTPUT_CONTRIBUTIONS, SKILL_OUTPUT_REFERENCES);
const finite = (value, fallback = null) => {
  const parsed = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
};
const short = value => (Number.isFinite(value) ? String(Number(value.toFixed(4))) : '—');
const inputKey = (operatorId, skillId, field) => `${operatorId}:skill:${skillId}:${field}`;
const skillKey = (operatorId, skillId) => (
  typeof operatorId === 'string' && typeof skillId === 'string' ? `${operatorId}:${skillId}` : null
);
const emptyMetrics = (note, inputs = []) => ({ totalDamage: null, dps: null, seconds: null, note, inputs });
function pendingFallback(operatorId, skillId, fallback) {
  const note = pendingSkillNote(operatorId, skillId);
  return typeof note === 'string' && note.trim() !== '' ? note : fallback;
}
function withReferenceNote(reference, note) {
  const base = typeof reference?.note === 'string' && reference.note.trim() !== '' ? reference.note.trim() : '';
  const extra = typeof note === 'string' && note.trim() !== '' ? note.trim() : '';
  if (!base || !extra) return base || extra;
  return /[。；;！？]$/.test(base) ? `${base}${extra}` : `${base}；${extra}`;
}
function durationInput(state, operatorId, skillId, hint) {
  const key = inputKey(operatorId, skillId, 'durationSeconds');
  const value = Math.min(MAX_SECONDS, Math.max(0, finite(state?.talentInputs?.[key], 0)));
  return { key, label: '完整时长（秒）', value, min: 0, max: MAX_SECONDS, step: SECONDS_STEP, unit: '秒', hint };
}
function selectedLevelDuration(state, operatorId, skillId) {
  const duration = finite(getSkillLevel(getSkill(getOperatorById(operatorId), skillId), state?.skill?.level)?.duration, null);
  return duration > 0 ? duration : null;
}
function fixedSkillDuration(state, operatorId, skillId) {
  const table = selectedLevelDuration(state, operatorId, skillId);
  if (table !== null) return { seconds: table, source: 'table' };
  const key = skillKey(operatorId, skillId);
  const pattern = key !== null && Object.hasOwn(DURATION_TEXT_PATTERNS, key)
    ? DURATION_TEXT_PATTERNS[key] : null;
  if (!pattern) return null;
  const level = getSkillLevel(getSkill(getOperatorById(operatorId), skillId), state?.skill?.level);
  const match = pattern.exec(String(level?.desc ?? ''));
  const seconds = match ? finite(match[1], null) : null;
  return seconds !== null && seconds > 0 ? { seconds, source: 'desc' } : null;
}
function skillIds(state, result) {
  return { operatorId: state?.operator?.id ?? result?.facts?.operatorId ?? '', skillId: state?.skill?.id ?? result?.facts?.skillId ?? '' };
}

function activePermanentMetrics(normal, reference, operatorId, skillId) {
  const normalSummary = normal?.summary;
  const normalRound = finite(normalSummary?.roundDamage, null);
  const normalInterval = finite(normalSummary?.actualInterval, null);
  const usableNormal = normal && normal.ok !== false && normal.coverage?.status !== 'zero'
    && normalSummary && typeof normalSummary === 'object'
    && normalRound !== null && normalInterval !== null && normalInterval > 0;
  if (!usableNormal) {
    return emptyMetrics(withReferenceNote(reference,
      pendingFallback(operatorId, skillId, '缺少普通攻击参考结果，稳定 DPS 待补。')));
  }
  const dps = normalRound / normalInterval;
  if (!Number.isFinite(dps)) {
    return emptyMetrics(withReferenceNote(reference,
      pendingFallback(operatorId, skillId, '稳定 DPS 超出可表示范围，待补。')));
  }
  return {
    totalDamage: null, dps, seconds: null,
    note: withReferenceNote(reference,
      `主动稳定 DPS 按每轮普攻 ${short(normalRound)} 伤害 ÷ 实际攻击间隔 ${short(normalInterval)} 秒计算；受击反伤单独统计并另列参考。`),
    inputs: [],
  };
}

function conditionalTriggerDamage(rows, reference) {
  const spec = reference?.triggerDamage;
  if (!spec || !Array.isArray(spec.rowIds) || spec.rowIds.length === 0) return null;
  const selected = spec.rowIds.map(rowId => rows.find(row => row?.id === rowId) ?? null);
  if (selected.some(row => row === null)) return null;
  const totals = selected.map(row => finite(row.total, null));
  const count = finite(selected[0].expectedCount, null);
  if (totals.some(value => value === null) || count === null) return null;
  return {
    label: spec.label,
    value: totals.reduce((sum, value) => sum + value, 0),
    count,
    unit: spec.unit,
  };
}

function triggerDetail(rows, spec, trigger) {
  const labels = Array.isArray(spec?.rowLabels) ? spec.rowLabels : [];
  const rowIds = Array.isArray(spec?.rowIds) ? spec.rowIds : [];
  if (!labels.length || labels.length !== rowIds.length) {
    return `${trigger.label} ${short(trigger.count)} ${trigger.unit}，伤害 ${short(trigger.value)}`;
  }
  const parts = rowIds.map((rowId, index) => {
    const row = rows.find(item => item?.id === rowId) ?? null;
    const count = finite(row?.expectedCount, finite(row?.count, null));
    const total = finite(row?.total, null);
    return count !== null && total !== null ? { label: labels[index], count, total } : null;
  });
  if (parts.some(part => part === null)) {
    return `${trigger.label} ${short(trigger.count)} ${trigger.unit}，伤害 ${short(trigger.value)}`;
  }
  const segments = parts.reduce((sum, part) => sum + part.count, 0);
  const name = trigger.label.replace(/总伤$/, '') || trigger.label;
  const breakdown = parts.map(part => `${part.label} ${short(part.count)} 段计 ${short(part.total)}`).join('，');
  return `${name} ${short(trigger.count)} ${trigger.unit}，共 ${short(segments)} 段。${breakdown}，合计 ${short(trigger.value)}。`;
}

function conditionalPermanentMetrics(result, reference, operatorId, skillId) {
  const summary = result?.summary;
  const rows = Array.isArray(result?.executions) ? result.executions : [];
  const interval = finite(summary?.actualInterval, null);
  const primary = rows.find(row => row?.id === 'primary') ?? null;
  const primaryTotal = finite(primary?.total, null);
  if (!(interval > 0) || primaryTotal === null) {
    return emptyMetrics(withReferenceNote(reference,
      pendingFallback(operatorId, skillId, '缺少主击伤害或攻击间隔，稳定 DPS 待补。')));
  }
  let dps = primaryTotal / interval;
  const perSecondIds = Array.isArray(reference?.perSecondRowIds) ? reference.perSecondRowIds : [];
  for (const rowId of perSecondIds) {
    const row = rows.find(item => item?.id === rowId);
    if (!row) continue;
    const count = finite(row.expectedCount, finite(row.count, 0));
    if (!(count > 0)) continue;
    const singleDamage = finite(row.singleDamage, null);
    if (singleDamage === null) {
      return emptyMetrics(withReferenceNote(reference,
        pendingFallback(operatorId, skillId, '缺少每秒单跳伤害，稳定 DPS 待补。')));
    }
    dps += singleDamage;
  }
  if (!Number.isFinite(dps)) {
    return emptyMetrics(withReferenceNote(reference,
      pendingFallback(operatorId, skillId, '稳定 DPS 超出可表示范围，待补。')));
  }
  const trigger = conditionalTriggerDamage(rows, reference);
  const detail = trigger ? triggerDetail(rows, reference.triggerDamage, trigger) : '';
  return {
    totalDamage: null, dps, seconds: null,
    note: withReferenceNote(reference, detail),
    inputs: [],
    ...(trigger ? { triggerDamage: trigger } : {}),
  };
}

function specialDurationMetrics(state, result, normal, reference, operatorId, skillId) {
  const summary = result.summary;
  const facts = result.facts ?? {};
  const maxSeconds = selectedLevelDuration(state, operatorId, skillId);
  if (maxSeconds === null) {
    return emptyMetrics(withReferenceNote(reference,
      pendingFallback(operatorId, skillId,
        '当前等级技能表缺少持续时间，有效攻击时间标称上限与总伤、DPS 待补。')));
  }
  const key = inputKey(operatorId, skillId, 'durationSeconds');
  const raw = finite(state?.talentInputs?.[key], 0);
  const seconds = Math.min(maxSeconds, Math.max(0, raw));
  const input = {
    key, label: '有效攻击时间', value: seconds, min: 0, max: maxSeconds, step: SECONDS_STEP, unit: '秒',
    hint: `填写有效攻击时间后计算总伤与 DPS；填 0 可清空时长，上限按当前等级标称时长 ${short(maxSeconds)} 秒计，超出按标称时长处理。`,
  };
  if (!(seconds > 0)) {
    return {
      totalDamage: null, dps: null, seconds: null,
      note: withReferenceNote(reference,
        `有效攻击时间待输入（0–${short(maxSeconds)} 秒）；填写后计算总伤与 DPS。`),
      inputs: [input],
    };
  }
  const skillRound = finite(summary.roundDamage, null);
  const normalRound = finite(normal?.summary?.roundDamage, null);
  const needsNormal = reference.kind === 'anchor';
  const missingNormal = seconds > 0 && needsNormal && (normal?.ok === false
    || normal?.coverage?.status === 'zero' || !normal?.summary || normalRound === null);
  const fps = finite(summary.fps, null);
  const frames = finite(summary.frames, null);
  const firstHit = summary.firstHit ?? facts.firstHit ?? 'after';
  const timingOk = fps !== null && fps > 0 && frames !== null && frames > 0;
  if (skillRound === null || missingNormal || !timingOk) {
    const fallback = missingNormal
      ? '缺少普通攻击参考结果，总伤与 DPS 待补。'
      : '缺少每轮伤害或攻击时序，总伤与 DPS 待补。';
    return emptyMetrics(withReferenceNote(reference, pendingFallback(operatorId, skillId, fallback)));
  }
  const rounds = countRoundsBefore(seconds, { fps, frames, offset: firstHit === 'immediate' ? 0 : 1 });
  const totalDamage = reference.kind === 'anchor'
    ? skillRound + normalRound * rounds
    : skillRound * rounds;
  if (!Number.isFinite(totalDamage)) {
    return emptyMetrics(withReferenceNote(reference,
      pendingFallback(operatorId, skillId, '总伤超出可表示范围，待补。')));
  }
  const dpsValue = totalDamage / seconds;
  const dps = Number.isFinite(dpsValue) ? dpsValue : null;
  const firstHitText = firstHit === 'immediate' ? '立即首击' : '首击在一个实际攻击间隔后';
  const formula = reference.kind === 'anchor'
    ? `总伤 = 一次锚击 ${short(skillRound)} + 每轮普攻 ${short(normalRound)} × 有效 ${rounds} 轮`
    : `总伤 = 每轮技能真伤 ${short(skillRound)} × 有效 ${rounds} 轮`;
  return {
    totalDamage, dps, seconds,
    note: withReferenceNote(reference,
      `有效攻击时间 ${short(seconds)} 秒，窗口按 [0, ${short(seconds)} 秒) 左闭右开统计，${firstHitText}，逻辑帧率 ${short(fps)} fps、每轮 ${short(frames)} 帧，计 ${rounds} 轮；${formula}；DPS 按有效攻击时间 ${short(seconds)} 秒计算${dps === null ? '，超出可表示范围，待补' : ''}。`),
    inputs: dps === null ? [] : [input],
  };
}

export function permanentMetrics(state, result, normal) {
  const { operatorId, skillId } = skillIds(state, result);
  const reference = skillAttackReference(operatorId, skillId);
  const summary = result?.summary;
  if (!result || result.ok === false || result.coverage?.status === 'zero' || !summary || typeof summary !== 'object') {
    return emptyMetrics(result?.coverage?.status === 'zero'
      ? '零伤技能，稳定 DPS 不适用。'
      : pendingFallback(operatorId, skillId, '缺少可用结算结果，稳定 DPS 待补。'));
  }
  if (reference?.kind === 'active') {
    return activePermanentMetrics(normal, reference, operatorId, skillId);
  }
  if (reference?.kind === 'conditional') {
    return conditionalPermanentMetrics(result, reference, operatorId, skillId);
  }
  const facts = result.facts ?? {};
  const interval = finite(summary.actualInterval, null);
  const noStableAttack = facts.counter === true || facts.tickOnly === true || summary.tickOnly === true
    || ['impact', 'tick', 'shot'].includes(facts.primaryUnit) || facts.subject != null || facts.basis != null
    || facts.singleCast === true || summary.castRounds != null || !(interval > 0);
  if (noStableAttack) {
    return emptyMetrics(pendingFallback(operatorId, skillId,
      '纯反伤或无稳定攻击频率，缺少可用攻击间隔，稳定 DPS 待补。'));
  }

  const rows = Array.isArray(result.executions) ? result.executions : [];
  let roundDamage = finite(summary.roundDamage, null);
  if (roundDamage === null) {
    const values = rows.map(row => finite(row?.perRound, null));
    roundDamage = values.length && values.every(value => value !== null)
      ? values.reduce((sum, value) => sum + value, 0) : null;
  }

  let perRound = 0;
  let perSecond = 0;
  const notes = [];
  const key = skillKey(operatorId, skillId);
  const contribution = key === null ? null : CONTRIBUTIONS.resolve(key);
  if (contribution) {
    const outcome = contribution(rows);
    if (outcome.invalid) return emptyMetrics(pendingFallback(operatorId, skillId, outcome.missingNote));
    perRound = outcome.perRound;
    perSecond = outcome.perSecond;
    notes.push(outcome.note);
  }
  if (roundDamage === null) {
    return emptyMetrics(pendingFallback(operatorId, skillId, '缺少可用每轮伤害，稳定 DPS 待补。'));
  }
  if (!notes.length) {
    const hasUncountedExplicit = rows.some(row => row?.trigger === 'explicitCount');
    notes.push('稳定 DPS 按每轮期望伤害 ÷ 实际攻击间隔计算。' + (hasUncountedExplicit ? '独立触发按所选次数单独统计，稳定 DPS 只计每轮期望伤害。' : ''));
  }
  const dps = (roundDamage + perRound) / interval + perSecond;
  return { totalDamage: null, dps: Number.isFinite(dps) ? dps : null, seconds: null,
    note: Number.isFinite(dps) ? notes.join('')
      : pendingFallback(operatorId, skillId, '稳定 DPS 超出可表示范围，待补。'), inputs: [] };
}

/** 永续参考输入：仅规则声明条件满足时按声明的替换值重算，其余返回 null。 */
export function permanentReferenceState(input) {
  const key = skillKey(input?.operator?.id, input?.skill?.id);
  return key === null ? null : CONTRIBUTIONS.referenceState(key, input);
}

export function durationMetrics(state, result, normal) {
  const { operatorId, skillId } = skillIds(state, result);
  const reference = skillAttackReference(operatorId, skillId);
  const summary = result?.summary;
  const facts = result?.facts ?? {};
  if (!result || result.ok === false || result.coverage?.status === 'zero' || !summary || typeof summary !== 'object') {
    return emptyMetrics(result?.coverage?.status === 'zero'
      ? '零伤技能，持续总伤与 DPS 不适用。'
      : pendingFallback(operatorId, skillId, '缺少可用总伤害，持续总伤与 DPS 待补。'));
  }
  if (reference?.kind === 'anchor' || reference?.kind === 'moving') {
    return specialDurationMetrics(state, result, normal, reference, operatorId, skillId);
  }
  const measure = summary.measure ?? facts.measure;
  if (measure === 'window') {
    const totalDamage = finite(summary.totalDamage, null);
    if (totalDamage === null) {
      return emptyMetrics(pendingFallback(operatorId, skillId, '窗口缺少可用总伤害，总伤与 DPS 待补。'));
    }
    const dps = finite(summary.dps, null);
    const seconds = finite(summary.windowDuration, null);
    if (dps !== null && seconds !== null && seconds > 0) return { totalDamage, dps, seconds, note: `按所选窗口时长 ${short(seconds)} 秒计算总伤与 DPS。`, inputs: [] };
    const knownWindow = seconds !== null && seconds > 0 ? seconds : null;
    const input = durationInput(state, operatorId, skillId,
      '含开场/收尾单次段，填写完整时长（不短于已知窗口）；填 0 可清空时长。');
    if (input.value > 0) {
      if (knownWindow !== null && input.value < knownWindow) {
        return { totalDamage, dps: null, seconds: null,
          note: `完整时长 ${short(input.value)} 秒短于已知窗口 ${short(knownWindow)} 秒；完整时长需不短于该窗口，DPS 待输入。`, inputs: [input] };
      }
      const value = totalDamage / input.value;
      return { totalDamage, dps: Number.isFinite(value) ? value : null, seconds: input.value,
        note: `含开场/收尾单次段，按完整时长 ${short(input.value)} 秒计算 DPS。`, inputs: [input] };
    }
    return { totalDamage, dps: null, seconds: null,
      note: '含开场/收尾单次段，总伤已计；完整时长待输入，填写后计算 DPS。', inputs: [input] };
  }
  const castDamage = finite(summary.castDamage, null);
  const castRounds = finite(summary.castRounds, null);
  const selectedTick = facts.tickOnly === true || summary.tickOnly === true;
  const singleCast = summary.singleCast === true;
  let totalDamage = castDamage;
  if (totalDamage === null && singleCast && !selectedTick) {
    totalDamage = finite(summary.roundDamage, null);
  }
  if (totalDamage === null) {
    return emptyMetrics(pendingFallback(operatorId, skillId,
      '当前按单跳或部分释放统计，完整总伤与 DPS 待补。'));
  }
  const explicitZeroRelease = singleCast && totalDamage === 0 && castRounds === 0;
  if (selectedTick && !(castRounds > 0) && !explicitZeroRelease) {
    return emptyMetrics(pendingFallback(operatorId, skillId,
      '当前按单跳或部分释放统计，完整总伤与 DPS 待补。'));
  }
  const fixed = fixedSkillDuration(state, operatorId, skillId);
  if (fixed !== null) {
    const value = totalDamage / fixed.seconds;
    return { totalDamage, dps: Number.isFinite(value) ? value : null, seconds: fixed.seconds,
      note: fixed.source === 'desc'
        ? `按完整释放总伤 ÷ 技能描述明确持续 ${short(fixed.seconds)} 秒计算 DPS。`
        : `按完整释放总伤 ÷ 技能等级时长 ${short(fixed.seconds)} 秒计算 DPS。`, inputs: [] };
  }
  const input = durationInput(state, operatorId, skillId,
    `完整释放总伤已计；填写完整时长后计算 DPS，范围 0–${MAX_SECONDS} 秒，步长 ${SECONDS_STEP}，填 0 可清空时长。`);
  if (input.value > 0) {
    const value = totalDamage / input.value;
    return { totalDamage, dps: Number.isFinite(value) ? value : null, seconds: input.value,
      note: `完整释放总伤按填写的完整时长 ${short(input.value)} 秒计算 DPS。`, inputs: [input] };
  }
  return { totalDamage, dps: null, seconds: null,
    note: '完整释放总伤已计；填写完整时长后计算 DPS，当前 DPS 待输入。', inputs: [input] };
}

export function sustainedMetrics(type, state, result, normal) {
  if (type === SKILL_CATEGORY.PERMANENT) return permanentMetrics(state, result, normal);
  if (type === SKILL_CATEGORY.DURATION) return durationMetrics(state, result, normal);
  return emptyMetrics('当前类型不适用永续或持续计算。');
}
