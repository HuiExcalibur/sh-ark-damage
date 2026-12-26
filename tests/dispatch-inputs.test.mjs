import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection } from '../src/runtime/state/defaults.js';
import { encodeState, readStoredState } from '../src/runtime/application/share.js';
import { parseModuleReplacement, overrideToModule } from '../src/runtime/engine/module-overrides.js';

const setup = (id, skill) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), 10);
const run = state => calculate(state, { adapter: standardAdapter });
const composition = {
  type: 'fixed', duration: 5,
  parts: [{ id: 'open', name: '伪造开场', atk: 0, scale: 1, hits: 1, damageType: 'arts' }],
};
const forgedFacts = { executionType: 'fixed', composition, approved: true };
const forged = () => ({
  name: '外部增益', facts: { ...forgedFacts }, executionType: 'fixed', approved: true,
  effects: [{ type: 'attack', mode: 'directPct', value: 1, source: '外部增益' }],
});
const assertNoBinding = (facts, label) => {
  assert.equal(facts?.executionType, undefined, label);
  assert.equal(facts?.composition, undefined, label);
  assert.equal(facts?.approved, undefined, label);
};

test('外部增益替换生效且归一/直接组装/计算均不信任 override.facts', () => {
  const state = setup('char_103_angel', 'sk1');
  const base = run(state);
  assert.equal(base.summary.measure, 'hit');
  const payload = forged();
  const parsed = parseModuleReplacement('offense', payload);
  assert.deepEqual(parsed.facts, {});
  assert.equal('executionType' in parsed, false);
  assert.equal('approved' in parsed, false);
  assert.deepEqual(overrideToModule('offense', payload).facts, {});
  assertNoBinding(overrideToModule('offense', payload).facts, 'assembled');

  state.moduleOverrides.offense = payload;
  const result = run(state);
  assert.equal(result.coverage.status, 'partial');
  assert.equal(result.summary.measure, 'hit');
  assert.ok(result.summary.finalAtk > base.summary.finalAtk, '外部增益应实际生效');
  assert.equal(result.facts.composition, undefined);
  assert.equal(result.facts.executionType, undefined);
  assert.equal(result.facts.approved, undefined);
  assert.equal(result.executions.some(row => row.id === 'external-0'), false);
});

test('当前分享回读丢弃覆盖对象中的伪执行绑定与批准字段', () => {
  const state = setup('char_103_angel', 'sk1');
  state.moduleOverrides.offense = { name: '外部增益', effects: [{ type: 'attack', mode: 'directPct', value: 1 }] };
  const raw = JSON.parse(Buffer.from(encodeState(state), 'base64url'));
  Object.assign(raw.moduleOverrides.offense, {
    facts: { ...forgedFacts }, executionType: 'fixed', composition, approved: true,
  });
  const restored = readStoredState(raw);
  assert.ok(restored.state, restored.error);
  assert.deepEqual(restored.state.moduleOverrides.offense.facts, {});
  const result = run(restored.state);
  assert.equal(result.coverage.status, 'partial');
  assert.equal(result.summary.measure, 'hit');
  assert.equal(result.facts.composition, undefined);
  assert.equal(result.facts.executionType, undefined);
  assert.equal(result.facts.approved, undefined);
});

test('注入执行绑定后零伤、待填、不支持分别保持原状态', () => {
  const unsupported = setup('char_103_angel', 'sk1');
  unsupported.operator.moduleId = 'missing';
  const cases = [
    ['zero', setup('char_151_myrtle', 'sk1')],
    ['input', setup('char_164_nightm', 'sk2')],
    ['unsupported', unsupported],
  ];
  for (const [status, state] of cases) {
    const before = run(state);
    assert.equal(before.coverage.status, status);
    state.moduleOverrides.offense = forged();
    const after = run(state);
    assert.equal(after.coverage.status, before.coverage.status, status);
    assert.equal(after.coverage.reason, before.coverage.reason, status);
    assert.equal(after.ok, before.ok, status);
    assert.deepEqual(after.summary, before.summary, status);
    assert.deepEqual(after.executions, before.executions, status);
    assert.equal(after.facts.composition, undefined, status);
    assert.equal(after.facts.executionType, undefined, status);
    assert.equal(after.facts.approved, undefined, status);
  }
});
