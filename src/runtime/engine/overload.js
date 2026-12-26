import { fmt, num } from './format.js';
import {
  MAX_COMPONENT_TEXT_LENGTH, MAX_HITS_PER_SEGMENT, MAX_OVERLOAD_WAVE_INTERVAL_FRAMES,
} from './consts/limits.js';
import { validateDirectDamage, withDirectDamage } from './direct-damage.js';
import {
  normalizeWindowDuration, countRoundsBefore, MAX_TIMELINE_POINTS,
} from './timing.js';

const COMPOSITION_KEYS = new Set(['type', 'splitRatio', 'timing', 'duration', 'parts']);
const WAVE_COMPOSITION_KEYS = new Set([...COMPOSITION_KEYS, 'repeatScale']);
const PART_KEYS = new Set(['id', 'name', 'atk', 'scale', 'hits']);
const WAVE_PART_KEYS = new Set([...PART_KEYS, 'intervalFrames']);

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function validateOverloadComposition(composition) {
  if (!isRecord(composition)) throw new TypeError('过载组合接口无效');
  const timing = composition.timing;
  if (timing !== 'continuous' && timing !== 'waves') {
    throw new TypeError('过载组合仅支持连续计时（continuous）或波次（waves）');
  }
  const compositionKeys = timing === 'waves' ? WAVE_COMPOSITION_KEYS : COMPOSITION_KEYS;
  if (Object.keys(composition).some(key => !compositionKeys.has(key))) {
    throw new TypeError('过载组合接口包含未支持字段');
  }
  if (composition.type !== 'overload') throw new TypeError('过载组合类型无效');
  if (composition.splitRatio !== 0.5) {
    throw new TypeError('过载组合切分比例无效（仅支持 splitRatio = 0.5 的半程切分）');
  }
  if (timing === 'waves') {
    const { repeatScale } = composition;
    if (typeof repeatScale !== 'number' || !Number.isFinite(repeatScale) || !(repeatScale > 0) || repeatScale > 1_000_000) {
      throw new TypeError('波次组合重复倍率无效');
    }
  }
  if (!Number.isFinite(composition.duration) || !(composition.duration > 0)) {
    throw new TypeError('过载组合持续时间无效');
  }
  if (!Array.isArray(composition.parts) || composition.parts.length !== 2) {
    throw new TypeError('过载组合必须包含两个阶段');
  }
  const partKeys = timing === 'waves' ? WAVE_PART_KEYS : PART_KEYS;
  const ids = new Set();
  for (const part of composition.parts) {
    if (!isRecord(part)) throw new TypeError('过载组合阶段参数无效');
    if (Object.keys(part).some(key => !partKeys.has(key))) {
      throw new TypeError('过载组合阶段包含未支持字段');
    }
    if (typeof part.id !== 'string' || !part.id.trim() || part.id.length > MAX_COMPONENT_TEXT_LENGTH || ids.has(part.id)) {
      throw new TypeError('过载组合阶段标识无效或重复');
    }
    ids.add(part.id);
    if (typeof part.name !== 'string' || !part.name.trim() || part.name.length > MAX_COMPONENT_TEXT_LENGTH) {
      throw new TypeError('过载组合阶段名称无效');
    }
    if (typeof part.atk !== 'number' || !Number.isFinite(part.atk)) {
      throw new TypeError('过载组合阶段攻击加成无效');
    }
    if (typeof part.scale !== 'number' || !Number.isFinite(part.scale) || !(part.scale > 0)) {
      throw new TypeError('过载组合阶段攻击倍率无效');
    }
    if (!Number.isInteger(part.hits) || part.hits < 1 || part.hits > MAX_HITS_PER_SEGMENT) {
      throw new TypeError('过载组合阶段命中次数无效');
    }
    if (timing === 'waves'
      && (!Number.isInteger(part.intervalFrames) || part.intervalFrames < 1 || part.intervalFrames > MAX_OVERLOAD_WAVE_INTERVAL_FRAMES)) {
      throw new TypeError('波次组合阶段间隔帧数无效');
    }
  }
  return composition;
}

