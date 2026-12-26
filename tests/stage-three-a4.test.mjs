import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

// 首击在一个间隔后，末帧命中不计。
setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), 10);
const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
  (label ? label + ': ' : '') + actual + ' != ' + expected,
);
const framesFor = (baseInterval, aspd) => Math.max(1, Math.round(baseInterval / (aspd / 100) * 30 * (1 + 4 * Number.EPSILON)));
const roundsFor = (seconds, frames) => Math.ceil(seconds * 30 / frames - 1e-9) - 1;

test('A4 怒潮凛冬 S2 首次 16 秒固定窗口与第二次翻倍档', () => {
  const atk = [0.45,0.5,0.55,0.6,0.65,0.7,0.75,0.8,0.85,0.9];
  const base = 1312;
  const state = setup('char_1051_headb2', 'sk2');
  const key = 'char_1051_headb2:skill:sk2:secondActivation';
  const firstState = setTalentInput(state, key, false);
  const firstResult = run(firstState);
  const first = firstResult.summary;
  assert.equal(first.measure, 'window');
  assert.equal(first.windowDuration, 16);
  assert.equal(first.frames, 54);
  assert.equal(first.attackRounds, 8);
  close(first.finalAtk, 2860.16);
  close(first.totalDamage, 22881.28);
  const firstOutput = firstResult.skillOutput;
  assert.equal(firstOutput.type, 'duration');
  assert.equal(firstOutput.label, '持续技能');
  assert.equal(firstOutput.dpsLabel, '技能 DPS');
  assert.equal(firstOutput.seconds, 16);
  close(firstOutput.totalDamage, first.totalDamage);
  close(firstOutput.dps, first.totalDamage / 16);
  const secondState = setTalentInput(state, key, true);
  const secondResult = run(secondState);
  const second = secondResult.summary;
  assert.equal(second.frames, 54);
  assert.equal(second.attackRounds, 8);
  close(second.finalAtk, 4040.96);
  close(second.totalDamage, 32327.68);
  const secondOutput = secondResult.skillOutput;
  assert.equal(secondOutput.type, 'permanent');
  assert.equal(secondOutput.label, '永续');
  assert.equal(secondOutput.dpsLabel, '稳定 DPS');
  assert.equal(secondOutput.totalDamage, null);
  assert.equal(secondOutput.seconds, null);
  close(secondOutput.dps, second.roundDamage / second.actualInterval);
  const defaultResult = run(state);
  const defaultOutput = defaultResult.skillOutput;
  assert.equal(defaultOutput.type, 'permanent');
  assert.equal(defaultOutput.label, '永续');
  assert.equal(defaultOutput.dpsLabel, '稳定 DPS');
  assert.equal(defaultOutput.totalDamage, null);
  assert.equal(defaultOutput.seconds, null);
  close(defaultOutput.dps, secondOutput.dps);
  close(defaultResult.summary.totalDamage, second.totalDamage);
  assert.notEqual(defaultOutput.dps, firstOutput.dps);
  const observed = run({ ...secondState, skill: { ...secondState.skill, windowDuration: 30 } }).summary;
  assert.equal(observed.windowDuration, 30);
  assert.equal(observed.attackRounds, 16);
  close(observed.totalDamage, 64655.36);
  for (let i = 1; i <= 10; i++) {
    const level = setSkillLevelSelection(state, i);
    const pct = atk[i - 1];
    const m = run(setTalentInput(level, key, false)).summary;
    close(m.finalAtk, base * (1.28 + pct), 'Lv' + i + ' 首次攻击');
    assert.equal(m.frames, 54);
    assert.equal(m.attackRounds, 8);
    close(m.totalDamage, base * (1.28 + pct) * 8, 'Lv' + i + ' 首次总伤');
    const s2 = run(setTalentInput(level, key, true)).summary;
    close(s2.finalAtk, base * (1.28 + pct * 2), 'Lv' + i + ' 二次攻击');
    close(s2.totalDamage, base * (1.28 + pct * 2) * 8, 'Lv' + i + ' 二次总伤');
  }
});

