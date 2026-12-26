import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const gnosis = setSkillSelection(setOperatorSelection(createInitialState(), 'char_206_gnosis'), 'sk3');
const temperature = 'char_206_gnosis:talent:1:targetTemperature';
const detonate = 'char_206_gnosis:skill:sk3:detonate';
const deployed = 'char_206_gnosis:skill:sk3:deployed10s';
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('失温症只对冻结目标引爆一次，无法行动时仍保留冻结减抗和坚冰脆弱', () => {
  const s = { ...gnosis, enemy: { ...gnosis.enemy, resistance: 30 } };
  const { summary: m, executions } = run(s);
  assert.equal(m.effectiveRes, 15);
  assert.equal(m.fragileFactor, 1.5);
  assert.deepEqual(executions.map(row => [row.id, row.expectedCount]), [['primary', 18], ['gnosis-finale', 1]]);
  close(executions[1].singleDamage, 535 * 6 * 0.85 * 1.5);
  close(m.totalDamage, 16371);
  const failed = run(decodeState(encodeState(setTalentInput(s, detonate, false))));
  assert.equal(failed.executions.length, 1);
  assert.equal(failed.summary.effectiveRes, 15);
  close(failed.summary.totalDamage, 12278.25);
  const reduced = run({ ...s, enemy: { ...s.enemy, resistance: 45, resPctReduce: 50 } });
  close(reduced.summary.resAfterReduce, 15); // (45 − 15) × 50%，固定削抗先于百分比。
  close(reduced.summary.totalDamage, 16371);
  for (const [target, fragile] of [['none', 1], ['cold', 1.25]]) {
    const thawed = run(setTalentInput(setTalentInput(s, temperature, target), detonate, true));
    assert.equal(thawed.summary.effectiveRes, 30);
    assert.equal(thawed.executions.length, 1);
    close(thawed.summary.totalDamage, 535 * 0.7 * fragile * 18);
  }
});

test('失温症十档按单目标法术攻击，首击切换只改变普攻轮数', () => {
  // skchr_gnosis_3，基础攻击间隔 48 帧，Lv1–7 攻速取整后 22 帧，专精后 21 帧。
  for (const [i, scale] of [2, 2.3, 2.7, 3, 3.3, 3.7, 4, 4.5, 5, 6].entries()) {
    const s = setSkillLevelSelection(gnosis, i + 1);
    const rounds = [12, 12, 12, 12, 12, 12, 13, 15, 17, 18][i];
    const m = run(s).summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, [9, 9, 9, 9, 9, 9, 10, 11, 12, 13][i]);
    assert.equal(m.aspd, [220, 220, 220, 220, 220, 220, 222, 224, 226, 230][i]);
    assert.equal(m.frames, i < 7 ? 22 : 21);
    assert.equal(m.attackRounds, rounds);
    close(m.roundDamage, 802.5);
    close(m.totalDamage, 802.5 * (rounds + scale));
    close(m.dps, m.totalDamage / m.windowDuration);
    s.skill.firstHit = 'immediate';
    close(run(s).summary.totalDamage, m.totalDamage + 802.5);
  }
});

test('失温症 UMD-Y 二三级仅部署满 10 秒时本体加攻，切换模组与其他技能不残留', () => {
  const equipped = setModuleSelection(gnosis, 'mod3');
  for (const [i, attack] of [570, 580, 590].entries()) {
    const s = setModuleStageSelection(equipped, i + 1);
    const m = run(s).summary;
    const buffed = [570, 638, 678.5][i];
    close(m.finalAtk, buffed);
    close(m.totalDamage, buffed * 1.5 * 24);
    close(run(setTalentInput(s, deployed, false)).summary.finalAtk, attack);
  }
  const x3 = setModuleStageSelection(setModuleSelection(equipped, 'mod2'), 3);
  close(run(x3).summary.totalDamage, 21504);
  close(run(setPotentialSelection(x3, 5)).summary.totalDamage, 593 * 1.64 * 24);
  const isw = run(setModuleStageSelection(setModuleSelection(equipped, 'mod1'), 3));
  assert.equal(isw.summary.fragileFactor, 1); // ISW-α 不套用标准坚冰脆弱。
  close(isw.summary.totalDamage, 595 * 24);
  const other = run(setSkillSelection(equipped, 'sk1'));
  assert.equal(other.executions.some(row => row.id === 'gnosis-finale'), false);
});
