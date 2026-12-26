import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

// 按项目维护的十档数值：贝洛内 S2/S3、薇薇安娜 S2。
setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const close = (actual, expected, label = '') =>
  assert.ok(Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), `${label}${actual} != ${expected}`);
const framesFor = (interval, aspd) =>
  Math.max(1, Math.round((interval / (aspd / 100)) * 30 * (1 + 4 * Number.EPSILON)));
const roundsFor = (seconds, frames) =>
  Math.max(0, Math.ceil((seconds * 30) / frames - 1e-9) - 1);

const BEILONE_S2 = {
  seconds: [12,12,12,15,15,15,18,19,20,22],
  atkScale: [1.4,1.45,1.5,1.55,1.6,1.65,1.7,1.8,1.9,2],
  aspd: [30,30,40,40,50,50,60,70,70,80],
  baseInterval: 0.78,
  baseAtk: 665,
  lowHp: 1.28,
  defPct: 0.07,
  stacks: 8,
};
const BEILONE_S3 = {
  seconds: [30,30,30,30,30,30,30,30,30,30],
  atkBonus: [0.8,0.9,1,1.1,1.2,1.3,1.4,1.5,1.6,1.7],
  aspd: [20,20,20,30,30,30,40,40,40,50],
  prob: [0.3,0.3,0.3,0.35,0.35,0.35,0.4,0.45,0.45,0.5],
  probScale: [1.3,1.3,1.3,1.4,1.4,1.4,1.5,1.6,1.7,1.85],
  baseInterval: 0.78,
  baseAtk: 665,
  lowHp: 1.28,
};
const VVANA_S2 = {
  seconds: [25,25,25,28,28,28,30,32,33,35],
  atk: [10,13,16,20,23,26,30,33,36,40],
  steal: [20,20,20,25,25,25,30,33,36,40],
  baseInterval: 1.25,
  baseAtk: 746,
  artsBonus: 0.08,
};

test('A5 贝洛内 S2 22 秒窗口 50 轮单目标伤害', () => {
  const r = run(setup('char_4037_demetr', 'sk2'));
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 22);
  assert.equal(m.frames, 13);
  assert.equal(m.attackRounds, 50);
  const expected = BEILONE_S2.baseAtk * BEILONE_S2.atkScale[9] * BEILONE_S2.lowHp;
  close(m.finalAtk, BEILONE_S2.baseAtk);
  close(m.finalDamage, expected);
  close(m.totalDamage, expected * 50);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, expected * 50);
});

test('A5 贝洛内 S2 十档窗口轮数与家族手段固定 8 层减防', () => {
  const state = setup('char_4037_demetr', 'sk2');
  state.enemy.defense = 500;
  const full = run(state).summary;
  close(full.defAfterReduce, 500 * (1 - BEILONE_S2.defPct * BEILONE_S2.stacks));
  close(full.effectiveDefense, 500 * (1 - BEILONE_S2.defPct * BEILONE_S2.stacks));
  close(full.finalDamage, (BEILONE_S2.baseAtk * BEILONE_S2.atkScale[9] - full.effectiveDefense) * BEILONE_S2.lowHp);
  close(full.totalDamage, full.finalDamage * full.attackRounds);
  const zero = run(setTalentInput(state, 'char_4037_demetr:talent:1:defStacks', 0)).summary;
  close(zero.defAfterReduce, 500);
  const capped = run(setTalentInput(state, 'char_4037_demetr:talent:1:defStacks', 20)).summary;
  close(capped.defAfterReduce, full.defAfterReduce);
  for (let i = 0; i < 10; i += 1) {
    const current = run(setup('char_4037_demetr', 'sk2', i + 1)).summary;
    assert.equal(current.windowDuration, BEILONE_S2.seconds[i]);
    assert.equal(current.aspd, 100 + BEILONE_S2.aspd[i]);
    assert.equal(current.frames, framesFor(BEILONE_S2.baseInterval, 100 + BEILONE_S2.aspd[i]));
    assert.equal(current.attackRounds, roundsFor(BEILONE_S2.seconds[i], current.frames));
    close(current.finalAtk, BEILONE_S2.baseAtk);
    close(current.attackScale, BEILONE_S2.atkScale[i]);
    close(current.finalDamage, BEILONE_S2.baseAtk * BEILONE_S2.atkScale[i] * BEILONE_S2.lowHp);
    close(current.totalDamage, current.finalDamage * current.attackRounds);
  }
});

test('A5 贝洛内 S3 30 秒窗口 56 轮单目标伤害', () => {
  const r = run(setup('char_4037_demetr', 'sk3'));
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 30);
  assert.equal(m.frames, 16);
  assert.equal(m.attackRounds, 56);
  const atk = BEILONE_S3.baseAtk * (1 + BEILONE_S3.atkBonus[9]);
  const normal = atk * BEILONE_S3.lowHp;
  const active = atk * BEILONE_S3.probScale[9] * BEILONE_S3.lowHp;
  close(m.finalAtk, atk);
  close(m.proc.chance, BEILONE_S3.prob[9]);
  close(m.proc.scale, BEILONE_S3.probScale[9]);
  close(m.proc.normal.damage, normal);
  close(m.proc.active.damage, active);
  close(m.finalDamage, (1 - BEILONE_S3.prob[9]) * normal + BEILONE_S3.prob[9] * active);
  close(m.totalDamage, m.finalDamage * 56);
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, m.totalDamage);
});

