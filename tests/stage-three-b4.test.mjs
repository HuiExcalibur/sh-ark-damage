import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const close = (actual, expected, label = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-6 * Math.max(1, Math.abs(expected)), label + actual + ' != ' + expected);
const withModule = (state, type, stage) => {
  const module = getOperatorById(state.operator.id).modules.find(item => item.type === type);
  assert.ok(module, type);
  return setModuleStageSelection(setModuleSelection(state, module.id), stage);
};

test('莱伊 S3 按实际攻击发数汇总每发物理伤害', () => {
  const id = 'char_4117_ray';
  const key = 'char_4117_ray:skill:sk3:explicitCount';
  const scales = [1.9,2,2.1,2.3,2.4,2.5,2.7,2.9,3.1,3.3];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const m = run(state).summary;
    assert.equal(m.singleCast, true);
    assert.equal(m.castRounds, 1);
    assert.equal(m.hitsPerAttack, 1);
    assert.equal(m.skillHits, 1);
    close(m.finalDamage, m.finalAtk * scales[level - 1] * 1.2 * 1.15, 'Lv.' + level + ' single ');
    close(m.castDamage, m.finalDamage, 'Lv.' + level + ' default ');
    const five = run(setTalentInput(state, key, 5)).summary;
    assert.equal(five.castRounds, 5);
    assert.equal(five.skillHits, 5);
    close(five.castDamage, m.finalDamage * 5, 'Lv.' + level + ' five ');
    const zero = run(setTalentInput(state, key, 0)).summary;
    assert.equal(zero.castRounds, 0);
    close(zero.castDamage, 0, 'Lv.' + level + ' zero ');
    const capped = run(setTalentInput(state, key, 99)).summary;
    assert.equal(capped.castRounds, 9);
    assert.equal(capped.skillHits, 9);
    close(capped.castDamage, m.finalDamage * 9, 'Lv.' + level + ' cap ');
  }
});

test('玛露西尔 S1 按实际攻击次数汇总本体法术攻击', () => {
  const id = 'char_4141_marcil';
  const key = 'char_4141_marcil:skill:sk1:explicitCount';
  const atkPct = [0.4,0.45,0.5,0.55,0.6,0.7,0.85,1,1.2,1.4];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk1', level);
    const m = run(state).summary;
    assert.equal(m.singleCast, true);
    assert.equal(m.castRounds, 1);
    assert.equal(m.hitsPerAttack, 1);
    assert.equal(m.skillHits, 1);
    close(m.finalAtk, 1024 * (1.2 + atkPct[level - 1]), 'Lv.' + level + ' finalAtk ');
    close(m.finalDamage, m.finalAtk, 'Lv.' + level + ' single ');
    close(m.castDamage, m.finalDamage, 'Lv.' + level + ' default ');
    const four = run(setTalentInput(state, key, 4)).summary;
    assert.equal(four.castRounds, 4);
    assert.equal(four.skillHits, 4);
    close(four.castDamage, m.finalDamage * 4, 'Lv.' + level + ' four ');
    const zero = run(setTalentInput(state, key, 0)).summary;
    assert.equal(zero.castRounds, 0);
    close(zero.castDamage, 0, 'Lv.' + level + ' zero ');
    const capped = run(setTalentInput(state, key, 99)).summary;
    assert.equal(capped.castRounds, 40);
    assert.equal(capped.skillHits, 40);
    close(capped.castDamage, m.finalDamage * 40, 'Lv.' + level + ' cap ');
  }
});

