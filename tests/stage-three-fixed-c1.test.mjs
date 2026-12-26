import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = (state, withCurve = false) => calculate(state, { adapter: standardAdapter, withCurve });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
  (label ? label + ': ' : '') + actual + ' != ' + expected,
);
const framesFor = (baseInterval, aspd, intervalAdd = 0) => Math.max(1,
  Math.round((baseInterval + intervalAdd) / (aspd / 100) * 30 * (1 + 4 * Number.EPSILON)));
const roundsFor = (seconds, frames) => Math.ceil(seconds * 30 / frames - 1e-9) - 1;
const zero = Array(10).fill(0);
const cases = [
  { id: 'char_1044_hsgma2', skill: 'sk3', base: 722, talent: 0.35,
    atk: [1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.1, 2.3], scale: Array(10).fill(1),
    hits: 2, interval: 1.6, intervalAdd: 0, aspd: zero, seconds: 32,
    omitted: [/默认按自然结束计算/, /按关闭前二连击窗口结算二连击/] },
  { id: 'char_4058_pepe', skill: 'sk3', base: 1360, talent: 0.16,
    atk: [1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2, 2.2, 2.4], scale: Array(10).fill(1),
    hits: 1, interval: 1.8, intervalAdd: 0.2, aspd: zero, seconds: 40,
    omitted: [/每击后叠加攻击/, /溅射/] },
  { id: 'char_4026_vulpis', skill: 'sk3', base: 622, talent: 0,
    atk: [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9, 1, 1.1], scale: Array(10).fill(1),
    hits: 1, onHit: 0.3, interval: 1.05, intervalAdd: 0, aspd: zero, seconds: 10,
    omitted: [/攻速衰减/, /回费/, /追凶/] },
  { id: 'char_4244_tocka', skill: 'sk3', base: 851, talent: 0,
    atk: zero, scale: [1.6, 1.65, 1.7, 1.75, 1.8, 1.85, 1.9, 2, 2.1, 2.2],
    hits: 1, snow: 0.8, interval: 2.1, intervalAdd: 0,
    aspd: [50, 50, 50, 60, 60, 60, 70, 70, 70, 80], seconds: 20,
    omitted: [/不触发衰减加攻/, /整窗一次/] },
  { id: 'char_1050_chen3', skill: 'sk3', base: 770, talent: 0.13,
    atk: zero, scale: [1.5, 1.55, 1.6, 1.65, 1.7, 1.75, 1.8, 1.9, 2, 2.1],
    hits: 3, interval: 1.25, intervalAdd: 0, aspd: Array(10).fill(13), seconds: 20,
    omitted: [/开场剑气/, /生命值比例/, /取高/] },
];
const expectedAt = (c, i) => {
  const finalAtk = c.base * (1 + c.talent + c.atk[i]);
  const frames = framesFor(c.interval, 100 + c.aspd[i], c.intervalAdd);
  const rounds = roundsFor(c.seconds, frames);
  const perRound = finalAtk * c.scale[i] * c.hits * (1 + (c.onHit ?? 0));
  const extra = c.snow ? finalAtk * c.snow * 6 : 0;
  return { finalAtk, frames, rounds, perRound, extra };
};

test('C1 五技能十档固定窗口、间隔后首击、未算说明与保底', () => {
  for (const c of cases) {
    const base = setup(c.id, c.skill);
    for (let i = 0; i < 10; i++) {
      const { summary: m, coverage } = run(setSkillLevelSelection(base, i + 1));
      const e = expectedAt(c, i);
      const label = c.id + ' Lv' + (i + 1) + ' ';
      assert.equal(m.measure, 'window', label);
      assert.equal(m.firstHit, 'after', label);
      assert.equal(m.windowDuration, c.seconds, label);
      close(m.finalAtk, e.finalAtk, label + 'atk ');
      assert.equal(m.aspd, 100 + c.aspd[i], label + 'aspd');
      assert.equal(m.frames, e.frames, label + 'frames');
      assert.equal(m.attackRounds, e.rounds, label + 'rounds');
      close(m.roundDamage, e.perRound, label + 'round ');
      close(m.totalDamage, e.perRound * e.rounds + e.extra, label + 'total ');
      const text = coverage.reason + ' ' + coverage.missing.join(' ');
      for (const pattern of c.omitted) assert.match(text, pattern, label + '未算说明');
    }
    const floorState = { ...base, enemy: { ...base.enemy, defense: 1e6, resistance: 100 } };
    const floor = run(floorState);
    const e10 = expectedAt(c, 9);
    close(floor.summary.totalDamage,
      e10.perRound * 0.05 * e10.rounds + e10.extra * 0.05, c.id + ' 保底 ');
    assert.equal(floor.summary.isMinimum, true, c.id + ' 保底标记');
  }
});

test('C1 五技能立即首击与过往单轮切换', () => {
  for (const c of cases) {
    const state = setup(c.id, c.skill);
    const e = expectedAt(c, 9);
    const after = run(state).summary;
    const immediateState = { ...state, skill: { ...state.skill, firstHit: 'immediate' } };
    const immediate = run(immediateState).summary;
    assert.equal(immediate.firstHit, 'immediate', c.id);
    assert.equal(immediate.attackRounds, e.rounds + 1, c.id + ' 立即轮数');
    close(immediate.totalDamage, after.totalDamage + e.perRound, c.id + ' 立即总伤');
    const singleState = { ...state, skill: { ...state.skill, measure: 'hit' } };
    const single = run(singleState).summary;
    assert.equal(single.measure, 'hit', c.id + ' 单轮口径');
    assert.equal(single.attackRounds ?? null, null, c.id + ' 单轮轮数');
    close(single.roundDamage, e.perRound, c.id + ' 单轮轮伤');
    assert.equal(single.totalDamage ?? null, null, c.id + ' 无窗口总伤');
  }
});

test('C1 冻河雪的印痕按所填跳数仅计整窗一次，不被乘17轮', () => {
  const id = 'char_4244_tocka';
  const key = id + ':talent:2:ticks';
  const base = setup(id, 'sk3');
  const full = run(base).summary;
  const primary = full.totalDamage - full.finalAtk * 0.8 * 6;
  const three = setTalentInput(base, key, 3);
  const result = run(three);
  const snow = result.executions.find(row => row.id === 'tocka-snowmark');
  assert.ok(snow);
  assert.equal(snow.trigger, 'explicitCount');
  assert.equal(snow.expectedCount, 3);
  close(snow.total, full.finalAtk * 0.8 * 3, '雪印3跳 ');
  close(result.summary.totalDamage, primary + full.finalAtk * 0.8 * 3, '整窗一次 ');
  const none = run(setTalentInput(base, key, 0));
  assert.equal(none.executions.some(row => row.id === 'tocka-snowmark'), false);
  close(none.summary.totalDamage, primary, '0跳 ');
});

test('C1 五技能窗口分享往返与抗性曲线', () => {
  for (const c of cases) {
    let state = setup(c.id, c.skill);
    if (c.id === 'char_4244_tocka') state = setTalentInput(state, 'char_4244_tocka:talent:2:ticks', 3);
    const restored = decodeState(encodeState(state));
    if (c.id === 'char_4244_tocka') {
      assert.equal(restored.talentInputs['char_4244_tocka:talent:2:ticks'], 3);
    }
    const result = run(restored, true);
    assert.ok(result.resistanceCurve, c.id + ' 曲线缺失');
    close(result.summary.totalDamage, run(state).summary.totalDamage, c.id + ' 分享 ');
    close(result.resistanceCurve.currentY, result.summary.dps, c.id + ' 曲线当前值 ');
  }
});
