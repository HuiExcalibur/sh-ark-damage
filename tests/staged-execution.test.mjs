import test from 'node:test';
import assert from 'node:assert/strict';
import { assertDeterministic } from './helpers/assert-deterministic.mjs';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';
import { validateDirectDamage } from '../src/runtime/engine/direct-damage.js';
import { parseModuleReplacement, overrideToModule } from '../src/runtime/engine/module-overrides.js';

const effect = (type, mode, value, source = type) => ({ type, mode, value, source });
const facts = { baseAttack: 800, baseInterval: 1, damageType: 'physical', measure: 'hit', hitsPerAttack: 1 };
const extra = (id, base, damageType = 'arts') => ({ id, name: id, damageType, base, trigger: { type: 'onHit' } });
const attack = { ref: 'finalAtk', scale: 0.8 };
const target = { ref: 'defAfterReduce', scale: 0.4 };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const probabilityPlan = {
  facts: { ...facts, baseAttack: 100, attackProc: { name: '强化', scale: 2, chance: 0.5 } },
  effects: [effect('defense', 'base', 150)],
  damageComponents: [{ ...extra('bonus', { value: 100 }), prob: 0.3 }],
};

test('内部局部穿防独享，先加固定穿防再乘百分比，不能从外部注入', () => {
  const local = effect('defPen', 'flat', 300, 'REA-X 三级');
  const side = extra('side', { ref: 'finalAtk', scale: 1 }, 'physical');
  const special = { ...side, id: 'special', effects: [local] };
  const effects = [effect('defense', 'base', 720), effect('defPen', 'flat', 20), effect('defPen', 'pct', 0.25)];
  for (const damageComponents of [[side, special], [special, side], [side]]) {
    const result = evaluatePlan({ facts, effects, damageComponents });
    for (const row of result.executions) {
      const stage = row.stages.penetration;
      assert.equal(stage.outputs.effectiveDefense, row.id === 'special' ? 300 : 525);
      assert.equal(stage.sources.some(item => item.source === local.source), row.id === 'special');
    }
  }
  for (const invalid of [{ value: -1 }, { value: Infinity }, { type: 'attack' }, { mode: 'pct' }, { id: 'illegal' }, { source: '' }]) {
    assert.throws(() => evaluatePlan({ facts, effects, damageComponents: [{ ...special, effects: [{ ...local, ...invalid }] }] }));
  }
  assert.throws(() => evaluatePlan({ facts, effects, damageComponents: [{ ...special, damageType: 'arts' }] }));
  const payload = { effects: [], damageComponents: [special] };
  assert.throws(() => parseModuleReplacement('offense', payload));
  assert.throws(() => overrideToModule('offense', payload));
});

test('受选之人：主击 400 穿防与额外攻击分离，期望 1000 / 1095 / 1180', () => {
  for (const [penetration, prob, total] of [[0, 0.2, 1000], [150, 0.3, 1095], [300, 0.35, 1180]]) {
    const effects = [effect('defense', 'base', 500), { ...effect('defPen', 'flat', 400), primaryOnly: true }];
    const component = { ...extra('extra', { ref: 'finalAtk', scale: 1 }, 'physical'), prob,
      ...(penetration ? { effects: [effect('defPen', 'flat', penetration, 'REA-X')] } : {}) };
    const result = evaluatePlan({ facts: { ...facts, baseAttack: 1000 }, effects, damageComponents: [component] });
    close(result.executions[0].singleDamage, 900);
    close(result.executions[1].singleDamage, 500 + penetration);
    close(result.summary.roundDamage, total);
  }
});