test('斩业星熊 S1 按受击次数汇总技能反伤，AST-X 沿用模组次数', () => {
  const id = 'char_1044_hsgma2';
  const key = 'char_1044_hsgma2:skill:sk1:explicitCount';
  const scales = [0.7,0.8,0.9,1,1.1,1.2,1.3,1.45,1.6,1.75];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk1', level);
    const m = run(state).summary;
    assert.equal(m.singleCast, true);
    assert.equal(m.castRounds, 1);
    assert.equal(m.hitsPerAttack, 1);
    assert.equal(m.skillHits, 1);
    close(m.finalDamage, m.finalAtk * scales[level - 1], 'Lv.' + level + ' single ');
    close(m.castDamage, m.finalDamage, 'Lv.' + level + ' default ');
    const three = run(setTalentInput(state, key, 3)).summary;
    assert.equal(three.castRounds, 3);
    assert.equal(three.skillHits, 3);
    close(three.castDamage, m.finalDamage * 3, 'Lv.' + level + ' three ');
    const zero = run(setTalentInput(state, key, 0)).summary;
    assert.equal(zero.castRounds, 0);
    close(zero.castDamage, 0, 'Lv.' + level + ' zero ');
    const capped = run(setTalentInput(state, key, 9999)).summary;
    assert.equal(capped.castRounds, 1000);
    close(capped.castDamage, m.finalDamage * 1000, 'Lv.' + level + ' cap ');
  }
  const module = getOperatorById(id).modules.find(item => item.type === 'AST-X');
  assert.ok(module);
  const equipped = setModuleStageSelection(setModuleSelection(setup(id, 'sk1'), module.id), 1);
  const moduleKey = 'char_1044_hsgma2:module:astx:explicitCount';
  for (const count of [0, 1, 3]) {
    const state = { ...setTalentInput(equipped, moduleKey, count), enemy: { ...equipped.enemy, resistance: 50 } };
    const { summary: metrics, executions } = run(state);
    close(metrics.scenarioDamage, metrics.finalAtk * (1.75 + 0.1) * 0.5 * count, 'AST-X ' + count + ' ');
    assert.deepEqual(executions.map(row => row.expectedCount), [count, count]);
  }
});

test('菲亚梅塔 S2 终点爆炸与路径灼痕分别按有效命中次数结算', () => {
  const id = 'char_300_phenxi';
  const endpointKey = 'char_300_phenxi:skill:sk2:explicitCount';
  const cinderKey = 'char_300_phenxi:skill:sk2:cinderCount';
  const scales = [2,2.2,2.4,2.6,2.8,3,3.2,3.4,3.6,4];
  const cinderScales = [1,1.1,1.2,1.3,1.4,1.5,1.6,1.7,1.8,2];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk2', level);
    const fullResult = run(state);
    const full = fullResult.summary;
    const endpoint = full.finalAtk * scales[level - 1];
    const cinder = full.finalAtk * cinderScales[level - 1];
    assert.equal(full.singleCast, true);
    assert.equal(full.castRounds, 1);
    assert.equal(full.hitsPerAttack, 1);
    assert.equal(full.skillHits, 1);
    assert.equal(fullResult.executions.length, 2);
    assert.equal(fullResult.executions[0].id, 'primary');
    assert.equal(fullResult.executions[0].expectedCount, 1);
    const fullCinder = fullResult.executions.find(row => row.id === 'phenxi-cinders');
    assert.ok(fullCinder);
    assert.equal(fullCinder.expectedCount, 6);
    close(fullCinder.singleDamage, cinder, 'Lv.' + level + ' cinder ');
    close(full.finalDamage, endpoint, 'Lv.' + level + ' endpoint ');
    close(full.castDamage, endpoint + cinder * 6, 'Lv.' + level + ' default full ');
    const endpointOnly = run(setTalentInput(state, cinderKey, 0)).summary;
    assert.equal(endpointOnly.castRounds, 1);
    assert.equal(endpointOnly.skillHits, 1);
    close(endpointOnly.castDamage, endpoint, 'Lv.' + level + ' endpointOnly ');
    const withCinders = run(setTalentInput(state, cinderKey, 2));
    const cm = withCinders.summary;
    assert.equal(cm.castRounds, 1);
    assert.equal(cm.skillHits, 1);
    assert.equal(withCinders.executions[0].id, 'primary');
    assert.equal(withCinders.executions[0].expectedCount, 1);
    const cinderRow = withCinders.executions.find(row => row.id === 'phenxi-cinders');
    assert.ok(cinderRow);
    assert.equal(cinderRow.expectedCount, 2);
    close(cinderRow.singleDamage, cinder, 'Lv.' + level + ' cinder ');
    close(cm.castDamage, endpoint + cinder * 2, 'Lv.' + level + ' both ');
    const onlyCinders = run(setTalentInput(setTalentInput(state, endpointKey, 0), cinderKey, 2)).summary;
    assert.equal(onlyCinders.singleCast, true);
    assert.equal(onlyCinders.castRounds, 2);
    assert.equal(onlyCinders.hitsPerAttack, 1);
    assert.equal(onlyCinders.skillHits, 2);
    close(onlyCinders.finalDamage, onlyCinders.finalAtk * cinderScales[level - 1], 'Lv.' + level + ' onlySingle ');
    close(onlyCinders.castDamage, onlyCinders.finalAtk * cinderScales[level - 1] * 2, 'Lv.' + level + ' only ');
    const none = run(setTalentInput(setTalentInput(state, endpointKey, 0), cinderKey, 0)).summary;
    assert.equal(none.castRounds, 0);
    close(none.castDamage, 0, 'Lv.' + level + ' none ');
    const capped = run(setTalentInput(state, cinderKey, 99)).summary;
    close(capped.castDamage, endpoint + cinder * 6, 'Lv.' + level + ' cap ');
  }
});

