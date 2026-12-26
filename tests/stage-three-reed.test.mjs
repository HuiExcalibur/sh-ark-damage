import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const reed = setOperatorSelection(createInitialState(), 'char_1020_reed2');
const setup = (id, level = 10) => setSkillLevelSelection(setSkillSelection(reed, id), level);
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const burn = 'char_1020_reed2:talent:1:procTriggered';
const balls = 'char_1020_reed2:skill:sk2:explicitCount';
const ticks = 'char_1020_reed2:skill:sk3:explicitCount';

test('枯荣共息十档按同一地面目标的火球实际命中数汇总，不随普攻轮数倍增', () => {
  // skchr_reed2_2：每颗火球独立冷却 1.5 秒，1–6 级一组三颗，7 级起两组。
  for (const [i, ratio] of [1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.2, 2.4].entries()) {
    const s = setup('sk2', i + 1);
    const count = i < 3 ? 30 : i < 6 ? 42 : 84;
    const rounds = i < 3 ? 9 : 12;
    const { summary: m, executions } = run(s);
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, i < 3 ? 15 : 20);
    assert.equal(m.frames, 48);
    assert.equal(m.attackRounds, rounds);
    assert.deepEqual(executions.map(x => [x.id, x.expectedCount]), [['primary', rounds], ['reed2-fireball', count]]);
    close(m.roundDamage, 780);
    close(executions[1].singleDamage, 780 * ratio);
    close(m.totalDamage, 780 * (rounds + ratio * count));
    close(run(setTalentInput(s, balls, 1000)).summary.totalDamage, m.totalDamage);
    s.skill.firstHit = 'immediate';
    close(run(s).summary.totalDamage, m.totalDamage + 780);
  }
});

test('枯荣共息火球可填零，关闭灼痕仍计入火球，主击与火球各自保底', () => {
  const s = setup('sk2');
  const airborne = decodeState(encodeState(setTalentInput(s, balls, 0)));
  close(run(airborne).summary.totalDamage, 9360);
  close(run(automaticCounts(airborne)).summary.totalDamage, 166608);
  const partial = setTalentInput(setTalentInput(s, balls, 4), burn, false);
  close(run(partial).summary.totalDamage, 600 * (12 + 4 * 2.4));
  const guarded = run({ ...partial, enemy: { ...partial.enemy, resistance: 100 } });
  close(guarded.executions[0].singleDamage, 30);
  close(guarded.executions[1].singleDamage, 72);
});

test('生命火种十档灼痕只计本目标，施加后 0.2 秒首跳，技能结束清除', () => {
  // 技能期间首次攻击 1.6 秒，首跳 1.8 秒，随后 2.8 至 29.8 秒，共 29 跳。
  for (const [i, ratio] of [0.1, 0.1, 0.1, 0.2, 0.2, 0.2, 0.3, 0.4, 0.5, 0.6].entries()) {
    const s = setup('sk3', i + 1);
    const atk = 600 * (1 + [10, 15, 20, 25, 30, 35, 40, 45, 50, 60][i] / 100);
    const { summary: m, executions } = run(s);
    assert.equal(m.windowDuration, 30);
    assert.equal(m.frames, 48);
    assert.deepEqual(executions.map(x => [x.id, x.expectedCount]), [['primary', 18], ['reed2-burn', 29]]);
    close(m.roundDamage, atk * 1.3);
    close(executions[1].singleDamage, atk * ratio * 1.3);
    close(m.totalDamage, atk * 1.3 * (18 + ratio * 29));
    close(m.dps, m.totalDamage / 30);
    s.skill.firstHit = 'immediate';
    close(run(s).summary.totalDamage, atk * 1.3 * (19 + ratio * 30));
  }
});

test('生命火种有效跳数 0–30，移除灼痕同时移除脆弱与持续伤害，INC-Y 全段生效一次', () => {
  const s = setup('sk3');
  for (const [raw, count] of [[0, 0], [1, 1], [28, 28], [31, 30]]) {
    const restored = decodeState(encodeState(setTalentInput(s, ticks, raw)));
    close(run(restored).summary.totalDamage, 1248 * (18 + count * 0.6));
  }
  const off = run(setTalentInput(setTalentInput(s, ticks, 30), burn, false));
  assert.equal(off.executions.length, 1);
  close(off.summary.totalDamage, 960 * 18);
  const y3 = setModuleStageSelection(setModuleSelection(s, 'mod2'), 3);
  close(run(y3).summary.totalDamage, 667 * 1.6 * 1.38 * 1.1 * (18 + 29 * 0.6));
  const p3 = setPotentialSelection(y3, 3);
  const providerOff = setTalentInput(p3, 'char_1020_reed2:module:incy:providerActive', false);
  close(run(providerOff).summary.totalDamage, 667 * 1.6 * 1.4 * (18 + 29 * 0.6));
  const x3 = setModuleStageSelection(setModuleSelection(s, 'mod1'), 3);
  close(run(x3).summary.totalDamage, 650 * 1.6 * 1.3 * (18 + 29 * 0.6));
});
