import test from 'node:test';
import assert from 'node:assert/strict';
import { assertDeterministic } from './helpers/assert-deterministic.mjs';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';
import { damageSummary } from '../src/runtime/application/result-view.js';

const CYCLE = [2, 2, 4, 2];
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

function cyclePlan({
  firstHit = 'after', windowDuration = 20, defense = 30, resistance = 20, withHitArts = true,
} = {}) {
  return {
    facts: {
      measure: 'window', firstHit, baseAttack: 100, baseInterval: 14 / 30, windowDuration,
      damageType: 'physical', progression: { type: 'cycle', hits: CYCLE },
    },
    effects: [
      { type: 'defense', mode: 'base', value: defense },
      { type: 'resistance', mode: 'base', value: resistance },
    ],
    ...(withHitArts ? {
      damageComponents: [{
        id: 'hit-arts', name: '命中法伤', damageType: 'arts',
        trigger: { type: 'onHit' }, base: { value: 50 },
      }],
    } : {}),
  };
}

test('固定循环按完整周期与余数汇总，间隔后首击与立即首击只差右端余数', () => {
  const after = evaluatePlan(cyclePlan());
  assert.equal(after.summary.frames, 14);
  assert.equal(after.summary.attackRounds, 42);
  assert.equal(after.summary.hitCount, 104);
  assert.deepEqual(after.summary.stages.map(stage => stage.hitsPerAttack), CYCLE);
  assert.deepEqual(after.summary.stages.map(stage => stage.rounds), [11, 11, 10, 10]);
  close(after.summary.totalDamage, 104 * (70 + 40));
  close(after.summary.dps, after.summary.totalDamage / 20);
  assert.deepEqual(after.executions.map(row => row.total), [104 * 70, 104 * 40]);
  assert.equal(after.executions[1].expectedCount, 104);
  assert.equal(after.summary.samples.count, 42);
  assert.equal(after.summary.samples.times.length, 42);
  close(after.summary.samples.times[0], 14 / 30);
  assert.deepEqual(after.summary.samples.totals.slice(0, 4), [220, 440, 880, 1100]);
  close(after.summary.samples.totals.at(-1), after.summary.totalDamage);
  assert.ok(after.summary.steps.some(step => step.id === 'progression'));
  assert.equal(after.summary.steps.find(step => step.id === 'window-summary').value, after.summary.totalDamage);

  const immediate = evaluatePlan(cyclePlan({ firstHit: 'immediate' }));
  assert.equal(immediate.summary.attackRounds, 43);
  assert.equal(immediate.summary.hitCount, 108);
  assert.deepEqual(immediate.summary.stages.map(stage => stage.rounds), [11, 11, 11, 10]);
  close(immediate.summary.totalDamage, 108 * (70 + 40));
  assert.equal(immediate.summary.samples.times[0], 0);
  close(immediate.summary.samples.totals.at(-1), immediate.summary.totalDamage);
});

test('固定循环摘要命中、首轮与总伤一致，零命中均为 0', () => {
  const full = evaluatePlan(cyclePlan({ withHitArts: false }));
  assert.equal(full.summary.hitDamage, 70);
  assert.equal(full.summary.roundDamage, 140);
  assert.equal(full.summary.totalDamage, 7280);
  const summary = damageSummary(full);
  assert.equal(summary.hit, 70);
  assert.equal(summary.round, 140);

  const empty = evaluatePlan(cyclePlan({ withHitArts: false, windowDuration: 0.1 }));
  assert.equal(empty.summary.hitDamage, 0);
  assert.equal(empty.summary.roundDamage, 0);
  assert.equal(empty.summary.totalDamage, 0);
  assert.equal(empty.summary.dps, 0);
  const emptySummary = damageSummary(empty);
  assert.equal(emptySummary.hit, 0);
  assert.equal(emptySummary.round, 0);
});

