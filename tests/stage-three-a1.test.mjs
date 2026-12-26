import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection } from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = (id, skill) => calculate(setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), id), skill), 10), { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);

test('A1 维娜·维多利亚 S3 25 秒窗口 24 轮单目标伤害', () => {
  const r = run('char_1019_siege2', 'sk3');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 25);
  assert.equal(m.frames, 30);
  assert.equal(m.attackRounds, 24);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 59004);
  close(m.totalDamage, 59004);
});

test('A1 荒芜拉普兰德 S2 22 秒窗口 16 轮单目标伤害', () => {
  const r = run('char_1038_whitw2', 'sk2');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 22);
  assert.equal(m.frames, 39);
  assert.equal(m.attackRounds, 16);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 14150.4);
  close(m.totalDamage, 14150.4);
});

test('A1 荒芜拉普兰德 S3 40 秒窗口 30 轮单目标伤害', () => {
  const r = run('char_1038_whitw2', 'sk3');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 40);
  assert.equal(m.frames, 39);
  assert.equal(m.attackRounds, 30);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 21708);
  close(m.totalDamage, 21708);
});

test('A1 赤刃明霄陈 S1 18 秒窗口 16 轮单目标伤害', () => {
  const r = run('char_1050_chen3', 'sk1');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 18);
  assert.equal(m.frames, 33);
  assert.equal(m.attackRounds, 16);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 57411.2);
  close(m.totalDamage, 57411.2);
  assert.equal(m.hitCount, 32);
});

test('A1 塑心 S2 20 秒窗口 19 轮单目标伤害', () => {
  const r = run('char_245_cello', 'sk2');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 20);
  assert.equal(m.frames, 30);
  assert.equal(m.attackRounds, 19);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 9975);
  close(m.totalDamage, 9975);
});

test('A1 莫菲丝 S2 40 秒窗口 44 轮单目标伤害', () => {
  const r = run('char_4152_morphs', 'sk2');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 40);
  assert.equal(m.frames, 27);
  assert.equal(m.attackRounds, 44);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 97020);
  close(m.totalDamage, 97020);
});

test('A1 莫菲丝 S3 35 秒窗口 21 轮单目标伤害', () => {
  const r = run('char_4152_morphs', 'sk3');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 35);
  assert.equal(m.frames, 48);
  assert.equal(m.attackRounds, 21);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 92301.3);
  close(m.totalDamage, 92301.3);
});
