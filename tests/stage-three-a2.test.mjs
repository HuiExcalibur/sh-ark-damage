import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = (id, skill) => calculate(setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), id), skill), 10), { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);

test('A2 电弧 S1 25 秒窗口 15 轮单目标伤害', () => {
  const r = run('char_4195_radian', 'sk1');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 25);
  assert.equal(m.frames, 48);
  assert.equal(m.attackRounds, 15);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 7290);
  close(m.totalDamage, 7290);
});

test('A2 电弧 S2 25 秒窗口 15 轮单目标伤害', () => {
  const r = run('char_4195_radian', 'sk2');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 25);
  assert.equal(m.frames, 48);
  assert.equal(m.attackRounds, 15);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 13122);
  close(m.totalDamage, 13122);
});

test('A2 电弧 S3 30 秒窗口 18 轮单目标伤害', () => {
  const r = run('char_4195_radian', 'sk3');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 30);
  assert.equal(m.frames, 48);
  assert.equal(m.attackRounds, 18);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 29524.5);
  close(m.totalDamage, 29524.5);
});

test('A2 可露希尔 S3 30 秒窗口 59 轮单目标伤害', () => {
  const r = run('char_4228_closur', 'sk3');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 30);
  assert.equal(m.frames, 15);
  assert.equal(m.attackRounds, 59);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 82836);
  close(m.totalDamage, 82836);
});

test('A2 黍 S3 30 秒窗口 34 轮单目标伤害', () => {
  const r = run('char_2025_shu', 'sk3');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 30);
  assert.equal(m.frames, 26);
  assert.equal(m.attackRounds, 34);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 33633.82);
  close(m.totalDamage, 33633.82);
});

test('A2 电弧 S3 与黍 S3 条件开关关闭后扣除对应增益', () => {
  const radianOn = setSkillLevelSelection(
    setSkillSelection(setOperatorSelection(createInitialState(), 'char_4195_radian'), 'sk3'), 10);
  const radianResult = calculate(
    setTalentInput(radianOn, 'char_4195_radian:skill:sk3:artsFragile', false),
    { adapter: standardAdapter });
  const radianSummary = radianResult.summary;
  close(radianSummary.fragileFactor, 1);
  close(radianSummary.totalDamage, 21870);
  assert.ok(radianResult.coverage.missing.some(note => note.includes('未勾选')));

  const shuOn = setSkillLevelSelection(
    setSkillSelection(setOperatorSelection(createInitialState(), 'char_2025_shu'), 'sk3'), 10);
  const shuResult = calculate(
    setTalentInput(shuOn, 'char_2025_shu:skill:sk3:seededGroundEnemy', false),
    { adapter: standardAdapter });
  const shuSummary = shuResult.summary;
  assert.equal(shuSummary.frames, 32);
  assert.equal(shuSummary.attackRounds, 28);
  close(shuSummary.aspd, 112);
  close(shuSummary.finalAtk, 856.98);
  close(shuSummary.totalDamage, 23995.44);
  assert.ok(shuResult.coverage.missing.some(note => note.includes('未勾选')));
});

test('A2 艾拉 S2 20 秒窗口 23 轮单目标伤害', () => {
  const r = run('char_4123_ela', 'sk2');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 20);
  assert.equal(m.frames, 26);
  assert.equal(m.attackRounds, 23);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 23046);
  close(m.totalDamage, 23046);
  assert.doesNotMatch(r.coverage.missing.join(''), /当前技能类型未接入该概率主击模型/);
});

test('A2 艾拉 S2 关闭地雷时高防目标逐分支扣防后按概率加权', () => {
  const state = setTalentInput(
    setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), 'char_4123_ela'), 'sk2'), 10),
    'char_4123_ela:talent:2:landmineAffected', false);
  const r = calculate({ ...state, enemy: { ...state.enemy, defense: 1500 } }, { adapter: standardAdapter });
  const m = r.summary;
  assert.equal(m.attackRounds, 23);
  close(m.finalAtk, 668);
  close(m.defFlatPen, 800);
  close(m.proc.chance, 0.3);
  close(m.proc.scale, 1.5);
  // 1500 防经 800 固定穿防后剩 700：未触发 668-700 取 5% 保底，触发 1002-700=302，分别扣防后加权。
  close(m.proc.normal.damage, 668 * 0.05);
  close(m.proc.active.damage, 668 * 1.5 - 700);
  close(m.finalDamage, 0.7 * 668 * 0.05 + 0.3 * (668 * 1.5 - 700));
  close(m.totalDamage, 23 * m.finalDamage);
  close(m.totalDamage, 2621.54);
  assert.doesNotMatch(r.coverage.missing.join(''), /当前技能类型未接入该概率主击模型/);
});

test('A2 缪尔赛思 S2 15 秒窗口 14 轮单目标伤害', () => {
  const r = run('char_249_mlyss', 'sk2');
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 15);
  assert.equal(m.frames, 30);
  assert.equal(m.attackRounds, 14);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, 11277);
  close(m.totalDamage, 11277);
});
