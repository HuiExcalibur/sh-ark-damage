import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRTS_OPERATORS, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { renderOperatorCard, renderQuickCard } from '../src/runtime/ui/controls.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { describeTalents, describeModuleAssumptions } from '../src/runtime/mechanics/passives.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setPotentialSelection, setModuleSelection, setModuleStageSelection, setTalentInput } from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter }).summary;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);

function sample(name, type, stage, skill = 'sk1', potential = 1) {
  const operator = PRTS_OPERATORS.find(item => item.name === name);
  const module = operator.modules.find(item => item.type === type);
  const selected = setOperatorSelection(createInitialState(), operator.id);
  const leveled = setSkillLevelSelection(setSkillSelection(selected, skill), 10);
  const state = setModuleStageSelection(setModuleSelection(setPotentialSelection(leveled, potential), module.id), stage);
  const panel = computeOperatorPanel(operator, state.operator);
  const inputs = [...describeTalents(operator.id, panel).flatMap(item => item.inputs),
    ...describeModuleAssumptions(operator.id, panel)];
  return { state, inputs, attack: operator.maxStats.atk + operator.trust.atk + module.stages[stage - 1].atk };
}

test('MER-Y：费用消耗层数限于 0 至 5，按每层 4% 加算，卸下失效', () => {
  for (const [name, skill, rate] of [['老鲤', 'sk1', 1.6], ['琳琅诗怀雅', 'sk3', 1 + 8 * 0.04]]) {
    for (const stage of [1, 2, 3]) {
      const { state, inputs, attack } = sample(name, 'MER-Y', stage, skill);
      const input = inputs.find(item => item.type === 'number' && item.key.includes(':module:'));
      assert.equal(input?.value, 5, name);
      close(run(state).finalAtk, attack * (rate + 0.2));
      if (name === '琳琅诗怀雅') {
        const talent = inputs.find(item => item.type === 'number' && item.key.includes(':talent:'));
        close(run(setTalentInput(state, talent.key, 0)).finalAtk, attack * 1.2);
      }
      for (const [raw, layers] of [[-1, 0], [0, 0], [1, 1], [2.9, 2], [5, 5], [6, 5]]) {
        const selected = setTalentInput(state, input.key, raw);
        close(run(selected).finalAtk, attack * (rate + layers * 0.04));
      }
      const off = setTalentInput(state, input.key, 0);
      const one = setTalentInput(state, input.key, 1);
      close(run(decodeState(encodeState(off))).finalAtk, attack * rate);
      close(run(decodeState(encodeState(one))).finalAtk, attack * (rate + 0.04));
      close(run(setModuleSelection(one, 'none')).finalAtk, run(setModuleSelection(state, 'none')).finalAtk);
      assert.match(renderOperatorCard(one, {}), /data-talent-number="[^"]+:module:mery:layers" value="1" step="1" min="0" max="5"/);
      assert.match(renderQuickCard(one, standardAdapter, calculate(one, { adapter: standardAdapter })), /模组叠攻 1\/5 层/);
    }
  }
});

test('煌 CEN-X：停留时间互斥档随模组换阶，卸下无残留', () => {
  for (const [stage, rate, speed] of [[2, 0.04, 7], [3, 0.06, 12]]) {
    const { state, inputs, attack } = sample('煌', 'CEN-X', stage);
    const input = inputs.find(item => item.label === '在场时间');
    assert.equal(input?.type, 'select');
    const early = run(setTalentInput(state, input.key, 'before30'));
    const middle = run(setTalentInput(state, input.key, 'from30'));
    const full = run(state);
    close(early.finalAtk, attack);
    close(middle.finalAtk, attack * (1 + rate));
    close(full.finalAtk, middle.finalAtk);
    assert.equal(middle.aspd, early.aspd);
    assert.equal(full.aspd, early.aspd + speed);
    close(full.roundDamage, attack * (1 + rate) * 2.9 * 1.1);
    assert.equal(run(setModuleStageSelection(state, 1)).aspd, 100);
    assert.equal(run(setModuleSelection(state, 'none')).aspd, 100);
  }
});

test('星熊 PRO-Y：抵挡加攻与技能加攻相加，不重复乘算', () => {
  for (const [stage, rate] of [[2, 0.2], [3, 0.35]]) {
    const { state, attack, inputs } = sample('星熊', 'PRO-Y', stage);
    const input = inputs.find(item => item.label.includes('成功抵挡'));
    assert.ok(input?.checked);
    close(run(state).finalAtk, attack * (1.4 + rate));
    close(run(setTalentInput(state, input.key, false)).finalAtk, attack * 1.4);
  }
});

test('余烬和 DRE-Y 只改变攻速，关掉后恢复，满潜不重复', () => {
  for (const [name, type, stage, speed] of [
    ['史尔特尔', 'AFT-Y', 2, 20], ['史尔特尔', 'AFT-Y', 3, 30],
    ['斯卡蒂', 'DRE-Y', 1, 30], ['耀骑士临光', 'DRE-Y', 2, 30], ['止颂', 'DRE-Y', 3, 30],
  ]) {
    for (const potential of [1, 6]) {
      const { state, inputs } = sample(name, type, stage, 'sk2', potential);
      const input = inputs.find(item => /余烬|免死/.test(item.label));
      assert.ok(input?.checked, name);
      const off = run(setTalentInput(state, input.key, false));
      const full = run(state);
      close(full.aspd, off.aspd + speed);
      close(full.roundDamage, off.roundDamage);
      if (full.totalDamage != null) assert.ok(full.attackRounds > off.attackRounds);
    }
  }
});
