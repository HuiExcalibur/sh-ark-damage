import { fmt, num } from './format.js';
import { DAMAGE_TYPES } from './effect-schema.js';
import { MAX_COMPONENT_TEXT_LENGTH, MAX_HITS_PER_SEGMENT } from './consts/limits.js';
import { validateDirectDamage, withDirectDamage } from './direct-damage.js';
import { transformStageRows } from './overload.js';
import { normalizeWindowDuration, countRoundsBefore } from './timing.js';

const COMPOSITION_KEYS = new Set(['type', 'duration', 'parts']);
const PART_KEYS = new Set([
  'id', 'name', 'atk', 'scale', 'hits', 'damageType', 'at', 'duration',
]);
const PART_IDS = new Set(['open', 'window', 'end', 'after']);
const PART_ORDERS = [
  ['open', 'window', 'end'],
  ['open', 'window'],
  ['window', 'after'],
];

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function validateFixedComposition(composition) {
  if (!isRecord(composition)) throw new TypeError('固定分段接口无效');
  if (Object.keys(composition).some(key => !COMPOSITION_KEYS.has(key))) {
    throw new TypeError('固定分段接口包含未支持字段');
  }
  if (composition.type !== 'fixed') throw new TypeError('固定分段类型无效');
  if (typeof composition.duration !== 'number' || !Number.isFinite(composition.duration) || !(composition.duration > 0)) {
    throw new TypeError('固定分段持续时间无效');
  }
  if (!Array.isArray(composition.parts) || composition.parts.length < 1 || composition.parts.length > 4) {
    throw new TypeError('固定分段必须包含有效阶段');
  }
  const ids = new Set();
  for (const part of composition.parts) {
    if (!isRecord(part)) throw new TypeError('固定分段阶段参数无效');
    if (Object.keys(part).some(key => !PART_KEYS.has(key))) {
      throw new TypeError('固定分段阶段包含未支持字段');
    }
    if (typeof part.id !== 'string' || !PART_IDS.has(part.id) || ids.has(part.id)) {
      throw new TypeError('固定分段阶段标识无效或重复');
    }
    ids.add(part.id);
    if (typeof part.name !== 'string' || !part.name.trim() || part.name.length > MAX_COMPONENT_TEXT_LENGTH) {
      throw new TypeError('固定分段阶段名称无效');
    }
    if (typeof part.atk !== 'number' || !Number.isFinite(part.atk)) {
      throw new TypeError('固定分段阶段攻击加成无效');
    }
    if (typeof part.scale !== 'number' || !Number.isFinite(part.scale) || !(part.scale > 0)) {
      throw new TypeError('固定分段阶段攻击倍率无效');
    }
    if (!Number.isInteger(part.hits) || part.hits < 1 || part.hits > MAX_HITS_PER_SEGMENT) {
      throw new TypeError('固定分段阶段命中次数无效');
    }
    if (!DAMAGE_TYPES.includes(part.damageType)) {
      throw new TypeError('固定分段阶段伤害类型无效');
    }
    const hasAt = Object.hasOwn(part, 'at');
    const hasDuration = Object.hasOwn(part, 'duration');
    if (part.id === 'end') {
      if (hasDuration) throw new TypeError('固定分段阶段持续时间无效');
      if (!hasAt || typeof part.at !== 'number' || !Number.isFinite(part.at)
        || !(part.at > 0) || part.at > composition.duration) {
        throw new TypeError('固定分段阶段时点无效');
      }
    } else if (part.id === 'after') {
      if (hasAt) throw new TypeError('固定分段阶段时点无效');
      if (!hasDuration || typeof part.duration !== 'number' || !Number.isFinite(part.duration)
        || !(part.duration > 0)) {
        throw new TypeError('固定分段阶段持续时间无效');
      }
    } else {
      if (hasAt) throw new TypeError('固定分段阶段时点无效');
      if (hasDuration) throw new TypeError('固定分段阶段持续时间无效');
    }
  }
  const idsInOrder = composition.parts.map(part => part.id);
  if (!PART_ORDERS.some(order => order.length === idsInOrder.length
    && order.every((id, index) => id === idsInOrder[index]))) {
    throw new TypeError('固定分段阶段次序无效');
  }
  if (!ids.has('window')) throw new TypeError('固定分段缺少持续窗口阶段');
  return composition;
}

function findReferencePart(composition, facts, resolveFixedReference) {
  if (typeof resolveFixedReference !== 'function') {
    throw new TypeError('固定分段技能未获批准');
  }
  const referenceId = resolveFixedReference(facts);
  if (typeof referenceId !== 'string' || !referenceId) {
    throw new TypeError('固定分段参考阶段无效');
  }
  const reference = composition.parts.find(part => part.id === referenceId);
  if (!reference) throw new TypeError('固定分段参考阶段无效');
  return reference;
}

function partEffects(baseEffects, part, refPart) {
  if (part === refPart) return baseEffects;
  return [
    ...baseEffects,
    {
      type: 'attack', mode: 'directPct',
      value: (part.atk - refPart.atk) / 100,
      source: `${part.name} · 攻击加成切换`,
    },
    {
      type: 'attackScale', mode: 'mult',
      value: part.scale / refPart.scale,
      source: `${part.name} · 攻击倍率切换`,
      primaryOnly: true,
    },
  ];
}

