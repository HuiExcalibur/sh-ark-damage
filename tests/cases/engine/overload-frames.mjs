import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection } from '../../../src/runtime/state/defaults.js';
import { calculate } from '../../../src/runtime/application/calculate.js';

// Model fixtures, not recorded game hits. Supply the ASPD bonus exactly once.
function sample(bonus, firstHit, seconds = 15) {
  const op = setOperatorSelection(createInitialState(), 'char_103_angel');
  const state = setSkillLevelSelection(setSkillSelection(op, 'sk3'), 10);
  state.operator.potential = [15, 23].includes(bonus) ? 3 : 1;
  Object.assign(state.skill, { selfAspd: bonus >= 20 ? 8 : 0, firstHit, windowDuration: seconds });
  return calculate(state).summary;
}

test('过载专三：按给定攻速与两种首击假设计算，不视作实战命中', () => {
  for (const [bonus, frames, rounds] of [[12,21,22], [15,20,23], [20,20,23], [23,19,24]]) {
    for (const first of ['immediate', 'after']) {
      const m = sample(bonus, first);
      const expected = first === 'immediate' ? rounds : rounds - 1;
      assert.equal(m.fps, 30);
      assert.equal(m.frames, frames);
      assert.equal(m.attackRounds, expected);
      assert.equal(m.hitCount, expected * 5);
    }
  }
});

test('20 帧间隔，2 秒窗口不计第 60 帧', () => {
  assert.equal(sample(15, 'immediate', 2).attackRounds, 3);
  assert.equal(sample(15, 'after', 2).attackRounds, 2);
});
