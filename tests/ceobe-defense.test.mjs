import { calculationSteps } from '../src/runtime/engine/calculator.js';
import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { parseModuleReplacement } from '../src/runtime/engine/module-overrides.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput } from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const operator = getOperatorById('char_2013_cerber');
const selected = setOperatorSelection(createInitialState(), operator.id);
const skill = id => setSkillLevelSelection(setSkillSelection(selected, id), 10);
const run = (state, enemy = {}) => calculate({ ...state, enemy: { ...state.enemy, defense: 500, ...enemy } }, { adapter: standardAdapter });
const shell = result => result.executions.find(row => row.id === 'ceobe-shell');
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);

test('刻俄柏二技能：79 次剥壳随防御变化，零防不产生附伤', () => {
  const state = skill('sk2');
  close(run(state, { defense: 0 }).summary.totalDamage, 64587.24);
  const result = run(state);
  close(result.summary.totalDamage, 80387.24);
  assert.equal(shell(result).expectedCount, 79);
  close(shell(result).total, 15800);
  assert.match(calculationSteps(result).find(step => step.id === 'extra-ceobe-shell').expression, /减防后防御/);
});

test('剥壳取减防后穿透前防御，独立走法抗和保底，不继承主击倍率', () => {
  for (const id of ['sk1', 'sk2', 'sk3']) {
    const result = run(skill(id), { defFlatReduce: 100, defPctReduce: 25, defFlatPen: 100, defPctPen: 50, resistance: 50 });
    assert.equal(shell(result).damageType, 'arts');
    close(shell(result).singleDamage, 300 * 0.4 * 0.5);
    close(shell(run(skill(id), { resistance: 100 })).singleDamage, 10);
  }
});

test('剥壳潜五、X 模组连击档位、法穿与卸下', () => {
  const moduleId = operator.modules.find(item => item.type === 'CCR-X').id;
  for (const potential of [1, 4, 5, 6]) {
    const bonus = potential >= 5 ? 0.04 : 0;
    for (const stage of [1, 2, 3]) {
      const state = setModuleStageSelection(setModuleSelection(setPotentialSelection(skill('sk2'), potential), moduleId), stage);
      const base = [0, 0.4, 0.45, 0.5][stage] + bonus;
      for (let layers = 0; layers <= 5; layers++) {
        const input = setTalentInput(state, 'char_2013_cerber:talent:1:layers', String(layers));
        close(shell(run(input, { resistance: 40 })).singleDamage, 500 * (base + (stage === 1 ? 0 : layers * 0.05)) * 0.7);
      }
      close(shell(run(state)).singleDamage, 500 * (base + (stage === 1 ? 0 : 0.25)));
      close(shell(run(setModuleSelection(state, 'none'))).singleDamage, 500 * (0.4 + bonus));
    }
  }
});

test('外部增益模块不接受内部目标防御基数', () => {
  const component = { id: 'external', name: '外部', damageType: 'arts', base: { ref: 'defAfterReduce', scale: 0.4 }, trigger: { type: 'onHit' } };
  assert.throws(() => parseModuleReplacement('offense', { effects: [], damageComponents: [component] }));
});
