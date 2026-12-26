/**
 * 纯函数伤害引擎：输入 = 结构化效果 JSON + facts，输出 = 指标 + 逐步 trace。
 * 不依赖 DOM、UI 状态或任何远程资源，便于 Node / 浏览器 / 其他工具直接复用。
 */
import {
  DAMAGE_TYPE_LABELS, SCOPE_LABELS,
  damageIncreaseGroupLabel, normalizeDamageIncreaseGroup, resolveFragileEffectKey,
} from './effect-schema.js';
import {
  DAMAGE_TYPE, DAMAGE_TYPES, SCOPES, MIN_DAMAGE_RATE, MINIMUM_DAMAGE_EPSILON,
} from './consts/damage.js';
import {
  ASPD, FPS, INVALID_INTERVAL_FALLBACK, FRAME_ROUNDING_COMPENSATION,
  MAX_TIMELINE_POINTS, FRAME_EPSILON,
} from './consts/timing.js';
import { EXECUTION_TYPE } from './consts/execution.js';
import { fmt, num, clamp } from './format.js';
import { normalizeWindowDuration } from './timing.js';
import { replacedByBasis } from './inheritance.js';
import { EXECUTION_BINDINGS } from './registries/execution.js';
import { makePlanEvaluatorFactory } from './factories/plan-evaluator.js';

export { EXECUTION_BINDINGS };

const MIN_DAMAGE_RATE_TEXT = `${MIN_DAMAGE_RATE * 100}%`;

/** 最终乘算修饰器的负因子修正：f < 0 → f + 1。 */
function correctedFactor(value) {
  const n = num(value, 1);
  return n < 0 ? n + 1 : n;
}

function uniqueStrings(list) {
  return [...new Set((list || []).filter((item) => typeof item === 'string' && item.length > 0))];
}

const signed = (value, digits = 2) => {
  const n = num(value, 0);
  return `${n >= 0 ? '+' : ''}${fmt(n, digits)}`;
};

export const createPlanEvaluator = makePlanEvaluatorFactory(evaluatePlanWithDispatch);

const evaluateWithRegisteredBindings = createPlanEvaluator(EXECUTION_BINDINGS);

/**
 * 对已经汇总好的 plan 求值。
 * @param {{facts: object, effects: object[], damageComponents?: object[], warnings?: string[], notes?: string[], modules?: object[], hooks?: object}} plan
 * @param {{settings?: {fps?: number}}} options
 */
export function evaluatePlan(plan, options) {
  return evaluateWithRegisteredBindings(plan, options);
}

function evaluatePlanWithDispatch(plan, { settings = {}, trace = true } = {}, dispatch, resolveFixedReference, resolveWaveLimits) {
  const cache = new Map();
  const execute = input => executeDamage(input, settings, cache, trace);
  const settle = (input) => {
    const proc=input.facts?.attackProc;
    const componentId=input.facts?.componentId;
    const componentProc=Boolean(proc && typeof componentId==='string' && componentId.length>0
      && proc.includeComponentId===componentId && input.facts?.damageType===DAMAGE_TYPE.PHYSICAL
      && input.base?.ref==='finalAtk');
    const unitProc=Boolean(proc?.includeUnit && input.facts?.unitAttack);
    if (!proc || (componentId!=null && !unitProc && !componentProc)) return execute(input);
    const {chance,scale,name}=proc;
    if (!Number.isFinite(chance) || chance<0 || chance>1 || !Number.isFinite(scale) || scale<=0) throw new RangeError('概率攻击参数无效');
    const base=execute(input);
    const active=execute({...input,facts:{...input.facts,measure:'hit'},effects:[...(componentProc ? (input.effects ?? []) : base.effects),
      {type:'attackScale',mode:'mult',value:scale,source:name,primaryOnly:true}]});
    base.segmentStages.branches = { normal: { ...base.segmentStages }, active: active.segmentStages, chance };
    const m=base, a=active;
    const mix=(x,y)=>x*(1-chance)+y*chance;
    const branch=v=>({basic:v.basicDamage,afterDefense:v.mitigatedDamage,minimum:v.isMinimum,beforeHooks:v.damageBeforeHooks,damage:v.finalDamage});
    m.proc={...proc,normal:branch(m),active:branch(a),positiveRate:mix(Number(m.finalDamage>0),Number(a.finalDamage>0))};
    m.finalDamage=mix(m.finalDamage,a.finalDamage);
    m.roundDamage=m.finalDamage*m.hitsPerAttack;
    if(!Number.isFinite(m.roundDamage)) throw new RangeError('概率攻击超出可计算范围');
    m.isMinimum=m.isMinimum && a.isMinimum;
    const summary=base.steps.at(-1)?.id==='window-summary'?base.steps.pop():null;
    if (trace) base.steps.push({id:'attack-proc',title:`${name} · 主击期望`,stage:'概率',tone:'accent',
      symbolic:'上方为普通分支；触发分支先提高攻击倍率，独立扣抗、保底及限伤后与普通分支按概率取期望。',
      expression:`触发：基本 ${fmt(a.basicDamage)} → 扣抗 ${fmt(a.mitigatedDamage)}${a.isMinimum?'（保底）':''} → 模式前 ${fmt(a.damageBeforeHooks)} → ${fmt(a.finalDamage)}\n${fmt(m.proc.normal.damage)} × ${fmt((1-chance)*100)}% + ${fmt(a.finalDamage)} × ${fmt(chance*100)}% = ${fmt(m.finalDamage)}`,
      value:m.finalDamage,valueText:fmt(m.finalDamage),unit:'期望单段'});
    if(base.timeline) {
      m.totalDamage=m.roundDamage*m.attackRounds;
      m.dps=m.totalDamage/m.windowDuration;
      base.timeline.roundDamage=m.roundDamage;
      base.timeline.totals=base.timeline.times.map(t=>(Math.round(t*m.fps/m.frames)+Number(m.firstHit==='immediate'))*m.roundDamage);
      if (trace) base.steps.push({...summary,title:'窗口期望伤害 & DPS',chips:undefined,value:m.totalDamage,valueText:fmt(m.totalDamage),
        expression:`${m.hitCount} 段 × ${fmt(m.finalDamage)} = ${fmt(m.totalDamage)}\n${fmt(m.totalDamage)} ÷ ${fmt(m.windowDuration)} 秒 = ${fmt(m.dps)} DPS`});
    }
    base.warnings=uniqueStrings([...base.warnings,...active.warnings]);
    return base;
  };
  const result = dispatch(plan, settle, { settings, trace, resolveFixedReference, resolveWaveLimits });
  return aggregate(result);
}

function createEffectQuery(effects) {
  const pick = (type, mode) => effects.filter((effect) => effect.type === type && effect.mode === mode);
  const sum = (type, mode) => pick(type, mode).reduce((total, effect) => total + num(effect.value, 0), 0);
  const product = (type, mode) => {
    const rows = pick(type, mode);
    return rows.length === 0 ? 1 : rows.reduce((acc, effect) => acc * correctedFactor(effect.value), 1);
  };
  return { pick, sum, product };
}

