import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertDeterministic } from './helpers/assert-deterministic.mjs';
import {
  EXECUTION_BINDINGS, createPlanEvaluator, evaluatePlan,
} from '../src/runtime/engine/calculator.js';
import { resolveFixedReference } from '../src/runtime/mechanics/fixed-approval.js';
import { resolveWaveLimits } from '../src/runtime/mechanics/execution-bindings.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { collectModules } from '../src/runtime/application/modules.js';
import { resolveCoverage } from '../src/runtime/mechanics/coverage.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { SKILL_CATEGORY, SKILL_CATEGORY_STRATEGY } from '../src/runtime/mechanics/consts/skill-category.js';
import { createSkillClassifier } from '../src/runtime/mechanics/factories/skill-classifier.js';
import { createSkillOutputResolver } from '../src/runtime/application/factories/skill-output.js';
import {
  SKILL_OUTPUT_BINDINGS, skillOutputResolver,
} from '../src/runtime/application/registries/skill-output.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setSkillLevelSelection, setSkillSelection,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
  `${label ? `${label}: ` : ''}${actual} != ${expected}`,
);
const pick = (id, skill) => setSkillSelection(setOperatorSelection(createInitialState(), id), skill);
const setup = (id, skill, level = 10) => setSkillLevelSelection(pick(id, skill), level);
const planFor = state => collectModules(state, { adapter: standardAdapter });
const runCalculate = state => calculate(state, {
  adapter: standardAdapter, trace: false, withBreakdown: false, withCurve: false, withSkillOutput: false,
});

function instrumentedEvaluator() {
  const counts = Object.fromEntries(EXECUTION_BINDINGS.map(([type]) => [type, 0]));
  const entries = EXECUTION_BINDINGS.map(([type, run]) => [type, (plan, settle, context) => {
    counts[type] += 1;
    return run(plan, settle, context);
  }]);
  return {
    counts,
    evaluate: createPlanEvaluator(entries, { resolveFixedReference, resolveWaveLimits }),
  };
}

const evaluateAssembled = createPlanEvaluator(undefined, { resolveFixedReference, resolveWaveLimits });

function evaluateOnce(plan, type) {
  const instrumented = instrumentedEvaluator();
  const result = instrumented.evaluate(plan);
  assert.equal(instrumented.counts[type], 1, `${type} 应只派发一次`);
  const total = Object.values(instrumented.counts).reduce((sum, count) => sum + count, 0);
  assert.equal(total, 1, '每次求值只应进入一个顶层路径');
  assert.deepEqual(result.summary, evaluateAssembled(plan).summary, '独立构造实例与生产装配结果一致');
  return result;
}

test('五条顶层路径逐类计数：只派发一次并选中对应实现', () => {
  const cello = setSkillLevelSelection(
    setSkillSelection(
      setModuleStageSelection(
        setModuleSelection(setOperatorSelection(createInitialState(), 'char_245_cello'), 'mod2'),
        2,
      ),
      'sk3',
    ),
    10,
  );
  assert.equal(resolveCoverage(cello, { manual: false }).independentOnly, true);
  const independentPlan = planFor(cello);
  assert.ok(independentPlan.damageComponents.some(item => item.id === 'rity-apoptosis'));
  independentPlan.facts.independentOnly = true;
  independentPlan.damageComponents = independentPlan.damageComponents
    .filter(item => item.trigger.type === 'explicitCount');
  const independent = evaluateOnce(independentPlan, 'independent');
  assert.equal(independent.summary.independentOnly, true);
  assert.equal(independent.executions.length, 1);

  const fixedPlan = planFor(setup('char_4082_qiubai', 'sk2'));
  assert.equal(fixedPlan.facts.composition?.type, 'fixed');
  const fixed = evaluateOnce(fixedPlan, 'fixed');
  assert.deepEqual(fixed.summary.parts.map(part => part.id), ['open', 'window', 'end']);

  for (const [id, timing] of [['char_4039_horn', 'continuous'], ['char_4247_oxi', 'waves']]) {
    const plan = planFor(setup(id, 'sk3'));
    assert.equal(plan.facts.composition?.type, 'overload');
    assert.equal(plan.facts.composition?.timing, timing);
    const result = evaluateOnce(plan, 'overload');
    assert.deepEqual(result.summary.parts.map(part => part.id), ['normal', 'overload']);
  }

  const progressionPlan = planFor(setup('char_1021_kroos2', 'sk2'));
  assert.ok(progressionPlan.facts.progression);
  const progression = evaluateOnce(progressionPlan, 'progression');
  assert.ok(progression.summary.stages.length > 0);
});

