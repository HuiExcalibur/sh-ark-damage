import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection } from '../../../src/runtime/state/defaults.js';
import { calculate } from '../../../src/runtime/application/calculate.js';

const cases = [
  ['char_144_red', 'sk2', '狼群', 605, 1, [140,150,160,170,180,190,200,210,230,250]],
  ['char_250_phatom', 'sk3', '夜幕突袭', 648, 1, [180,190,200,210,220,230,240,260,280,300]],
  ['char_4124_iana', 'sk1', '幻影诡雷', 758, 1, [260,270,280,300,310,320,340,360,380,400]],
  ['char_420_flamtl', 'sk2', '“红松林”', 611, 2, [150,160,170,180,190,200,210,220,230,240]],
  ['char_1502_crosly', 'sk2', '硝烟震爆', 635, 1, [200,220,240,270,290,310,350,400,450,500]],
];

for (const [operator, skill, name, attack, hits, scales] of cases) {
  test(`${name}：逐级按单次触发逐段扣防，不重复计算被动窗口`, () => {
    const base = setSkillSelection(setOperatorSelection(createInitialState(), operator), skill);
    for (const [index, pct] of scales.entries()) {
      const state = setSkillLevelSelection(base, index + 1);
      state.enemy = { ...state.enemy, defense: 100 };
      const { ok, summary: metrics, coverage } = calculate(state);
      assert.equal(ok, true);
      assert.equal(coverage.manual, false);
      assert.equal(metrics.measure, 'hit');
      assert.equal(metrics.singleCast, true);
      assert.equal(metrics.hitsPerAttack, hits);
      assert.equal(metrics.damageType, 'physical');
      const perHit = attack * pct / 100 - 100;
      assert.ok(Math.abs(metrics.finalDamage - perHit) < 1e-8);
      assert.ok(Math.abs(metrics.roundDamage - hits * perHit) < 1e-8);
      assert.equal(metrics.totalDamage, null);
      assert.equal(metrics.dps, null);
      state.skill.measure = 'window';
      assert.equal(calculate(state).summary, null);
    }
  });
}
