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

test('麒麟R夜刀 S3 按有效斩击次数逐击结算物理与第一天赋法伤', () => {
  const id = 'char_1029_yato2';
  const key = 'char_1029_yato2:skill:sk3:explicitCount';
  const scales = [2,2.1,2.2,2.3,2.4,2.5,2.6,2.7,2.8,3];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const once = run(setTalentInput(state, key, 1));
    const m = once.summary;
    assert.equal(m.singleCast, true);
    assert.equal(m.measure, 'hit');
    assert.equal(m.castRounds, 1);
    assert.equal(m.hitsPerAttack, 1);
    const physical = m.finalAtk * scales[level - 1];
    const bonus = m.finalAtk * scales[level - 1] * 0.2;
    close(m.finalDamage, physical, 'Lv.' + level + ' primary ');
    close(m.castDamage, physical + bonus, 'Lv.' + level + ' total ');
    assert.equal(m.skillHits, 1);
    assert.equal(once.executions.length, 2);
    assert.equal(once.executions[0].id, 'primary');
    assert.equal(once.executions[0].expectedCount, 1);
    assert.equal(once.executions[1].id, 'yato2-s3-talent');
    assert.equal(once.executions[1].expectedCount, 1);
    close(once.executions[1].singleDamage, bonus, 'Lv.' + level + ' talent ');
    const threeResult = run(setTalentInput(state, key, 3));
    const three = threeResult.summary;
    assert.equal(three.castRounds, 3);
    assert.equal(three.skillHits, 3);
    assert.deepEqual(threeResult.executions.map(row => row.expectedCount), [3, 3]);
    close(three.castDamage, (physical + bonus) * 3, 'Lv.' + level + ' x3 ');
    const zero = run(setTalentInput(state, key, 0)).summary;
    assert.equal(zero.castRounds, 0);
    close(zero.castDamage, 0, 'Lv.' + level + ' zero ');
    assert.equal(zero.primary.value, 0);
    const off = run(setTalentInput(state, 'char_1029_yato2:talent:1:alwaysActive', false)).summary;
    close(off.castDamage, physical, 'Lv.' + level + ' talent off ');
    assert.equal(off.skillHits, 1);
    const cappedResult = run(setTalentInput(state, key, 9999));
    const capped = cappedResult.summary;
    assert.equal(capped.castRounds, 1000);
    assert.equal(capped.skillHits, 1000);
    assert.deepEqual(cappedResult.executions.map(row => row.expectedCount), [1000, 1000]);
  }
  const mod2 = withModule(setup(id, 'sk3', 10), 'EXE-Y', 2);
  const m2 = run(setTalentInput(mod2, key, 1)).summary;
  close(m2.castDamage, m2.finalAtk * 3 + m2.finalAtk * 3 * 0.23, 'EXE-Y2 ');
  const mod3 = withModule(setup(id, 'sk3', 10), 'EXE-Y', 3);
  const m3 = run(setTalentInput(mod3, key, 1)).summary;
  close(m3.castDamage, m3.finalAtk * 3 + m3.finalAtk * 3 * 0.25, 'EXE-Y3 ');
});

test('弑君者 S3 按同一目标有效现身次数汇总每次两段', () => {
  const id = 'char_1502_crosly';
  const key = 'char_1502_crosly:skill:sk3:explicitCount';
  const scales = [1.1,1.2,1.3,1.5,1.6,1.7,1.9,2.1,2.3,2.5];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const m = run(state).summary;
    assert.equal(m.singleCast, true);
    assert.equal(m.castRounds, 3);
    assert.equal(m.hitsPerAttack, 2);
    assert.equal(m.skillHits, 6);
    const single = m.finalAtk * scales[level - 1] * 1.2;
    close(m.finalDamage, single, 'Lv.' + level + ' single ');
    close(m.castDamage, single * 6, 'Lv.' + level + ' total ');
    const one = run(setTalentInput(state, key, 1)).summary;
    assert.equal(one.castRounds, 1);
    assert.equal(one.hitsPerAttack, 2);
    assert.equal(one.skillHits, 2);
    close(one.castDamage, single * 2, 'Lv.' + level + ' one ');
    const two = run(setTalentInput(state, key, 2)).summary;
    assert.equal(two.castRounds, 2);
    close(two.castDamage, single * 4, 'Lv.' + level + ' two ');
    const capped = run(setTalentInput(state, key, 99)).summary;
    assert.equal(capped.castRounds, 3);
    close(capped.castDamage, single * 6, 'Lv.' + level + ' cap ');
    const zero = run(setTalentInput(state, key, 0)).summary;
    assert.equal(zero.castRounds, 0);
    close(zero.castDamage, 0, 'Lv.' + level + ' zero ');
  }
});