test('普通路径覆盖普通弹药、概率分支与无特殊标记普攻且只派发一次', () => {
  const ammoState = setup('char_4194_rmixer', 'sk2');
  const ammoPlan = planFor(ammoState);
  assert.equal(ammoPlan.facts.castRounds, 50);
  assert.equal(ammoPlan.facts.composition, undefined);
  assert.equal(ammoPlan.facts.progression, undefined);
  assert.equal(ammoPlan.facts.independentOnly, undefined);
  const ammo = evaluateOnce(ammoPlan, 'direct');
  const ammoExpected = runCalculate(ammoState);
  assert.equal(ammo.summary.castRounds, ammoExpected.summary.castRounds);
  close(ammo.summary.castDamage, ammoExpected.summary.castDamage, '弹药整匣');

  const procState = pick('char_124_kroos', 'sk1');
  const procPlan = planFor(procState);
  assert.ok(procPlan.facts.attackProc);
  assert.ok(procPlan.facts.attackProc.chance > 0 && procPlan.facts.attackProc.chance < 1);
  const proc = evaluateOnce(procPlan, 'direct');
  assert.equal(proc.summary.proc?.chance, procPlan.facts.attackProc.chance);
  const procExpected = runCalculate(procState);
  close(proc.summary.finalDamage, procExpected.summary.finalDamage, '概率期望');
  close(proc.summary.roundDamage, procExpected.summary.roundDamage, '概率每轮');

  const normalState = pick('char_103_angel', 'normal');
  const normalPlan = planFor(normalState);
  assert.equal(normalPlan.facts.skillId, 'normal');
  assert.equal(normalPlan.facts.composition, undefined);
  assert.equal(normalPlan.facts.progression, undefined);
  assert.equal(normalPlan.facts.independentOnly, undefined);
  const normal = evaluateOnce(normalPlan, 'direct');
  const normalExpected = runCalculate(normalState);
  assert.equal(normal.summary.hitsPerAttack, normalPlan.facts.hitsPerAttack);
  close(normal.summary.roundDamage, normalExpected.summary.roundDamage, '普攻每轮');
  assert.equal(normal.summary.primary.label, normalExpected.summary.primary.label);
});

test('导出的绑定不可变，独立求值器不覆盖生产路径', () => {
  assert.ok(Object.isFrozen(EXECUTION_BINDINGS));
  assert.ok(EXECUTION_BINDINGS.every(entry => Object.isFrozen(entry)));
  assert.deepEqual(
    EXECUTION_BINDINGS.map(([type]) => type),
    ['independent', 'fixed', 'overload', 'progression', 'direct'],
  );
  const plan = planFor(pick('char_103_angel', 'normal'));
  const before = evaluatePlan(plan).summary.roundDamage;
  const instrumented = instrumentedEvaluator();
  instrumented.evaluate(plan);
  assert.equal(instrumented.counts.direct, 1);
  assert.equal(evaluatePlan(plan).summary.roundDamage, before);
});

