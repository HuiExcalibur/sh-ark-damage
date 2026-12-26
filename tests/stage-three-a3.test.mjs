import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput } from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = (id, skill) => calculate(setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), id), skill), 10), { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);

test('A3 止颂 S2 24 秒窗口 15 轮单目标伤害', () => {
  const r = run('char_4011_lessng', 'sk2');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 24);
  assert.equal(m.frames, 45);
  assert.equal(m.attackRounds, 15);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 58256.4);
  close(m.totalDamage, 58256.4);
  assert.equal(m.hitCount, 30);
});

test('A3 止颂 S3 20 秒窗口 13 轮单目标伤害', () => {
  const r = run('char_4011_lessng', 'sk3');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 20);
  assert.equal(m.frames, 45);
  assert.equal(m.attackRounds, 13);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 36164.128);
  close(m.totalDamage, 36164.128);
  close(m.attackScale, 2.2);
});

test('A3 止颂 S3 关闭目标被阻挡后按未阻挡 100% 结算', () => {
  const state = setSkillLevelSelection(
    setSkillSelection(setOperatorSelection(createInitialState(), 'char_4011_lessng'), 'sk3'), 10);
  const result = calculate(
    setTalentInput(state, 'char_4011_lessng:skill:sk3:blockedTarget', false),
    { adapter: standardAdapter });
  const summary = result.summary;
  assert.equal(summary.frames, 45);
  assert.equal(summary.attackRounds, 13);
  close(summary.finalAtk, 1264.48);
  close(summary.attackScale, 1);
  close(summary.finalDamage, 1264.48);
  close(summary.totalDamage, 16438.24);
  assert.ok(result.coverage.missing.some(note => note.includes('未勾选')));
});

test('A3 余 S3 45 秒窗口 28 轮单目标伤害', () => {
  const r = run('char_2026_yu', 'sk3');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 45);
  assert.equal(m.frames, 48);
  assert.equal(m.attackRounds, 28);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 42042);
});

test('A3 机械师 S3 40 秒窗口 11 轮单目标伤害', () => {
  const r = run('char_4230_mcnist', 'sk3');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 40);
  assert.equal(m.frames, 105);
  assert.equal(m.attackRounds, 11);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 62273.64);
});