function buildFixedSteps({ activeParts, parts, totalDamage, dps, summaryDuration }) {
  const cleanSteps = steps => (Array.isArray(steps) ? steps : [])
    .filter(step => step.id !== 'round-summary' && step.id !== 'window-summary');
  const partLines = parts.map(part => (part.dps == null
    ? `${part.name} · 单次 · ${part.hitCount} 次命中 · 最终攻击力 ${fmt(part.finalAtk)} · 合计 ${fmt(part.totalDamage)}`
    : `${part.name} · ${fmt(part.duration, 2)} 秒 · ${part.attackRounds} 轮 / ${part.hitCount} 段` +
      ` · 最终攻击力 ${fmt(part.finalAtk)} · 每轮 ${fmt(part.roundDamage)}` +
      ` · 合计 ${fmt(part.totalDamage)} · ${fmt(part.dps)} DPS`));
  const expression = `${parts.map(part => `${part.name} ${fmt(part.totalDamage)}`).join(' + ')} = ${fmt(totalDamage)}` +
    (dps == null
      ? '\n含开场/末击单次段，不计算整组 DPS'
      : `\n${fmt(totalDamage)} ÷ ${fmt(summaryDuration, 2)} 秒 = ${fmt(dps)} DPS`);
  return [
    ...activeParts.flatMap(entry => cleanSteps(entry.child.steps)),
    {
      id: 'fixed-parts', stage: '分阶段', title: '固定分段', tone: 'cyan',
      symbolic: '各段独立结算攻击加成、倍率、防御/法抗、保底、限伤与附伤后相加',
      expression: partLines.join('\n'),
      value: totalDamage, valueText: fmt(totalDamage), unit: '分段合计',
    },
    {
      id: 'window-summary', stage: '汇总', title: dps == null ? '固定分段合计' : '窗口总伤害 & DPS', tone: 'result',
      symbolic: dps == null ? '各段总伤相加（开场/收尾单次不计秒数）' : '各段总伤相加 ÷ 持续段总时长',
      expression, value: totalDamage, valueText: fmt(totalDamage), unit: '总伤害', badge: '分段合计',
      chips: parts.map(part => ({
        label: part.name,
        value: part.dps == null
          ? `单次 · ${part.hitCount} 次 · ${fmt(part.totalDamage)}`
          : `${fmt(part.duration, 2)} 秒 · ${part.attackRounds} 轮 · ${fmt(part.totalDamage)}`,
      })),
    },
  ];
}

