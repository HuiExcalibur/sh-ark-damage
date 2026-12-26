import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const close = (actual, expected, label = '') =>
  assert.ok(Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), label + actual + ' != ' + expected);
const metric = summary => summary.totalDamage ?? summary.castDamage ?? summary.scenarioDamage ?? summary.roundDamage;
const find = (result, id) => result.executions.find(row => row.id === id);
const single = (summary, scale, damageType) => {
  const raw = summary.finalAtk * scale;
  if (damageType === 'physical') return Math.max(raw - summary.effectiveDefense, raw * 0.05);
  if (damageType === 'arts') return Math.max(raw * (100 - summary.effectiveRes) / 100, raw * 0.05);
  return raw;
};

test('B7 琳琅诗怀雅 S3 千金一掷：关闭后金币弹道按有效次数另计，不重复乘二连击', () => {
  const id = 'char_1033_swire2';
  const key = 'char_1033_swire2:skill:sk3:explicitCount';
  const scales = [0.8, 0.85, 0.9, 1, 1.05, 1.1, 1.2, 1.3, 1.4, 1.5];
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk3', i + 1);
    Object.assign(base.enemy, { defense: 500, resistance: 30 });
    const zero = run(setTalentInput(base, key, 0));
    const one = run(setTalentInput(base, key, 1));
    const capped = run(setTalentInput(base, key, 99));
    const dflt = run(base);
    assert.equal(find(zero, 'swire2-coin'), undefined, 'Lv.' + (i + 1) + ' 0 次');
    const oneRow = find(one, 'swire2-coin');
    const capRow = find(capped, 'swire2-coin');
    const defRow = find(dflt, 'swire2-coin');
    assert.ok(oneRow && capRow && defRow, 'Lv.' + (i + 1) + ' 行缺失');
    assert.equal(oneRow.trigger, 'explicitCount');
    assert.equal(oneRow.expectedCount, 1);
    assert.equal(capRow.expectedCount, 10);
    assert.equal(defRow.expectedCount, 10);
    const hit = single(zero.summary, scales[i], 'physical');
    close(oneRow.singleDamage, hit, 'Lv.' + (i + 1) + ' 单次金币 ');
    close(metric(one.summary) - metric(zero.summary), hit, 'Lv.' + (i + 1) + ' 1 枚增量 ');
    close(metric(capped.summary) - metric(zero.summary), hit * 10, 'Lv.' + (i + 1) + ' 10 枚增量 ');
    close(metric(dflt.summary), metric(capped.summary), 'Lv.' + (i + 1) + ' 默认 ');
    const primary = find(dflt, 'primary');
    assert.equal(primary.expectedCount, 2, 'Lv.' + (i + 1) + ' 二连击段数');
    close(primary.singleDamage, find(zero, 'primary').singleDamage, 'Lv.' + (i + 1) + ' 主击不重复乘 ');
  }
});

test('B7 涤火杰西卡 S3 饱和迸射：机动盾牌炮击按有效次数另计 250%', () => {
  const id = 'char_1034_jesca2';
  const key = 'char_1034_jesca2:skill:sk3:explicitCount';
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk3', i + 1);
    Object.assign(base.enemy, { defense: 500, resistance: 30 });
    const zero = run(setTalentInput(base, key, 0));
    const one = run(setTalentInput(base, key, 1));
    const capped = run(setTalentInput(base, key, 99));
    const dflt = run(base);
    assert.equal(find(zero, 'jesca2-extra-bomb'), undefined, 'Lv.' + (i + 1) + ' 0 次');
    const oneRow = find(one, 'jesca2-extra-bomb');
    const capRow = find(capped, 'jesca2-extra-bomb');
    const defRow = find(dflt, 'jesca2-extra-bomb');
    assert.ok(oneRow && capRow && defRow, 'Lv.' + (i + 1) + ' 行缺失');
    assert.equal(oneRow.trigger, 'onAttack');
    assert.equal(oneRow.hits, 1);
    close(oneRow.probability, 0.05, 'Lv.' + (i + 1) + ' 概率 ');
    assert.equal(oneRow.expectedCount, 1);
    assert.equal(capRow.expectedCount, 20);
    const hit = single(zero.summary, 2.5, 'physical');
    close(oneRow.singleDamage, hit, 'Lv.' + (i + 1) + ' 单次炮击 ');
    close(metric(one.summary) - metric(zero.summary), hit, 'Lv.' + (i + 1) + ' 1 次增量 ');
    close(metric(capped.summary) - metric(zero.summary), hit * 20, 'Lv.' + (i + 1) + ' 20 次增量 ');
    close(one.summary.castDamage, zero.summary.castDamage + hit, 'Lv.' + (i + 1) + ' 合计 ');
    close(one.summary.roundDamage - zero.summary.roundDamage, hit / 20, 'Lv.' + (i + 1) + ' 每轮期望 ');
    close(dflt.summary.castDamage, dflt.summary.castRounds * dflt.summary.roundDamage, 'Lv.' + (i + 1) + ' 轮数口径 ');
    assert.equal(dflt.summary.castRounds, 20);
    const p0 = find(zero, 'primary');
    const pd = find(dflt, 'primary');
    close(pd.singleDamage, p0.singleDamage, 'Lv.' + (i + 1) + ' 主击 ');
    assert.equal(pd.expectedCount, 20);
  }
});