function stageSwitchEffects(baseEffects, normalPart, overloadPart) {
  return [
    ...baseEffects,
    {
      type: 'attack', mode: 'directPct',
      value: (overloadPart.atk - normalPart.atk) / 100,
      source: `${overloadPart.name} · 攻击加成切换`,
    },
    {
      type: 'attackScale', mode: 'mult',
      value: overloadPart.scale / normalPart.scale,
      source: `${overloadPart.name} · 攻击倍率切换`,
      primaryOnly: true,
    },
  ];
}

function readWaveCounts(facts, resolveWaveLimits) {
  const counts = facts.waveCounts;
  if (!isRecord(counts)) throw new TypeError('波次组合需要传入有效波数（waveCounts）');
  const read = (key, fallback) => {
    const value = counts[key] === undefined ? fallback : counts[key];
    if (!Number.isInteger(value) || value < 0) throw new TypeError('波次组合的有效次数必须为非负整数');
    return value;
  };
  const normal = read('normal');
  const overload = read('overload');
  const normalExtra = read('normalExtra', 0);
  const overloadExtra = read('overloadExtra', 0);
  if (normalExtra > 0 || overloadExtra > 0) {
    if (typeof resolveWaveLimits !== 'function') {
      throw new TypeError('波次组合同波追加上限解析器无效');
    }
    const limits = resolveWaveLimits(facts);
    if (!isRecord(limits)
      || !Number.isSafeInteger(limits.normal) || limits.normal < 0
      || !Number.isSafeInteger(limits.overload) || limits.overload < 0) {
      throw new TypeError('波次组合同波追加上限无效');
    }
    if (normalExtra > normal * limits.normal) {
      throw new TypeError('波次组合普通阶段同波追加次数超出上限');
    }
    if (overloadExtra > overload * limits.overload) {
      throw new TypeError('波次组合过载阶段同波追加次数超出上限');
    }
  }
  return { normal, overload, normalExtra, overloadExtra };
}

export function transformStageRows(stageChild, stage, timing) {
  const { part, rounds: stageRounds, hits: stageHits, defs, startRound, explicitPrimary = false } = stage;
  const endRound = startRound + stageRounds;
  const defMap = new Map(defs.map(item => [item.id, item]));
  const rawRows = Array.isArray(stageChild.components) && stageChild.components.length > 0
    ? stageChild.components
    : [{
      id: 'primary', name: '主伤害', damageType: stageChild.damageType, trigger: 'onHit',
      damage: stageChild.finalDamage, count: stageHits, total: stageChild.finalDamage * stageHits,
      perRound: stageChild.finalDamage * stageHits, activeRounds: 1,
    }];
  const rows = [];
  const meta = [];
  let roundDamage = 0;
  let totalDamage = 0;
  let hitDamage = stageChild.finalDamage;

  for (const raw of rawRows) {
    const isPrimary = raw.id === 'primary';
    const def = isPrimary ? null : defMap.get(raw.id);
    const explicitRow = !isPrimary && raw.trigger === 'explicitCount';
    const row = { ...raw };
    row.partId = part.id;
    row.id = `${part.id}-${raw.id}`;
    row.name = `${part.name} · ${raw.name ?? (isPrimary ? '主伤害' : raw.id)}`;
    row.kind = isPrimary ? 'primary' : 'additional';
    row.stages = isPrimary
      ? { attackPower: stageChild.shared.attackPower, ...stageChild.segmentStages }
      : (raw.stages ?? stageChild.segmentStages);

    if (isPrimary) {
      if (explicitPrimary) row.trigger = 'explicitCount';
      row.hits = stageHits;
      row.basicDamage = stageChild.basicDamage;
      row.mitigatedDamage = stageChild.mitigatedDamage;
      row.fragileFactor = stageChild.fragileFactor;
      row.isMinimum = stageChild.isMinimum;
      row.damageBeforeHooks = stageChild.damageBeforeHooks;
    }

    if (explicitRow) {
      // 显式次数只归普通阶段一次：命中口径下 child 已经给出全局次数与合计。
      row.activeRounds = stageRounds;
      row.perRound = 0;
      totalDamage += row.total;
      meta.push({ row, activeCount: 0, perRound: 0, explicit: true });
    } else if (isPrimary) {
      const perRound = stageChild.finalDamage * stageHits;
      row.count = stageHits * stageRounds;
      row.perRound = perRound;
      row.total = perRound * stageRounds;
      row.activeRounds = stageRounds;
      row.triggerCount = stageRounds;
      roundDamage += perRound;
      totalDamage += row.total;
      meta.push({ row, activeCount: stageRounds, perRound, explicit: false });
    } else {
      const activeCount = def?.duration === undefined
        ? stageRounds
        : Math.max(0, Math.min(endRound, countRoundsBefore(def.duration, timing)) - startRound);
      const rawPerRound = raw.perRound ?? 0;
      const unitPerRound = activeCount > 0 ? rawPerRound : 0;
      row.activeRounds = activeCount;
      row.perRound = unitPerRound;
      row.total = unitPerRound * activeCount;
      row.count = (raw.count ?? 0) * activeCount;
      row.triggerCount = (raw.triggerCount ?? 0) * activeCount;
      roundDamage += unitPerRound;
      totalDamage += row.total;
      if (raw.trigger !== 'onAttack' && activeCount > 0 && stageHits > 0) {
        hitDamage += unitPerRound / stageHits;
      }
      meta.push({ row, activeCount, perRound: unitPerRound, explicit: false });
    }
    rows.push(row);
  }
  return { rows, meta, roundDamage, totalDamage, hitDamage };
}

