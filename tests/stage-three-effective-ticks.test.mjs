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

const cases = [
  { id: 'char_2026_yu', skill: 'sk1', key: 'char_2026_yu:talent:1:ticks', ticks: 30, component: 'yu-hospitality', expected: 21450 },
  { id: 'char_4056_titi', skill: 'sk1', key: 'char_4056_titi:talent:1:ticks', ticks: 30, component: 'titi-sleeping', expected: 27268.8 },
  { id: 'char_4056_titi', skill: 'sk3', key: 'char_4056_titi:talent:1:ticks', ticks: 30, component: 'titi-sleeping', expected: 49729.68 },
  { id: 'char_4132_ascln', skill: 'sk2', key: 'char_4132_ascln:talent:1:ticks', ticks: 25, component: 'ascln-judgement', expected: 38398.5 },
  { id: 'char_4132_ascln', skill: 'sk3', key: 'char_4132_ascln:talent:1:ticks', ticks: 25, component: 'ascln-judgement', expected: 45076.5 },
  { id: 'char_4146_nymph', skill: 'sk3', key: 'char_4146_nymph:talent:1:ticks', ticks: 15, component: 'nymph-lingering', expected: 101320 },
  { id: 'char_4226_veen', skill: 'sk1', key: 'char_4226_veen:talent:2:ticks', ticks: 5, component: 'veen-war-craft', expected: 19621 },
  { id: 'char_4230_mcnist', skill: 'sk1', key: 'char_4230_mcnist:talent:8:ticks', ticks: 30, component: 'mcnist-combat-ii', expected: 21917.25 },
  { id: 'char_4246_dminon', skill: 'sk1', key: 'char_4246_dminon:talent:1:ticks', ticks: 30, component: 'dminon-collapse', expected: 18276.3 },
  { id: 'char_4246_dminon', skill: 'sk3', key: 'char_4246_dminon:talent:1:ticks', ticks: 30, component: 'dminon-collapse', expected: 44288.6 },
];

test('十个技能窗口/整匣的周期有效跳数按独立次数结算，不再乘攻击轮数', () => {
  for (const item of cases) {
    const state = setup(item.id, item.skill);
    const zero = run(setTalentInput(state, item.key, 0)).summary;
    const one = run(setTalentInput(state, item.key, 1));
    const dflt = run(state);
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

test('余 S1 默认 30 跳为 21450，0→1 跳只增 286', () => {
  const state = setup('char_2026_yu', 'sk1');
  const key = 'char_2026_yu:talent:1:ticks';
  const zero = run(setTalentInput(state, key, 0)).summary;
  const one = run(setTalentInput(state, key, 1)).summary;
  const dflt = run(state).summary;
  assert.equal(dflt.attackRounds, 18);
  close(metric(dflt), 21450);
  close(metric(one) - metric(zero), 286);
});

test('缇缇非移动附伤与机械师五连击仍按每轮结算', () => {
  for (const skill of ['sk1', 'sk3']) {
    const state = setup('char_4056_titi', skill);
    const dflt = run(state);
    const nonmoving = dflt.executions.find(row => row.id === 'titi-nonmoving');
    assert.ok(nonmoving);
    assert.equal(nonmoving.trigger, 'onAttack');
    assert.equal(nonmoving.expectedCount, dflt.summary.attackRounds);
    const zero = run(setTalentInput(state, 'char_4056_titi:talent:1:ticks', 0));
    const still = zero.executions.find(row => row.id === 'titi-nonmoving');
    assert.ok(still);
    close(still.total, nonmoving.total);
  }
  const mcnist = run(setup('char_4230_mcnist', 'sk1'));
  const primary = mcnist.executions[0];
  assert.equal(primary.trigger, 'onHit');
  assert.equal(primary.hits, 5);
  assert.equal(primary.expectedCount, mcnist.summary.castRounds * 5);
});

test('普攻与其他技能保持每轮附伤口径', () => {
  const normal = run(setup('char_2026_yu', 'normal'));
  const yu = normal.executions.find(row => row.id === 'yu-hospitality');
  assert.ok(yu);
  assert.equal(yu.trigger, 'onAttack');
  assert.equal(normal.summary.scenarioDamage, undefined);
  const sk1 = run(setup('char_4132_ascln', 'sk1'));
  const ascln = sk1.executions.find(row => row.id === 'ascln-judgement');
  assert.ok(ascln);
  assert.equal(ascln.trigger, 'onAttack');
  assert.equal(sk1.summary.scenarioDamage, undefined);
});