/** 创建贯穿全部求值阶段的上下文；各阶段函数统一接收并返回同一个 ctx。 */
function createEvaluationContext(plan, settings) {
  const facts = { ...plan.facts };
  if (typeof facts.isNormalAttack !== 'boolean') facts.isNormalAttack = facts.skillId === 'normal';
  const allEffects = Array.isArray(plan.effects) ? plan.effects : [];
  const effects = facts.basis ? allEffects.filter((effect) => !replacedByBasis(effect)) : allEffects;
  return {
    plan, settings, facts, basis: facts.basis, effects,
    warnings: [...(plan.warnings ?? [])],
    notes: [...(plan.notes ?? [])],
    ...createEffectQuery(effects),
  };
}

/** 第 1 阶段：清洗 facts 与 settings，补齐窗口时长和帧率边界。 */
function prepareFacts(ctx) {
  const { facts, settings, warnings } = ctx;
  const damageType = DAMAGE_TYPES.includes(facts.damageType)
    ? facts.damageType
    : DAMAGE_TYPE.PHYSICAL;
  const measure = facts.measure === 'hit' ? 'hit' : 'window';
  const firstHit = facts.firstHit === 'immediate' ? 'immediate' : 'after';
  const hitsPerAttack = Math.max(1, Math.floor(num(facts.hitsPerAttack, 1)));
  const baseAttack = Math.max(0, num(facts.baseAttack, 0));
  const baseIntervalRaw = num(facts.baseInterval, 1);
  const windowDuration = normalizeWindowDuration(facts.windowDuration, warnings, measure);

  const fpsRaw = num(settings.fps, FPS.DEFAULT);
  const fps = clamp(Math.round(fpsRaw) || FPS.DEFAULT, FPS.MIN, FPS.MAX);
  if (fps !== fpsRaw) warnings.push(`逻辑帧率已规范为 ${fps} fps（允许范围 ${FPS.MIN}–${FPS.MAX}）。`);

  Object.assign(ctx, {
    damageType,
    damageTypeLabel: DAMAGE_TYPE_LABELS[damageType],
    operatorName: facts.operatorName ?? '干员',
    skillName: facts.skillName ?? '技能',
    measure, firstHit, hitsPerAttack, baseAttack, baseIntervalRaw, windowDuration, fps,
  });
  return ctx;
}

/** 第 2 阶段：最终攻击力（属性四则运算）。 */
function resolveAttackPower(ctx) {
  const { baseAttack, basis, sum, product, warnings } = ctx;
  const atkDirectAdd = sum('attack', 'directAdd');
  const atkDirectPct = sum('attack', 'directPct');
  const atkFinalAdd = sum('attack', 'finalAdd');
  const atkFinalMult = product('attack', 'finalMult');
  const directFactor = Math.max(0, 1 + atkDirectPct);
  const finalAtk = Math.max(0, ((baseAttack + atkDirectAdd) * directFactor + atkFinalAdd) * atkFinalMult);
  if (!basis && finalAtk === 0) warnings.push('最终攻击力为 0：请检查基础攻击力、直接乘算与最终乘算。');
  Object.assign(ctx, { atkDirectAdd, atkDirectPct, atkFinalAdd, atkFinalMult, directFactor, finalAtk });
  return ctx;
}

/** 第 3 阶段：攻击力倍率、附加攻击与单段基本伤害。 */
function resolveBasicDamage(ctx) {
  const { basis, finalAtk, pick, sum } = ctx;
  const attackScaleEffects = pick('attackScale', 'mult');
  const attackScale = attackScaleEffects.reduce(
    (acc, effect) => Math.max(0, acc * num(effect.value, 1)),
    1,
  );
  const attackAddition = sum('attackAddition', 'add');
  const flatDamage = sum('flatDamage', 'add');
  const gatedAttackAddition = attackScale > 0 ? attackAddition : 0;
  const basicDamage = basis
    ? basis.value * (1 + basis.bonus / 100) * basis.scale
    : Math.max(0, finalAtk * attackScale + gatedAttackAddition + flatDamage);
  Object.assign(ctx, {
    attackScaleEffects, attackScale, attackAddition, flatDamage, gatedAttackAddition, basicDamage,
  });
  return ctx;
}

/** 第 4 阶段：攻速、攻击间隔与帧量化。 */
function resolveAttackTiming(ctx) {
  const { baseIntervalRaw, fps, sum, product, warnings } = ctx;
  const aspdBonus = sum('aspd', 'add');
  const rawAspd = ASPD.BASE + aspdBonus;
  const aspd = clamp(rawAspd, ASPD.MIN, ASPD.MAX);
  if (aspd !== rawAspd) warnings.push(`攻击速度 ${fmt(rawAspd, 1)} 已按游戏属性范围限制在 ${ASPD.MIN}–${ASPD.MAX}（按 ${fmt(aspd, 1)} 结算）。`);

  const intervalAdd = sum('interval', 'add');
  const intervalPct = sum('interval', 'directPct');
  const intervalMult = product('interval', 'finalMult');
  let intervalBeforeSpeed = (baseIntervalRaw + intervalAdd) * Math.max(0, 1 + intervalPct) * intervalMult;
  if (!(intervalBeforeSpeed > 0)) {
    warnings.push(`攻击间隔计算结果 ≤ 0，已按 ${INVALID_INTERVAL_FALLBACK} 秒处理。`);
    intervalBeforeSpeed = INVALID_INTERVAL_FALLBACK;
  }
  const rawInterval = intervalBeforeSpeed / (aspd / ASPD.BASE);
  const frames = Math.max(1, Math.round(rawInterval * fps * (1 + FRAME_ROUNDING_COMPENSATION)));
  const actualInterval = frames / fps;
  Object.assign(ctx, {
    aspdBonus, rawAspd, aspd, intervalAdd, intervalPct, intervalMult,
    intervalBeforeSpeed, rawInterval, frames, actualInterval,
  });
  return ctx;
}