function buildWaveStage(stageChild, { part, rounds, extraCount, defs, repeatChild }) {
  const stage = transformStageRows(stageChild, {
    part, rounds, hits: 1, defs, startRound: 0, explicitPrimary: true,
  });
  if (!repeatChild) return stage;
  const repeatRow = {
    id: `${part.id}-repeat`, name: `${part.name} · 同波追加`, partId: part.id,
    kind: 'additional', damageType: repeatChild.damageType, trigger: 'explicitCount',
    hits: 1, damage: repeatChild.finalDamage, count: extraCount, perRound: 0,
    total: repeatChild.finalDamage * extraCount, activeRounds: rounds, triggerCount: extraCount,
    basicDamage: repeatChild.basicDamage, mitigatedDamage: repeatChild.mitigatedDamage,
    fragileFactor: repeatChild.fragileFactor, isMinimum: repeatChild.isMinimum,
    damageBeforeHooks: repeatChild.damageBeforeHooks, stages: repeatChild.segmentStages,
  };
  stage.rows.splice(1, 0, repeatRow);
  stage.totalDamage += repeatRow.total;
  return stage;
}

function buildOverloadSteps({ normalChild, overloadChild, parts, totalDamage, dps, duration, symbolic }) {
  const cleanSteps = steps => (Array.isArray(steps) ? steps : [])
    .filter(step => step.id !== 'round-summary' && step.id !== 'window-summary');
  const partLines = parts.map(part => (
    `${part.name} · ${fmt(part.duration, 2)} 秒 · ${part.attackRounds} 轮 / ${part.hitCount} 段` +
    ` · 最终攻击力 ${fmt(part.finalAtk)} · 每轮 ${fmt(part.roundDamage)}` +
    ` · 合计 ${fmt(part.totalDamage)} · ${fmt(part.dps)} DPS`
  ));
  return [
    ...cleanSteps(normalChild.steps),
    ...cleanSteps(overloadChild.steps),
    {
      id: 'overload', stage: '分阶段', title: '过载组合分阶段', tone: 'cyan',
      symbolic,
      expression: partLines.join('\n'),
      value: totalDamage, valueText: fmt(totalDamage), unit: '窗口总伤',
    },
    {
      id: 'window-summary', stage: '汇总', title: '窗口总伤害 & DPS', tone: 'result',
      symbolic: '各阶段分项合计 ÷ 窗口时长',
      expression: `${parts.map(part => `${part.name} ${fmt(part.totalDamage)}`).join(' + ')} = ${fmt(totalDamage)}\n` +
        `${fmt(totalDamage)} ÷ ${fmt(duration, 2)} 秒 = ${fmt(dps)} DPS`,
      value: totalDamage, valueText: fmt(totalDamage), unit: '总伤害', badge: '窗口口径',
      chips: parts.map(part => ({
        label: part.name,
        value: `${fmt(part.duration, 2)} 秒 · ${part.attackRounds} 轮 · ${fmt(part.totalDamage)}`,
      })),
    },
  ];
}