export function settleFixedParts(plan, settle, resolveFixedReference) {
  const facts = plan.facts ?? {};
  const composition = validateFixedComposition(facts.composition);
  if (facts.measure !== undefined && facts.measure !== 'window') {
    throw new TypeError('固定分段仅支持窗口结算（measure = window）');
  }
  if (plan.skillSegments?.length) throw new TypeError('固定分段不支持独立技能段');
  if (facts.castRounds !== undefined) throw new TypeError('固定分段不支持有限弹药轮数');
  if (facts.singleCast === true) throw new TypeError('固定分段不支持单次释放口径');
  if (facts.attackProc) throw new TypeError('固定分段不支持弹药概率攻击');
  if (facts.progression) throw new TypeError('固定分段不支持命中推进');
  const warnings = [];
  const requested = normalizeWindowDuration(facts.windowDuration, warnings, 'window');

  const partsById = new Map(composition.parts.map(part => [part.id, part]));
  const afterPart = partsById.get('after') ?? null;
  let closeAt = null;
  if (facts.closeAt !== undefined && facts.closeAt !== null) {
    if (!Number.isInteger(facts.closeAt) || facts.closeAt < 0 || facts.closeAt > composition.duration) {
      throw new TypeError('固定分段关闭时点无效');
    }
    if (!afterPart) throw new TypeError('固定分段关闭时点仅适用于含关闭后阶段的组合');
    closeAt = facts.closeAt;
  }
  const effectiveDuration = Math.min(requested, composition.duration);
  const afterActive = Boolean(afterPart) && closeAt !== null
    && closeAt < composition.duration && requested >= closeAt;
  const windowDuration = closeAt !== null ? Math.min(requested, closeAt) : effectiveDuration;
  const endPart = partsById.get('end') ?? null;
  const endAt = endPart && Number.isFinite(endPart.at) ? endPart.at : 0;
  const endOccurs = Boolean(endPart) && effectiveDuration > endAt;

  const refPart = findReferencePart(composition, facts, resolveFixedReference);
  const refHits = Math.max(1, Math.floor(num(facts.hitsPerAttack, refPart.hits)));
  const refType = DAMAGE_TYPES.includes(facts.damageType)
    ? facts.damageType
    : (DAMAGE_TYPES.includes(refPart.damageType) ? refPart.damageType : 'physical');
  const defs = validateDirectDamage(plan.damageComponents ?? [], { internal: true });
  const baseEffects = Array.isArray(plan.effects) ? plan.effects : [];
  const { composition: _ignored, ...baseFacts } = facts;
  const commonPlan = {
    hooks: plan.hooks,
    modules: plan.modules,
    ...(plan.base ? { base: plan.base } : {}),
    ...(plan.source ? { source: plan.source } : {}),
  };

  const activeParts = [];
  for (const part of composition.parts) {
    let duration = 0;
    let timed = false;
    if (part.id === 'end' && !endOccurs) continue;
    if (part.id === 'after' && !afterActive) continue;
    if (part.id === 'window') {
      timed = true;
      duration = windowDuration;
    } else if (part.id === 'after') {
      timed = true;
      duration = part.duration;
    }
    const isRef = part === refPart;
    const segType = isRef ? refType : part.damageType;
    const segHits = isRef ? refHits : part.hits;
    const partDefs = part.id === 'window' ? defs
      : part.id === 'after' ? defs.filter(item => item.trigger.type !== 'explicitCount') : [];
    const stageDefs = part.id === 'after' && closeAt
      ? partDefs.map(item => (item.duration === undefined
        ? item : { ...item, duration: Math.max(0, item.duration - closeAt) }))
      : partDefs;
    const childPlan = {
      ...commonPlan,
      facts: { ...baseFacts, measure: 'hit', damageType: segType, hitsPerAttack: segHits },
      effects: partEffects(baseEffects, part, refPart),
      damageComponents: partDefs,
    };
    const child = withDirectDamage(settle(childPlan), childPlan, settle);
    activeParts.push({ part, timed, duration, segType, segHits, defs: stageDefs, child });
  }
  const windowEntry = activeParts.find(entry => entry.part.id === 'window');
  if (!windowEntry) throw new TypeError('固定分段缺少持续窗口阶段');
  const timing = {
    fps: windowEntry.child.fps,
    frames: windowEntry.child.frames,
    firstHit: windowEntry.child.firstHit,
    offset: windowEntry.child.firstHit === 'immediate' ? 0 : 1,
  };

  const parts = [];
  const components = [];
  const childWarnings = [];
  let totalDamage = 0;
  let attackRounds = 0;
  let hitCount = 0;
  let summaryDuration = 0;
  let hasSinglePart = false;
  let windowStage = null;
  for (const entry of activeParts) {
    const { part, timed, duration, segType, segHits, defs: stageDefs, child } = entry;
    const rounds = timed ? countRoundsBefore(duration, timing) : 1;
    const stage = transformStageRows(child, {
      part, rounds, hits: segHits, defs: stageDefs, startRound: 0,
    }, timing);
    const partHitCount = segHits * rounds;
    const partDps = timed ? (duration > 0 ? stage.totalDamage / duration : 0) : null;
    if (!Number.isFinite(stage.totalDamage) || !Number.isFinite(partDps ?? 0)) {
      throw new RangeError('固定分段合计伤害超出可计算范围');
    }
    const partOut = {
      id: part.id, name: part.name, duration: timed ? duration : 0,
      attackRounds: rounds, hitCount: partHitCount, damageType: segType,
      finalAtk: child.finalAtk, roundDamage: stage.roundDamage,
      totalDamage: stage.totalDamage, dps: partDps,
    };
    parts.push(partOut);
    components.push(...stage.rows);
    totalDamage += stage.totalDamage;
    if (timed) {
      attackRounds += rounds;
      summaryDuration += duration;
      if (part.id === 'window') windowStage = stage;
    } else {
      hasSinglePart = true;
    }
    hitCount += partHitCount;
    childWarnings.push(...(child.warnings ?? []));
  }
  if (!Number.isFinite(totalDamage) || !Number.isFinite(hitCount)) {
    throw new RangeError('固定分段合计伤害超出可计算范围');
  }
  const dps = hasSinglePart ? null : (summaryDuration > 0 ? totalDamage / summaryDuration : null);
  if (dps !== null && !Number.isFinite(dps)) throw new RangeError('固定分段 DPS 超出可计算范围');

  const windowChild = windowEntry.child;
  const result = {
    ...windowChild,
    effects: baseEffects,
    plan,
    facts: { ...plan.facts },
    measure: 'window',
    windowDuration: summaryDuration,
    hitsPerAttack: windowEntry.segHits,
    attackRounds,
    hitCount,
    roundDamage: windowStage.roundDamage,
    hitDamage: windowStage.hitDamage,
    totalDamage,
    dps,
    parts,
    components,
    shared: { ...windowChild.shared },
    timeline: null,
    segmentStages: windowChild.segmentStages,
    warnings: [...(plan.warnings ?? []), ...warnings, ...childWarnings],
    notes: [...(plan.notes ?? [])],
    steps: windowChild.detailed
      ? buildFixedSteps({ activeParts, parts, totalDamage, dps, summaryDuration })
      : [],
  };
  delete result.scenarioDamage;
  delete result.castRounds;
  delete result.castDamage;
  delete result.singleCast;
  delete result.tickOnly;
  delete result.skillDamage;
  delete result.skillHits;
  delete result.drones;
  if (defs.length) result.damageComponents = defs;
  else delete result.damageComponents;
  return result;
}