/** 第 5 阶段：有效防御、法抗、元素抗性及对应范围限制。 */
function resolveTargetStats(ctx) {
  const { sum, pick, warnings } = ctx;
  const defenseBase = Math.max(0, sum('defense', 'base'));
  const defFlatReduce = Math.max(0, sum('defense', 'flatReduce'));
  const defPctReduceRaw = sum('defense', 'pctReduce');
  const defPctReduce = clamp(defPctReduceRaw, 0, 1);
  const defAfterReduce = Math.max(0, (defenseBase - defFlatReduce) * (1 - defPctReduce));

  const resBaseRaw = sum('resistance', 'base');
  const resBase = clamp(resBaseRaw, 0, 100);
  const resFlatReduce = Math.max(0, sum('resistance', 'flatReduce'));
  const reductions = pick('resistance', 'pctReduce');
  const pooled = clamp(reductions.filter(e => !e.independent).reduce((n, e) => n + num(e.value, 0), 0), 0, 1);
  const factors = reductions.filter(e => e.independent);
  const resPctReduce = factors.reduce((n, e) => 1 - (1 - n) * (1 - clamp(e.value, 0, 1)), pooled);
  const resAfterReduce = clamp((resBase - resFlatReduce) * (1 - resPctReduce), 0, 100);

  const elemBaseRaw = sum('elementResistance', 'base');
  const elemBase = clamp(elemBaseRaw, 0, 100);
  const elemFlatReduce = Math.max(0, sum('elementResistance', 'flatReduce'));
  const elemPctReduce = clamp(sum('elementResistance', 'pctReduce'), 0, 1);
  const effectiveElemRes = clamp((elemBase - elemFlatReduce) * (1 - elemPctReduce), 0, 100);

  const elemDirectBaseRaw = sum('elementDirectResistance', 'base');
  const elemDirectBase = clamp(elemDirectBaseRaw, 0, 100);
  const elemDirectFlatReduce = Math.max(0, sum('elementDirectResistance', 'flatReduce'));
  const elemDirectPctReduce = clamp(sum('elementDirectResistance', 'pctReduce'), 0, 1);
  const effectiveDirectElemRes = clamp(
    (elemDirectBase - elemDirectFlatReduce) * (1 - elemDirectPctReduce),
    0,
    100,
  );

  if (resBaseRaw < 0 || resBaseRaw > 100) warnings.push('目标法抗基础值已按属性范围限制在 0–100。');
  if (elemBaseRaw < 0 || elemBaseRaw > 100) warnings.push('目标元素伤害抗性基础值已按属性范围限制在 0–100。');
  if (elemDirectBaseRaw < 0 || elemDirectBaseRaw > 100) warnings.push('目标元素抗性（记录值）基础值已按属性范围限制在 0–100。');

  Object.assign(ctx, {
    defenseBase, defFlatReduce, defPctReduce, defAfterReduce,
    resBaseRaw, resBase, resFlatReduce, reductions, pooled, factors, resPctReduce, resAfterReduce,
    elemBaseRaw, elemBase, elemFlatReduce, elemPctReduce, effectiveElemRes,
    elemDirectBaseRaw, elemDirectBase, elemDirectFlatReduce, elemDirectPctReduce, effectiveDirectElemRes,
  });
  return ctx;
}

function resolvePenetration(ctx) {
  const { sum, defAfterReduce, resAfterReduce } = ctx;
  const defFlatPen = Math.max(0, sum('defPen', 'flat'));
  const defPctPen = clamp(sum('defPen', 'pct'), 0, 1);
  const resFlatPen = Math.max(0, sum('resPen', 'flat'));
  const resPctPenRaw = sum('resPen', 'pct');
  const resPctPen = clamp(resPctPenRaw, 0, 1);
  Object.assign(ctx, {
    defFlatPen, defPctPen, resFlatPen, resPctPenRaw, resPctPen,
    effectiveDefense: Math.max(0, (1 - defPctPen) * (defAfterReduce - defFlatPen)),
    effectiveRes: clamp((1 - resPctPen) * (resAfterReduce - resFlatPen), 0, 100),
  });
}

/** 第 6 阶段：抗性后伤害与 5% 保底（最少扣到 0）。 */
function resolveMitigation(ctx) {
  const { damageType, basicDamage, effectiveDefense, effectiveRes, effectiveElemRes } = ctx;
  let mitigatedDamage = 0;
  let rawBeforeFloor = null;
  let isMinimum = false;
  const minimumDamage = basicDamage * MIN_DAMAGE_RATE;

  if (damageType === DAMAGE_TYPE.PHYSICAL) {
    rawBeforeFloor = basicDamage - effectiveDefense;
    mitigatedDamage = Math.max(minimumDamage, rawBeforeFloor);
    isMinimum = basicDamage > 0 && rawBeforeFloor <= minimumDamage + MINIMUM_DAMAGE_EPSILON;
  } else if (damageType === DAMAGE_TYPE.ARTS) {
    rawBeforeFloor = basicDamage * 0.01 * (100 - effectiveRes);
    mitigatedDamage = Math.max(minimumDamage, rawBeforeFloor);
    isMinimum = basicDamage > 0 && rawBeforeFloor <= minimumDamage + MINIMUM_DAMAGE_EPSILON;
  } else if (damageType === DAMAGE_TYPE.ELEMENTAL) {
    rawBeforeFloor = basicDamage * 0.01 * Math.max(0, 100 - effectiveElemRes);
    mitigatedDamage = Math.max(minimumDamage, rawBeforeFloor);
    isMinimum = basicDamage > 0 && rawBeforeFloor <= minimumDamage + MINIMUM_DAMAGE_EPSILON;
  } else {
    // 真实伤害：无视防御、法抗与穿透，直接等于基本伤害
    mitigatedDamage = basicDamage;
  }
  mitigatedDamage = Math.max(0, mitigatedDamage);
  Object.assign(ctx, { mitigatedDamage, rawBeforeFloor, minimumDamage, isMinimum });
  return ctx;
}

/** 第 7 阶段：最终伤害乘区（倍率、增伤组、脆弱、逐来源减伤）。 */
function resolveFinalMultipliers(ctx) {
  const { damageType, mitigatedDamage, pick } = ctx;
  const damageScaleEffects = pick('damageScale', 'mult').filter(e => !e.skillDamageType || e.skillDamageType === damageType);
  const damageScale = damageScaleEffects.length === 0
    ? 1
    : damageScaleEffects.reduce((acc, effect) => acc * num(effect.value, 1), 1);

  const groupedIncrease = new Map();
  for (const [index, effect] of pick('damageIncrease', 'add').entries()) {
    const groupKey = normalizeDamageIncreaseGroup(effect.groupKey);
    const mapKey = groupKey === 'independent' ? `independent:${index}` : `group:${groupKey}`;
    const current = groupedIncrease.get(mapKey) ?? { groupKey, raw: 0, sources: [] };
    current.raw += num(effect.value, 0);
    if (typeof effect.source === 'string' && effect.source.trim()) current.sources.push(effect.source);
    groupedIncrease.set(mapKey, current);
  }
  const damageIncreaseGroups = [...groupedIncrease.values()].map((group) => ({
    ...group,
    factor: Math.max(0, 1 + group.raw),
  }));
  const damageIncreaseFactor = damageIncreaseGroups.reduce((acc, group) => acc * group.factor, 1);

  // 脆弱：同 effectKey + scope 取最高；不同名/不同 scope 各自乘算
  const fragileMap = new Map();
  for (const effect of pick('fragile', 'namedMax')) {
    const value = num(effect.value, 0);
    if (!(value > 0)) continue;
    const scope = SCOPES.includes(effect.scope) ? effect.scope : 'all';
    const effectKey = resolveFragileEffectKey(effect);
    const key = `${scope}|${effectKey}`;
    const current = fragileMap.get(key) ?? { effectKey, scope, value: 0, sources: [] };
    if (value > current.value) current.value = value;
    if (effect.source) current.sources.push(effect.source);
    fragileMap.set(key, current);
  }
  const fragileGroups = [...fragileMap.values()].map((group) => ({
    ...group,
    applies: group.scope === 'all' || group.scope === damageType,
  }));
  const fragileApplied = fragileGroups.filter((group) => group.applies);
  const fragileFactor = fragileApplied.reduce((acc, group) => acc * (1 + group.value), 1);

  const damageReductionEffects = pick('damageReduction', 'final').map((effect, index) => {
    const value = clamp(num(effect.value, 0), 0, 1);
    return {
      value,
      factor: Math.max(0, 1 - value),
      source: effect.source || `减伤来源 ${index + 1}`,
    };
  });
  const damageReductionFactor = damageReductionEffects.reduce((acc, row) => acc * row.factor, 1);
  const damageReduction = 1 - damageReductionFactor;

  const scaledDamage = mitigatedDamage * damageScale;
  const increasedDamage = scaledDamage * damageIncreaseFactor;
  const damageBeforeHooks = Math.max(0, increasedDamage * fragileFactor * damageReductionFactor);

  Object.assign(ctx, {
    damageScaleEffects, damageScale,
    damageIncreaseGroups, damageIncreaseFactor, fragileGroups, fragileApplied, fragileFactor,
    damageReductionEffects, damageReductionFactor, damageReduction,
    scaledDamage, increasedDamage, damageBeforeHooks,
  });
  return ctx;
}

