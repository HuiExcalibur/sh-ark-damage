import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { getOperatorById, getSkill } from '../src/runtime/data/prts-dataset.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { describeSkillAssumptions } from '../src/runtime/mechanics/skill-assumptions.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected, message = '') => assert.ok(Math.abs(actual - expected) < 1e-6, `${message}${actual} != ${expected}`);
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const hit = (value, defense) => Math.max(value - defense, value * 0.05);

test('仇白 S1 起手物理与束缚结束法伤分别扣防', () => {
  const id = 'char_4082_qiubai';
  const ending = [1.8, 1.9, 2, 2.1, 2.2, 2.3, 2.4, 2.6, 2.8, 3];
  for (let i = 0; i < 10; i++) {
    let state = setup(id, 'sk1', i + 1);
    state = setTalentInput(state, id + ':talent:1:alwaysActive', false);
    state.enemy = { ...state.enemy, defense: 1000, resistance: 30 };
    const { summary: m, executions, coverage } = run(state);
    const arts = executions.find(row => row.damageType === 'arts');
    const physical = executions.find(row => row.damageType === 'physical');
    assert.equal(executions.length, 2, `Lv.${i + 1} 段数`);
    assert.ok(arts && physical, `Lv.${i + 1} 伤害类型`);
    const expectedArts = m.finalAtk * ending[i] * 0.7;
    const expectedPhysical = hit(m.finalAtk, 1000);
    close(arts.singleDamage, expectedArts, `Lv.${i + 1} 结束法伤 `);
    close(physical.singleDamage, expectedPhysical, `Lv.${i + 1} 起手物理 `);
    close(m.roundDamage, expectedArts + expectedPhysical, `Lv.${i + 1} `);
    assert.match(coverage.missing.join(' '), /起手物理|结束法伤/);
  }
});

test('灰烬 S3 破墙弹沿途与平地爆炸分别扣防', () => {
  const id = 'char_456_ash';
  const path = [2, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 3];
  const blast = [3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4];
  for (let i = 0; i < 10; i++) {
    const state = setup(id, 'sk3', i + 1);
    state.enemy = { ...state.enemy, defense: 1000, resistance: 0 };
    const { summary: m, executions, coverage } = run(state);
    const expectedPath = hit(m.finalAtk * path[i], 1000);
    const expectedBlast = hit(m.finalAtk * blast[i], 1000);
    assert.equal(executions.length, 2, `Lv.${i + 1} 段数`);
    assert.deepEqual(executions.map(row => row.damageType), ['physical', 'physical']);
    close(executions[0].singleDamage, expectedPath, `Lv.${i + 1} 沿途 `);
    close(executions[1].singleDamage, expectedBlast, `Lv.${i + 1} 爆炸 `);
    close(m.roundDamage, expectedPath + expectedBlast, `Lv.${i + 1} `);
    assert.match(coverage.missing.join(' '), /爆炸|高台/);
  }
});

test('艾丽妮 S3 默认每档轰击全部命中时逐段分别扣防', () => {
  const id = 'char_4009_irene';
  const first = [2, 2, 2, 2.5, 2.5, 2.5, 2.5, 3, 3, 3];
  const bombs = [1.8, 1.9, 2, 2, 2.1, 2.2, 2.3, 2.3, 2.4, 2.5];
  const times = [8, 8, 8, 10, 10, 10, 10, 12, 12, 12];
  for (let i = 0; i < 10; i++) {
    let state = setup(id, 'sk3', i + 1);
    state = setTalentInput(state, id + ':talent:1:alwaysActive', false);
    state.enemy = { ...state.enemy, defense: 1000, resistance: 0 };
    const { summary: m, executions, coverage } = run(state);
    const expectedFirst = hit(m.finalAtk * first[i], 1000);
    const expectedBomb = hit(m.finalAtk * bombs[i], 1000);
    assert.equal(m.singleCast, true, `Lv.${i + 1} 一次释放`);
    assert.equal(executions.length, 1 + times[i], `Lv.${i + 1} 段数`);
    assert.equal(m.skillHits, 1 + times[i], `Lv.${i + 1} 合计段数`);
    close(executions[0].singleDamage, expectedFirst, `Lv.${i + 1} 首击 `);
    assert.equal(executions[0].expectedCount, 1, `Lv.${i + 1} 首击次数`);
    for (let n = 1; n <= times[i]; n++) {
      assert.equal(executions[n].damageType, 'physical', `Lv.${i + 1} 轰击 ${n} 类型`);
      assert.equal(executions[n].expectedCount, 1, `Lv.${i + 1} 轰击 ${n} 次数`);
      assert.equal(executions[n].hits, 1, `Lv.${i + 1} 轰击 ${n} 段数`);
      close(executions[n].singleDamage, expectedBomb, `Lv.${i + 1} 轰击 ${n} 单段 `);
      close(executions[n].total, expectedBomb, `Lv.${i + 1} 轰击 ${n} 合计 `);
    }
    close(m.roundDamage, expectedFirst + expectedBomb * times[i], `Lv.${i + 1} 合计 `);
    assert.match(coverage.missing.join(' '), /轰击/);
  }
});

