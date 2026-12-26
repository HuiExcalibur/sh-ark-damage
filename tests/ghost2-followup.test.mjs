import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setTalentInput, setPotentialSelection, setModuleSelection, setModuleStageSelection, normalizeState } from '../src/runtime/state/defaults.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';

setConditionDefaultMode('full');
const operator = getOperatorById('char_1023_ghost2');
const selected = setSkillSelection(setOperatorSelection(createInitialState(), operator.id), 'sk3');
const key = 'char_1023_ghost2:skill:sk3:hpRatio';
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('生存的重压：25 秒内同目标的每次主击均按固定生命条件判断追击', () => {
  const state = structuredClone(setSkillLevelSelection(selected, 10));
  state.enemy.defense = 500;
  const result = run(state);
  assert.equal(result.summary.windowDuration, 25);
  assert.equal(result.summary.measure, 'window');
  assert.equal(result.summary.frames, 66);
  assert.equal(result.summary.attackRounds, 11);
  close(result.summary.totalDamage, 4000.04 * 11);
  close(run(setTalentInput(state, key, false)).summary.totalDamage, 2441.2 * 11);
  state.skill.firstHit = 'immediate';
  close(run(state).summary.totalDamage, 4000.04 * 12);
});

test('生存的重压：默认含等血比追击，两段各扣防、各保底，关闭后只剩主击', () => {
  const state = setSkillLevelSelection(selected, 10);
  for (const defense of [0, 500, 2200, 4000]) {
    const input = { ...state, enemy: { ...state.enemy, defense } };
    const damage = attack => Math.max(attack - defense, attack * 0.05);
    const attack = (737 + 80) * 3.6;
    const result = run(input);
    close(result.summary.roundDamage, damage(attack) + damage(attack * 0.7));
    assert.doesNotMatch(JSON.stringify(result.coverage), /不计血量条件追击|只算本体对单个目标的主击/);
    const off = run(normalizeState(setTalentInput(input, key, false)));
    close(off.summary.roundDamage, damage(attack));
    assert.doesNotMatch(JSON.stringify(off.coverage), /叠层收益/);
  }
});

test('生存的重压：十档倍率与原文一致，潜能和傀儡师模组面板同时作用于两段', () => {
  for (const module of operator.modules.filter(item => item.type.startsWith('PUM-'))) {
    for (const stage of [1, 2, 3]) {
      const state = setModuleStageSelection(setModuleSelection(setPotentialSelection(selected, 5), module.id), stage);
      for (const { level, desc } of operator.skills[2].levels) {
        const scale = Number(desc.match(/额外造成一次攻击力(\d+)%/)[1]) / 100;
        const input = setSkillLevelSelection(state, level);
        const main = run(setTalentInput(input, key, false)).summary.roundDamage;
        close(run(input).summary.roundDamage, main * (1 + scale));
      }
    }
  }
});