test('B7 新约能天使 S3 使命必达！：投递坐标单次溅射不乘十轮', () => {
  const id = 'char_1041_angel2';
  const key = 'char_1041_angel2:skill:sk3:explicitCount';
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk3', i + 1);
    Object.assign(base.enemy, { defense: 500, resistance: 30 });
    const zero = run(setTalentInput(base, key, 0));
    const one = run(setTalentInput(base, key, 1));
    const capped = run(setTalentInput(base, key, 99));
    const dflt = run(base);
    assert.equal(find(zero, 'angel2-splash'), undefined, 'Lv.' + (i + 1) + ' 0 次');
    assert.equal(find(dflt, 'angel2-splash'), undefined, 'Lv.' + (i + 1) + ' 默认 0 次');
    const oneRow = find(one, 'angel2-splash');
    const capRow = find(capped, 'angel2-splash');
    assert.ok(oneRow && capRow, 'Lv.' + (i + 1) + ' 行缺失');
    assert.equal(oneRow.trigger, 'explicitCount');
    assert.equal(oneRow.expectedCount, 1);
    assert.equal(capRow.expectedCount, 1);
    const hit = single(zero.summary, 2.5, 'physical');
    close(oneRow.singleDamage, hit, 'Lv.' + (i + 1) + ' 单次溅射 ');
    close(metric(one.summary) - metric(zero.summary), hit, 'Lv.' + (i + 1) + ' 单次增量 ');
    close(one.summary.roundDamage, zero.summary.roundDamage, 'Lv.' + (i + 1) + ' 不乘单轮 ');
    close(one.summary.castDamage, zero.summary.castDamage + hit, 'Lv.' + (i + 1) + ' 不乘十轮 ');
    assert.equal(one.summary.castRounds, 10);
    assert.equal(find(one, 'primary').expectedCount, 50);
    close(find(one, 'primary').singleDamage, find(zero, 'primary').singleDamage, 'Lv.' + (i + 1) + ' 主击 ');
    assert.equal(find(one, 'angel2-radio-bombard').expectedCount, find(zero, 'angel2-radio-bombard').expectedCount, 'Lv.' + (i + 1) + ' 天赋不重复 ');
  }
});

