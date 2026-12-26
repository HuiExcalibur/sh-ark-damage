import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById, getSkill } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { describeSkillAssumptions } from '../src/runtime/mechanics/skill-assumptions.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
  label + actual + ' != ' + expected);
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const hit = (value, defense) => Math.max(value - defense, value * 0.05);

const CHYUE_S1 = [2.1,2.2,2.3,2.5,2.6,2.7,2.9,3.2,3.5,4];
const CHYUE_S1_HITS = 3;
const CHYUE_S2 = [2.5,2.6,2.7,2.9,3.1,3.3,3.5,3.8,4.1,4.5];
const CHYUE_S2_DOWN = [3.5,3.7,3.9,4.1,4.3,4.5,4.8,5.3,5.8,6.5];
const CHYUE_S3 = [1.8,2,2.2,2.4,2.6,2.8,3,3.2,3.5,3.8];
const CHYUE_S3_HITS = 2;
const VVANA_S1 = [1.4,1.45,1.5,1.55,1.6,1.65,1.7,1.8,1.9,2];
const VVANA_S1_CHARGED_HITS = 3;
const ZUOLE_S1 = [1.3,1.35,1.4,1.45,1.5,1.55,1.6,1.7,1.8,2];
const ZUOLE_EXTRA_MAX = 2;

test('C3 重岳 S1 十档满充能三段与关闭单段分别扣防', () => {
  const id = 'char_2024_chyue';
  const key = id + ':skill:sk1:maxCharged';
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk1', i + 1);
    base.enemy = { ...base.enemy, defense: 200, resistance: 0 };
    const offTalent = setTalentInput(base, id + ':talent:1:alwaysActive', false);
    const full = run(offTalent);
    const m = full.summary;
    assert.equal(m.measure, 'hit');
    assert.equal(m.hitsPerAttack, CHYUE_S1_HITS);
    assert.equal(full.executions.length, 1);
    assert.equal(full.executions[0].expectedCount, CHYUE_S1_HITS);
    const single = hit(m.finalAtk * CHYUE_S1[i], 200);
    close(m.finalDamage, single, 'Lv.' + (i + 1) + ' 单段 ');
    close(m.roundDamage, single * CHYUE_S1_HITS, 'Lv.' + (i + 1) + ' 多段 ');
    const short = run(setTalentInput(offTalent, key, false));
    assert.equal(short.summary.hitsPerAttack, 1);
    assert.equal(short.executions[0].expectedCount, 1);
    close(short.summary.roundDamage, single, 'Lv.' + (i + 1) + ' 单段关闭 ');
    assert.match(short.coverage.missing.join(' '), /充能|回转|其他目标/);
  }
  const on = setup(id, 'sk1');
  on.enemy = { ...on.enemy, defense: 200, resistance: 0 };
  const offTalent = setTalentInput(on, id + ':talent:1:alwaysActive', false);
  close(run(on).summary.roundDamage, run(offTalent).summary.roundDamage * 1.65, '止戈默认增伤 ');
  assert.equal(run(on).summary.hitsPerAttack, CHYUE_S1_HITS);
});

