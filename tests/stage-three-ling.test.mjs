import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
  setModuleSelection, setModuleStageSelection, setPotentialSelection,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const ling = setOperatorSelection(createInitialState(), 'char_2023_ling');
const setup = (skill, level = 10) => setSkillLevelSelection(setSkillSelection(ling, skill), level);
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const ticks = 'char_2023_ling:skill:sk3:explicitCount';
const layers = 'char_2023_ling:talent:2:layers';

test('令 S1 十档加攻与加速同时作用于本体，25 秒只计本体法术攻击', () => {
  // skchr_ling_1，满信赖攻击 473 + 35，第二天赋五层加攻 15%，基础间隔 48 帧。
  for (const [i, bonus] of [20, 23, 26, 29, 32, 35, 38, 42, 46, 50].entries()) {
    const rounds = [18, 19, 19, 20, 20, 20, 21, 22, 22, 23][i];
    const { summary: m, executions } = run(setup('sk1', i + 1));
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 25);
    assert.equal(m.aspd, 100 + bonus);
    assert.equal(m.frames, [40, 39, 38, 37, 36, 36, 35, 34, 33, 32][i]);
    assert.equal(m.attackRounds, rounds);
    close(m.totalDamage, 508 * (1.15 + bonus / 100) * rounds);
    assert.deepEqual(executions.map(x => [x.id, x.damageType]), [['primary', 'arts']]);
  }
  const state = setTalentInput(setup('sk1'), layers, 0);
  state.skill.firstHit = 'immediate';
  close(run(state).summary.totalDamage, 762 * 24);
});

test('令 S3 十档本体攻击与地面法伤分别汇总，改变首击不增加跳数', () => {
  // PRTS 453202，ling_s3_aoe[token] 以召唤物为中心，伤害归令，默认一处全程命中。
  for (const [i, bonus] of [40, 45, 50, 55, 60, 65, 70, 80, 90, 100].entries()) {
    const [duration, rounds, count] = i < 3 ? [20, 12, 40] : i < 6 ? [25, 15, 50] : [30, 18, 60];
    const atk = 508 * (1.15 + bonus / 100);
    const s = setup('sk3', i + 1);
    const { summary: m, executions } = run(s);
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, duration);
    assert.equal(m.frames, 48);
    assert.equal(m.attackRounds, rounds);
    assert.deepEqual(executions.map(x => [x.id, x.damageType, x.expectedCount]), [
      ['primary', 'arts', rounds], ['ling-field', 'arts', count],
    ]);
    assert.equal(executions[1].trigger, 'explicitCount');
    close(executions[1].singleDamage, atk * 0.2);
    close(m.roundDamage, atk);
    close(m.totalDamage, atk * rounds + atk * 0.2 * count);
    close(m.dps, m.totalDamage / duration);
    s.skill.firstHit = 'immediate';
    close(run(s).summary.totalDamage, m.totalDamage + atk);
  }
});

test('令 S3 对空填零，多处按实填有效跳数；分享保留，高级输入不影响快速计算', () => {
  const s = setup('sk3');
  for (const [input, expected] of [[-1, 0], [0, 0], [1, 1], [12.5, 12], [85, 85], [1001, 1000]]) {
    const state = setTalentInput(s, ticks, input);
    close(run(state).summary.totalDamage, 1092.2 * 18 + 218.44 * expected);
  }
  const restored = decodeState(encodeState(setTalentInput(s, ticks, 0)));
  close(run(restored).summary.totalDamage, 1092.2 * 18);
  close(run(automaticCounts(restored)).summary.totalDamage, 32766);
  close(run(setSkillSelection(restored, 'sk1')).summary.totalDamage, 19278.6);
});

test('令 S3 潜能与 SUM-Y 只取本体面板，法术主击与每跳单独扣抗和保底', () => {
  const base = setPotentialSelection(setTalentInput(setup('sk3'), layers, 0), 5);
  for (const [i, attack] of [562, 572, 582].entries()) {
    const s = setModuleStageSelection(setModuleSelection(base, 'mod1'), i + 1);
    for (const [resistance, factor] of [[30, 0.7], [100, 0.05]]) {
      const { summary: m, executions } = run({ ...s, enemy: { ...s.enemy, resistance } });
      close(m.finalAtk, attack * 2);
      close(executions[0].singleDamage, attack * 2 * factor);
      close(executions[1].singleDamage, attack * 0.4 * factor);
      close(m.totalDamage, attack * 2 * factor * 30);
    }
  }
});