/** 第 8 阶段：可选的模式适配器最终伤害钩子。 */
function resolveFinalHooks(ctx) {
  const { facts, effects, plan, damageType, damageBeforeHooks, warnings } = ctx;
  let finalDamage = damageBeforeHooks;
  const hookSteps = [];
  for (const hook of Array.isArray(plan.hooks?.afterFinalDamage) ? plan.hooks.afterFinalDamage : []) {
    if (!hook || typeof hook.run !== 'function') continue;
    const before = finalDamage;
    let after;
    try {
      after = num(hook.run(before, { facts, effects, damageType }), before);
    } catch (error) {
      warnings.push(`模式规则「${hook.label ?? hook.id ?? '未命名'}」执行失败，已跳过：${error?.message ?? error}`);
      continue;
    }
    if (!Number.isFinite(after)) after = before;
    after = Math.max(0, after);
    finalDamage = after;
    if (ctx.detailed) hookSteps.push({
      id: hook.id ?? 'adapter-hook',
      label: hook.label ?? '模式规则',
      before,
      after,
      expression: typeof hook.explain === 'function'
        ? String(hook.explain(before))
        : `${fmt(before)} → ${fmt(after)}`,
    });
  }
  Object.assign(ctx, { finalDamage, hookSteps, hookApplied: Boolean(plan.hooks?.afterFinalDamage?.some(hook => typeof hook?.run === 'function')) });
  return ctx;
}

/** 第 9 阶段：窗口轮数、命中次数与时间轴采样。 */
function resolveTimeline(ctx) {
  const { measure, windowDuration, fps, frames, firstHit, hitsPerAttack, finalDamage, warnings } = ctx;
  let attackRounds = null;
  let hitCount = null;
  const roundDamage = finalDamage * hitsPerAttack;
  let totalDamage = null;
  let dps = null;
  let timeline = null;

  if (measure === 'window') {
    const durationFrames = windowDuration * fps;
    const milestones = Math.max(0, Math.ceil(durationFrames / frames - FRAME_EPSILON));
    attackRounds = firstHit === 'after' ? Math.max(0, milestones - 1) : milestones;
    if (attackRounds === 0) {
      warnings.push('当前窗口内没有命中：可增加窗口时长，或将首击改为「立即命中」。');
    }
    hitCount = attackRounds * hitsPerAttack;
    totalDamage = roundDamage * attackRounds;
    dps = totalDamage / windowDuration;

    const offset = firstHit === 'after' ? 1 : 0;
    let indices = [];
    if (attackRounds <= MAX_TIMELINE_POINTS) {
      indices = Array.from({ length: attackRounds }, (_, index) => index);
    } else {
      for (let i = 0; i < MAX_TIMELINE_POINTS; i += 1) {
        indices.push(Math.round((i * (attackRounds - 1)) / (MAX_TIMELINE_POINTS - 1)));
      }
    }
    timeline = {
      count: attackRounds,
      sampled: attackRounds > MAX_TIMELINE_POINTS,
      times: indices.map((index) => ((index + offset) * frames) / fps),
      totals: indices.map((index) => (index + 1) * roundDamage),
      roundDamage,
      duration: windowDuration,
    };
  }
  Object.assign(ctx, { roundDamage, attackRounds, hitCount, totalDamage, dps, timeline });
  return ctx;
}

function snapshot(ctx, fields, types, ids, inputs = []) {
  const outputs = Object.freeze(Object.fromEntries(fields.map(key => [key, ctx[key]])));
  if (!ctx.detailed) return Object.freeze({ outputs });
  const sources = ctx.effects.filter(effect => types.includes(effect.type))
    .map(({ type, mode, value, source }) => Object.freeze({ type, mode, value, source }));
  const steps = ctx.steps.filter(step => ids.includes(step.id)).map(step => {
    if (step.chips) {
      step.chips.forEach(Object.freeze);
      Object.freeze(step.chips);
    }
    return Object.freeze(step);
  });
  return Object.freeze({ inputs: Object.freeze(Object.fromEntries(inputs.map(key => [key, ctx[key]]))),
    outputs, sources: Object.freeze(sources), steps: Object.freeze(steps) });
}

function sharedStage(ctx, cache, name, types, resolve, inputs) {
  const effects = ctx.effects.filter(effect => types.includes(effect.type));
  const keys = [...inputs, ...effects];
  const previous = cache.get(name);
  if (previous && previous.keys.length === keys.length && keys.every((key, index) => previous.keys[index] === key)) {
    Object.assign(ctx, previous.values);
    ctx.warnings.push(...previous.warnings);
    return;
  }
  const before = ctx.warnings.length;
  const values = {};
  const work = resolve({ ...ctx });
  for (const key of Object.keys(work)) if (!Object.hasOwn(ctx, key)) values[key] = work[key];
  Object.assign(ctx, values);
  cache.set(name, { keys, values, warnings: ctx.warnings.slice(before) });
}

const targetTypes = ['defense', 'resistance', 'elementResistance', 'elementDirectResistance'];
const timingTypes = ['aspd', 'interval'];