test('波次同波追加按每波 4/12 上限校验，裸入口与伪造限制不能绕过', () => {
  const oxiPlan = planFor(setup('char_4247_oxi', 'sk3'));
  const wavePlan = (counts = {}, facts = {}) => ({
    ...oxiPlan,
    facts: {
      ...oxiPlan.facts,
      ...facts,
      waveCounts: { normal: 1, overload: 1, normalExtra: 0, overloadExtra: 0, ...counts },
    },
  });

  const zero = evaluatePlan(wavePlan());
  assert.equal(zero.ok, true);
  assert.equal(zero.summary.attackRounds, 2);

  const legal = evaluateOnce(wavePlan({ normalExtra: 4, overloadExtra: 12 }), 'overload');
  assert.deepEqual(legal.summary.parts.map(part => part.hitCount), [5, 13]);
  assert.deepEqual(legal.summary.parts.map(part => part.extraCount), [4, 12]);
  assert.throws(() => evaluateAssembled(wavePlan({ normalExtra: 5 })), TypeError);
  assert.throws(() => evaluateAssembled(wavePlan({ overloadExtra: 13 })), TypeError);

  const forged = wavePlan({ normalExtra: 1 }, { waveLimits: { normal: 100, overload: 100 } });
  assert.throws(() => evaluatePlan(forged), TypeError);
  assert.throws(() => evaluatePlan(forged, {
    resolveWaveLimits: () => ({ normal: 100, overload: 100 }),
  }), TypeError);
  assert.throws(() => evaluateAssembled(wavePlan({ normalExtra: 5 }, {
    waveLimits: { normal: 100, overload: 100 },
  })), TypeError);

  for (const invalid of ['open', null, {}]) {
    assert.throws(() => createPlanEvaluator(undefined, {
      resolveFixedReference, resolveWaveLimits: invalid,
    }), TypeError);
  }

  const withoutLimits = createPlanEvaluator(undefined, { resolveFixedReference });
  assert.throws(() => withoutLimits(wavePlan({ normalExtra: 1 })), TypeError);

  const evaluateWithLimits = limits => createPlanEvaluator(undefined, {
    resolveFixedReference, resolveWaveLimits: () => limits,
  });
  for (const limits of [
    undefined, null, {}, { normal: 1 }, { overload: 1 },
    { normal: -1, overload: 12 }, { normal: 1, overload: 1.5 },
    { normal: '1', overload: 12 },
  ]) {
    assert.throws(() => evaluateWithLimits(limits)(wavePlan({ normalExtra: 1 })), TypeError);
  }

  const custom = createPlanEvaluator(undefined, {
    resolveFixedReference, resolveWaveLimits: () => ({ normal: 2, overload: 3 }),
  });
  const customLegal = custom(wavePlan({ normalExtra: 2, overloadExtra: 3 }));
  assert.deepEqual(customLegal.summary.parts.map(part => part.hitCount), [3, 4]);
  assert.throws(() => custom(wavePlan({ normalExtra: 3 })), TypeError);
  assert.throws(() => custom(wavePlan({ overloadExtra: 4 })), TypeError);
  assert.deepEqual(
    evaluateAssembled(wavePlan({ normalExtra: 3, overloadExtra: 4 })).summary.parts
      .map(part => part.hitCount),
    [4, 5],
  );
});

test('窗口独立段需显式窗口标记，名称由 primaryName 与 segment.name 传入', () => {
  const base = planFor(setup('char_391_rosmon', 'sk2'));
  assert.equal(base.facts.measure, 'window');
  assert.ok(Array.isArray(base.skillSegments) && base.skillSegments.length > 0);

  const factsWithoutFlag = { ...base.facts, aftershocks: base.facts.aftershocks ?? 1 };
  delete factsWithoutFlag.windowSkillSegments;
  assert.throws(() => evaluatePlan({ ...base, facts: factsWithoutFlag }), TypeError);
  assert.throws(() => evaluatePlan({
    ...base,
    facts: { ...factsWithoutFlag, windowSkillSegments: false },
  }), TypeError);

  const named = {
    ...base,
    facts: {
      ...base.facts,
      aftershocks: base.facts.aftershocks ?? 1,
      windowSkillSegments: true,
      primaryName: '主击名称',
    },
    skillSegments: base.skillSegments.map((segment, index) => (
      index === 0 ? { ...segment, name: '余震名称' } : segment
    )),
  };
  const result = evaluatePlan(named);
  assert.equal(result.executions.find(row => row.id === 'primary')?.name, '主击名称');
  assert.equal(result.executions.find(row => row.id === 'skill-2')?.name, '余震名称');
});

test('固定分段重复求值与追踪开关不改变数值、分段合计、警告与输入', () => {
  const fixedPlan = planFor(setup('char_4082_qiubai', 'sk2'));
  assert.equal(fixedPlan.facts.composition?.type, 'fixed');
  assertDeterministic(evaluateAssembled, fixedPlan);
});

