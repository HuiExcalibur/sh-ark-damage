import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';
import { parseModuleReplacement } from '../src/runtime/engine/module-overrides.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { renderOperatorCard } from '../src/runtime/ui/controls.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setModuleSelection,
  setModuleStageSelection, setTalentInput, setSkillLevelSelection } from '../src/runtime/state/defaults.js';
import { encodeState, decodeState } from '../src/runtime/application/share.js';
import { automaticCounts } from '../src/runtime/mechanics/condition-inputs.js';

const key = 'char_1044_hsgma2:module:astx:explicitCount';
const selected = setModuleStageSelection(setModuleSelection(setOperatorSelection(createInitialState(), 'char_1044_hsgma2'), 'mod1'), 1);
const skill = id => setSkillLevelSelection(setSkillSelection(selected, id), 10);
const single = state => ({ ...state, skill: { ...state.skill, measure: 'hit' } });
const run = state => calculate(state, { adapter: standardAdapter, withCurve: true });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const component = count => ({ id: 'counter', name: '反伤', damageType: 'arts', base: { ref: 'finalAtk', scale: 0.1 },
  trigger: { type: 'explicitCount', count } });

test('独立次数只计一次窗口，不改变单击和每轮，不对外部模块开放', () => {
  const plan = { facts: { baseAttack: 1000, baseInterval: 1, damageType: 'physical', hitsPerAttack: 2,
    measure: 'window', windowDuration: 5, firstHit: 'after' }, effects: [], modules: [] };
  const base = evaluatePlan(plan).summary;
  const result = evaluatePlan({ ...plan, damageComponents: [component(3)] });
  close(result.summary.hitDamage, 1000);
  close(result.summary.roundDamage, 2000);
  close(result.summary.totalDamage, base.totalDamage + 300);
  close(result.summary.dps, base.dps + 60);
  assert.equal(result.executions.at(-1).expectedCount, 3);
  for (const count of [-1, 0.3, Infinity, null]) assert.throws(() => evaluatePlan({ ...plan, damageComponents: [component(count)] }));
  assert.throws(() => parseModuleReplacement('offense', { effects: [], damageComponents: [component(1)] }));
});

test('斩业星熊三技能：二连击附伤两次，受击次数独立，快速自动一次且不可编辑', () => {
  const state = single(skill('sk3'));
  const custom = setTalentInput(state, key, 3);
  const restored = decodeState(encodeState(custom));
  const advanced = run(restored);
  const attack = advanced.summary.finalAtk;
  close(advanced.summary.roundDamage, attack * 2.2);
  close(advanced.summary.scenarioDamage, attack * 2.5);
  const curve = advanced.resistanceCurve;
  assert.ok(curve, '所选次数受击反伤参考曲线存在');
  assert.equal(curve.damageType, 'arts');
  assert.equal(curve.axisKey, 'resistance');
  assert.equal(curve.metricLabel, '所选次数伤害（仅参考）');
  assert.equal(curve.isReference, true);
  close(curve.currentY, attack * 2.5);
  close(curve.currentY, advanced.summary.scenarioDamage);
  assert.equal(curve.points.length, 41);
  const zeroResult = run(setTalentInput(state, key, 0));
  close(zeroResult.summary.scenarioDamage, attack * 2.2);
  assert.equal(zeroResult.resistanceCurve, undefined, '零次受击不生成参考曲线');
  const quick = automaticCounts(restored);
  close(run(quick).summary.scenarioDamage, attack * 2.3);
  assert.equal(restored.talentInputs[key], 3);
  const html = renderResultPanel(run(quick), quick, standardAdapter);
  assert.match(html, /受击 1 次/);
  assert.doesNotMatch(html, /data-talent-number/);
  assert.match(renderOperatorCard(custom, {}), /data-talent-number="[^"]+:explicitCount" value="3"/);
  assert.equal(run(setModuleSelection(custom, 'none')).summary.scenarioDamage, undefined);
});

test('斩业星熊三技能窗口：二连击 19 轮，AST-X 附伤按命中、受击反伤独立一次', () => {
  const state = skill('sk3');
  const result = run(state);
  const m = result.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 32);
  assert.deepEqual([m.frames, m.attackRounds, m.hitsPerAttack, m.hitCount], [48, 19, 2, 38]);
  const attack = m.finalAtk;
  close(m.roundDamage, attack * 2.2);
  close(m.totalDamage, attack * 2.2 * 19 + attack * 0.1);
  const primary = result.executions.find(row => row.id === 'primary');
  const extra = result.executions.find(row => row.id === 'astx-attack');
  const counter = result.executions.find(row => row.id === 'astx-counter');
  assert.ok(primary && extra && counter);
  assert.deepEqual([primary.expectedCount, extra.expectedCount, counter.expectedCount], [38, 38, 1]);
  assert.equal(extra.trigger, 'onHit');
  assert.equal(counter.trigger, 'explicitCount');
  close(extra.singleDamage, attack * 0.1);
  close(extra.total, attack * 0.1 * 38);
  close(counter.total, attack * 0.1);
  close(run(setTalentInput(state, key, 0)).summary.totalDamage, attack * 2.2 * 19);
  const three = setTalentInput(state, key, 3);
  close(run(three).summary.totalDamage, attack * 2.2 * 19 + attack * 0.3);
  const restored = decodeState(encodeState(three));
  assert.equal(restored.talentInputs[key], 3);
  const shared = run(restored);
  close(shared.summary.totalDamage, run(three).summary.totalDamage);
  close(shared.resistanceCurve.currentY, shared.summary.dps);
  assert.notEqual(shared.resistanceCurve.isReference, true, '完整窗口曲线不是所选次数参考');
});

test('斩业星熊一技能：每次受击各结算一次技能和模组反伤，不叠加主动攻击', () => {
  for (const count of [0, 1, 3]) {
    const state = setTalentInput(single(skill('sk1')), key, count);
    const { summary: metrics, executions } = run({ ...state, enemy: { ...state.enemy, resistance: 50 } });
    close(metrics.scenarioDamage, metrics.finalAtk * (1.75 + 0.1) * 0.5 * count);
    assert.deepEqual(executions.map(row => row.expectedCount), [count, count]);
  }
});

test('斩业星熊二技能：三连击与受击独立，投盾普攻标签未确认时不追加攻击附伤', () => {
  for (const count of [0, 1, 3]) {
    const state = setTalentInput(single(skill('sk2')), key, count);
    const { summary: metrics, executions, warnings } = run({ ...state, enemy: { ...state.enemy, resistance: 50 } });
    close(metrics.roundDamage, 777 * 0.9 * 3 * 0.5);
    close(metrics.scenarioDamage, metrics.roundDamage + 777 * 0.1 * count * 0.5 + 777 * 1.3 * 0.5);
    assert.deepEqual(executions.filter(row => row.id === 'primary' || row.id === 'astx-counter' || row.id === 'hsgma2-sk2-shield').map(row => [row.id, row.expectedCount]), [['primary', 3], ['astx-counter', count], ['hsgma2-sk2-shield', 1]]);
    assert.match(warnings.join(''), /AST-X 受击反伤按所填次数计入/);
    assert.match(warnings.join(''), /投盾攻击是否触发普攻附伤存在不确定性/);
  }
});