test('C3 重岳 S2 十档首段与浮空落地段分别扣防', () => {
  const id = 'char_2024_chyue';
  const key = id + ':skill:sk2:floatedTarget';
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk2', i + 1);
    base.enemy = { ...base.enemy, defense: 200, resistance: 0 };
    const state = setTalentInput(base, id + ':talent:1:alwaysActive', false);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'hit');
    assert.equal(m.hitsPerAttack, 1);
    assert.equal(result.executions.length, 2);
    const primary = result.executions.find(row => row.id === 'primary');
    const landing = result.executions.find(row => row.id === 'chyue2-floated');
    assert.ok(primary && landing);
    const up = hit(m.finalAtk * CHYUE_S2[i], 200);
    const down = hit(m.finalAtk * CHYUE_S2_DOWN[i], 200);
    close(primary.singleDamage, up, 'Lv.' + (i + 1) + ' 首段 ');
    close(landing.singleDamage, down, 'Lv.' + (i + 1) + ' 落地段 ');
    assert.equal(primary.expectedCount, 1);
    assert.equal(landing.expectedCount, 1);
    close(m.scenarioDamage, up + down, 'Lv.' + (i + 1) + ' 合计 ');
    close(m.roundDamage, up, 'Lv.' + (i + 1) + ' 主段 ');
    const off = run(setTalentInput(state, key, false));
    assert.equal(off.executions.length, 1);
    assert.equal(off.executions.some(row => row.id === 'chyue2-floated'), false);
    close(off.summary.roundDamage, up, 'Lv.' + (i + 1) + ' 关闭 ');
    assert.equal(off.summary.scenarioDamage, undefined);
    assert.match(result.coverage.missing.join(' '), /充能|其他目标|浮空持续/);
  }
  const on = setup(id, 'sk2');
  on.enemy = { ...on.enemy, defense: 200, resistance: 0 };
  const offTalent = setTalentInput(on, id + ':talent:1:alwaysActive', false);
  close(run(on).summary.scenarioDamage, run(offTalent).summary.scenarioDamage * 1.65, '止戈双段 ');
});

test('C3 重岳 S3 十档变身追加一击与变身前单段分别扣防', () => {
  const id = 'char_2024_chyue';
  const key = id + ':skill:sk3:transformed';
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk3', i + 1);
    base.enemy = { ...base.enemy, defense: 200, resistance: 0 };
    const state = setTalentInput(base, id + ':talent:1:alwaysActive', false);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'hit');
    assert.equal(m.hitsPerAttack, CHYUE_S3_HITS);
    assert.equal(result.executions.length, 1);
    assert.equal(result.executions[0].expectedCount, CHYUE_S3_HITS);
    const single = hit(m.finalAtk * CHYUE_S3[i], 200);
    close(m.finalDamage, single, 'Lv.' + (i + 1) + ' 单段 ');
    close(m.roundDamage, single * CHYUE_S3_HITS, 'Lv.' + (i + 1) + ' 两段 ');
    const off = run(setTalentInput(state, key, false));
    assert.equal(off.summary.hitsPerAttack, 1);
    close(off.summary.roundDamage, single, 'Lv.' + (i + 1) + ' 变身前 ');
    assert.match(off.coverage.missing.join(' '), /二连击|累计|回转/);
  }
  const on = setup(id, 'sk3');
  on.enemy = { ...on.enemy, defense: 200, resistance: 0 };
  const offTalent = setTalentInput(on, id + ':talent:1:alwaysActive', false);
  close(run(on).summary.roundDamage, run(offTalent).summary.roundDamage * 1.65, '止戈默认增伤 ');
});

test('C3 薇薇安娜 S1 十档蓄力三段与未蓄力两段分别扣抗', () => {
  const id = 'char_4098_vvana';
  const key = id + ':skill:sk1:charged';
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk1', i + 1);
    base.enemy = { ...base.enemy, defense: 0, resistance: 30 };
    const on = run(base);
    const m = on.summary;
    assert.equal(m.measure, 'hit');
    assert.equal(m.hitsPerAttack, VVANA_S1_CHARGED_HITS);
    assert.equal(on.executions.length, 1);
    assert.equal(on.executions[0].expectedCount, VVANA_S1_CHARGED_HITS);
    const single = m.finalAtk * VVANA_S1[i] * 0.7 * 1.08;
    close(m.finalDamage, single, 'Lv.' + (i + 1) + ' 单段 ');
    close(m.roundDamage, single * VVANA_S1_CHARGED_HITS, 'Lv.' + (i + 1) + ' 三段 ');
    const off = run(setTalentInput(base, key, false));
    assert.equal(off.summary.hitsPerAttack, 2);
    assert.equal(off.executions[0].expectedCount, 2);
    close(off.summary.finalDamage, single, 'Lv.' + (i + 1) + ' 关闭单段 ');
    close(off.summary.roundDamage, single * 2, 'Lv.' + (i + 1) + ' 关闭两段 ');
    assert.match(off.coverage.missing.join(' '), /精英|模组|储存/);
  }
});