test('A5 贝洛内 S3 十档概率高倍率分支分别扣防', () => {
  for (let i = 0; i < 10; i += 1) {
    const m = run(setup('char_4037_demetr', 'sk3', i + 1)).summary;
    const atk = BEILONE_S3.baseAtk * (1 + BEILONE_S3.atkBonus[i]);
    const normal = atk * BEILONE_S3.lowHp;
    const active = atk * BEILONE_S3.probScale[i] * BEILONE_S3.lowHp;
    assert.equal(m.windowDuration, BEILONE_S3.seconds[i]);
    assert.equal(m.aspd, 100 + BEILONE_S3.aspd[i]);
    assert.equal(m.frames, framesFor(BEILONE_S3.baseInterval, 100 + BEILONE_S3.aspd[i]));
    assert.equal(m.attackRounds, roundsFor(BEILONE_S3.seconds[i], m.frames));
    close(m.finalAtk, atk);
    close(m.proc.chance, BEILONE_S3.prob[i]);
    close(m.proc.scale, BEILONE_S3.probScale[i]);
    close(m.proc.normal.damage, normal);
    close(m.proc.active.damage, active);
    close(m.finalDamage, (1 - BEILONE_S3.prob[i]) * normal + BEILONE_S3.prob[i] * active);
    close(m.totalDamage, m.finalDamage * m.attackRounds);
  }
  const state = setup('char_4037_demetr', 'sk3');
  state.enemy.defense = 1800;
  const guarded = run(setTalentInput(state, 'char_4037_demetr:talent:1:defStacks', 0)).summary;
  const atk = BEILONE_S3.baseAtk * (1 + BEILONE_S3.atkBonus[9]);
  const normalBase = atk;
  const activeBase = atk * BEILONE_S3.probScale[9];
  const normal = Math.max(normalBase - 1800, normalBase * 0.05) * BEILONE_S3.lowHp;
  const active = Math.max(activeBase - 1800, activeBase * 0.05) * BEILONE_S3.lowHp;
  assert.ok(normalBase - 1800 < normalBase * 0.05, '普通分支应触发 5% 保底');
  assert.ok(activeBase - 1800 > activeBase * 0.05, '高倍率分支应独立扣防与保底');
  close(guarded.proc.normal.damage, normal);
  close(guarded.proc.active.damage, active);
  close(guarded.finalDamage, (1 - BEILONE_S3.prob[9]) * normal + BEILONE_S3.prob[9] * active);
  close(guarded.totalDamage, guarded.finalDamage * guarded.attackRounds);
});

test('A5 薇薇安娜 S2 35 秒窗口 38 轮单目标伤害，概率二连击留缺口', () => {
  const r = run(setup('char_4098_vvana', 'sk2'));
  const m = r.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 35);
  assert.equal(m.frames, 27);
  assert.equal(m.attackRounds, 38);
  const atk = VVANA_S2.baseAtk * (1 + VVANA_S2.atk[9] / 100);
  const unit = atk * (1 + VVANA_S2.artsBonus);
  close(m.finalAtk, atk);
  close(m.finalDamage, unit);
  close(m.totalDamage, unit * 38);
  assert.equal(m.proc, undefined, '概率二连击不得合并为单段攻击倍率');
  assert.ok(r.coverage.missing.some(text => text.includes('概率二连击') && text.includes('未计入')),
    '覆盖说明应明确概率二连击缺口');
  const primary = r.executions.find(row => row.id === 'primary');
  assert.ok(primary);
  close(primary.total, m.totalDamage);
});

test('A5 薇薇安娜 S2 十档偷速固定档，主击不含概率二连击', () => {
  const key = 'char_4098_vvana:skill:sk2:stolenSpeed';
  for (let i = 0; i < 10; i += 1) {
    const state = setup('char_4098_vvana', 'sk2', i + 1);
    const m = run(state).summary;
    const atk = VVANA_S2.baseAtk * (1 + VVANA_S2.atk[i] / 100);
    const unit = atk * (1 + VVANA_S2.artsBonus);
    assert.equal(m.windowDuration, VVANA_S2.seconds[i]);
    assert.equal(m.aspd, 100 + VVANA_S2.steal[i]);
    assert.equal(m.frames, framesFor(VVANA_S2.baseInterval, 100 + VVANA_S2.steal[i]));
    assert.equal(m.attackRounds, roundsFor(VVANA_S2.seconds[i], m.frames));
    close(m.finalAtk, atk);
    close(m.finalDamage, unit);
    close(m.totalDamage, unit * m.attackRounds);
    assert.equal(m.proc, undefined, 'Lv' + (i + 1) + ' 不应带概率二连击分支');
    const off = run(setTalentInput(state, key, false)).summary;
    assert.equal(off.aspd, 100);
    assert.equal(off.frames, framesFor(VVANA_S2.baseInterval, 100));
    assert.equal(off.attackRounds, roundsFor(VVANA_S2.seconds[i], off.frames));
    close(off.finalDamage, unit);
    close(off.totalDamage, off.finalDamage * off.attackRounds);
  }
  const state = setup('char_4098_vvana', 'sk2');
  state.enemy.resistance = 30;
  const guarded = run(state).summary;
  const atk = VVANA_S2.baseAtk * (1 + VVANA_S2.atk[9] / 100);
  const unit = atk * 0.7 * (1 + VVANA_S2.artsBonus);
  close(guarded.finalDamage, unit);
  close(guarded.totalDamage, guarded.finalDamage * guarded.attackRounds);
});
