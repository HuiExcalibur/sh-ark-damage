import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), skill === 'normal' ? 1 : 10);
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const metric = summary => summary.totalDamage ?? summary.castDamage ?? summary.scenarioDamage ?? summary.roundDamage;

// 窗口内天赋持续法伤按独立有效跳数结算一次。
const cases = [
  { id: 'char_2026_yu', skill: 'sk3', key: 'char_2026_yu:talent:1:ticks', ticks: 30, component: 'yu-hospitality', expected: 60060 },
  { id: 'char_4230_mcnist', skill: 'sk3', key: 'char_4230_mcnist:talent:8:ticks', ticks: 30, component: 'mcnist-combat-ii', expected: 94934.64 },
];

test('余 S3 与机械师 S3 窗口内的天赋有效跳数按独立次数结算，不再乘攻击轮数', () => {
  for (const item of cases) {
    const state = setup(item.id, item.skill);
    const zero = run(setTalentInput(state, item.key, 0)).summary;
    const one = run(setTalentInput(state, item.key, 1));
    const dflt = run(state);
    assert.equal(dflt.summary.measure, 'window', `${item.id}:${item.skill}`);
    const oneExec = one.executions.find(row => row.id === item.component);
    assert.ok(oneExec, `${item.id}:${item.skill} missing ${item.component}`);
    assert.equal(oneExec.trigger, 'explicitCount');
    assert.equal(oneExec.expectedCount, 1);
    assert.equal(oneExec.triggerCount, 1);
    const single = oneExec.singleDamage;
    close(metric(one.summary) - metric(zero), single);
    const defaultExec = dflt.executions.find(row => row.id === item.component);
    assert.ok(defaultExec);
    assert.equal(defaultExec.trigger, 'explicitCount');
    assert.equal(defaultExec.expectedCount, item.ticks);
    assert.equal(defaultExec.triggerCount, item.ticks);
    close(metric(dflt.summary) - metric(zero), single * item.ticks);
    close(metric(dflt.summary), item.expected);
  }
});
