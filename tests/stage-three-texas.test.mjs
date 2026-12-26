import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setPotentialSelection, setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const id = 'char_1028_texas2';
const beforeKill = id + ':talent:2:beforeFirstKillThisDeploy';
const setup = (skill, level = 10) =>
  setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const equip = (state, type, stage) => setModuleStageSelection(
  setModuleSelection(state, getOperatorById(id).modules.find(item => item.type === type).id), stage);
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('细雨无声十档只刷新同一目标，固定法伤按独立有效跳数，余毒可手填', () => {
  const ticks = id + ':skill:sk1:explicitCount';
  for (const [i, dot] of [200,220,240,260,280,300,320,350,380,400].entries()) {
    const s = setup('sk1', i + 1);
    Object.assign(s.enemy, { defense: 500, resistance: 30 });
    const { summary: m, executions } = run(s);
    const duration = [10,10,10,11,11,11,12,12,12,12][i];
    const rounds = [11,11,11,12,12,12,13,13,13,13][i];
    const damage = 659 * (1.45 + 0.05 * i) - 500;
    assert.deepEqual([m.measure, m.windowDuration, m.frames, m.attackRounds], ['window', duration, 26, rounds]);
    assert.deepEqual(executions.map(r => [r.damageType, r.expectedCount]), [['physical', rounds], ['arts', duration]]);
    close(executions[1].singleDamage, dot * 0.7);
    close(m.roundDamage, damage);
    close(m.totalDamage, damage * rounds + dot * 0.7 * duration);
  }
  const state = setup('sk1');
  close(run(state).summary.totalDamage, 21077.3);
  close(run(setTalentInput(state, ticks, 0)).summary.totalDamage, 1252.1 * 13);
  const tail = setTalentInput(state, ticks, 18);
  close(run(decodeState(encodeState(tail))).summary.totalDamage, 1252.1 * 13 + 400 * 18);
  close(run(automaticCounts(tail)).summary.totalDamage, 21077.3);
  const defended = run({ ...state, enemy: { ...state.enemy, defense: 99999, resistance: 100 } });
  close(defended.summary.totalDamage, (1252.1 * 13 + 400 * 12) * 0.05);
});

test('阵雨连绵十档落地法伤吃加攻，按全段削抗估算，后续每轮法术二连击', () => {
  const opening = id + ':skill:sk2:opening';
  for (const [i, scale] of [1.2,1.3,1.4,1.5,1.6,1.7,1.8,2,2.2,2.4].entries()) {
    const s = setup('sk2', i + 1);
    s.enemy.resistance = 50;
    const { summary: m, executions } = run(s);
    const atk = 659 * (1.2 + [20,23,26,30,33,36,40,45,50,55][i] / 100);
    const res = 50 * [0.9,0.9,0.9,0.85,0.85,0.85,0.8,0.75,0.7,0.7][i];
    const rounds = i < 6 ? 9 : 11;
    const hit = atk * (1 - res / 100);
    assert.deepEqual([m.damageType, m.windowDuration, m.frames, m.attackRounds], ['arts', i < 6 ? 8 : 10, 26, rounds]);
    assert.deepEqual(executions.map(r => r.expectedCount), [rounds * 2, 1]);
    close(m.effectiveRes, res);
    close(executions[1].singleDamage, hit * scale);
    close(m.roundDamage, hit * 2);
    close(m.totalDamage, hit * (rounds * 2 + scale));
    close(run(setTalentInput(s, opening, false)).summary.totalDamage, atk * 0.5 * rounds * 2);
  }
  const state = setup('sk2');
  close(run(state).summary.totalDamage, 28139.3);
  Object.assign(state.enemy, { resistance: 60, resFlatReduce: 10, resPctReduce: 20 });
  close(run(state).summary.effectiveRes, 28);
  close(run(state).summary.totalDamage, 28139.3 * 0.72);
});

test('剑雨滂沱十档本体物理主击、落地两段与每秒法伤分别扣防抗，开关与跳数独立', () => {
  const opening = id + ':skill:sk3:opening';
  const ticks = id + ':skill:sk3:explicitCount';
  for (const [i, scale] of [1,1.05,1.1,1.15,1.2,1.25,1.3,1.35,1.5,1.65].entries()) {
    const s = setup('sk3', i + 1);
    Object.assign(s.enemy, { defense: 500, resistance: 30 });
    const duration = [6,6,6,6,6,6,7,7,8,8][i];
    const rounds = [6,6,6,6,6,6,8,8,9,9][i];
    const tick = [0.7,0.75,0.8,0.85,0.9,0.95,1,1.1,1.2,1.3][i];
    const { summary: m, executions } = run(s);
    assert.deepEqual([m.damageType, m.windowDuration, m.frames, m.attackRounds], ['physical', duration, 26, rounds]);
    assert.deepEqual(executions.map(r => [r.damageType, r.expectedCount]), [['physical', rounds], ['arts', 2], ['arts', duration]]);
    close(m.roundDamage, 790.8 - 500);
    close(m.totalDamage, 290.8 * rounds + 790.8 * 0.7 * (scale * 2 + tick * duration));
  }
  const s = setup('sk3');
  close(run(s).summary.totalDamage, 17951.16);
  const noOpening = setTalentInput(s, opening, false);
  close(run(setTalentInput(noOpening, ticks, 0)).summary.totalDamage, 790.8 * 9);
  close(run(setTalentInput(noOpening, ticks, 99)).summary.totalDamage, 790.8 * (9 + 1.3 * 8));
  close(run(setTalentInput(s, ticks, 3)).summary.totalDamage, 790.8 * (9 + 1.65 * 2 + 1.3 * 3));
  close(run({ ...s, skill: { ...s.skill, firstHit: 'immediate' } }).summary.totalDamage, 17951.16 + 790.8);
});

test('剑术与 EXE-X 改变主击轮数，击倒后只看一次释放，EXE-Y 加攻不放大固定法伤', () => {
  for (const [skill, rounds, total] of [['sk1', 12, 19825.2], ['sk2', 10, 25832.8], ['sk3', 8, 17160.36]]) {
    const m = run(setTalentInput(setup(skill), beforeKill, false)).summary;
    assert.deepEqual([m.aspd, m.frames, m.attackRounds], [100, 28, rounds]);
    close(m.totalDamage, total);
  }
  const x3 = equip(setup('sk2'), 'EXE-X', 3);
  const x = run(x3).summary;
  assert.deepEqual([x.aspd, x.frames, x.attackRounds], [115, 24, 12]);
  close(x.totalDamage, 33633.6);
  const p5 = run(setPotentialSelection(x3, 5)).summary;
  assert.equal(p5.aspd, 117);
  close(p5.totalDamage, 750 * 1.75 * (24 + 2.4));
  const y3 = equip(setup('sk1'), 'EXE-Y', 3);
  close(run(y3).summary.totalDamage, 24376.96);
  close(run(setTalentInput(y3, id + ':module:exey:noAdjacentAlly', false)).summary.totalDamage, 724 * 1.98 * 13 + 400 * 12);
});