test('魔王 S2 按同一目标实际微尘碰撞次数汇总真实伤害', () => {
  const id = 'char_4134_cetsyr';
  const key = 'char_4134_cetsyr:skill:sk2:explicitCount';
  const scales = [2,2.1,2.15,2.2,2.35,2.5,2.6,2.65,2.7,2.75];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk2', level);
    const m = run(state).summary;
    assert.equal(m.singleCast, true);
    assert.equal(m.castRounds, 1);
    assert.equal(m.hitsPerAttack, 1);
    assert.equal(m.skillHits, 1);
    close(m.finalDamage, m.finalAtk * scales[level - 1], 'Lv.' + level + ' single ');
    close(m.castDamage, m.finalDamage, 'Lv.' + level + ' one ');
    const four = run(setTalentInput(state, key, 4)).summary;
    assert.equal(four.castRounds, 4);
    assert.equal(four.skillHits, 4);
    close(four.castDamage, m.finalDamage * 4, 'Lv.' + level + ' four ');
    const zero = run(setTalentInput(state, key, 0)).summary;
    assert.equal(zero.castRounds, 0);
    close(zero.castDamage, 0, 'Lv.' + level + ' zero ');
    const capped = run(setTalentInput(state, key, 9999)).summary;
    assert.equal(capped.castRounds, 1000);
    close(capped.castDamage, m.finalDamage * 1000, 'Lv.' + level + ' cap ');
  }
});

test('玛露西尔 S3 按追加爆炸次数累加每次爆炸', () => {
  const id = 'char_4141_marcil';
  const key = 'char_4141_marcil:skill:sk3:explicitCount';
  const scales = [2.8,2.9,3,3.1,3.2,3.3,3.4,3.5,3.7,3.9];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const m = run(state).summary;
    assert.equal(m.singleCast, true);
    assert.equal(m.castRounds, 1);
    assert.equal(m.hitsPerAttack, 1);
    assert.equal(m.skillHits, 1);
    close(m.finalDamage, m.finalAtk * scales[level - 1], 'Lv.' + level + ' single ');
    close(m.castDamage, m.finalDamage, 'Lv.' + level + ' default ');
    const one = run(setTalentInput(state, key, 1)).summary;
    assert.equal(one.castRounds, 2);
    assert.equal(one.skillHits, 2);
    close(one.castDamage, m.finalDamage * 2, 'Lv.' + level + ' extra1 ');
    const zero = run(setTalentInput(state, key, 0)).summary;
    assert.equal(zero.castRounds, 1);
    close(zero.castDamage, m.finalDamage, 'Lv.' + level + ' extra0 ');
    const capped = run(setTalentInput(state, key, 99)).summary;
    assert.equal(capped.castRounds, 10);
    assert.equal(capped.skillHits, 10);
    close(capped.castDamage, m.finalDamage * 10, 'Lv.' + level + ' cap ');
  }
});

test('死芒 S1 按本体噩愿有效触发次数汇总', () => {
  const id = 'char_450_necras';
  const key = 'char_450_necras:skill:sk1:explicitCount';
  const scales = [2.5,2.7,2.9,3.1,3.3,3.5,3.7,4,4.2,4.5];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk1', level);
    const m = run(state).summary;
    assert.equal(m.singleCast, true);
    assert.equal(m.castRounds, 1);
    assert.equal(m.hitsPerAttack, 1);
    assert.equal(m.skillHits, 1);
    close(m.finalDamage, m.finalAtk * scales[level - 1] * 1.4, 'Lv.' + level + ' single ');
    close(m.castDamage, m.finalDamage, 'Lv.' + level + ' default ');
    const three = run(setTalentInput(state, key, 3)).summary;
    assert.equal(three.castRounds, 3);
    assert.equal(three.skillHits, 3);
    close(three.castDamage, m.finalDamage * 3, 'Lv.' + level + ' x3 ');
    const zero = run(setTalentInput(state, key, 0)).summary;
    assert.equal(zero.castRounds, 0);
    close(zero.castDamage, 0, 'Lv.' + level + ' zero ');
    const capped = run(setTalentInput(state, key, 9999)).summary;
    assert.equal(capped.castRounds, 1000);
    close(capped.castDamage, m.finalDamage * 1000, 'Lv.' + level + ' cap ');
  }
});

test('次数输入可分享并在快速计算回落默认', () => {
  const cases = [
    ['char_1029_yato2', 'sk3', 'char_1029_yato2:skill:sk3:explicitCount', 2],
    ['char_1502_crosly', 'sk3', 'char_1502_crosly:skill:sk3:explicitCount', 2],
    ['char_4134_cetsyr', 'sk2', 'char_4134_cetsyr:skill:sk2:explicitCount', 4],
    ['char_4141_marcil', 'sk3', 'char_4141_marcil:skill:sk3:explicitCount', 3],
    ['char_450_necras', 'sk1', 'char_450_necras:skill:sk1:explicitCount', 3],
  ];
  for (const [id, skill, key, value] of cases) {
    const base = setup(id, skill);
    const manual = setTalentInput(base, key, value);
    const restored = decodeState(encodeState(manual));
    assert.equal(restored.talentInputs[key], value, id + ' share');
    close(run(restored).summary.castDamage, run(manual).summary.castDamage, id + ' share ');
    close(run(automaticCounts(manual)).summary.castDamage, run(base).summary.castDamage, id + ' quick ');
  }
});