test('阶段输出只读，主击独享倍率，来源与轻量求值分离', () => {
  const plan = { facts, effects: [
    effect('attack', 'directAdd', 100), effect('attack', 'directPct', 1, '技能'), effect('attack', 'directPct', 0.2, '天赋'),
    effect('attack', 'finalAdd', 50), effect('attack', 'finalMult', 1.1),
    { ...effect('attackScale', 'mult', 2), primaryOnly: true },
  ], damageComponents: [extra('arts', attack)] };
  const result = evaluatePlan(plan);
  close(result.shared.attackPower.outputs.finalAtk, 2233);
  assert.throws(() => { result.shared.attackPower.outputs.finalAtk = 1; }, TypeError);
  const sources = result.shared.attackPower.sources.map(item => item.source);
  assert.ok(sources.includes('技能') && sources.includes('天赋'));
  close(result.executions[1].singleDamage, 1786.4);
  const light = evaluatePlan(plan, { trace: false });
  const { steps, ...numeric } = result.summary;
  assert.ok(steps.length);
  assert.deepEqual(numeric, light.summary);
  assert.deepEqual(result.warnings, light.warnings);
  assert.equal(light.shared.attackPower.steps, undefined);
  assert.equal(light.executions[1].stages.mitigation.steps, undefined);
  for (const key of ['metrics', 'trace', 'timeline']) assert.ok(!(key in result));
});

test('减防后防御和固定基数分别走法抗，不受主击穿防影响', () => {
  const effects = [effect('defense', 'base', 1000), effect('defense', 'flatReduce', 100), effect('defense', 'pctReduce', 0.2),
    { ...effect('defPen', 'flat', 400), primaryOnly: true }, effect('resistance', 'base', 30)];
  const components = [extra('shell', target), extra('fixed', { value: 350 })];
  for (const damageComponents of [components, [...components].reverse()]) {
    const { shared, executions } = evaluatePlan({ facts, effects, damageComponents });
    assert.equal(shared.targetStats.outputs.defAfterReduce, 720);
    assert.equal(executions[0].stages.penetration.outputs.effectiveDefense, 320);
    close(executions.find(row => row.id === 'shell').singleDamage, 201.6);
    close(executions.find(row => row.id === 'fixed').singleDamage, 245);
  }
  for (const ref of ['primary', 'other.basic', 'eval()', '__proto__']) {
    assert.throws(() => validateDirectDamage([extra('bad', { ref, scale: 1 })]), /bad/);
  }
});

test('替换分支先保底再加权，追加只按期望次数汇总', () => {
  const { executions } = evaluatePlan(probabilityPlan);
  close(executions[0].singleDamage, 27.5);
  close(executions[1].expectedCount, 0.3);
  close(executions[1].total, 30);
});

test('概率附伤重复求值不改输入，追踪开关保持期望数值与警告一致', () => {
  const first = assertDeterministic(evaluatePlan, probabilityPlan);
  const bonus = first.executions.find(row => row.id === 'bonus');
  close(bonus.expectedCount, 0.3);
  close(bonus.probability, 0.3);
  close(bonus.total, 30);
});

test('主击专属攻击力和减防不污染附伤，单次求值之外不复用目标', () => {
  const effects = [{ ...effect('attack', 'directAdd', 100), primaryOnly: true },
    { ...effect('defense', 'flatReduce', 200), primaryOnly: true }];
  for (const defense of [500, 1000, 0]) {
    const plan = { facts, effects: [...effects, effect('defense', 'base', defense)],
      damageComponents: [extra('attack', attack), extra('shell', target)] };
    const result = evaluatePlan(plan);
    close(result.shared.attackPower.outputs.finalAtk, 900);
    close(result.executions[1].singleDamage, 640);
    close(result.executions[2].singleDamage, defense * 0.4);
  }
});

test('触发次数、每次段数与期望段数分别可核对，独立次数不乘轮数', () => {
  const component = extra('extra', { value: 100 });
  const plan = { facts: { ...facts, measure: 'window', windowDuration: 10, firstHit: 'immediate', hitsPerAttack: 3,
    attackProc: { chance: 0.8, scale: 2, name: '强化' } }, effects: [],
    hooks: { afterFinalDamage: [{ id: 'test', label: '门槛', run: value => value === 800 ? 0 : value }] },
    damageComponents: [
      ...['onAttack', 'onHit', 'onDamage'].map(type => ({ ...component, id: type, trigger: { type }, prob: 0.5, hits: 2 })),
      { ...component, id: 'independent', trigger: { type: 'explicitCount', count: 3 }, hits: 2 },
    ] };
  const { executions, summary } = evaluatePlan(plan);
  assert.equal(summary.samples, null);
  for (const [index, count] of [10, 30, 24, 6].entries()) {
    const row = executions[index + 1];
    close(row.expectedCount, count);
    close(row.triggerCount * row.hits * row.probability, count);
    close(row.total, 100 * count);
  }
});