function finishOverloadResult({
  plan, normalChild, overloadChild, normalStage, parts, components, totalDamage, dps,
  effectiveDuration, attackRounds, hitCount, hitsPerAttack, timeline, shared, warnings, steps, defs,
}) {
  const result = {
    ...normalChild,
    plan,
    facts: { ...plan.facts },
    measure: 'window',
    windowDuration: effectiveDuration,
    hitsPerAttack,
    attackRounds,
    hitCount,
    roundDamage: normalStage.roundDamage,
    hitDamage: normalStage.hitDamage,
    totalDamage,
    dps,
    parts,
    components,
    shared,
    timeline,
    segmentStages: normalChild.segmentStages,
    warnings,
    notes: [...(plan.notes ?? [])],
    steps,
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

function buildTimeline({ effectiveDuration, totalRounds, normalRounds, overloadRounds, timing, stageMetas, explicit }) {
  if (explicit) return null;
  const stages = [
    { start: 0, rounds: normalRounds, meta: stageMetas[0] },
    { start: normalRounds, rounds: overloadRounds, meta: stageMetas[1] },
  ];
  const cumulative = (completed) => {
    let total = 0;
    for (const stage of stages) {
      const done = Math.max(0, Math.min(stage.rounds, completed - stage.start));
      if (!done) continue;
      for (const item of stage.meta) {
        if (item.explicit) continue;
        const active = Math.min(done, item.activeCount);
        if (active > 0) total += active * item.perRound;
      }
    }
    return total;
  };
  let indices = [];
  if (totalRounds <= MAX_TIMELINE_POINTS) {
    indices = Array.from({ length: totalRounds }, (_, index) => index);
  } else {
    for (let i = 0; i < MAX_TIMELINE_POINTS; i += 1) {
      indices.push(Math.round((i * (totalRounds - 1)) / (MAX_TIMELINE_POINTS - 1)));
    }
  }
  return {
    count: totalRounds,
    sampled: totalRounds > MAX_TIMELINE_POINTS,
    times: indices.map(index => ((index + timing.offset) * timing.frames) / timing.fps),
    totals: indices.map(index => cumulative(index + 1)),
    roundDamage: null,
    duration: effectiveDuration,
  };
}

export function settleOverload(plan, settle, resolveWaveLimits) {
  const facts = plan.facts ?? {};
  const composition = validateOverloadComposition(facts.composition);
  if (facts.measure !== undefined && facts.measure !== 'window') {
    throw new TypeError('过载组合仅支持窗口结算（measure = window）');
  }
  if (plan.skillSegments?.length) throw new TypeError('过载组合不支持独立技能段');
  if (facts.castRounds !== undefined) throw new TypeError('过载组合不支持有限弹药轮数');
  if (facts.drones) throw new TypeError('过载组合不支持浮游单元');
  if (facts.progression) throw new TypeError('过载组合不支持命中推进');
  if (facts.primaryTrigger != null) throw new TypeError('过载组合不支持显式主击次数');
  if (facts.singleCast === true) throw new TypeError('过载组合不支持单次释放口径');
  if (facts.tickOnly === true) throw new TypeError('过载组合不支持单跳口径');

  const warnings = [];
  const windowDuration = normalizeWindowDuration(facts.windowDuration, warnings, 'window');
  const effectiveDuration = Math.min(windowDuration, composition.duration);
  const splitPoint = composition.duration * composition.splitRatio;
  const normalDuration = Math.min(effectiveDuration, splitPoint);
  const overloadDuration = Math.max(0, effectiveDuration - splitPoint);

  const [normalPart, overloadPart] = composition.parts;
  const defs = validateDirectDamage(plan.damageComponents ?? [], { internal: true });
  const baseEffects = Array.isArray(plan.effects) ? plan.effects : [];
  const commonPlan = {
    hooks: plan.hooks,
    modules: plan.modules,
    ...(plan.base ? { base: plan.base } : {}),
    ...(plan.source ? { source: plan.source } : {}),
  };
  const { composition: _ignored, ...baseFacts } = facts;

  if (composition.timing === 'waves') {
    const waveCounts = readWaveCounts(facts, resolveWaveLimits);
    const explicitDefs = defs.filter(item => item.trigger.type === 'explicitCount');
    if (explicitDefs.length) warnings.push('过载组合中的显式次数附伤仅计入普通阶段一次。');
    if (defs.length > explicitDefs.length) warnings.push('波次组合停攻，未计入随击附伤。');
    const stageFacts = { ...baseFacts, measure: 'hit', windowDuration: effectiveDuration, hitsPerAttack: 1 };
    const normalPrimary = settle({ ...commonPlan, facts: stageFacts, effects: baseEffects });
    const normalPlan = { ...commonPlan, facts: stageFacts, effects: baseEffects, damageComponents: explicitDefs };
    const normalChild = explicitDefs.length
      ? withDirectDamage(normalPrimary, normalPlan, settle)
      : normalPrimary;
    const overloadEffects = stageSwitchEffects(baseEffects, normalPart, overloadPart);
    const overloadChild = settle({ ...commonPlan, facts: stageFacts, effects: overloadEffects });
    const repeatChild = (extraCount, effects, part) => extraCount > 0
      ? settle({
        ...commonPlan, facts: stageFacts,
        effects: [...effects, {
          type: 'attackScale', mode: 'mult', value: composition.repeatScale,
          source: `${part.name} · 同波重复命中`, primaryOnly: true,
        }],
      })
      : null;
    const normalRepeat = repeatChild(waveCounts.normalExtra, baseEffects, normalPart);
    const overloadRepeat = repeatChild(waveCounts.overloadExtra, overloadEffects, overloadPart);
    const normalStage = buildWaveStage(normalChild, {
      part: normalPart, rounds: waveCounts.normal, extraCount: waveCounts.normalExtra,
      defs: explicitDefs, repeatChild: normalRepeat,
    });
    const overloadStage = buildWaveStage(overloadChild, {
      part: overloadPart, rounds: waveCounts.overload, extraCount: waveCounts.overloadExtra,
      defs: [], repeatChild: overloadRepeat,
    });
    const normalHitCount = waveCounts.normal + waveCounts.normalExtra;
    const overloadHitCount = waveCounts.overload + waveCounts.overloadExtra;
    const parts = [
      {
        id: normalPart.id, name: normalPart.name, duration: normalDuration,
        attackRounds: waveCounts.normal, hitCount: normalHitCount,
        extraCount: waveCounts.normalExtra,
        finalAtk: normalChild.finalAtk, roundDamage: normalStage.roundDamage,
        totalDamage: normalStage.totalDamage,
        dps: normalDuration > 0 ? normalStage.totalDamage / normalDuration : 0,
      },
      {
        id: overloadPart.id, name: overloadPart.name, duration: overloadDuration,
        attackRounds: waveCounts.overload, hitCount: overloadHitCount,
        extraCount: waveCounts.overloadExtra,
        finalAtk: overloadChild.finalAtk, roundDamage: overloadStage.roundDamage,
        totalDamage: overloadStage.totalDamage,
        dps: overloadDuration > 0 ? overloadStage.totalDamage / overloadDuration : 0,
      },
    ];
    const totalDamage = normalStage.totalDamage + overloadStage.totalDamage;
    if (!Number.isFinite(totalDamage)) throw new RangeError('过载组合合计伤害超出可计算范围');
    const dps = totalDamage / effectiveDuration;
    const components = [...normalStage.rows, ...overloadStage.rows];
    const attackRounds = waveCounts.normal + waveCounts.overload;
    const hitCount = normalHitCount + overloadHitCount;
    const steps = normalChild.detailed ? buildOverloadSteps({
      normalChild, overloadChild, parts, totalDamage, dps, duration: effectiveDuration,
      symbolic: '普通阶段与过载阶段分别按固定波数结算主击与同波追加，再按整窗汇总',
    }) : [];
    return finishOverloadResult({
      plan, normalChild, overloadChild, normalStage, parts, components, totalDamage, dps,
      effectiveDuration, attackRounds, hitCount, hitsPerAttack: 1, timeline: null,
      shared: { ...normalChild.shared },
      warnings: [
        ...(plan.warnings ?? []),
        ...warnings,
        ...(normalChild.warnings ?? []),
        ...(overloadChild.warnings ?? []),
        ...(normalRepeat?.warnings ?? []),
        ...(overloadRepeat?.warnings ?? []),
      ],
      steps, defs,
    });
  }

  const userHits = Math.max(1, Math.floor(num(facts.hitsPerAttack, 1)));
  const normalHits = userHits;
  const overloadHits = normalPart.hits === overloadPart.hits ? userHits : overloadPart.hits;
  const explicit = defs.some(item => item.trigger.type === 'explicitCount');
  if (explicit) warnings.push('过载组合中的显式次数附伤仅计入普通阶段一次。');
  const overloadDefs = defs.filter(item => item.trigger.type !== 'explicitCount');
  const stageFacts = { ...baseFacts, measure: 'hit', windowDuration: effectiveDuration };
  const base = settle({
    ...commonPlan,
    facts: { ...baseFacts, measure: 'window', windowDuration: effectiveDuration },
    effects: baseEffects,
  });
  const timing = {
    fps: base.fps,
    frames: base.frames,
    firstHit: base.firstHit,
    offset: base.firstHit === 'immediate' ? 0 : 1,
  };
  const totalRounds = countRoundsBefore(effectiveDuration, timing);
  const normalRounds = Math.min(totalRounds, countRoundsBefore(normalDuration, timing));
  const overloadRounds = Math.max(0, totalRounds - normalRounds);
  const overloadEffects = stageSwitchEffects(baseEffects, normalPart, overloadPart);

  const normalPlan = {
    ...commonPlan,
    facts: { ...stageFacts, hitsPerAttack: normalHits },
    effects: baseEffects,
    damageComponents: defs,
  };
  const normalChild = withDirectDamage(settle(normalPlan), normalPlan, settle);
  const overloadPlan = {
    ...commonPlan,
    facts: { ...stageFacts, hitsPerAttack: overloadHits },
    effects: overloadEffects,
    damageComponents: overloadDefs,
  };
  const overloadChild = withDirectDamage(settle(overloadPlan), overloadPlan, settle);

  const normalStage = transformStageRows(normalChild, {
    part: normalPart, rounds: normalRounds, hits: normalHits, defs, startRound: 0,
  }, timing);
  const overloadStage = transformStageRows(overloadChild, {
    part: overloadPart, rounds: overloadRounds, hits: overloadHits, defs: overloadDefs,
    startRound: normalRounds,
  }, timing);
  const parts = [
    {
      id: normalPart.id, name: normalPart.name, duration: normalDuration,
      attackRounds: normalRounds, hitCount: normalRounds * normalHits,
      finalAtk: normalChild.finalAtk, roundDamage: normalStage.roundDamage,
      totalDamage: normalStage.totalDamage,
      dps: normalDuration > 0 ? normalStage.totalDamage / normalDuration : 0,
    },
    {
      id: overloadPart.id, name: overloadPart.name, duration: overloadDuration,
      attackRounds: overloadRounds, hitCount: overloadRounds * overloadHits,
      finalAtk: overloadChild.finalAtk, roundDamage: overloadStage.roundDamage,
      totalDamage: overloadStage.totalDamage,
      dps: overloadDuration > 0 ? overloadStage.totalDamage / overloadDuration : 0,
    },
  ];
  const totalDamage = normalStage.totalDamage + overloadStage.totalDamage;
  if (!Number.isFinite(totalDamage)) throw new RangeError('过载组合合计伤害超出可计算范围');
  const dps = totalDamage / effectiveDuration;
  const components = [...normalStage.rows, ...overloadStage.rows];
  const hitCount = normalRounds * normalHits + overloadRounds * overloadHits;
  const timeline = buildTimeline({
    effectiveDuration, totalRounds, normalRounds, overloadRounds, timing,
    stageMetas: [normalStage.meta, overloadStage.meta], explicit,
  });
  const shared = { ...normalChild.shared, attackTiming: base.shared.attackTiming };
  const steps = normalChild.detailed ? buildOverloadSteps({
    normalChild, overloadChild, parts, totalDamage, dps, duration: effectiveDuration,
    symbolic: '普通阶段与过载阶段分别结算攻击力、倍率、抗性、保底与附伤，再按全局轮次汇总',
  }) : [];
  return finishOverloadResult({
    plan, normalChild, overloadChild, normalStage, parts, components, totalDamage, dps,
    effectiveDuration, attackRounds: totalRounds, hitCount, hitsPerAttack: normalHits,
    timeline, shared,
    warnings: [
      ...(plan.warnings ?? []),
      ...warnings,
      ...(base.warnings ?? []),
      ...(normalChild.warnings ?? []),
      ...(overloadChild.warnings ?? []),
    ],
    steps, defs,
  });
}
