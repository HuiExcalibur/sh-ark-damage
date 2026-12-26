import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';

const plan = ({ baseInterval, aspd = 0, windowDuration = 15, firstHit = 'after' }) => ({
  facts: {
    operatorName: '测试干员',
    skillName: '测试技能',
    damageType: 'physical',
    baseAttack: 1000,
    baseInterval,
    hitsPerAttack: 1,
    measure: 'window',
    windowDuration,
    firstHit,
  },
  effects: aspd === 0 ? [] : [{ type: 'aspd', mode: 'add', value: aspd, source: '测试攻速' }],
  warnings: [],
  notes: [],
  hooks: {},
  modules: [],
});
const summary = options => evaluatePlan(plan(options)).summary;

test('数学半帧因浮点误差略低时仍按四舍五入取整', () => {
  for (const [baseInterval, aspd, expected] of [
    [0.84, 12, 23], // 0.84 / 1.12 * 30 = 22.5，浮点结果为 22.499999999999996
    [1.2, 60, 23], // 1.2 / 1.6 * 30 = 22.5
    [2.05, 0, 62], // 2.05 * 30 = 61.5，浮点结果为 61.49999999999999
  ]) {
    const product = (baseInterval / (1 + aspd / 100)) * 30;
    const m = summary({ baseInterval, aspd });
    assert.equal(m.fps, 30);
    assert.equal(m.frames, expected, `${baseInterval} / ${1 + aspd / 100} * 30 = ${product}`);
    assert.equal(m.actualInterval, expected / 30);
  }
});

test('半帧附近真正低于半帧的值保持向下舍入', () => {
  for (const [baseInterval, expected] of [
    [0.74999, 22], // 22.4997
    [0.7499999, 22], // 22.499997
    [2.04999, 61], // 61.4997
  ]) {
    const m = summary({ baseInterval });
    assert.equal(m.frames, expected, `${baseInterval} * 30 = ${baseInterval * 30}`);
  }
});

test('半帧附近高于半帧的值正常向上舍入', () => {
  for (const [baseInterval, expected] of [
    [0.75001, 23], // 22.5003
    [0.7500001, 23], // 22.500003
    [2.05001, 62], // 61.5003
  ]) {
    const m = summary({ baseInterval });
    assert.equal(m.frames, expected, `${baseInterval} * 30 = ${baseInterval * 30}`);
  }
});

test('半帧下方 1e-11 的误差不被容差误抬到半帧以上', () => {
  // 22.5 − 1e-11 帧：旧 1e-12 相对容差会加约 2.25e-11，误抬成 23 帧
  const baseInterval = (22.5 - 1e-11) / 30;
  const m = summary({ baseInterval });
  assert.equal(m.frames, 22, `${baseInterval} * 30 = ${baseInterval * 30}`);
  assert.equal(m.actualInterval, 22 / 30);
});

test('修正半帧后窗口末端命中仍按左闭右开排除', () => {
  // 0.84 / 1.12 * 30 = 22.5 → 23 帧，实际间隔 23 / 30 秒
  const exactEnd = summary({ baseInterval: 0.84, aspd: 12, windowDuration: (23 * 2) / 30 });
  assert.equal(exactEnd.frames, 23);
  assert.equal(exactEnd.attackRounds, 1);
  assert.equal(exactEnd.hitCount, 1);
  assert.deepEqual(exactEnd.samples.times, [23 / 30]);

  const immediate = summary({ baseInterval: 0.84, aspd: 12, windowDuration: (23 * 2) / 30, firstHit: 'immediate' });
  assert.equal(immediate.frames, 23);
  assert.equal(immediate.attackRounds, 2);
  assert.deepEqual(immediate.samples.times, [0, 23 / 30]);

  const justInside = summary({ baseInterval: 0.84, aspd: 12, windowDuration: (23 * 2 + 0.5) / 30 });
  assert.equal(justInside.frames, 23);
  assert.equal(justInside.attackRounds, 2);
});