test('B7 谬因 S3 混沌的本质：中继器额外法伤按经过次数期望计入', () => {
  const id = 'char_4229_aphris';
  const key = 'char_4229_aphris:skill:sk3:explicitCount';
  const scales = [0.2, 0.2, 0.2, 0.25, 0.25, 0.25, 0.3, 0.3, 0.3, 0.3];
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk3', i + 1);
    Object.assign(base.enemy, { defense: 500, resistance: 30 });
    const zero = run(setTalentInput(base, key, 0));
    const one = run(setTalentInput(base, key, 1));
    const capped = run(setTalentInput(base, key, 99));
    const dflt = run(base);
    assert.equal(find(zero, 'aphris-relay-hit'), undefined, 'Lv.' + (i + 1) + ' 0 次');
    const oneRow = find(one, 'aphris-relay-hit');
    const capRow = find(capped, 'aphris-relay-hit');
    const defRow = find(dflt, 'aphris-relay-hit');
    assert.ok(oneRow && capRow && defRow, 'Lv.' + (i + 1) + ' 行缺失');
    assert.equal(oneRow.trigger, 'onAttack');
    close(oneRow.probability, 0.05, 'Lv.' + (i + 1) + ' 概率 ');
    assert.equal(oneRow.expectedCount, 1);
    assert.equal(capRow.expectedCount, 20);
    assert.equal(defRow.expectedCount, 20);
    const hit = single(zero.summary, scales[i], 'arts');
    close(oneRow.singleDamage, hit, 'Lv.' + (i + 1) + ' 单次法伤 ');
    close(metric(one.summary) - metric(zero.summary), hit, 'Lv.' + (i + 1) + ' 1 次增量 ');
    close(metric(capped.summary) - metric(zero.summary), hit * 20, 'Lv.' + (i + 1) + ' 20 次增量 ');
    close(metric(dflt.summary), metric(capped.summary), 'Lv.' + (i + 1) + ' 默认 ');
    close(one.summary.roundDamage - zero.summary.roundDamage, hit / 20, 'Lv.' + (i + 1) + ' 每轮期望 ');
    close(dflt.summary.castDamage, dflt.summary.castRounds * dflt.summary.roundDamage, 'Lv.' + (i + 1) + ' 轮数口径 ');
    close(dflt.summary.castDamage, zero.summary.castDamage + hit * 20, 'Lv.' + (i + 1) + ' 合计 ');
    const p0 = find(zero, 'primary');
    const pd = find(dflt, 'primary');
    close(pd.singleDamage, p0.singleDamage, 'Lv.' + (i + 1) + ' 主击 ');
    assert.equal(pd.expectedCount, 20);
  }
});

test('B7 娜仁图亚 S2 恶魇：返程再次命中按有效次数另计物理伤害', () => {
  const id = 'char_4138_narant';
  const key = 'char_4138_narant:skill:sk2:explicitCount';
  const scales = [1.4, 1.45, 1.5, 1.55, 1.6, 1.65, 1.7, 1.8, 1.9, 2];
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk2', i + 1);
    Object.assign(base.enemy, { defense: 500, resistance: 30 });
    const zero = run(setTalentInput(base, key, 0));
    const one = run(setTalentInput(base, key, 1));
    const capped = run(setTalentInput(base, key, 99));
    const dflt = run(base);
    assert.equal(zero.summary.attackRounds, 29, 'Lv.' + (i + 1) + ' 轮数');
    assert.equal(find(zero, 'narant2-comeback'), undefined, 'Lv.' + (i + 1) + ' 0 次');
    const oneRow = find(one, 'narant2-comeback');
    const capRow = find(capped, 'narant2-comeback');
    const defRow = find(dflt, 'narant2-comeback');
    assert.ok(oneRow && capRow && defRow, 'Lv.' + (i + 1) + ' 行缺失');
    assert.equal(oneRow.trigger, 'explicitCount');
    assert.equal(oneRow.expectedCount, 1);
    assert.equal(capRow.expectedCount, 29);
    assert.equal(defRow.expectedCount, 29);
    const hit = single(zero.summary, scales[i], 'physical');
    close(oneRow.singleDamage, hit, 'Lv.' + (i + 1) + ' 单次折返 ');
    close(metric(one.summary) - metric(zero.summary), hit, 'Lv.' + (i + 1) + ' 1 次增量 ');
    close(metric(capped.summary) - metric(zero.summary), hit * 29, 'Lv.' + (i + 1) + ' 29 次增量 ');
    close(metric(dflt.summary), metric(capped.summary), 'Lv.' + (i + 1) + ' 默认 ');
    close(dflt.summary.roundDamage, zero.summary.roundDamage, 'Lv.' + (i + 1) + ' 每轮主击 ');
    const p0 = find(zero, 'primary');
    const pd = find(dflt, 'primary');
    close(pd.singleDamage, p0.singleDamage, 'Lv.' + (i + 1) + ' 主击 ');
    assert.equal(pd.expectedCount, 29);
  }
});