test('A4 佩佩 S2 18 秒固定窗口与后续攻速叠加档位', () => {
  const atk = [0.4,0.45,0.5,0.55,0.6,0.65,0.7,0.75,0.8,0.9];
  const speed = [40,40,50,50,60,60,70,70,70,80];
  const extra = [20,20,20,25,25,25,30,40,40,40];
  const base = 1360;
  const state = setup('char_4058_pepe', 'sk2');
  const key = 'char_4058_pepe:skill:sk2:stacks';
  for (const [stacks, frames, rounds, total] of [[0, 30, 17, 47627.2], [1, 25, 21, 58833.6], [2, 21, 25, 70040]]) {
    const m = run(setTalentInput(state, key, stacks)).summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 18);
    assert.equal(m.frames, frames, '层' + stacks + ' 帧');
    assert.equal(m.attackRounds, rounds, '层' + stacks + ' 轮');
    close(m.finalAtk, 2801.6);
    close(m.totalDamage, total);
  }
  const full = run(state).summary;
  assert.equal(full.frames, 21);
  assert.equal(full.attackRounds, 25);
  close(full.totalDamage, 70040);
  for (let i = 1; i <= 10; i++) {
    const level = setSkillLevelSelection(state, i);
    const finalAtk = base * (1.16 + atk[i - 1]);
    for (const stacks of [0, 1, 2]) {
      const m = run(setTalentInput(level, key, stacks)).summary;
      const frames = framesFor(1.8, 100 + speed[i - 1] + stacks * extra[i - 1]);
      const rounds = roundsFor(18, frames);
      close(m.finalAtk, finalAtk, 'Lv' + i + ' 层' + stacks);
      assert.equal(m.frames, frames, 'Lv' + i + ' 层' + stacks);
      assert.equal(m.attackRounds, rounds, 'Lv' + i + ' 层' + stacks);
      close(m.totalDamage, finalAtk * rounds, 'Lv' + i + ' 层' + stacks);
    }
  }
});

test('A4 薇薇安娜 S3 首次 15 秒固定窗口二连击', () => {
  const atk = [0.35,0.4,0.45,0.55,0.6,0.65,0.75,0.85,0.95,1.1];
  const base = 746;
  const state = setup('char_4098_vvana', 'sk3');
  const result = run(state);
  const m = result.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 15);
  assert.equal(m.frames, 53);
  assert.equal(m.attackRounds, 8);
  assert.equal(m.hitsPerAttack, 2);
  assert.equal(m.hitCount, 16);
  close(m.finalAtk, 1566.6);
  close(m.totalDamage, 27070.848);
  assert.match(result.coverage.missing.join(''), /不计后续三连击、精英翻倍/);
  for (let i = 1; i <= 10; i++) {
    const lv = run(setSkillLevelSelection(state, i)).summary;
    const finalAtk = base * (1 + atk[i - 1]);
    assert.equal(lv.frames, 53);
    assert.equal(lv.attackRounds, 8);
    close(lv.finalAtk, finalAtk, 'Lv' + i);
    close(lv.totalDamage, finalAtk * 1.08 * 16, 'Lv' + i);
  }
});