test('固定循环重复求值不改输入，追踪开关保持核心数值与附伤期望一致', () => {
  const first = assertDeterministic(evaluatePlan, cyclePlan());
  const hitArts = first.executions.find(row => row.id === 'hit-arts');
  assert.equal(hitArts.expectedCount, 104);
  assert.equal(hitArts.probability, 1);
  close(hitArts.total, 104 * 40);
});

test('每段分别扣防、触发 5% 保底，并各自结算 onHit 法伤', () => {
  const r = evaluatePlan(cyclePlan({ defense: 500, resistance: 50 }));
  assert.equal(r.executions[0].singleDamage, 5);
  assert.equal(r.executions[1].singleDamage, 25);
  close(r.summary.totalDamage, 104 * (5 + 25));
  assert.equal(r.executions[0].expectedCount, 104);
  assert.equal(r.executions[1].expectedCount, 104);
});

test('右端命中排除，窗口内无命中时输出零与空曲线', () => {
  const exact = 14 / 30;
  const empty = evaluatePlan(cyclePlan({ firstHit: 'after', windowDuration: exact, withHitArts: false }));
  assert.equal(empty.summary.attackRounds, 0);
  assert.equal(empty.summary.hitCount, 0);
  assert.equal(empty.summary.totalDamage, 0);
  assert.equal(empty.summary.dps, 0);
  assert.deepEqual(empty.summary.stages, []);
  assert.equal(empty.summary.samples.count, 0);
  assert.deepEqual(empty.summary.samples.times, []);
  assert.deepEqual(empty.summary.samples.totals, []);

  const immediate = evaluatePlan(cyclePlan({ firstHit: 'immediate', windowDuration: exact, withHitArts: false }));
  assert.equal(immediate.summary.attackRounds, 1);
  assert.equal(immediate.summary.hitCount, 2);
  close(immediate.summary.totalDamage, 140);

  const boundary = evaluatePlan(cyclePlan({ firstHit: 'immediate', windowDuration: 42 / 30, withHitArts: false }));
  assert.equal(boundary.summary.attackRounds, 3);
  assert.equal(boundary.summary.hitCount, 8);
  const afterBoundary = evaluatePlan(cyclePlan({ firstHit: 'after', windowDuration: 42 / 30, withHitArts: false }));
  assert.equal(afterBoundary.summary.attackRounds, 2);
  assert.equal(afterBoundary.summary.hitCount, 4);
});

test('非法循环参数与不支持的组合直接报错', () => {
  const cases = [
    { type: 'cycle' },
    { type: 'cycle', hits: [] },
    { type: 'cycle', hits: [0] },
    { type: 'cycle', hits: [2, -1] },
    { type: 'cycle', hits: [2, 2.5] },
    { type: 'cycle', hits: ['2'] },
    { type: 'cycle', hits: [2, 2, 4, 2], extra: 1 },
    { type: 'cycle', hits: Array.from({ length: 101 }, () => 2) },
  ];
  for (const progression of cases) {
    const plan = cyclePlan();
    plan.facts.progression = progression;
    assert.throws(() => evaluatePlan(plan), /不支持的命中推进参数/);
  }
  const hitMeasure = cyclePlan();
  hitMeasure.facts.measure = 'hit';
  assert.throws(() => evaluatePlan(hitMeasure), /不支持的命中推进参数/);
  const segments = cyclePlan();
  segments.skillSegments = [{ damageType: 'physical', scale: 1 }];
  assert.throws(() => evaluatePlan(segments), /不支持的命中推进参数/);
  const explicit = cyclePlan();
  explicit.damageComponents = [{
    id: 'explicit', name: '独立触发', damageType: 'arts',
    trigger: { type: 'explicitCount', count: 2 }, base: { value: 10 },
  }];
  assert.throws(() => evaluatePlan(explicit), /独立触发次数/);
  const timed = cyclePlan();
  timed.damageComponents[0].duration = 5;
  assert.throws(() => evaluatePlan(timed), /限时附伤/);
});
