import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
  setModuleSelection, setModuleStageSelection,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected, message = '') => assert.ok(Math.abs(actual - expected) < 1e-6, `${message}${actual} != ${expected}`);
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const hit = (value, defense) => Math.max(value - defense, value * 0.05);
const SWO_X_SKILL_DAMAGE = 1.1;

test('死芒 S3 十档按计次上限重复范围法伤，每次分别扣抗', () => {
  const id = 'char_450_necras';
  const scales = [4.5, 4.8, 5.2, 5.5, 5.8, 6.2, 6.5, 7, 7.5, 8];
  const counts = [2, 2, 2, 2, 2, 2, 2, 3, 3, 3];
  for (let i = 0; i < 10; i++) {
    let state = setup(id, 'sk3', i + 1);
    state = setTalentInput(state, id + ':talent:2:lowHpTarget', false);
    state.enemy = { ...state.enemy, defense: 0, resistance: 30 };
    const { summary: m, executions, coverage } = run(state);
    assert.equal(m.measure, 'hit');
    close(m.roundDamage, m.finalAtk * scales[i] * 0.7 * counts[i], `Lv.${i + 1} `);
    assert.equal(executions.length, counts[i], `Lv.${i + 1} 段数`);
    close(sum(executions), m.roundDamage, `Lv.${i + 1} 明细 `);
    assert.ok(coverage.missing.some(note => /计次|重复/.test(note)));
  }
});

test('怒潮凛冬 S3 五锤逐锤叠加攻击力，逐锤独立扣防', () => {
  const id = 'char_1051_headb2';
  const scales = [1.7, 1.75, 1.8, 1.9, 1.95, 2, 2.1, 2.2, 2.3, 2.4];
  const step = 0.3;
  for (let i = 0; i < 10; i++) {
    const state = setup(id, 'sk3', i + 1);
    state.enemy = { ...state.enemy, defense: 200, resistance: 0 };
    const { summary: m, executions, coverage } = run(state);
    const attacks = [0, 1, 2, 3, 4].map(extra => m.finalAtk + m.baseAttack * step * extra);
    const expected = attacks.map(atk => hit(atk * scales[i], 200));
    close(m.roundDamage, expected.reduce((a, b) => a + b, 0), `Lv.${i + 1} `);
    assert.equal(executions.length, 5, `Lv.${i + 1} 锤数`);
    executions.forEach((row, index) => close(row.singleDamage, expected[index], `Lv.${i + 1} #${index + 1} `));
    assert.match(coverage.missing.join(' '), /锤击|叠加/);
  }
});

test('丰川祥子 S1 十档八枚音符按当前档倍率逐枚扣抗', () => {
  const id = 'char_4182_oblvns';
  const notes = [
    [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 1],
    [0.46, 0.5, 0.55, 0.6, 0.64, 0.69, 0.73, 0.78, 0.83, 0.92],
    [0.38, 0.42, 0.45, 0.49, 0.53, 0.57, 0.6, 0.64, 0.68, 0.75],
    [0.29, 0.32, 0.35, 0.38, 0.41, 0.44, 0.47, 0.5, 0.53, 0.58],
    [0.21, 0.23, 0.25, 0.27, 0.29, 0.31, 0.33, 0.35, 0.38, 0.42],
    [0.17, 0.19, 0.2, 0.22, 0.24, 0.25, 0.27, 0.29, 0.3, 0.33],
    [0.08, 0.09, 0.1, 0.11, 0.12, 0.12, 0.13, 0.14, 0.15, 0.17],
    [0.03, 0.03, 0.03, 0.04, 0.04, 0.04, 0.04, 0.05, 0.05, 0.05],
  ];
  assert.deepEqual(notes.map(values => values[9]), [1, 0.92, 0.75, 0.58, 0.42, 0.33, 0.17, 0.05]);
  for (let i = 0; i < 10; i++) {
    let state = setup(id, 'sk1', i + 1);
    state = setTalentInput(state, id + ':talent:1:notes', 0);
    state.enemy = { ...state.enemy, defense: 0, resistance: 30 };
    const { summary: m, executions, coverage } = run(state);
    const expected = notes.map(values => m.finalAtk * values[i] * 0.7);
    close(m.roundDamage, expected.reduce((a, b) => a + b, 0), `Lv.${i + 1} `);
    assert.equal(executions.length, 8, `Lv.${i + 1} 音符数`);
    executions.forEach((row, index) => close(row.singleDamage, expected[index], `Lv.${i + 1} 音符${index + 1} `));
    assert.match(coverage.missing.join(' '), /音符/);
  }
});

test('锏 S3 十档前十段与末段均按 100% 天赋分别扣防', () => {
  const id = 'char_4116_blkkgt';
  const slashes = [1.5, 1.6, 1.7, 1.8, 1.9, 1.95, 2, 2.1, 2.2, 2.35];
  const finish = [3, 3, 3, 3, 3, 3, 3, 3.1, 3.2, 3.3];
  for (let i = 0; i < 10; i++) {
    let state = setup(id, 'sk3', i + 1);
    state = setTalentInput(state, id + ':talent:2:targetTrembling', false);
    state.enemy = { ...state.enemy, defense: 1500, resistance: 0 };
    const { summary: m, executions, coverage } = run(state);
    const atk = m.finalAtk;
    const primary = hit(atk * slashes[i] * 1.6, 1500);
    const finishHit = hit(atk * finish[i] * 1.6, 1500);
    assert.equal(m.proc.chance, 1);
    assert.equal(m.proc.scale, 1.6);
    close(m.finalDamage, primary, `Lv.${i + 1} 主组 `);
    close(m.roundDamage, primary * 10 + finishHit, `Lv.${i + 1} `);
    assert.equal(executions.length, 2, `Lv.${i + 1} 段数`);
    assert.equal(executions[0].expectedCount, 10);
    assert.equal(executions[1].expectedCount, 1);
    close(executions[1].singleDamage, finishHit, `Lv.${i + 1} 末段 `);
    assert.match(coverage.missing.join(' '), /末段|概率/);
  }
  let lv10 = setup(id, 'sk3', 10);
  lv10 = setTalentInput(lv10, id + ':talent:2:targetTrembling', false);
  lv10.enemy = { ...lv10.enemy, defense: 0, resistance: 0 };
  close(run(lv10).summary.roundDamage, 29372.8, '专三0防潜一无模组 ');
  const op = getOperatorById(id);
  const x = op.modules.find(module => module.type === 'SWO-X');
  assert.ok(x, '锏 SWO-X 模组缺失');
  let xState = setModuleSelection(lv10, x.id);
  xState = setModuleStageSelection(xState, 2);
  const x2 = run(xState).summary;
  assert.equal(x2.proc.chance, 1);
  assert.equal(x2.proc.scale, 1.65);
  const x2Talent = x2.finalAtk * 2.35 * 1.65 * 10 + x2.finalAtk * 3.3 * 1.65;
  close(x2.roundDamage, x2Talent * SWO_X_SKILL_DAMAGE, 'SWO-X 二级末段 ');
  xState = setModuleStageSelection(xState, 3);
  const x3 = run(xState).summary;
  assert.equal(x3.proc.scale, 1.7);
  const x3Talent = x3.finalAtk * 2.35 * 1.7 * 10 + x3.finalAtk * 3.3 * 1.7;
  close(x3.roundDamage, x3Talent * SWO_X_SKILL_DAMAGE, 'SWO-X 三级末段 ');
});

function sum(executions) {
  return executions.reduce((total, row) => total + (row.total ?? row.singleDamage * (row.expectedCount ?? 1)), 0);
}