test('A4 国度 S2 首开 20 秒固定窗口，坍缩跳数与离场独立各一次', () => {
  const atk = [0.2,0.25,0.3,0.4,0.45,0.5,0.55,0.66,0.71,0.75];
  const base = 967;
  const state = setup('char_4246_dminon', 'sk2');
  const key = 'char_4246_dminon:skill:sk2:secondActivation';
  const firstState = setTalentInput(state, key, false);
  const result = run(firstState);
  const m = result.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 20);
  assert.equal(m.frames, 105);
  assert.equal(m.attackRounds, 5);
  assert.equal(m.hitCount, 5);
  close(m.finalAtk, 1692.25);
  close(m.roundDamage, 1692.25);
  close(m.totalDamage, 23522.275);
  const firstOutput = result.skillOutput;
  assert.equal(firstOutput.type, 'duration');
  assert.equal(firstOutput.label, '持续技能');
  assert.equal(firstOutput.dpsLabel, '技能 DPS');
  assert.equal(firstOutput.seconds, 20);
  close(firstOutput.totalDamage, m.totalDamage);
  close(firstOutput.dps, m.totalDamage / 20);
  const primary = result.executions.find(row => row.id === 'primary');
  const collapse = result.executions.find(row => row.id === 'dminon-collapse');
  const leaving = result.executions.find(row => row.id === 'dminon-leaving');
  assert.ok(primary && collapse && leaving);
  assert.equal(primary.expectedCount, 5);
  assert.equal(collapse.trigger, 'explicitCount');
  assert.equal(collapse.expectedCount, 30);
  close(collapse.singleDamage, 1692.25 * 0.13);
  close(collapse.total, 1692.25 * 0.13 * 30);
  assert.equal(leaving.trigger, 'explicitCount');
  assert.equal(leaving.expectedCount, 1);
  close(leaving.total, 1692.25 * 5);
  const secondState = setTalentInput(state, key, true);
  const secondResult = run(secondState);
  const second = secondResult.summary;
  assert.equal(second.frames, 81);
  assert.equal(second.attackRounds, 7);
  close(second.totalDamage, 26906.775);
  const secondOutput = secondResult.skillOutput;
  assert.equal(secondOutput.type, 'permanent');
  assert.equal(secondOutput.label, '永续');
  assert.equal(secondOutput.dpsLabel, '稳定 DPS');
  assert.equal(secondOutput.totalDamage, null);
  assert.equal(secondOutput.seconds, null);
  close(secondOutput.dps, second.roundDamage / second.actualInterval + 1692.25 * 0.13);
  const defaultResult = run(state);
  const defaultOutput = defaultResult.skillOutput;
  assert.equal(defaultOutput.type, 'permanent');
  assert.equal(defaultOutput.label, '永续');
  assert.equal(defaultOutput.dpsLabel, '稳定 DPS');
  assert.equal(defaultOutput.totalDamage, null);
  assert.equal(defaultOutput.seconds, null);
  close(defaultOutput.dps, secondOutput.dps);
  close(defaultResult.summary.totalDamage, second.totalDamage);
  assert.notEqual(defaultOutput.dps, firstOutput.dps);
  const withoutLeaving = run(setTalentInput(state, 'char_4246_dminon:talent:2:leavingField', false));
  assert.ok(withoutLeaving.summary.totalDamage < defaultResult.summary.totalDamage);
  close(withoutLeaving.skillOutput.dps, defaultOutput.dps);
  const zeroTicks = run(setTalentInput(secondState, 'char_4246_dminon:talent:1:ticks', 0));
  assert.equal(zeroTicks.executions.some(row => row.id === 'dminon-collapse'), false);
  close(zeroTicks.skillOutput.dps, second.roundDamage / second.actualInterval);
  assert.match(zeroTicks.skillOutput.note, /实质坍缩未计入/);
  const observed = run({ ...secondState, skill: { ...secondState.skill, windowDuration: 30 } }).summary;
  assert.equal(observed.attackRounds, 11);
  close(observed.totalDamage, 33675.775);
  for (let i = 1; i <= 10; i++) {
    const level = setSkillLevelSelection(state, i);
    const finalAtk = base * (1 + atk[i - 1]);
    const lv = run(setTalentInput(level, key, false)).summary;
    assert.equal(lv.frames, 105);
    assert.equal(lv.attackRounds, 5);
    close(lv.finalAtk, finalAtk, 'Lv' + i);
    close(lv.totalDamage, finalAtk * 13.9, 'Lv' + i);
  }
});