test('菲亚梅塔 S2 两端分别扣防并保留 5% 保底', () => {
  const state = setup('char_300_phenxi', 'sk2', 10);
  for (const defense of [500, 99999]) {
    const withDefense = { ...state, enemy: { ...state.enemy, defense } };
    const { summary: m, executions } = run(setTalentInput(withDefense, 'char_300_phenxi:skill:sk2:cinderCount', 2));
    const atk = m.finalAtk;
    const endpointSingle = Math.max(atk * 4 - defense, atk * 4 * 0.05);
    const cinderSingle = Math.max(atk * 2 - defense, atk * 2 * 0.05);
    close(executions[0].singleDamage, endpointSingle, 'def ' + defense + ' endpoint ');
    close(executions.find(row => row.id === 'phenxi-cinders').singleDamage, cinderSingle, 'def ' + defense + ' cinder ');
    close(m.castDamage, endpointSingle + cinderSingle * 2, 'def ' + defense + ' total ');
  }
});

test('老鲤 S2 按累计伤害次数提高单次爆炸倍率', () => {
  const id = 'char_322_lmlee';
  const key = 'char_322_lmlee:skill:sk2:explicitCount';
  const bases = [2,2.1,2.2,2.3,2.4,2.5,2.6,2.7,2.8,3];
  const factors = [0.05,0.05,0.05,0.1,0.1,0.1,0.15,0.15,0.15,0.2];
  const maxStacks = [20,20,20,20,20,20,25,25,25,30];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk2', level);
    const def = run(state).summary;
    assert.equal(Boolean(def.singleCast), false);
    assert.equal(def.castRounds, undefined);
    close(def.finalDamage, def.finalAtk * bases[level - 1], 'Lv.' + level + ' default ');
    const one = run(setTalentInput(state, key, 1)).summary;
    close(one.finalDamage, one.finalAtk * (bases[level - 1] + factors[level - 1]), 'Lv.' + level + ' one ');
    const max = run(setTalentInput(state, key, maxStacks[level - 1])).summary;
    close(max.finalDamage, max.finalAtk * (bases[level - 1] + factors[level - 1] * maxStacks[level - 1]), 'Lv.' + level + ' max ');
    const capped = run(setTalentInput(state, key, 9999)).summary;
    close(capped.finalDamage, max.finalDamage, 'Lv.' + level + ' cap ');
  }
});

test('次数输入可分享并在快速计算回落默认', () => {
  const cases = [
    ['char_4117_ray', 'sk3', 'char_4117_ray:skill:sk3:explicitCount', 5],
    ['char_4141_marcil', 'sk1', 'char_4141_marcil:skill:sk1:explicitCount', 4],
    ['char_1044_hsgma2', 'sk1', 'char_1044_hsgma2:skill:sk1:explicitCount', 3],
    ['char_322_lmlee', 'sk2', 'char_322_lmlee:skill:sk2:explicitCount', 1],
  ];
  for (const [id, skill, key, value] of cases) {
    const base = setup(id, skill);
    const manual = setTalentInput(base, key, value);
    const restored = decodeState(encodeState(manual));
    assert.equal(restored.talentInputs[key], value, id + ' share');
    close(run(restored).summary.castDamage ?? run(restored).summary.finalDamage, run(manual).summary.castDamage ?? run(manual).summary.finalDamage, id + ' share ');
    close(run(automaticCounts(manual)).summary.castDamage ?? run(automaticCounts(manual)).summary.finalDamage, run(base).summary.castDamage ?? run(base).summary.finalDamage, id + ' quick ');
  }
});