test('技能分类器工厂校验声明并保持二开关闭、被动、有限时长与固定分类优先', () => {
  const key = 'test:skill';
  const entries = [
    { key, strategy: SKILL_CATEGORY_STRATEGY.SECOND_ACTIVATION, category: SKILL_CATEGORY.SINGLE },
    { key: 'test:fixed', strategy: SKILL_CATEGORY_STRATEGY.FIXED, category: SKILL_CATEGORY.AMMO },
  ];
  assert.throws(() => createSkillClassifier([...entries, entries[0]]), /key 重复/);
  assert.throws(() => createSkillClassifier([
    { key, strategy: 'bogus', category: SKILL_CATEGORY.SINGLE },
  ]), /未知策略/);
  assert.throws(() => createSkillClassifier([
    { key, strategy: SKILL_CATEGORY_STRATEGY.FIXED, category: 'bogus' },
  ]), /非法分类/);

  const classifier = createSkillClassifier(entries);
  assert.equal(
    classifier.classify({ key, durationInfinite: true, secondActivationEnabled: true }),
    SKILL_CATEGORY.SINGLE,
  );
  assert.equal(classifier.classify({
    key, durationInfinite: true, secondActivationEnabled: false, passive: true,
  }), SKILL_CATEGORY.PERMANENT);
  assert.equal(classifier.classify({
    key, durationInfinite: true, secondActivationEnabled: false, finiteDuration: true,
  }), SKILL_CATEGORY.DURATION);
  assert.equal(classifier.classify({
    key: 'test:fixed', durationInfinite: true, secondActivationEnabled: true, passive: true,
  }), SKILL_CATEGORY.AMMO);
});

test('技能输出解析器工厂校验重复、处理器、类型与元数据隔离，并覆盖真实四类注册', () => {
  const definition = overrides => ({
    meta: { label: '单次', dpsLabel: '循环 DPS' },
    metrics: () => ({ totalDamage: 12, dps: 3 }),
    ...overrides,
  });
  assert.throws(() => createSkillOutputResolver([
    [SKILL_CATEGORY.SINGLE, definition()],
    [SKILL_CATEGORY.SINGLE, definition()],
  ]), /重复注册/);
  assert.throws(() => createSkillOutputResolver([
    [SKILL_CATEGORY.SINGLE, definition({ metrics: 'bad' })],
  ]), /求值必须是函数/);
  assert.throws(() => createSkillOutputResolver([
    ['bogus', definition()],
  ]), /未知技能输出类型/);

  const source = { label: '原始', dpsLabel: '原始 DPS' };
  const resolver = createSkillOutputResolver([
    [SKILL_CATEGORY.SINGLE, definition({ meta: source })],
    [SKILL_CATEGORY.DURATION, definition({
      meta: { label: '持续', dpsLabel: '技能 DPS' },
      metrics: () => ({ dps: 2 }),
    })],
  ]);
  source.label = '外部修改';
  source.dpsLabel = '外部 DPS';
  assert.equal(resolver.get(SKILL_CATEGORY.SINGLE).meta.label, '原始');
  assert.equal(resolver.resolve(SKILL_CATEGORY.SINGLE, {}).label, '原始');
  assert.equal(resolver.resolve(null), null);
  assert.throws(() => resolver.resolve(SKILL_CATEGORY.PERMANENT, {}), /未知技能输出类型/);
  assert.throws(() => resolver.resolve('bogus', {}), /未知技能输出类型/);

  const other = createSkillOutputResolver([
    [SKILL_CATEGORY.SINGLE, definition({ meta: { label: '另一实例', dpsLabel: '另一 DPS' } })],
  ]);
  assert.equal(resolver.resolve(SKILL_CATEGORY.SINGLE, {}).label, '原始');
  assert.equal(other.resolve(SKILL_CATEGORY.SINGLE, {}).label, '另一实例');
  assert.equal(resolver.has(SKILL_CATEGORY.DURATION), true);
  assert.equal(other.has(SKILL_CATEGORY.DURATION), false);

  assert.deepEqual(
    SKILL_OUTPUT_BINDINGS.map(([type]) => type),
    [SKILL_CATEGORY.SINGLE, SKILL_CATEGORY.PERMANENT, SKILL_CATEGORY.DURATION, SKILL_CATEGORY.AMMO],
  );
  assert.ok(Object.values(SKILL_CATEGORY).every(type => skillOutputResolver.has(type)));
});