function executeDamage(plan, settings, cache, detailed) {
  const ctx = createEvaluationContext(plan, settings);
  ctx.detailed = detailed;
  prepareFacts(ctx);
  sharedStage(ctx, cache, 'attackPower', ['attack'], resolveAttackPower, [ctx.baseAttack, ctx.basis]);
  sharedStage(ctx, cache, 'attackTiming', timingTypes, resolveAttackTiming, [ctx.baseIntervalRaw, ctx.fps]);
  sharedStage(ctx, cache, 'targetStats', targetTypes, resolveTargetStats, []);
  if (plan.base) {
    const { ref, scale, value } = plan.base;
    const local = [{ type: 'attackScale', mode: 'mult', value: ref === 'finalAtk' ? scale : 0, source: plan.source }];
    if (ref !== 'finalAtk') local.push({ type: 'flatDamage', mode: 'add', value: value ?? ctx.defAfterReduce * scale, source: plan.source });
    ctx.effects = [...ctx.effects, ...local];
    Object.assign(ctx, createEffectQuery(ctx.effects));
  }
  resolveBasicDamage(ctx);
  resolvePenetration(ctx);
  resolveMitigation(ctx);
  resolveFinalMultipliers(ctx);
  resolveFinalHooks(ctx);
  resolveTimeline(ctx);
  ctx.steps = [];
  if (detailed) buildTrace(ctx);
  const shared = Object.freeze({
    attackPower: snapshot(ctx, ['atkDirectAdd', 'atkDirectPct', 'atkFinalAdd', 'atkFinalMult', 'finalAtk'], ['attack'], ['attribute'], ['baseAttack']),
    attackTiming: snapshot(ctx, ['rawAspd', 'aspd', 'intervalAdd', 'intervalPct', 'intervalMult', 'frames', 'actualInterval', 'intervalBeforeSpeed'], timingTypes, ['timing'], ['fps', 'baseIntervalRaw']),
    targetStats: snapshot(ctx, ['defFlatReduce', 'defPctReduce', 'defAfterReduce', 'resFlatReduce', 'resPctReduce', 'resAfterReduce', 'effectiveElemRes', 'effectiveDirectElemRes'], targetTypes, ['target-stats'], ['defenseBase', 'resBase', 'elemBase', 'elemDirectBase']),
  });
  const stages = {
    damageBase: snapshot(ctx, ['attackScale', 'attackAddition', 'gatedAttackAddition', 'flatDamage', 'basicDamage'], ['attackScale', 'attackAddition', 'flatDamage'], ['basic'], [plan.base?.ref ?? (plan.base ? 'flatDamage' : 'finalAtk')]),
    penetration: snapshot(ctx, ['defFlatPen', 'defPctPen', 'effectiveDefense', 'resFlatPen', 'resPctPen', 'effectiveRes'], ['defPen', 'resPen'], ['mitigation-stat'], ['defAfterReduce', 'resAfterReduce']),
    mitigation: snapshot(ctx, ['rawBeforeFloor', 'minimumDamage', 'isMinimum', 'mitigatedDamage'], [], ['mitigated'], ['basicDamage', 'damageType']),
    multipliers: snapshot(ctx, ['damageScale', 'damageIncreaseFactor', 'fragileFactor', 'damageReductionFactor', 'damageBeforeHooks'],
      ['damageScale', 'damageIncrease', 'fragile', 'damageReduction'], ['scale', 'final-mods'], ['mitigatedDamage']),
    final: snapshot(ctx, ['finalDamage'], [], ctx.hookSteps.map(step => step.id), ['damageBeforeHooks']),
  };
  ctx.shared = shared;
  ctx.segmentStages = stages;
  ctx.singleCast = plan.facts.singleCast === true;
  ctx.tickOnly = plan.facts.tickOnly === true;
  return ctx;
}

function primaryMetric(summary, facts) {
  if (summary.scenarioDamage != null) return { label: '本次合计', value: summary.scenarioDamage };
  if (facts?.composition?.type === EXECUTION_TYPE.FIXED) return { label: '分段合计', value: summary.totalDamage };
  if (summary.measure === 'window') return { label: '窗口 DPS', value: summary.dps };
  if (facts.isNormalAttack === true) return { label: '一次普攻合计', value: summary.roundDamage };
  if (summary.singleCast) return { label: '一次释放合计', value: summary.castDamage ?? summary.roundDamage };
  if (summary.tickOnly) return { label: '单跳伤害', value: summary.finalDamage };
  if (facts.basis) return { label: '本次条件伤害', value: summary.roundDamage };
  if (facts.primaryUnit === 'drone') return { label: '单个浮游单元 · 自爆前首击', value: summary.finalDamage };
  return summary.proc
    ? { label: '每轮期望合计', value: summary.roundDamage, expected: true }
    : { label: '每轮合计', value: summary.roundDamage };
}

const SUMMARY_FIELDS = [
  'damageType', 'damageTypeLabel', 'measure', 'firstHit', 'fps', 'baseAttack', 'finalAtk',
  'atkDirectPct', 'attackScale', 'flatDamage', 'basicDamage', 'aspd', 'intervalAdd', 'intervalBeforeSpeed',
  'rawInterval', 'frames', 'actualInterval', 'windowDuration', 'hitsPerAttack', 'attackRounds', 'hitCount',
  'defAfterReduce', 'defFlatPen', 'defPctPen', 'effectiveDefense', 'resAfterReduce', 'resFlatPen', 'resPctPen', 'effectiveRes',
  'effectiveElemRes', 'effectiveDirectElemRes', 'mitigatedDamage', 'isMinimum', 'damageScale',
  'damageIncreaseGroups', 'damageIncreaseFactor', 'fragileFactor', 'damageReductionFactor',
  'damageReduction', 'damageBeforeHooks', 'finalDamage', 'hookApplied', 'proc', 'stages', 'drones',
  'parts',
  'independentOnly', 'hitDamage', 'roundDamage', 'skillDamage', 'skillHits', 'scenarioDamage',
  'castRounds', 'castDamage', 'totalDamage', 'dps',
];

function aggregate(result) {
  const { detailed, components, steps, timeline, segmentStages: stages, shared, plan, facts } = result;
  const summary = {};
  for (const key of SUMMARY_FIELDS) {
    if (Object.hasOwn(result, key)) summary[key] = result[key];
  }
  if (result.singleCast) summary.singleCast = true;
  if (result.tickOnly) summary.tickOnly = true;
  const count = summary.hitCount ?? summary.hitsPerAttack;
  const rows = components ?? [{
    id: 'primary', name: '主击', damageType: summary.damageType, trigger: 'onHit',
    damage: summary.finalDamage, count, total: summary.totalDamage ?? summary.roundDamage, perRound: summary.roundDamage,
  }];
  const executions = rows.map(row => {
    const { damage, count: expectedCount, prob, ...info } = row;
    const hits = row.hits ?? (row.id === 'primary' ? summary.hitsPerAttack : 1);
    return {
      ...info, kind: row.kind ?? (row.id === 'primary' ? 'primary' : 'additional'),
      stages: row.stages ?? stages, singleDamage: damage, expectedCount,
      hits, triggerCount: row.triggerCount ?? expectedCount / Math.max(1, hits), probability: prob ?? 1,
    };
  });
  const primary = primaryMetric(summary, result.facts);
  summary.primary = {
    label: summary.proc && !primary.expected ? `期望 · ${primary.label}` : primary.label,
    value: primary.value,
  };
  summary.samples = timeline;
  if (detailed) {
    const stageSteps = new Set([...Object.values(result.shared), ...Object.values(stages)].flatMap(stage => stage.steps ?? []));
    summary.steps = steps.filter(step => !stageSteps.has(step));
  }
  return {
    ok: true, shared, executions, summary, facts,
    operatorName: result.operatorName, skillName: result.skillName, damageTypeLabel: result.damageTypeLabel,
    warnings: uniqueStrings(result.warnings), notes: uniqueStrings(result.notes),
    modules: plan.modules ?? [], effects: result.effects,
    ...(result.damageComponents ? { damageComponents: result.damageComponents } : {}),
    ...(result.skillSegments ? { skillSegments: result.skillSegments } : {}),
  };
}