test('A4 圣聆初雪 S2 永续按积雪每秒法伤，经过地块单次不计', () => {
  const state = setup('char_1046_sbell2', 'sk2');
  const result = run(state);
  const m = result.summary;
  const out = result.skillOutput;
  assert.equal(out.type, 'permanent');
  assert.equal(out.label, '永续');
  assert.equal(out.dpsLabel, '稳定 DPS');
  assert.equal(out.totalDamage, null);
  assert.equal(out.seconds, null);
  assert.equal(m.measure, 'window');
  close(m.roundDamage, m.finalAtk * 3.8);
  const snow = result.executions.find(row => row.id === 'sbell2-sk2-snow');
  const pass = result.executions.find(row => row.id === 'sbell2-snow');
  assert.ok(snow && pass);
  close(snow.singleDamage, m.finalAtk * 0.2);
  assert.equal(snow.expectedCount, 30);
  close(pass.singleDamage, m.finalAtk * 0.75);
  assert.equal(pass.expectedCount, 1);
  const expected = m.roundDamage / m.actualInterval + m.finalAtk * 0.2;
  close(out.dps, expected);
  const noPass = run(setTalentInput(state, 'char_1046_sbell2:talent:1:groundTarget', false));
  assert.ok(noPass.summary.totalDamage < m.totalDamage);
  assert.equal(noPass.executions.some(row => row.id === 'sbell2-snow'), false);
  close(noPass.skillOutput.dps, expected);
  const zero = run(setTalentInput(state, 'char_1046_sbell2:skill:sk2:explicitCount', 0));
  const zeroRow = zero.executions.find(row => row.id === 'sbell2-sk2-snow');
  assert.ok(zeroRow);
  assert.equal(zeroRow.expectedCount, 0);
  close(zero.skillOutput.dps, m.roundDamage / m.actualInterval);
  assert.match(zero.skillOutput.note, /积雪持续法术伤害未计入/);
});

test('A4 玛露西尔 S2 无限观察窗口与第二次使魔升级攻速档', () => {
  const atk = [0.4,0.45,0.5,0.55,0.6,0.65,0.7,0.8,0.9,1];
  const speeds = [30,30,30,35,35,35,45,50,55,60];
  const base = 1024;
  const state = setup('char_4141_marcil', 'sk2');
  const key = 'char_4141_marcil:skill:sk2:secondActivation';
  const second = run(state).summary;
  assert.equal(second.measure, 'window');
  assert.equal(second.windowDuration, 30);
  assert.equal(second.frames, 47);
  assert.equal(second.attackRounds, 19);
  close(second.finalAtk, 2252.8);
  close(second.totalDamage, 42803.2);
  const first = run(setTalentInput(state, key, false)).summary;
  assert.equal(first.windowDuration, 30);
  assert.equal(first.frames, 70);
  assert.equal(first.attackRounds, 12);
  close(first.finalAtk, 2252.8);
  close(first.totalDamage, 27033.6);
  for (let i = 1; i <= 10; i++) {
    const level = setSkillLevelSelection(state, i);
    const finalAtk = base * (1.2 + atk[i - 1]);
    const on = run(level).summary;
    const framesOn = framesFor(2.9, 125 + speeds[i - 1]);
    const roundsOn = roundsFor(30, framesOn);
    close(on.finalAtk, finalAtk, 'Lv' + i);
    assert.equal(on.frames, framesOn, 'Lv' + i + ' 二档');
    assert.equal(on.attackRounds, roundsOn, 'Lv' + i + ' 二档');
    close(on.totalDamage, finalAtk * roundsOn, 'Lv' + i + ' 二档');
    const off = run(setTalentInput(level, key, false)).summary;
    const framesOff = framesFor(2.9, 125);
    const roundsOff = roundsFor(30, framesOff);
    assert.equal(off.frames, framesOff, 'Lv' + i + ' 首档');
    assert.equal(off.attackRounds, roundsOff, 'Lv' + i + ' 首档');
    close(off.finalAtk, finalAtk, 'Lv' + i + ' 首档');
    close(off.totalDamage, finalAtk * roundsOff, 'Lv' + i + ' 首档');
  }
});