test('C3 左乐 S1 十档低血额外攻击 1–3 段与天赋攻速独立', () => {
  const id = 'char_4121_zuole';
  const key = id + ':skill:sk1:extraAttacks';
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk1', i + 1);
    base.enemy = { ...base.enemy, defense: 200, resistance: 0 };
    for (let extra = 0; extra <= ZUOLE_EXTRA_MAX; extra++) {
      const result = run(setTalentInput(base, key, extra));
      const m = result.summary;
      const hits = 1 + extra;
      assert.equal(m.measure, 'hit');
      assert.equal(m.hitsPerAttack, hits, 'Lv.' + (i + 1) + ' 额外 ' + extra);
      assert.equal(result.executions.length, 1);
      assert.equal(result.executions[0].expectedCount, hits);
      close(m.finalAtk, m.baseAttack, 'Lv.' + (i + 1) + ' 攻击力 ');
      const single = hit(m.finalAtk * ZUOLE_S1[i], 200);
      close(m.finalDamage, single, 'Lv.' + (i + 1) + ' 单段 ');
      close(m.roundDamage, single * hits, 'Lv.' + (i + 1) + ' 段数 ');
    }
    assert.match(run(setTalentInput(base, key, 0)).coverage.missing.join(' '), /充能|回转|其他目标/);
  }
  const base = setup(id, 'sk1');
  const full = run(setTalentInput(base, key, ZUOLE_EXTRA_MAX)).summary;
  const noTalent = run(setTalentInput(setTalentInput(base, key, ZUOLE_EXTRA_MAX), id + ':talent:1:lostHpPercent', 0)).summary;
  assert.equal(full.hitsPerAttack, 1 + ZUOLE_EXTRA_MAX);
  assert.equal(noTalent.hitsPerAttack, 1 + ZUOLE_EXTRA_MAX);
  assert.equal(full.aspd, 150);
  assert.equal(noTalent.aspd, 100);
  close(full.roundDamage, noTalent.roundDamage, '攻速与段数独立 ');
});

test('C3 技能条件输入由 skillAssumptionRules 暴露，默认满收益可切换', () => {
  const described = (id, skill, state = setup(id, skill)) => {
    const operator = getOperatorById(id);
    return describeSkillAssumptions(operator, getSkill(operator, skill), state);
  };
  const checkbox = (id, skill, key) => {
    const state = setup(id, skill);
    const on = described(id, skill, state).find(item => item.key === key);
    assert.ok(on, id + ' 缺少 ' + key);
    assert.equal(on.type, 'checkbox');
    assert.equal(on.checked, true);
    const off = described(id, skill, setTalentInput(state, key, false)).find(item => item.key === key);
    assert.ok(off);
    assert.equal(off.checked, false);
  };
  checkbox('char_2024_chyue', 'sk1', 'char_2024_chyue:skill:sk1:maxCharged');
  checkbox('char_2024_chyue', 'sk2', 'char_2024_chyue:skill:sk2:floatedTarget');
  checkbox('char_2024_chyue', 'sk3', 'char_2024_chyue:skill:sk3:transformed');
  checkbox('char_4098_vvana', 'sk1', 'char_4098_vvana:skill:sk1:charged');
  const id = 'char_4121_zuole';
  const key = id + ':skill:sk1:extraAttacks';
  const base = setup(id, 'sk1');
  const on = described(id, 'sk1', base).find(item => item.key === key);
  assert.ok(on);
  assert.equal(on.type, 'number');
  assert.deepEqual([on.min, on.max, on.value], [0, ZUOLE_EXTRA_MAX, ZUOLE_EXTRA_MAX]);
  const zero = described(id, 'sk1', setTalentInput(base, key, 0)).find(item => item.key === key);
  assert.equal(zero.value, 0);
});