export function calculationSteps(result) {
  if (!result.summary?.steps) return [];
  const first = result.executions[0]?.stages;
  const stages = first?.spans?.[0]?.stages ?? first ?? {};
  return [...new Set(
    [...Object.values(result.shared), ...Object.values(stages)]
      .flatMap(stage => stage.steps ?? []).concat(result.summary.steps),
  )];
}

/** 第 10 阶段：生成可解释的逐步 trace。 */
function buildTrace(ctx) {
  const {
    plan, settings, facts, basis, effects, warnings, notes, pick,
    sum, product, damageType, damageTypeLabel, operatorName, skillName, measure, firstHit,
    hitsPerAttack, baseAttack, baseIntervalRaw, windowDuration, fps, atkDirectAdd, atkDirectPct, atkFinalAdd,
    atkFinalMult, directFactor, finalAtk, attackScaleEffects, attackScale, attackAddition, flatDamage, gatedAttackAddition,
    basicDamage, aspdBonus, rawAspd, aspd, intervalAdd, intervalPct, intervalMult, intervalBeforeSpeed,
    rawInterval, frames, actualInterval, defenseBase, defFlatReduce, defPctReduce, defAfterReduce, defFlatPen,
    defPctPen, effectiveDefense, resBaseRaw, resBase, resFlatReduce, reductions, pooled, factors,
    resPctReduce, resAfterReduce, resFlatPen, resPctPenRaw, resPctPen, effectiveRes, elemBaseRaw, elemBase,
    elemFlatReduce, elemPctReduce, effectiveElemRes, elemDirectBaseRaw, elemDirectBase, elemDirectFlatReduce, elemDirectPctReduce, effectiveDirectElemRes,
    mitigatedDamage, rawBeforeFloor, minimumDamage, isMinimum, damageScaleEffects, damageScale,
    damageIncreaseGroups, damageIncreaseFactor, fragileGroups, fragileApplied, fragileFactor, damageReductionEffects, damageReductionFactor,
    damageReduction, scaledDamage, increasedDamage, damageBeforeHooks, finalDamage, hookSteps, roundDamage, attackRounds,
    hitCount, totalDamage, dps, timeline,
  } = ctx;
  // ---------- 10. 可视化 trace ----------
  const trace = [];
  const sf = signed;

  // 10.1 最终攻击力
  const attributeChips = [{ label: '基础攻击力', value: fmt(baseAttack) }];
  for (const effect of pick('attack', 'directAdd')) {
    attributeChips.push({ label: `直接加算 · ${effect.source ?? '未命名'}`, value: `${sf(effect.value)} 点` });
  }
  for (const effect of pick('attack', 'directPct')) {
    attributeChips.push({ label: `直接乘算 · ${effect.source ?? '未命名'}`, value: `${sf(effect.value * 100)}%` });
  }
  for (const effect of pick('attack', 'finalAdd')) {
    attributeChips.push({ label: `最终加算 · ${effect.source ?? '未命名'}`, value: `${sf(effect.value)} 点` });
  }
  for (const effect of pick('attack', 'finalMult')) {
    attributeChips.push({ label: `最终乘算 · ${effect.source ?? '未命名'}`, value: `×${fmt(correctedFactor(effect.value), 4)}` });
  }
  if(!basis) trace.push({
    id: 'attribute',
    stage: '属性',
    title: '最终攻击力',
    tone: 'accent',
    symbolic: '最终攻击力 = ((基础 + Σ直接加算) × (1 + Σ直接乘算) + Σ最终加算) × Π最终乘算',
    expression:
      `((${fmt(baseAttack)} + ${fmt(atkDirectAdd)}) × (1 + ${fmt(atkDirectPct * 100)}%) + ${fmt(atkFinalAdd)}) × ${fmt(atkFinalMult, 4)}` +
      ` = ${fmt(finalAtk)}`,
    value: finalAtk,
    valueText: fmt(finalAtk),
    unit: '攻击力',
    chips: attributeChips,
    note: [
      atkDirectPct < -1 + 1e-12 ? '1 + Σ直接乘算 小于 0，按 0 计。' : '',
      typeof facts.panelNote === 'string' ? facts.panelNote : '',
    ].filter(Boolean).join(' ') || undefined,
  });

  // 10.2 时间轴
  if (measure === 'window') {
    const timingChips = [
      { label: '基础攻击速度', value: `${ASPD.BASE}` },
      { label: '攻速修正前间隔', value: `${fmt(intervalBeforeSpeed, 4)} 秒` },
      { label: '攻击速度修正', value: `${sf(aspdBonus, 0)} 点` },
      { label: '结算攻速', value: fmt(aspd, 1) },
      { label: '逻辑帧率', value: `${fps} fps` },
      { label: '窗口时长', value: `${fmt(windowDuration, 2)} 秒` },
      { label: '首击', value: firstHit === 'immediate' ? '立即命中' : '一个间隔后' },
    ];
    trace.push({
      id: 'timing',
      stage: '时间轴',
      title: '攻击间隔与帧数',
      tone: 'cyan',
      symbolic: `间隔 = (基础秒数 + 固定变化) × (1 + Σ直接乘算) × Π最终乘算 ÷ (结算攻速 ÷ ${ASPD.BASE})；帧数 = max(1, round(间隔 × fps))`,
      expression:
        `(${fmt(baseIntervalRaw, 3)} + (${fmt(intervalAdd, 3)})) × (1 + ${fmt(intervalPct, 4)}) × ${fmt(intervalMult, 4)} → ${fmt(intervalBeforeSpeed, 4)} 秒\n` +
        `${fmt(intervalBeforeSpeed, 4)} ÷ (${fmt(aspd, 1)} ÷ ${ASPD.BASE}) = ${fmt(rawInterval, 4)} 秒\n` +
        `round(${fmt(rawInterval, 3)} × ${fps}) = ${frames} 帧 → ${frames} ÷ ${fps} = ${fmt(actualInterval, 3)} 秒`,
      value: actualInterval,
      valueText: fmt(actualInterval, 3),
      unit: '秒 / 轮',
      badge: aspd !== rawAspd ? '攻速已限制' : Math.round(rawInterval * fps) < 1 ? '帧数下限 1' : undefined,
      chips: timingChips,
      note: `${firstHit === 'immediate' ? '首击立即命中' : '首击在一个实际攻击间隔后命中'}；统计区间为左闭右开 [0, 窗口时长)，统计命中时刻早于窗口末尾的攻击。`,
    });
  }

  if (!facts.componentId) trace.push({
    id: 'target-stats', stage: '目标', title: '减防与削抗后的共享目标属性',
    symbolic: '先减固定值，再应用百分比削减；各段穿透在后续阶段计算。',
    expression: `防御：(${fmt(defenseBase)} − ${fmt(defFlatReduce)}) × (1 − ${fmt(defPctReduce * 100)}%) → ${fmt(defAfterReduce)}\n` +
      `法抗：(${fmt(resBase)} − ${fmt(resFlatReduce)}) × (1 − ${fmt(resPctReduce * 100)}%) → ${fmt(resAfterReduce)}`,
    valueText: `${fmt(defAfterReduce)} / ${fmt(resAfterReduce)}`, unit: '防御 / 法抗',
    chips: factors.map(factor => ({ label: factor.source, value: '独立乘算，已含在百分比削减中' })),
  });

  // 10.3 基本伤害
  const basicChips = [];
  if (attackScaleEffects.length === 0) basicChips.push({ label: '攻击力倍率', value: '×1.00（默认）' });
  for (const effect of attackScaleEffects) {
    basicChips.push({ label: `攻击力倍率 · ${effect.source ?? '未命名'}`, value: `×${fmt(Math.max(0, num(effect.value, 1)), 4)}` });
  }
  for (const effect of pick('attackAddition', 'add')) {
    basicChips.push({
      label: `原生附加攻击 · ${effect.source ?? '未命名'}`,
      value: `${sf(effect.value)} 点${attackScale > 0 ? '' : '（倍率为 0，按 0 点计）'}`,
    });
  }
  for (const effect of pick('flatDamage', 'add')) {
    basicChips.push({ label: `工具固定基数 · ${effect.source ?? '未命名'}`, value: `${sf(effect.value)} 点` });
  }
  if (hitsPerAttack > 1) basicChips.push({ label: '每轮段数', value: `${hitsPerAttack} 段（以下按单段结算）` });
  trace.push({
    id: 'basic',
    stage: '伤害',
    title: '基本伤害（单段）',
    tone: 'accent',
    symbolic: basis ? `基本伤害 = ${basis.label}${basis.bonus?' × (1 + 技能防御加成)':''} × 系数` : '基本伤害 = 最终攻击力 × Π攻击力倍率 + (倍率>0 ? Σ原生附加攻击 : 0) + Σ工具固定基数',
    expression: basis ? `${fmt(basis.value,4)}${basis.bonus?` × (1 + ${basis.bonus}%)`:''} × ${basis.scale} = ${fmt(basicDamage)}` : `${fmt(finalAtk)} × ${fmt(attackScale, 4)} + ${fmt(gatedAttackAddition)}（原生附加攻击${attackScale > 0 ? '' : '按 0 计'}） + ${fmt(flatDamage)} = ${fmt(basicDamage)}`,
    value: basicDamage,
    valueText: fmt(basicDamage),
    unit: '基本伤害',
    chips: basis ? [{label:basis.label,value:fmt(basis.value,4)}] : basicChips,
  });

  // 10.4 有效防御 / 法抗 / 元素抗性
  if (damageType === DAMAGE_TYPE.PHYSICAL) {
    const chips = [{ label: '减防后防御', value: fmt(defAfterReduce) }];
    if (defFlatPen) chips.push({ label: '固定穿透', value: `-${fmt(defFlatPen)}` });
    if (defPctPen) chips.push({ label: '百分比穿透', value: `${fmt(defPctPen * 100)}%` });
    trace.push({
      id: 'mitigation-stat',
      stage: '防御',
      title: '目标有效防御力',
      tone: 'rose',
      symbolic: '有效防御 = max(0, (1 − 百分比穿透) × (减防后防御 − 固定穿透))',
      expression:
        `max(0, (1 − ${fmt(defPctPen * 100)}%) × (${fmt(defAfterReduce)} − ${fmt(defFlatPen)})) = ${fmt(effectiveDefense)}`,
      value: effectiveDefense,
      valueText: fmt(effectiveDefense),
      unit: '有效防御',
      chips,
    });
  } else if (damageType === DAMAGE_TYPE.ARTS) {
    const chips = [{ label: '削抗后法抗', value: fmt(resAfterReduce) }];
    if (resFlatPen) chips.push({ label: '固定穿透', value: `-${fmt(resFlatPen)}` });
    if (resPctPen) chips.push({ label: '百分比穿透', value: `${fmt(resPctPen * 100)}%` });
    trace.push({
      id: 'mitigation-stat',
      stage: '法抗',
      title: '目标有效法术抗性',
      tone: 'rose',
      symbolic: '有效法抗 = clamp((1 − 百分比穿透) × (减抗后法抗 − 固定穿透), 0, 100)',
      expression:
        `clamp((1 − ${fmt(resPctPen * 100)}%) × (${fmt(resAfterReduce)} − ${fmt(resFlatPen)}), 0, 100) = ${fmt(effectiveRes)}`,
      value: effectiveRes,
      valueText: fmt(effectiveRes),
      unit: '有效法抗',
      chips,
    });
  } else if (damageType === DAMAGE_TYPE.ELEMENTAL) {
    trace.push({
      id: 'mitigation-stat',
      stage: '抗性',
      title: '目标有效元素伤害抗性',
      tone: 'rose',
      symbolic: '有效元素伤害抗性 = clamp((基础值 − 固定削减) × (1 − 百分比削减), 0, 100)',
      expression:
        `clamp((${fmt(elemBase)} − ${fmt(elemFlatReduce)}) × (1 − ${fmt(elemPctReduce * 100)}%), 0, 100) = ${fmt(effectiveElemRes)}`,
      value: effectiveElemRes,
      valueText: fmt(effectiveElemRes),
      unit: '有效元素伤害抗性',
      chips: [
        { label: '元素伤害抗性', value: fmt(elemBase) },
        ...(elemFlatReduce ? [{ label: '固定削减', value: `-${fmt(elemFlatReduce)}` }] : []),
        ...(elemPctReduce ? [{ label: '百分比削减', value: `-${fmt(elemPctReduce * 100)}%` }] : []),
        { label: '元素抗性（记录值）', value: fmt(elemDirectBase) },
      ],
      note: '元素伤害按目标的元素伤害抗性结算。',
    });
  }

  // 10.5 抗性后单段伤害
  if (damageType === DAMAGE_TYPE.PHYSICAL) {
    trace.push({
      id: 'mitigated',
      stage: '伤害',
      title: `防御后单段伤害（含 ${MIN_DAMAGE_RATE_TEXT} 保底）`,
      tone: isMinimum ? 'warn' : 'accent',
      symbolic: `物理伤害 = max(${MIN_DAMAGE_RATE_TEXT} × 基本伤害, 基本伤害 − 有效防御)`,
      expression:
        `${fmt(basicDamage)} − ${fmt(effectiveDefense)} = ${fmt(rawBeforeFloor)}；` +
        `${MIN_DAMAGE_RATE_TEXT} 保底 = ${fmt(minimumDamage)} → max = ${fmt(mitigatedDamage)}`,
      value: mitigatedDamage,
      valueText: fmt(mitigatedDamage),
      unit: '单段伤害',
      badge: isMinimum ? `触发 ${MIN_DAMAGE_RATE_TEXT} 保底` : '未触发保底',
      note: `${MIN_DAMAGE_RATE_TEXT} 是防御/抗性这一段的保底；伤害倍率、增伤、脆弱和减伤会继续在保底值上结算。`,
    });
  } else if (damageType === DAMAGE_TYPE.ARTS) {
    trace.push({
      id: 'mitigated',
      stage: '伤害',
      title: `法抗后单段伤害（含 ${MIN_DAMAGE_RATE_TEXT} 保底）`,
      tone: isMinimum ? 'warn' : 'accent',
      symbolic: `法术伤害 = max(${MIN_DAMAGE_RATE_TEXT} × 基本伤害, 基本伤害 × (1 − 有效法抗 ÷ 100))`,
      expression:
        `${fmt(basicDamage)} × (1 − ${fmt(effectiveRes)} ÷ 100) = ${fmt(rawBeforeFloor)}；` +
        `${MIN_DAMAGE_RATE_TEXT} 保底 = ${fmt(minimumDamage)} → max = ${fmt(mitigatedDamage)}`,
      value: mitigatedDamage,
      valueText: fmt(mitigatedDamage),
      unit: '单段伤害',
      badge: isMinimum ? `触发 ${MIN_DAMAGE_RATE_TEXT} 保底` : '未触发保底',
      note: `${MIN_DAMAGE_RATE_TEXT} 是防御/抗性这一段的保底；伤害倍率、增伤、脆弱和减伤会继续在保底值上结算。`,
    });
  } else if (damageType === DAMAGE_TYPE.ELEMENTAL) {
    trace.push({
      id: 'mitigated',
      stage: '伤害',
      title: `元素伤害抗性后单段伤害（含 ${MIN_DAMAGE_RATE_TEXT} 保底）`,
      tone: isMinimum ? 'warn' : 'accent',
      symbolic: `元素伤害 = max(${MIN_DAMAGE_RATE_TEXT} × 基本伤害, 1% × 基本伤害 × max(0, 100 − 有效元素伤害抗性))`,
      expression:
        `${fmt(basicDamage)} × 1% × (100 − ${fmt(effectiveElemRes)}) = ${fmt(rawBeforeFloor)}；` +
        `${MIN_DAMAGE_RATE_TEXT} 保底 = ${fmt(minimumDamage)} → max = ${fmt(mitigatedDamage)}`,
      value: mitigatedDamage,
      valueText: fmt(mitigatedDamage),
      unit: '单段伤害',
      badge: isMinimum ? `触发 ${MIN_DAMAGE_RATE_TEXT} 保底` : '未触发保底',
      note: '元素伤害按目标的元素伤害抗性结算。',
    });
  }

  // 10.6 伤害倍率
  const scaleChips = [];
  if (damageScaleEffects.length === 0) scaleChips.push({ label: '伤害倍率', value: '×1.00（默认）' });
  for (const effect of damageScaleEffects) {
    scaleChips.push({ label: `伤害倍率 · ${effect.source ?? '未命名'}`, value: `×${fmt(num(effect.value, 1), 4)}` });
  }
  trace.push({
    id: 'scale',
    stage: '倍率',
    title: '伤害倍率',
    tone: 'cyan',
    symbolic: '伤害倍率后 = 抗性后伤害 × Π伤害倍率',
    expression:
      `${fmt(mitigatedDamage)} × ${fmt(damageScale, 4)} = ${fmt(scaledDamage)}`,
    value: scaledDamage,
    valueText: fmt(scaledDamage),
    unit: '单段伤害',
    chips: scaleChips,
  });

  // 10.7 增伤 / 脆弱 / 减伤
  const finalChips = [];
  for (const group of damageIncreaseGroups) {
    finalChips.push({
      label: `增伤组 · ${damageIncreaseGroupLabel(group.groupKey)}`,
      value: `Σ ${sf(group.raw * 100)}% → ×${fmt(group.factor, 4)}${group.sources.length ? ` · ${group.sources.join(' / ')}` : ''}`,
    });
  }
  if (damageIncreaseGroups.length === 0) finalChips.push({ label: '同组增伤', value: '无（×1.0000）' });
  for (const group of fragileApplied) {
    finalChips.push({
      label: `脆弱 · ${group.effectKey}（${SCOPE_LABELS[group.scope] ?? group.scope}）`,
      value: `${sf(group.value * 100)}%（同名取最高）`,
    });
  }
  if (fragileApplied.length === 0) finalChips.push({ label: '脆弱', value: '无（×1.0000）' });
  for (const row of damageReductionEffects) {
    finalChips.push({
      label: `逐来源减伤 · ${row.source}`,
      value: `-${fmt(row.value * 100)}% → ×${fmt(row.factor, 4)}`,
    });
  }
  if (damageReductionEffects.length === 0) finalChips.push({ label: '目标最终减伤', value: '无（×1.0000）' });
  if (damageReductionEffects.length > 1) {
    finalChips.push({ label: '等效综合减伤', value: `${fmt(damageReduction * 100)}%（逐来源相乘的等效值，仅供展示）` });
  }
  const increaseExpression = damageIncreaseGroups.length
    ? damageIncreaseGroups.map((group) => fmt(group.factor, 4)).join(' × ')
    : '1.0000';
  const reductionExpression = damageReductionEffects.length
    ? damageReductionEffects.map((row) => `(1 − ${fmt(row.value * 100)}%)`).join(' × ')
    : '(1 − 0.00%)';
  trace.push({
    id: 'final-mods',
    stage: '乘区',
    title: '增伤分组 × 脆弱 × 逐来源减伤',
    tone: 'accent',
    symbolic: '最终单段 = 上一步 × Π增伤分组（同组相加、异组相乘） × Π(1 + 同名最高脆弱) × Π逐来源减伤（每源 max(0, 1 − r)）',
    expression:
      `${fmt(scaledDamage)} × 增伤组 ${increaseExpression} × 脆弱 ${fmt(fragileFactor, 4)} × ${reductionExpression}` +
      ` = ${fmt(damageBeforeHooks)}`,
    value: damageBeforeHooks,
    valueText: fmt(damageBeforeHooks),
    unit: '单段伤害',
    chips: finalChips,
  });

  // 10.8 模式钩子
  for (const step of hookSteps) {
    trace.push({
      id: step.id,
      stage: '模式',
      title: step.label,
      tone: 'mode',
      symbolic: '模式适配器 · 最终伤害钩子',
      expression: step.expression,
      value: step.after,
      valueText: fmt(step.after),
      unit: '单段伤害',
      badge: '模式规则',
    });
  }

  // 10.9 窗口汇总
  if (measure === 'window') {
    trace.push({
      id: 'window-summary',
      stage: '汇总',
      title: '窗口总伤害 & DPS',
      tone: 'result',
      symbolic: '总伤害 = 攻击轮数 × 每轮段数 × 单段伤害；DPS = 总伤害 ÷ 窗口时长',
      expression:
        `${attackRounds} 轮 × ${hitsPerAttack} 段 × ${fmt(finalDamage)} = ${fmt(totalDamage)}\n` +
        `${fmt(totalDamage)} ÷ ${fmt(windowDuration, 2)} 秒 = ${fmt(dps)} DPS`,
      value: totalDamage,
      valueText: fmt(totalDamage),
      unit: '总伤害',
      badge: '技能窗口',
      chips: [
        { label: '攻击轮数', value: `${attackRounds} 轮` },
        { label: '命中段数', value: `${hitCount} 段` },
        { label: '窗口 DPS', value: fmt(dps) },
        { label: '首击', value: firstHit === 'immediate' ? '立即命中' : '一个间隔后' },
      ],
    });
  }
  ctx.steps = trace;
  return ctx;
}