test('B7 娜仁图亚 S3 吞日：额外投射物与回收伤害按有效次数分列', () => {
  const id = 'char_4138_narant';
  const extraKey = 'char_4138_narant:skill:sk3:explicitCount';
  const recoveryKey = 'char_4138_narant:skill:sk3:recoveryHits';
  const projectileScales = [1.3, 1.35, 1.4, 1.45, 1.5, 1.55, 1.6, 1.65, 1.7, 1.75];
  const recoveryScales = [1.2, 1.2, 1.2, 1.3, 1.3, 1.3, 1.4, 1.45, 1.5, 1.6];
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk3', i + 1);
    Object.assign(base.enemy, { defense: 500, resistance: 30 });
    const zeroState = setTalentInput(setTalentInput(base, extraKey, 0), recoveryKey, 0);
    const zero = run(zeroState);
    assert.equal(zero.summary.attackRounds, 19, 'Lv.' + (i + 1) + ' 轮数');
    const dflt = run(base);
    assert.equal(find(dflt, 'narant3-extra-projectile'), undefined, 'Lv.' + (i + 1) + ' 默认额外投射物 0');
    const defRec = find(dflt, 'narant3-recovery');
    assert.ok(defRec, 'Lv.' + (i + 1) + ' 默认回收行');
    assert.equal(defRec.trigger, 'explicitCount');
    assert.equal(defRec.expectedCount, 19);
    const oneExtra = run(setTalentInput(setTalentInput(base, extraKey, 1), recoveryKey, 0));
    const twoExtra = run(setTalentInput(setTalentInput(base, extraKey, 2), recoveryKey, 0));
    const oneRec = run(setTalentInput(setTalentInput(base, extraKey, 0), recoveryKey, 1));
    const p = single(zero.summary, projectileScales[i], 'physical');
    const r = single(zero.summary, recoveryScales[i], 'physical');
    const e1 = find(oneExtra, 'narant3-extra-projectile');
    const e2 = find(twoExtra, 'narant3-extra-projectile');
    assert.ok(e1 && e2, 'Lv.' + (i + 1) + ' 额外投射物行');
    assert.equal(e1.trigger, 'onAttack');
    assert.equal(e1.hits, 1);
    assert.equal(e1.expectedCount, 19);
    assert.equal(e2.hits, 2);
    assert.equal(e2.expectedCount, 38);
    close(e1.singleDamage, p, 'Lv.' + (i + 1) + ' 额外投射物单枚 ');
    close(metric(oneExtra.summary) - metric(zero.summary), p * 19, 'Lv.' + (i + 1) + ' 每轮 1 枚增量 ');
    close(metric(twoExtra.summary) - metric(zero.summary), p * 38, 'Lv.' + (i + 1) + ' 每轮 2 枚增量 ');
    const r1 = find(oneRec, 'narant3-recovery');
    assert.ok(r1, 'Lv.' + (i + 1) + ' 回收行');
    assert.equal(r1.trigger, 'explicitCount');
    assert.equal(r1.expectedCount, 1);
    close(r1.singleDamage, r, 'Lv.' + (i + 1) + ' 回收单次 ');
    close(metric(oneRec.summary) - metric(zero.summary), r, 'Lv.' + (i + 1) + ' 1 次回收增量 ');
    close(defRec.singleDamage, r, 'Lv.' + (i + 1) + ' 默认回收单次 ');
    close(metric(dflt.summary), metric(zero.summary) + r * 19, 'Lv.' + (i + 1) + ' 默认回收合计 ');
    close(dflt.summary.roundDamage, zero.summary.roundDamage, 'Lv.' + (i + 1) + ' 每轮主击 ');
    const p0 = find(zero, 'primary');
    const pd = find(dflt, 'primary');
    close(pd.singleDamage, p0.singleDamage, 'Lv.' + (i + 1) + ' 主击 ');
    assert.equal(pd.expectedCount, 19);
  }
});

test('B7 手动次数随分享往返且快速计算回到默认', () => {
  const cases = [
    ['char_1033_swire2', 'sk3', 'char_1033_swire2:skill:sk3:explicitCount'],
    ['char_1034_jesca2', 'sk3', 'char_1034_jesca2:skill:sk3:explicitCount'],
    ['char_1041_angel2', 'sk3', 'char_1041_angel2:skill:sk3:explicitCount'],
    ['char_4229_aphris', 'sk3', 'char_4229_aphris:skill:sk3:explicitCount'],
    ['char_4138_narant', 'sk2', 'char_4138_narant:skill:sk2:explicitCount'],
    ['char_4138_narant', 'sk3', 'char_4138_narant:skill:sk3:explicitCount'],
  ];
  for (const [id, skill, key] of cases) {
    const base = setup(id, skill, 10);
    const manual = setTalentInput(base, key, 1);
    const restored = decodeState(encodeState(manual));
    assert.equal(restored.talentInputs[key], 1, id + ' 分享往返');
    close(metric(run(restored).summary), metric(run(manual).summary), id + ' 分享结果 ');
    close(metric(run(automaticCounts(manual)).summary), metric(run(base).summary), id + ' 快速默认 ');
  }
});