test('艾丽妮 S3 轰击输入 0、1、默认与当前档上限截取', () => {
  const id = 'char_4009_irene';
  const key = id + ':skill:sk3:explicitCount';
  const first = [2, 2, 2, 2.5, 2.5, 2.5, 2.5, 3, 3, 3];
  const bombs = [1.8, 1.9, 2, 2, 2.1, 2.2, 2.3, 2.3, 2.4, 2.5];
  const times = [8, 8, 8, 10, 10, 10, 10, 12, 12, 12];
  const operator = getOperatorById(id);
  const skill = getSkill(operator, 'sk3');
  for (let i = 0; i < 10; i++) {
    let base = setup(id, 'sk3', i + 1);
    base = setTalentInput(base, id + ':talent:1:alwaysActive', false);
    base.enemy = { ...base.enemy, defense: 1000, resistance: 0 };
    const input = describeSkillAssumptions(operator, skill, base).find(item => item.key === key);
    assert.ok(input, `Lv.${i + 1} 输入缺失`);
    assert.deepEqual([input.type, input.min, input.max, input.value], ['number', 0, times[i], times[i]], `Lv.${i + 1} 范围`);
    const baseRun = run(base);
    const m = baseRun.summary;
    const expectedFirst = hit(m.finalAtk * first[i], 1000);
    const expectedBomb = hit(m.finalAtk * bombs[i], 1000);
    const zero = run(setTalentInput(base, key, 0));
    assert.equal(zero.executions.length, 1, `Lv.${i + 1} 零轰击`);
    close(zero.executions[0].singleDamage, expectedFirst, `Lv.${i + 1} 零轰击首击 `);
    close(zero.summary.roundDamage, expectedFirst, `Lv.${i + 1} 零轰击合计 `);
    const one = run(setTalentInput(base, key, 1));
    assert.equal(one.executions.length, 2, `Lv.${i + 1} 单次轰击`);
    close(one.executions[1].singleDamage, expectedBomb, `Lv.${i + 1} 单次轰击单段 `);
    close(one.summary.roundDamage, expectedFirst + expectedBomb, `Lv.${i + 1} 单次轰击合计 `);
    const over = run(setTalentInput(base, key, 99));
    assert.equal(over.executions.length, 1 + times[i], `Lv.${i + 1} 超限截取`);
    close(over.summary.roundDamage, expectedFirst + expectedBomb * times[i], `Lv.${i + 1} 超限合计 `);
  }
});

test('艾丽妮 S3 轰击逐段扣防与 5% 保底，分享还原且快速计算回落默认', () => {
  const id = 'char_4009_irene';
  const key = id + ':skill:sk3:explicitCount';
  let state = setup(id, 'sk3', 10);
  state = setTalentInput(state, id + ':talent:1:alwaysActive', false);
  state = setTalentInput(state, key, 3);
  state.enemy = { ...state.enemy, defense: 100000, resistance: 0 };
  const { summary: m, executions } = run(state);
  assert.equal(executions.length, 4, '三发轰击段数');
  const first = m.finalAtk * 3 * 0.05;
  const bomb = m.finalAtk * 2.5 * 0.05;
  close(executions[0].singleDamage, first, '首击保底 ');
  for (let n = 1; n <= 3; n++) {
    assert.equal(executions[n].expectedCount, 1, `轰击 ${n} 次数`);
    assert.equal(executions[n].isMinimum, true, `轰击 ${n} 保底`);
    close(executions[n].singleDamage, bomb, `轰击 ${n} 单段 `);
    close(executions[n].total, bomb, `轰击 ${n} 合计 `);
  }
  close(m.roundDamage, first + bomb * 3, '逐段保底合计 ');
  const normal = setup(id, 'sk3', 10);
  const shared = setTalentInput(setTalentInput(normal, id + ':talent:1:alwaysActive', false), key, 3);
  const restored = decodeState(encodeState(shared));
  assert.equal(restored.talentInputs[key], 3, '分享还原次数');
  close(run(restored).summary.roundDamage, run(shared).summary.roundDamage, '分享还原 ');
  const quick = automaticCounts(restored);
  assert.equal(Object.hasOwn(quick.talentInputs ?? {}, key), false, '快速移除次数输入');
  const fallback = setTalentInput(setup(id, 'sk3', 10), id + ':talent:1:alwaysActive', false);
  assert.equal(run(quick).executions.length, 13, '快速默认满命中');
  close(run(quick).summary.roundDamage, run(fallback).summary.roundDamage, '快速默认合计 ');
});

test('焰狐龙梓兰 S3 每段物理与随后法伤分别扣抗', () => {
  const id = 'char_1048_orchd2';
  const physical = [1.8, 2, 2.2, 2.4, 2.6, 2.8, 3, 3.2, 3.4, 3.6];
  const magic = [0.2, 0.2, 0.2, 0.3, 0.3, 0.3, 0.4, 0.45, 0.5, 0.6];
  for (let i = 0; i < 10; i++) {
    let state = setup(id, 'sk3', i + 1);
    state = setTalentInput(state, id + ':talent:1:firstSkill', false);
    state = setTalentInput(state, id + ':talent:2:deployWindow', false);
    state.enemy = { ...state.enemy, defense: 1000, resistance: 30 };
    const { summary: m, executions, coverage } = run(state);
    const expectedPhysical = hit(m.finalAtk * physical[i], 1000);
    const expectedMagic = m.finalAtk * magic[i] * 0.7;
    assert.equal(executions.length, 2, `Lv.${i + 1} 段数`);
    assert.deepEqual(executions.map(row => row.damageType), ['physical', 'arts']);
    close(executions[0].singleDamage, expectedPhysical, `Lv.${i + 1} 物理 `);
    close(executions[1].singleDamage, expectedMagic, `Lv.${i + 1} 法伤 `);
    close(m.roundDamage, expectedPhysical + expectedMagic, `Lv.${i + 1} `);
    assert.match(coverage.missing.join(' '), /法伤|重复命中/);
  }
});
