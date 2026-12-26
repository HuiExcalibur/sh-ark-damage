import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState, readStoredState } from '../src/runtime/application/share.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { renderSkillCard } from '../src/runtime/ui/skill-card.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setTalentInput, setModuleSelection, setModuleStageSelection,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const Q_ID = 'char_4082_qiubai';
const C_ID = 'char_1050_chen3';
const T_ID = 'char_4247_oxi';
const H_ID = 'char_1044_hsgma2';
const Q_ATK = [60, 65, 70, 75, 80, 85, 90, 100, 120, 140];
const Q_SCALE = [1.5, 1.65, 1.8, 1.95, 2.1, 2.25, 2.4, 2.6, 2.8, 3];
const C_ATK = [200, 210, 220, 230, 240, 250, 260, 270, 280, 300];
const C_SCALE = [3.5, 3.6, 3.7, 3.9, 4, 4.1, 4.3, 4.5, 4.6, 4.8];
const T_ATK = [30, 32, 35, 37, 40, 43, 47, 50, 55, 60];
const T_SCALE = [1.4, 1.5, 1.6, 1.7, 1.9, 2.1, 2.3, 2.5, 2.7, 3];
const H_ATK = [120, 130, 140, 150, 160, 170, 180, 190, 210, 230];
const CLOSE_KEY = 'char_1044_hsgma2:skill:sk3:closeAt';
const T_FOOTPRINT_KEY = 'char_4247_oxi:talent:2:ticks';
const T_MAX_STACKS_KEY = 'char_4247_oxi:skill:sk2:maxStacks';
const T_RAMP_KEY = 'char_4247_oxi:talent:1:idleRamp';
const Q_RUXI_KEY = 'char_4082_qiubai:talent:1:alwaysActive';

const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
  `${label ? label + ': ' : ''}${actual} != ${expected}`,
);
const run = (state, options = {}) => calculate(state, { adapter: standardAdapter, ...options });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const withSkill = (state, patch) => ({ ...state, skill: { ...state.skill, ...patch } });
const withEnemy = (state, enemy) => ({ ...state, enemy: { ...state.enemy, ...enemy } });
const withEffects = (state, effects) => ({
  ...state,
  offense: { ...state.offense, effects: [...(state.offense.effects ?? []), ...effects] },
});
const setInputs = (state, inputs) => Object.entries(inputs).reduce(
  (next, [key, value]) => setTalentInput(next, key, value), state);
const part = (summary, id) => {
  const found = summary.parts?.find(item => item.id === id);
  assert.ok(found, `缺少分段 ${id}`);
  return found;
};
const partRows = (result, id) => result.executions.filter(row => row.partId === id);
const isPrimary = row => row.kind === 'primary' || row.id === 'primary'
  || (row.partId && row.id === `${row.partId}-primary`);
const capAdapter = limit => ({
  ...standardAdapter,
  evaluate: () => ({
    effects: [], hooks: {
      afterFinalDamage: [{ id: 'cap', label: `限伤 ${limit}`, run: value => Math.min(value, limit) }],
    },
  }),
});

const framesFor = (baseInterval, aspd) => Math.max(1,
  Math.round(baseInterval / (aspd / 100) * 30 * (1 + 4 * Number.EPSILON)));
const roundsFor = (seconds, frames, firstHit = 'after') => Math.max(0,
  Math.ceil(seconds * 30 / frames - 1e-9) - (firstHit === 'immediate' ? 0 : 1));
const capped = (value, cap) => Number.isFinite(cap) ? Math.min(value, cap) : value;
const physical = (raw, defense) => Math.max(raw - defense, raw * 0.05);
const arts = (raw, resistance) => Math.max(raw * (1 - resistance / 100), raw * 0.05);

function qExpected(level, {
  atkPct = 0, aspd = 0, defense = 0, resistance = 0, firstHit = 'after',
  windowDuration = 5, cap = Infinity, ruxi = 0.4,
} = {}) {
  const tier = level - 1;
  const openAtk = 768 * (1 + atkPct / 100);
  const winAtk = 768 * (1 + atkPct / 100 + Q_ATK[tier] / 100);
  const frames = framesFor(1.3, 100 + aspd);
  const duration = Math.min(windowDuration, 5);
  const rounds = roundsFor(duration, frames, firstHit);
  const openHit = capped(arts(openAtk * Q_SCALE[tier], resistance), cap);
  const mainHit = capped(physical(winAtk, defense), cap);
  const ruxiHit = ruxi > 0 ? capped(arts(winAtk * ruxi, resistance), cap) : 0;
  const perRound = mainHit + ruxiHit;
  const windowTotal = perRound * rounds;
  const includeEnd = duration > 4.88;
  const endHit = includeEnd ? capped(physical(winAtk * Q_SCALE[tier], defense), cap) : 0;
  return {
    openAtk, winAtk, frames, duration, rounds, openHit, mainHit, ruxiHit, perRound,
    windowTotal, endHit, total: openHit + windowTotal + endHit,
    hitCount: 1 + rounds + (includeEnd ? 1 : 0), attackRounds: rounds,
  };
}

function cExpected(level, {
  atkPct = 0, aspd = 0, resistance = 0, firstHit = 'after',
  windowDuration = 6, cap = Infinity,
} = {}) {
  const tier = level - 1;
  const openAtk = 770 * (1 + 0.13 + atkPct / 100);
  const winAtk = 770 * (1 + 0.13 + atkPct / 100 + C_ATK[tier] / 100);
  const frames = framesFor(1.25, 100 + 13 + aspd);
  const duration = Math.min(windowDuration, 6);
  const rounds = roundsFor(duration, frames, firstHit);
  const openHit = capped(arts(openAtk * C_SCALE[tier], resistance), cap);
  const winHit = capped(arts(winAtk, resistance), cap);
  const openTotal = openHit * 10;
  const windowTotal = winHit * rounds;
  return {
    openAtk, winAtk, frames, duration, rounds, openHit, winHit, openTotal, windowTotal,
    total: openTotal + windowTotal, hitCount: 10 + rounds, attackRounds: rounds,
  };
}

function tExpected(level, {
  atkPct = 0, aspd = 0, resistance = 0, firstHit = 'after',
  windowDuration = 5, maxStacks = true, ticks = 10, idleRamp = true, cap = Infinity,
} = {}) {
  const tier = level - 1;
  const per = T_ATK[tier];
  const factor = partAtkPct => 1 + atkPct / 100 + partAtkPct / 100
    + (maxStacks ? 4 * per / 100 : 0);
  const openAtk = 965 * factor(0);
  const winAtk = 965 * factor(per);
  const frames = framesFor(1.2, 100 + aspd);
  const duration = Math.min(windowDuration, 5);
  const rounds = roundsFor(duration, frames, firstHit);
  const scaleDmg = idleRamp ? 1.15 : 1;
  const openHit = capped(arts(openAtk * T_SCALE[tier], resistance) * scaleDmg, cap);
  const winMain = capped(arts(winAtk, resistance) * scaleDmg, cap);
  const footprintHit = capped(arts(winAtk * 0.12, resistance) * scaleDmg, cap);
  const footprintTotal = ticks > 0 ? footprintHit * ticks : 0;
  const windowTotal = winMain * rounds + footprintTotal;
  return {
    openAtk, winAtk, frames, duration, rounds, openHit, winMain, footprintHit,
    footprintTotal, windowTotal, total: openHit + windowTotal,
    hitCount: 1 + rounds, attackRounds: rounds,
  };
}

const hFinalAtk = level => 722 * (1 + 0.35 + H_ATK[level - 1] / 100);
function hDefaultExpected(level, { resistance = 0, cap = Infinity } = {}) {
  const atk = hFinalAtk(level);
  const rounds = roundsFor(32, 48, 'after');
  const hit = capped(arts(atk, resistance), cap);
  return { atk, rounds, hit, total: rounds * 2 * hit, hitCount: rounds * 2 };
}
function hFixedExpected(level, {
  closeAt, firstHit = 'after', resistance = 0, cap = Infinity,
} = {}) {
  const atk = hFinalAtk(level);
  const winRounds = roundsFor(closeAt, 48, firstHit);
  const afterRounds = roundsFor(11, 48, firstHit);
  const hit = capped(arts(atk, resistance), cap);
  const windowTotal = winRounds * 2 * hit;
  const afterTotal = afterRounds * 4 * hit;
  return {
    atk, winRounds, afterRounds, hit, windowTotal, afterTotal,
    total: windowTotal + afterTotal,
    hitCount: winRounds * 2 + afterRounds * 4,
    attackRounds: winRounds + afterRounds,
    totalDuration: closeAt + 11,
  };
}

function assertTimedPart(summary, id, expected) {
  const row = part(summary, id);
  assert.equal(row.duration, expected.duration, `${id} duration`);
  assert.equal(row.attackRounds, expected.rounds, `${id} rounds`);
  close(row.dps, expected.totalDamage / expected.duration, `${id} dps`);
  close(row.totalDamage, expected.totalDamage, `${id} total`);
  assert.equal(row.hitCount, expected.hitCount, `${id} hitCount`);
}

test('P 固定分段十档：仇白 S2 开场/持续/收尾独立手算', () => {
  for (let level = 1; level <= 10; level += 1) {
    const result = run(setup(Q_ID, 'sk2', level));
    const expected = qExpected(level);
    const label = `仇白 Lv${level} `;
    assert.equal(result.ok, true, label);
    const composition = result.facts.composition;
    assert.equal(composition?.type, 'fixed', label + 'type');
    assert.equal(composition.duration, 5, label + 'duration');
    assert.deepEqual(composition.parts.map(item => [item.id, item.damageType]),
      [['open', 'arts'], ['window', 'physical'], ['end', 'physical']], label + 'parts');
    assert.deepEqual(composition.parts.map(item => [item.atk, item.hits]), [
      [0, 1], [Q_ATK[level - 1], 1], [Q_ATK[level - 1], 1],
    ], label + 'atk/hits');
    close(composition.parts[0].scale, Q_SCALE[level - 1], label + 'open scale');
    close(composition.parts[1].scale, 1, label + 'window scale');
    close(composition.parts[2].scale, Q_SCALE[level - 1], label + 'end scale');
    assert.equal(composition.parts[2].at, 4.88, label + 'end at');

    const summary = result.summary;
    assert.equal(summary.measure, 'window', label + 'measure');
    assert.equal(summary.windowDuration, 5, label + 'window');
    assert.equal(summary.attackRounds, 3, label + 'rounds');
    assert.equal(summary.hitCount, 5, label + 'hits');
    assert.equal(summary.dps, null, label + 'dps null');
    close(summary.primary.value, summary.totalDamage, label + 'primary');
    close(summary.totalDamage, expected.total, label + 'total');
    assert.deepEqual(summary.parts.map(item => item.id), ['open', 'window', 'end'], label + 'ids');
    assert.equal(part(summary, 'open').damageType, 'arts', label + 'open type');
    assert.equal(part(summary, 'window').damageType, 'physical', label + 'window type');
    assert.equal(part(summary, 'end').damageType, 'physical', label + 'end type');
    close(part(summary, 'open').finalAtk, expected.openAtk, label + 'open atk');
    close(part(summary, 'window').finalAtk, expected.winAtk, label + 'window atk');
    close(part(summary, 'end').finalAtk, expected.winAtk, label + 'end atk');
    close(part(summary, 'open').totalDamage, expected.openHit, label + 'open total');
    close(part(summary, 'window').totalDamage, expected.windowTotal, label + 'window total');
    close(part(summary, 'end').totalDamage, expected.endHit, label + 'end total');
    assert.equal(part(summary, 'open').hitCount, 1, label + 'open hits');
    assert.equal(part(summary, 'window').hitCount, 3, label + 'window hits');
    assert.equal(part(summary, 'end').hitCount, 1, label + 'end hits');
    assertTimedPart(summary, 'window', {
      duration: 5, rounds: 3, hitCount: 3, totalDamage: expected.windowTotal,
    });
    close(summary.parts.reduce((sum, item) => sum + item.totalDamage, 0),
      summary.totalDamage, label + 'part sum');
  }
});

test('P 固定分段十档：赤刃明霄陈 S2 原攻击法术、+13% 攻速与十连斩', () => {
  for (let level = 1; level <= 10; level += 1) {
    const result = run(setup(C_ID, 'sk2', level));
    const expected = cExpected(level);
    const label = `赤刃明霄陈 Lv${level} `;
    const composition = result.facts.composition;
    assert.equal(composition?.type, 'fixed', label + 'type');
    assert.equal(composition.duration, 6, label + 'duration');
    assert.deepEqual(composition.parts.map(item => [item.id, item.damageType]),
      [['open', 'arts'], ['window', 'arts']], label + 'parts');
    assert.deepEqual(composition.parts.map(item => [item.atk, item.hits]), [
      [0, 10], [C_ATK[level - 1], 1],
    ], label + 'atk/hits');
    close(composition.parts[0].scale, C_SCALE[level - 1], label + 'open scale');
    close(composition.parts[1].scale, 1, label + 'window scale');

    const summary = result.summary;
    assert.equal(summary.measure, 'window', label + 'measure');
    assert.equal(summary.damageType, 'arts', label + 'damageType');
    assert.equal(summary.windowDuration, 6, label + 'window');
    assert.equal(summary.attackRounds, 5, label + 'rounds');
    assert.equal(summary.hitCount, 15, label + 'hits');
    assert.equal(summary.dps, null, label + 'dps null');
    close(summary.primary.value, summary.totalDamage, label + 'primary');
    close(summary.totalDamage, expected.total, label + 'total');
    assert.deepEqual(summary.parts.map(item => [item.id, item.damageType]), [
      ['open', 'arts'], ['window', 'arts'],
    ], label + 'summary parts');
    close(part(summary, 'open').finalAtk, expected.openAtk, label + 'open atk');
    close(part(summary, 'window').finalAtk, expected.winAtk, label + 'window atk');
    close(part(summary, 'open').totalDamage, expected.openTotal, label + 'open total');
    close(part(summary, 'window').totalDamage, expected.windowTotal, label + 'window total');
    assert.equal(part(summary, 'open').hitCount, 10, label + 'open hits');
    assert.equal(part(summary, 'window').hitCount, 5, label + 'window hits');
    assertTimedPart(summary, 'window', {
      duration: 6, rounds: 5, hitCount: 5, totalDamage: expected.windowTotal,
    });
    close(summary.parts.reduce((sum, item) => sum + item.totalDamage, 0),
      summary.totalDamage, label + 'part sum');
  }
});

test('P 固定分段十档：塔露拉 S2 十档反击与普攻共用满层、足迹整窗一次', () => {
  for (let level = 1; level <= 10; level += 1) {
    const result = run(setup(T_ID, 'sk2', level));
    const expected = tExpected(level);
    const label = `塔露拉 Lv${level} `;
    const composition = result.facts.composition;
    assert.equal(composition?.type, 'fixed', label + 'type');
    assert.equal(composition.duration, 5, label + 'duration');
    assert.deepEqual(composition.parts.map(item => [item.id, item.damageType]),
      [['open', 'arts'], ['window', 'arts']], label + 'parts');
    assert.deepEqual(composition.parts.map(item => [item.atk, item.hits]), [
      [0, 1], [T_ATK[level - 1], 1],
    ], label + 'atk/hits');
    close(composition.parts[0].scale, T_SCALE[level - 1], label + 'open scale');
    close(composition.parts[1].scale, 1, label + 'window scale');

    const summary = result.summary;
    assert.equal(summary.measure, 'window', label + 'measure');
    assert.equal(summary.windowDuration, 5, label + 'window');
    assert.equal(summary.attackRounds, 4, label + 'rounds');
    assert.equal(summary.hitCount, 5, label + 'hits');
    assert.equal(summary.dps, null, label + 'dps null');
    close(summary.primary.value, summary.totalDamage, label + 'primary');
    close(summary.totalDamage, expected.total, label + 'total');
    close(part(summary, 'open').finalAtk, expected.openAtk, label + 'open atk');
    close(part(summary, 'window').finalAtk, expected.winAtk, label + 'window atk');
    close(part(summary, 'open').totalDamage, expected.openHit, label + 'open total');
    close(part(summary, 'window').totalDamage, expected.windowTotal, label + 'window total');
    assert.equal(part(summary, 'open').hitCount, 1, label + 'open hits');
    assert.equal(part(summary, 'window').hitCount, 4, label + 'window hits');
    assertTimedPart(summary, 'window', {
      duration: 5, rounds: 4, hitCount: 4, totalDamage: expected.windowTotal,
    });
    close(summary.parts.reduce((sum, item) => sum + item.totalDamage, 0),
      summary.totalDamage, label + 'part sum');
  }

  const base = setup(T_ID, 'sk2', 10);
  const full = run(base);
  const expected = tExpected(10);
  const openExtras = partRows(full, 'open').filter(row => !isPrimary(row));
  assert.equal(openExtras.length, 0, '开场反击不触发足迹');
  const windowExtras = partRows(full, 'window').filter(row => !isPrimary(row));
  assert.equal(windowExtras.length, 1, '足迹仅中段一次');
  assert.equal(windowExtras[0].trigger, 'explicitCount', '足迹整窗一次');
  assert.equal(windowExtras[0].expectedCount, 10, '足迹默认跳数');
  close(windowExtras[0].singleDamage, expected.footprintHit, '足迹单跳');
  close(windowExtras[0].total, expected.footprintTotal, '足迹合计');

  const three = run(setTalentInput(base, T_FOOTPRINT_KEY, 3));
  const e3 = tExpected(10, { ticks: 3 });
  const threeExtras = partRows(three, 'window').filter(row => !isPrimary(row));
  assert.equal(threeExtras.length, 1, '足迹自定跳数仅一次');
  assert.equal(threeExtras[0].expectedCount, 3, '足迹 3 跳');
  close(threeExtras[0].total, e3.footprintTotal, '足迹 3 跳合计');
  close(part(three.summary, 'open').totalDamage, expected.openHit, '足迹不改变开场');
  close(part(three.summary, 'window').totalDamage, e3.windowTotal, '足迹不乘普攻轮数');
  assert.equal(three.summary.hitCount, 5, '足迹不计主命中');
  assert.equal(three.summary.attackRounds, 4, '足迹不计轮数');

  const offState = setTalentInput(base, T_MAX_STACKS_KEY, false);
  const off = run(offState);
  const eOff = tExpected(10, { maxStacks: false });
  close(off.summary.totalDamage, eOff.total, '关闭满层总伤');
  close(part(off.summary, 'open').totalDamage, eOff.openHit, '关闭满层反击 0 层');
  close(part(off.summary, 'window').totalDamage, eOff.windowTotal, '关闭满层普攻 1 层');
  close(part(off.summary, 'open').finalAtk, 965, '关闭反击最终攻击');
  close(part(off.summary, 'window').finalAtk, 965 * 1.6, '关闭普攻最终攻击');

  const noRamp = run(setTalentInput(base, T_RAMP_KEY, false));
  const eNoRamp = tExpected(10, { idleRamp: false });
  close(noRamp.summary.totalDamage, eNoRamp.total, '关闭停攻增伤总伤');
  close(part(noRamp.summary, 'open').totalDamage, eNoRamp.openHit, '关闭增伤反击');
  close(part(noRamp.summary, 'window').totalDamage, eNoRamp.windowTotal, '关闭增伤普攻');
});

test('P 固定分段十档：斩业星熊 S3 默认 32 秒自然结束保留原窗口，closeAt 分段手算', () => {
  for (let level = 1; level <= 10; level += 1) {
    const state = setup(H_ID, 'sk3', level);
    const label = `斩业星熊 Lv${level} `;
    const original = run(state);
    const expectedDefault = hDefaultExpected(level);
    assert.equal(original.facts.composition, undefined, label + '默认不传 composition');
    assert.equal(original.facts.closeAt, undefined, label + '默认不传 closeAt');
    assert.equal(original.summary.measure, 'window', label + 'measure');
    assert.equal(original.summary.windowDuration, 32, label + 'window');
    assert.equal(original.summary.attackRounds, 19, label + 'rounds');
    assert.equal(original.summary.hitsPerAttack, 2, label + 'hits/round');
    assert.equal(original.summary.hitCount, 38, label + 'hits');
    assert.equal(original.summary.parts, undefined, label + 'no parts');
    close(original.summary.totalDamage, expectedDefault.total, label + 'total');
    close(original.summary.dps, expectedDefault.total / 32, label + 'dps');
    close(original.summary.primary.value, original.summary.dps, label + 'primary dps');

    const closed = run(setTalentInput(state, CLOSE_KEY, 8));
    const expected = hFixedExpected(level, { closeAt: 8 });
    assert.equal(closed.facts.composition?.type, 'fixed', label + 'fixed type');
    assert.equal(closed.facts.closeAt, 8, label + 'closeAt');
    assert.deepEqual(closed.facts.composition.parts.map(item => [item.id, item.damageType]),
      [['window', 'arts'], ['after', 'arts']], label + 'parts');
    assert.deepEqual(closed.facts.composition.parts.map(item => [item.atk, item.scale, item.hits]), [
      [H_ATK[level - 1], 1, 2], [H_ATK[level - 1], 1, 4],
    ], label + 'compiled parts');
    assert.equal(closed.facts.composition.parts[1].duration, 11, label + 'after duration');
    const summary = closed.summary;
    assert.equal(summary.windowDuration, 19, label + 'window 8+11');
    assert.equal(summary.attackRounds, 10, label + 'rounds');
    assert.equal(summary.hitCount, 32, label + 'hits');
    close(summary.totalDamage, expected.total, label + 'closed total');
    close(summary.primary.value, summary.totalDamage, label + 'closed primary');
    close(part(summary, 'window').finalAtk, expected.atk, label + 'window atk');
    close(part(summary, 'after').finalAtk, expected.atk, label + 'after atk');
    close(part(summary, 'window').totalDamage, expected.windowTotal, label + 'window total');
    close(part(summary, 'after').totalDamage, expected.afterTotal, label + 'after total');
    assertTimedPart(summary, 'window', {
      duration: 8, rounds: 4, hitCount: 8, totalDamage: expected.windowTotal,
    });
    assertTimedPart(summary, 'after', {
      duration: 11, rounds: 6, hitCount: 24, totalDamage: expected.afterTotal,
    });
    close(summary.parts.reduce((sum, item) => sum + item.totalDamage, 0),
      summary.totalDamage, label + 'part sum');
  }

  const base = setup(H_ID, 'sk3', 10);
  const immediate = run(withSkill(setTalentInput(base, CLOSE_KEY, 8), { firstHit: 'immediate' }));
  const expectedImmediate = hFixedExpected(10, { closeAt: 8, firstHit: 'immediate' });
  assert.equal(immediate.summary.attackRounds, 12, '立即首击各段重启间隔轮数');
  assert.equal(immediate.summary.hitCount, 38, '立即首击总命中');
  close(part(immediate.summary, 'window').totalDamage,
    expectedImmediate.windowTotal, '立即首击 window');
  close(part(immediate.summary, 'after').totalDamage,
    expectedImmediate.afterTotal, '立即首击 after');
  close(immediate.summary.totalDamage, expectedImmediate.total, '立即首击总伤');
  assert.ok(Number.isFinite(part(immediate.summary, 'window').dps), '立即首击 window DPS');
  assert.ok(Number.isFinite(part(immediate.summary, 'after').dps), '立即首击 after DPS');

  const zero = run(setTalentInput(base, CLOSE_KEY, 0));
  const e0 = hFixedExpected(10, { closeAt: 0 });
  assert.equal(zero.facts.closeAt, 0, 'closeAt 0');
  assert.equal(zero.facts.composition?.type, 'fixed', 'closeAt 0 fixed');
  assert.equal(zero.summary.windowDuration, 11, 'closeAt 0 总时长');
  assert.equal(zero.summary.attackRounds, 6, 'closeAt 0 轮数');
  assert.equal(zero.summary.hitCount, 24, 'closeAt 0 命中');
  assert.equal(part(zero.summary, 'window').totalDamage, 0, 'closeAt 0 前段无伤');
  close(part(zero.summary, 'after').totalDamage, e0.afterTotal, 'closeAt 0 后段');
  close(zero.summary.totalDamage, e0.total, 'closeAt 0 总伤');

  const shortState = withSkill(setTalentInput(base, CLOSE_KEY, 16), { windowDuration: 10 });
  const short = run(shortState);
  assert.equal(short.facts.composition, undefined, '窗口短于关闭时点不传 composition');
  assert.equal(short.facts.closeAt, undefined, '窗口短于关闭时点不传 closeAt');
  assert.equal(short.summary.parts, undefined, '窗口短于关闭时点不分段');
  const shortRounds = roundsFor(10, 48, 'after');
  assert.equal(short.summary.windowDuration, 10, '回退原窗口');
  assert.equal(short.summary.attackRounds, shortRounds, '回退原轮数');
  assert.equal(short.summary.hitCount, shortRounds * 2, '回退原命中');
  close(short.summary.totalDamage, shortRounds * 2 * hFinalAtk(10), '回退原总伤');

  const equalState = withSkill(setTalentInput(base, CLOSE_KEY, 16), { windowDuration: 16 });
  const equal = run(equalState);
  assert.equal(equal.facts.composition?.type, 'fixed', '窗口等于关闭时点应分段');
  assert.equal(equal.summary.windowDuration, 27, '16+11 总时长');
  assert.equal(part(equal.summary, 'window').duration, 16, '关闭前 16 秒');

  const longer = run(setTalentInput(base, CLOSE_KEY, 25));
  const expected25 = hFixedExpected(10, { closeAt: 25 });
  assert.equal(longer.summary.windowDuration, 36, '合计可超过 32 秒');
  assert.equal(longer.summary.attackRounds, expected25.attackRounds, '25 秒轮数');
  assert.equal(longer.summary.hitCount, expected25.hitCount, '25 秒命中');
  close(longer.summary.totalDamage, expected25.total, '25 秒总伤');
  close(part(longer.summary, 'window').totalDamage, expected25.windowTotal, '25 秒前段');
  close(part(longer.summary, 'after').totalDamage, expected25.afterTotal, '25 秒后段');

  const defaultFallback = run(withSkill(base, { windowDuration: 8 }));
  assert.equal(defaultFallback.facts.composition, undefined, '默认 32 不切分');
  assert.equal(defaultFallback.facts.closeAt, undefined, '默认 32 无 closeAt');
  assert.equal(defaultFallback.summary.parts, undefined, '默认 32 无分段');
  assert.equal(defaultFallback.summary.attackRounds, roundsFor(8, 48, 'after'), '默认回退短窗轮数');
  close(defaultFallback.summary.dps,
    defaultFallback.summary.totalDamage / 8, '默认回退窗口 DPS');
});

test('仇白 S2：入隙 40% 只随中段 window，4.88 严格大于才计末击，窗口裁切与首击', () => {
  const base = setup(Q_ID, 'sk2', 10);
  const result = run(base);
  const expected = qExpected(10);
  close(part(result.summary, 'open').totalDamage, expected.openHit, '开场法击');
  close(part(result.summary, 'window').totalDamage, expected.windowTotal, '中段含入隙');
  close(part(result.summary, 'end').totalDamage, expected.endHit, '收尾物击');
  const openExtras = partRows(result, 'open').filter(row => !isPrimary(row));
  const endExtras = partRows(result, 'end').filter(row => !isPrimary(row));
  const windowExtras = partRows(result, 'window').filter(row => !isPrimary(row));
  assert.equal(openExtras.length, 0, '开场不触发入隙');
  assert.equal(endExtras.length, 0, '收尾不触发入隙');
  assert.equal(windowExtras.length, 1, '中段仅一次入隙附伤行');
  assert.equal(windowExtras[0].trigger, 'onHit', '入隙随主命中');
  assert.equal(windowExtras[0].expectedCount, 3, '入隙按中段 3 轮触发');
  close(windowExtras[0].singleDamage, expected.ruxiHit, '入隙单次 40%');
  close(windowExtras[0].total, expected.ruxiHit * 3, '入隙合计');

  const off = run(setTalentInput(base, Q_RUXI_KEY, false));
  const eOff = qExpected(10, { ruxi: 0 });
  close(off.summary.totalDamage, eOff.total, '关闭入隙总伤');
  close(part(off.summary, 'window').totalDamage, eOff.windowTotal, '关闭入隙中段');
  close(part(off.summary, 'open').totalDamage, expected.openHit, '关闭入隙不影响开场');
  close(part(off.summary, 'end').totalDamage, expected.endHit, '关闭入隙不影响收尾');
  assert.equal(partRows(off, 'window').filter(row => !isPrimary(row)).length, 0,
    '关闭入隙无额伤行');

  const longer = run(withSkill(base, { windowDuration: 8 }));
  assert.equal(longer.summary.windowDuration, 5, '超过持续窗按 5 秒裁切');
  close(longer.summary.totalDamage, expected.total, '裁切总伤不变');
  assertTimedPart(longer.summary, 'window', {
    duration: 5, rounds: 3, hitCount: 3, totalDamage: expected.windowTotal,
  });

  const at488 = run(withSkill(base, { windowDuration: 4.88 }));
  const e488 = qExpected(10, { windowDuration: 4.88 });
  close(at488.summary.totalDamage, e488.total, '4.88 不含末击合计');
  assert.equal(at488.summary.hitCount, 4, '4.88 命中不含末击');
  assert.equal(at488.summary.attackRounds, 3, '4.88 轮数');
  const end488 = at488.summary.parts?.find(item => item.id === 'end');
  assert.ok(!end488 || end488.totalDamage === 0, '4.88 末击伤害为 0');
  close(at488.summary.totalDamage, e488.openHit + e488.windowTotal, '4.88 仅开场与中段');

  const at4881 = run(withSkill(base, { windowDuration: 4.881 }));
  const e4881 = qExpected(10, { windowDuration: 4.881 });
  close(at4881.summary.totalDamage, e4881.total, '大于 4.88 计入末击');
  assert.equal(at4881.summary.hitCount, 5, '大于 4.88 命中含末击');
  close(part(at4881.summary, 'end').totalDamage, e4881.endHit, '大于 4.88 末击');

  const short = run(withSkill(base, { windowDuration: 2.5 }));
  const eShort = qExpected(10, { windowDuration: 2.5 });
  assert.equal(short.summary.attackRounds, 1, '短窗裁切轮数');
  assert.equal(short.summary.hitCount, 2, '短窗命中');
  close(short.summary.totalDamage, eShort.total, '短窗总伤');

  const edgeAfter = run(withSkill(base, { windowDuration: 1.3 }));
  const eEdgeAfter = qExpected(10, { windowDuration: 1.3 });
  assert.equal(edgeAfter.summary.attackRounds, 0, '间隔后首击恰在 1.3 秒不计');
  assert.equal(edgeAfter.summary.hitCount, 1, '边界后仅开场');
  close(edgeAfter.summary.totalDamage, eEdgeAfter.total, '左闭右开边界后总伤');
  const edgeImmediate = run(withSkill(base, {
    windowDuration: 1.3, firstHit: 'immediate',
  }));
  const eEdgeImmediate = qExpected(10, { windowDuration: 1.3, firstHit: 'immediate' });
  assert.equal(edgeImmediate.summary.attackRounds, 1, '立即首击 1.3 秒内 1 轮');
  assert.equal(edgeImmediate.summary.hitCount, 2, '立即首击边界命中');
  close(edgeImmediate.summary.totalDamage, eEdgeImmediate.total, '立即首击边界总伤');
});

test('赤刃明霄陈/塔露拉窗口裁切与首击边界', () => {
  const cBase = setup(C_ID, 'sk2', 10);
  const cDefault = run(cBase).summary;
  const cLong = run(withSkill(cBase, { windowDuration: 8 }));
  assert.equal(cLong.summary.windowDuration, 6, '陈超过 6 秒裁切');
  close(cLong.summary.totalDamage, cDefault.totalDamage, '陈裁切合计不变');
  assertTimedPart(cLong.summary, 'window', {
    duration: 6, rounds: 5, hitCount: 5, totalDamage: cExpected(10).windowTotal,
  });
  const cEdge = run(withSkill(cBase, { windowDuration: 3.3 }));
  const cEdgeExpected = cExpected(10, { windowDuration: 3.3 });
  assert.equal(cEdge.summary.attackRounds, 2, '陈 3.3 秒左闭右开轮数');
  close(cEdge.summary.totalDamage, cEdgeExpected.total, '陈边界总伤');
  const cImm = run(withSkill(cBase, { windowDuration: 3.3, firstHit: 'immediate' }));
  const cImmExpected = cExpected(10, { windowDuration: 3.3, firstHit: 'immediate' });
  assert.equal(cImm.summary.attackRounds, 3, '陈立即首击轮数');
  close(cImm.summary.totalDamage, cImmExpected.total, '陈立即首击总伤');

  const tBase = setup(T_ID, 'sk2', 10);
  const tExpectedDefault = tExpected(10);
  const tLong = run(withSkill(tBase, { windowDuration: 8 }));
  assert.equal(tLong.summary.windowDuration, 5, '塔露拉超过 5 秒裁切');
  close(tLong.summary.totalDamage, tExpectedDefault.total, '塔露拉裁切合计不变');
  const tEdge = run(withSkill(tBase, { windowDuration: 2.4 }));
  const tEdgeExpected = tExpected(10, { windowDuration: 2.4 });
  assert.equal(tEdge.summary.attackRounds, 1, '塔露拉 2.4 秒左闭右开轮数');
  assert.equal(tEdge.summary.hitCount, 2, '塔露拉短窗命中');
  close(tEdge.summary.totalDamage, tEdgeExpected.total, '塔露拉边界总伤');
  const tImm = run(withSkill(tBase, { windowDuration: 2.4, firstHit: 'immediate' }));
  const tImmExpected = tExpected(10, { windowDuration: 2.4, firstHit: 'immediate' });
  assert.equal(tImm.summary.attackRounds, 2, '塔露拉立即首击轮数');
  close(tImm.summary.totalDamage, tImmExpected.total, '塔露拉立即首击总伤');
});

test('固定分段外部增益、逐击扣防与 5% 保底（含各段独立结算）', () => {
  const buffed = withEffects(setup(Q_ID, 'sk2', 10), [
    { id: 'atk', label: '测试加攻 +30%', enabled: true, type: 'atkPct', value: 30 },
    { id: 'spd', label: '测试攻速 +30', enabled: true, type: 'aspd', value: 30 },
  ]);
  const q = run(withEnemy(buffed, { defense: 500, resistance: 30 }));
  const qExp = qExpected(10, { atkPct: 30, aspd: 30, defense: 500, resistance: 30 });
  assert.equal(q.summary.attackRounds, 4, '外部攻速改变中段轮数');
  assert.equal(q.summary.hitCount, 6, '外部增益总命中');
  close(q.summary.totalDamage, qExp.total, '仇白外部增益合计');
  close(part(q.summary, 'open').totalDamage, qExp.openHit, '仇白开场外部增益');
  close(part(q.summary, 'window').totalDamage, qExp.windowTotal, '仇白中段逐击扣防');
  close(part(q.summary, 'end').totalDamage, qExp.endHit, '仇白收尾逐击扣防');
  close(part(q.summary, 'window').finalAtk, qExp.winAtk, '仇白中段最终攻击');

  const qFloor = run(withEnemy(setup(Q_ID, 'sk2', 10), { defense: 1e6, resistance: 100 }));
  const qFloorExp = qExpected(10, { defense: 1e6, resistance: 100 });
  close(qFloor.summary.totalDamage, qFloorExp.total, '仇白保底合计');
  close(part(qFloor.summary, 'open').totalDamage, qFloorExp.openHit, '仇白开场保底');
  close(part(qFloor.summary, 'window').totalDamage, qFloorExp.windowTotal, '仇白中段逐击保底');
  close(part(qFloor.summary, 'end').totalDamage, qFloorExp.endHit, '仇白收尾保底');

  const cFloor = run(withEnemy(setup(C_ID, 'sk2', 10), { defense: 1e6, resistance: 100 }));
  const cFloorExp = cExpected(10, { resistance: 100 });
  close(cFloor.summary.totalDamage, cFloorExp.total, '陈保底合计');
  close(part(cFloor.summary, 'open').totalDamage, cFloorExp.openTotal, '陈十连斩逐击保底');
  close(part(cFloor.summary, 'window').totalDamage, cFloorExp.windowTotal, '陈普攻逐击保底');

  const tFloor = run(withEnemy(setup(T_ID, 'sk2', 10), { defense: 1e6, resistance: 100 }));
  const tFloorExp = tExpected(10, { resistance: 100 });
  close(tFloor.summary.totalDamage, tFloorExp.total, '塔露拉保底合计');
  close(part(tFloor.summary, 'open').totalDamage, tFloorExp.openHit, '塔露拉反击保底');
  close(part(tFloor.summary, 'window').totalDamage, tFloorExp.windowTotal, '塔露拉普攻与足迹保底');

  const hFloorState = setTalentInput(setup(H_ID, 'sk3', 10), CLOSE_KEY, 8);
  const hFloor = run(withEnemy(hFloorState, { defense: 1e6, resistance: 100 }));
  const hFloorExp = hFixedExpected(10, { closeAt: 8, resistance: 100 });
  close(hFloor.summary.totalDamage, hFloorExp.total, '星熊保底合计');
  close(part(hFloor.summary, 'window').totalDamage, hFloorExp.windowTotal, '星熊二连逐击保底');
  close(part(hFloor.summary, 'after').totalDamage, hFloorExp.afterTotal, '星熊四连逐击保底');
});

test('afterFinalDamage 限伤逐击结算：不把多段或显式次数合成一发', () => {
  const q = calculate(setup(Q_ID, 'sk2', 10), { adapter: capAdapter(500) });
  const qExp = qExpected(10, { cap: 500 });
  close(q.summary.totalDamage, qExp.total, '仇白限伤逐击合计');
  close(part(q.summary, 'open').totalDamage, 500, '仇白开场限伤单次');
  close(part(q.summary, 'window').totalDamage, 3000, '仇白中段主击与入隙各限伤');
  close(part(q.summary, 'end').totalDamage, 500, '仇白收尾限伤单次');
  assert.equal(q.summary.hitCount, 5, '仇白限伤不改变主命中数');

  const c = calculate(setup(C_ID, 'sk2', 10), { adapter: capAdapter(1000) });
  const cExp = cExpected(10, { cap: 1000 });
  close(c.summary.totalDamage, cExp.total, '陈限伤逐击合计');
  close(part(c.summary, 'open').totalDamage, 10000, '陈十连斩逐击限伤');
  close(part(c.summary, 'window').totalDamage, 5000, '陈普攻逐击限伤');

  const t = calculate(setup(T_ID, 'sk2', 10), { adapter: capAdapter(100) });
  const tExp = tExpected(10, { cap: 100 });
  close(t.summary.totalDamage, tExp.total, '塔露拉限伤合计');
  close(part(t.summary, 'open').totalDamage, 100, '塔露拉反击限伤');
  close(part(t.summary, 'window').totalDamage, 1400, '塔露拉普攻与足迹逐击限伤');

  const hState = setTalentInput(setup(H_ID, 'sk3', 10), CLOSE_KEY, 8);
  const h = calculate(hState, { adapter: capAdapter(2000) });
  const hExp = hFixedExpected(10, { closeAt: 8, cap: 2000 });
  close(h.summary.totalDamage, hExp.total, '星熊限伤合计');
  close(part(h.summary, 'window').totalDamage, 16000, '星熊二连逐击限伤');
  close(part(h.summary, 'after').totalDamage, 48000, '星熊四连逐击限伤');
});

test('斩业星熊 AST-X：攻击附伤按命中、受击反伤整窗仅一次且不进入 after', () => {
  const module = getOperatorById(H_ID).modules.find(item => item.type === 'AST-X');
  assert.ok(module, 'AST-X 模组缺失');
  let state = setup(H_ID, 'sk3', 10);
  state = setModuleStageSelection(setModuleSelection(state, module.id), 1);
  state = setTalentInput(state, CLOSE_KEY, 8);
  const result = run(state);
  const summary = result.summary;
  const atk = part(summary, 'window').finalAtk;
  close(part(summary, 'after').finalAtk, atk, '关闭后四连同加攻');
  close(part(summary, 'window').totalDamage,
    atk * (8 + 0.8 + 0.1), '关闭前二连含命中附伤与整窗反伤一次');
  close(part(summary, 'after').totalDamage,
    atk * (24 + 2.4), '关闭后四连含命中附伤不含显式反伤');
  close(summary.totalDamage, atk * 35.3, '星熊 AST-X 总伤');

  const windowExtras = partRows(result, 'window').filter(row => !isPrimary(row));
  const afterExtras = partRows(result, 'after').filter(row => !isPrimary(row));
  assert.equal(windowExtras.length, 2, '关闭前两段附伤');
  assert.equal(afterExtras.length, 1, '关闭后仅非显式附伤');
  const windowHit = windowExtras.find(row => row.trigger === 'onHit');
  const windowCounter = windowExtras.find(row => row.trigger === 'explicitCount');
  assert.ok(windowHit && windowCounter, '关闭前命中附伤与整窗反伤');
  assert.equal(windowHit.expectedCount, 8, '关闭前命中附伤 2 段 × 4 轮');
  assert.equal(windowCounter.expectedCount, 1, '整窗反伤默认一次');
  assert.equal(afterExtras[0].trigger, 'onHit', '关闭后只计命中附伤');
  assert.equal(afterExtras[0].expectedCount, 24, '关闭后命中附伤 4 段 × 6 轮');
  close(windowHit.singleDamage, atk * 0.1, '命中附伤单次');
  close(windowCounter.singleDamage, atk * 0.1, '反伤单次');
  close(afterExtras[0].singleDamage, atk * 0.1, '关闭后附伤单次');

  const three = run(setTalentInput(state, 'char_1044_hsgma2:module:astx:explicitCount', 3));
  const threeCounter = partRows(three, 'window').filter(row => !isPrimary(row))
    .find(row => row.trigger === 'explicitCount');
  assert.ok(threeCounter, '显式反伤 3 次');
  assert.equal(threeCounter.expectedCount, 3, '反伤整窗按填写次数');
  close(part(three.summary, 'window').totalDamage,
    atk * (8 + 0.8 + 0.3), '反伤 3 次仅整窗一次');
  close(part(three.summary, 'after').totalDamage, atk * 26.4, '反伤次数不改关闭后');
});

test('固定分段单击切回：原单击字段保留且不传 facts.composition', () => {
  const qState = withSkill(setup(Q_ID, 'sk2', 10), { measure: 'hit' });
  const q = run(qState);
  assert.equal(q.facts.composition, undefined, '仇白单击无 composition');
  assert.equal(q.summary.measure, 'hit', '仇白单击口径');
  assert.equal(q.summary.finalAtk, 768, '仇白单击攻击');
  assert.equal(q.summary.roundDamage, 768 * 3, '仇白单击开场倍率');
  assert.equal(q.summary.attackRounds ?? null, null, '仇白单击无轮数');
  assert.equal(q.summary.totalDamage ?? null, null, '仇白单击无窗口总伤');
  assert.equal(q.summary.parts, undefined, '仇白单击无分段');
  assert.equal(q.executions.filter(row => !isPrimary(row)).length, 0, '仇白单击不计入隙');

  const cState = withSkill(setup(C_ID, 'sk2', 10), { measure: 'hit' });
  const c = run(cState);
  assert.equal(c.facts.composition, undefined, '陈单击无 composition');
  assert.equal(c.summary.measure, 'hit', '陈单击口径');
  close(c.summary.finalAtk, 770 * 1.13, '陈单击攻击含天赋 +13%');
  assert.equal(c.summary.hitsPerAttack, 10, '陈单击十连斩段数');
  assert.equal(c.summary.damageType, 'arts', '陈原单击为法术');
  close(c.summary.roundDamage, 770 * 1.13 * 4.8 * 10, '陈单击十连斩合计');
  assert.equal(c.summary.totalDamage ?? null, null, '陈单击无窗口总伤');
  assert.equal(c.summary.parts, undefined, '陈单击无分段');

  const tState = withSkill(setup(T_ID, 'sk2', 10), { measure: 'hit' });
  const t = run(tState);
  assert.equal(t.facts.composition, undefined, '塔露拉单击无 composition');
  assert.equal(t.summary.measure, 'hit', '塔露拉单击口径');
  close(t.summary.finalAtk, 3860, '塔露拉单击满层攻击');
  close(t.summary.roundDamage, 9765.8, '塔露拉单击主击与足迹');
  assert.equal(t.summary.attackRounds ?? null, null, '塔露拉单击无轮数');
  assert.equal(t.summary.totalDamage ?? null, null, '塔露拉单击无窗口总伤');
  assert.equal(t.summary.parts, undefined, '塔露拉单击无分段');

  const hState = withSkill(setTalentInput(setup(H_ID, 'sk3', 10), CLOSE_KEY, 8), {
    measure: 'hit',
  });
  const h = run(hState);
  assert.equal(h.facts.composition, undefined, '星熊单击无 composition');
  assert.equal(h.facts.closeAt, undefined, '星熊单击无 closeAt');
  assert.equal(h.summary.measure, 'hit', '星熊单击口径');
  close(h.summary.finalAtk, hFinalAtk(10), '星熊单击攻击');
  close(h.summary.roundDamage, hFinalAtk(10) * 2, '星熊单击二连');
  assert.equal(h.summary.hitsPerAttack, 2, '星熊单击二段');
  assert.equal(h.summary.attackRounds ?? null, null, '星熊单击无轮数');
  assert.equal(h.summary.totalDamage ?? null, null, '星熊单击无窗口总伤');
  assert.equal(h.summary.parts, undefined, '星熊单击无分段');
});

test('固定分段分享往返保留窗口、条件与输入', () => {
  const roundTrip = state => {
    const raw = JSON.parse(Buffer.from(encodeState(state), 'base64url').toString('utf8'));
    const restored = decodeState(encodeState(state));
    const stored = readStoredState(raw).state;
    assert.ok(restored, 'decodeState 还原失败');
    assert.ok(stored, 'readStoredState 还原失败');
    assert.ok(Array.isArray(raw.requiredFeatures), 'requiredFeatures 声明');
    return { raw, restored, stored };
  };

  let qState = withSkill(setup(Q_ID, 'sk2', 10), { firstHit: 'immediate' });
  qState = setTalentInput(qState, Q_RUXI_KEY, false);
  const qTrip = roundTrip(qState);
  assert.equal(qTrip.raw.talentInputs[Q_RUXI_KEY], false, '仇白分享保留入隙开关');
  assert.equal(qTrip.restored.skill.firstHit, 'immediate', '仇白分享保留首击');
  const qBefore = run(qState).summary;
  const qAfter = run(qTrip.restored).summary;
  close(qAfter.totalDamage, qBefore.totalDamage, '仇白分享总伤');
  assert.equal(qAfter.dps, null, '仇白分享 DPS 为空');
  assert.equal(qAfter.parts.length, 3, '仇白分享保留分段');
  assert.equal(run(qTrip.stored).facts.composition?.type, 'fixed', '仇白分享回读窗口组合');

  const cState = withSkill(setup(C_ID, 'sk2', 10), { windowDuration: 8 });
  const cTrip = roundTrip(cState);
  assert.equal(cTrip.restored.skill.windowDuration, 8, '陈分享保留手填窗口');
  const cBefore = run(cState).summary;
  const cAfter = run(cTrip.restored).summary;
  close(cAfter.totalDamage, cBefore.totalDamage, '陈分享总伤');
  assert.equal(cAfter.windowDuration, 6, '陈分享仍按 6 秒裁切');
  assert.equal(cAfter.dps, null, '陈分享 DPS 为空');

  const tState = setInputs(setup(T_ID, 'sk2', 10), {
    [T_MAX_STACKS_KEY]: false,
    [T_FOOTPRINT_KEY]: 3,
    [T_RAMP_KEY]: false,
  });
  const tTrip = roundTrip(tState);
  assert.equal(tTrip.restored.talentInputs[T_MAX_STACKS_KEY], false, '塔露拉分享满层开关');
  assert.equal(tTrip.restored.talentInputs[T_FOOTPRINT_KEY], 3, '塔露拉分享足迹跳数');
  assert.equal(tTrip.restored.talentInputs[T_RAMP_KEY], false, '塔露拉分享增伤开关');
  const tBefore = run(tState).summary;
  const tAfter = run(tTrip.restored).summary;
  close(tAfter.totalDamage, tBefore.totalDamage, '塔露拉分享总伤');
  assert.equal(tAfter.dps, null, '塔露拉分享 DPS 为空');
  close(part(tAfter, 'window').totalDamage, part(tBefore, 'window').totalDamage,
    '塔露拉分享分段');
  assert.equal(tTrip.restored.talentInputs[T_FOOTPRINT_KEY], 3, '塔露拉足迹输入保持');

  const hState = setTalentInput(setup(H_ID, 'sk3', 10), CLOSE_KEY, 8);
  const hTrip = roundTrip(hState);
  assert.equal(hTrip.raw.talentInputs[CLOSE_KEY], 8, '星熊分享保留 closeAt');
  assert.equal(hTrip.restored.talentInputs[CLOSE_KEY], 8, '星熊分享还原 closeAt');
  const hBefore = run(hState);
  const hAfter = run(hTrip.restored);
  close(hAfter.summary.totalDamage, hBefore.summary.totalDamage, '星熊分享总伤');
  assert.equal(hAfter.facts.closeAt, 8, '星熊分享回读 closeAt');
  assert.equal(hAfter.summary.windowDuration, 19, '星熊分享 8+11 时长');
  assert.deepEqual(hAfter.summary.parts.map(item => item.id), ['window', 'after'],
    '星熊分享保留分段');
  close(part(hAfter.summary, 'after').totalDamage, part(hBefore.summary, 'after').totalDamage,
    '星熊分享 after 分段');
});

test('固定分段抗性曲线：主指标为分段合计，当前值与分轴单调', () => {
  const curveOf = state => run(state, { withCurve: true });
  const expectMonotonic = curve => {
    for (let index = 1; index < curve.points.length; index += 1) {
      assert.ok(curve.points[index].y <= curve.points[index - 1].y + 1e-9,
        `curve point ${index} monotonic`);
    }
  };

  const cState = withEnemy(setup(C_ID, 'sk2', 10), { defense: 500, resistance: 30 });
  const c = curveOf(cState);
  const cExpectedAt = x => arts(770 * 1.13 * C_SCALE[9], x) * 10
    + arts(770 * (1.13 + 3), x) * 5;
  const cCurve = c.resistanceCurve;
  assert.ok(cCurve, '陈曲线存在');
  assert.equal(cCurve.damageType, 'arts', '陈曲线法术轴');
  assert.equal(cCurve.axisKey, 'resistance', '陈曲线法抗轴');
  assert.equal(cCurve.points.length, 41, '陈曲线采样数');
  assert.equal(cCurve.currentX, 30, '陈曲线当前法抗');
  assert.equal(cCurve.metricLabel, '技能总伤', '陈曲线取技能总伤');
  close(cCurve.currentY, c.summary.totalDamage, '陈曲线当前值等于分段合计');
  close(cCurve.currentY, c.summary.primary.value, '陈曲线取主指标');
  close(cCurve.baselineY, cExpectedAt(0), '陈曲线基线');
  close(cCurve.points.at(-1).y, cExpectedAt(50), '陈曲线末点');
  expectMonotonic(cCurve);

  const hState = withEnemy(
    setTalentInput(setup(H_ID, 'sk3', 10), CLOSE_KEY, 8),
    { defense: 500, resistance: 30 },
  );
  const h = curveOf(hState);
  const hCurve = h.resistanceCurve;
  const hExpectedAt = x => arts(hFinalAtk(10), x) * 32;
  assert.ok(hCurve, '星熊曲线存在');
  assert.equal(hCurve.damageType, 'arts', '星熊曲线法术轴');
  assert.equal(hCurve.axisKey, 'resistance', '星熊曲线法抗轴');
  assert.equal(hCurve.currentX, 30, '星熊曲线当前法抗');
  const hSeconds = h.summary.windowDuration;
  assert.equal(hCurve.metricLabel, '技能 DPS', '星熊曲线取技能 DPS');
  close(hCurve.currentY, h.summary.dps, '星熊曲线当前值取技能 DPS');
  close(hCurve.currentY, h.summary.totalDamage / hSeconds, '星熊曲线当前值');
  close(hCurve.baselineY, hExpectedAt(0) / hSeconds, '星熊曲线基线');
  close(hCurve.points.at(-1).y, hExpectedAt(50) / hSeconds, '星熊曲线末点');
  expectMonotonic(hCurve);

  for (const state of [
    withEnemy(setup(Q_ID, 'sk2', 10), { defense: 500, resistance: 30 }),
    withEnemy(setup(T_ID, 'sk2', 10), { defense: 500, resistance: 30 }),
  ]) {
    const result = curveOf(state);
    const curve = result.resistanceCurve;
    assert.ok(curve, '曲线存在');
    assert.equal(curve.metricLabel, '技能总伤', '曲线取技能总伤');
    close(curve.currentY, result.summary.totalDamage, '曲线当前值等于分段合计');
    close(result.summary.primary.value, result.summary.totalDamage, '主指标取分段合计');
    expectMonotonic(curve);
  }
});

test('普通窗口与过载组合保持原结构', () => {
  const horn = setSkillLevelSelection(setSkillSelection(
    setOperatorSelection(createInitialState(), 'char_4039_horn'), 'sk3'), 10);
  const overload = run(horn);
  assert.equal(overload.facts.composition?.type, 'overload', '过载组合保持');
  assert.deepEqual(overload.summary.parts.map(item => item.id), ['normal', 'overload'],
    '过载阶段保持');
  assert.equal(overload.summary.attackRounds, 28, '号角轮数保持');
  close(overload.summary.totalDamage, 63378, '号角总伤保持');

  const h = run(setup(H_ID, 'sk3', 10));
  assert.equal(h.facts.composition, undefined, '默认普通窗口不传组合');
  assert.equal(h.summary.parts, undefined, '默认普通窗口无分段');
  assert.equal(h.summary.windowDuration, 32, '默认普通窗口 32 秒');
  assert.equal(h.summary.attackRounds, 19, '默认普通窗口 19 轮');
  assert.equal(h.summary.hitCount, 38, '默认普通窗口 38 命中');
  close(h.summary.totalDamage, 100141.4, '默认普通窗口总伤');
});

test('固定分段专属提示按技能展示且不串技能（塔露拉 S2 反例）', () => {
  const qiubaiHint = /仅作用于开场法击与收尾物击参考段/;
  const chenHint = /仅作用于开场十连斩参考段/;
  const hsgmaHint = /关闭后 11 秒四连击追加结算/;
  const qiubai = renderSkillCard(setup(Q_ID, 'sk2', 10));
  assert.match(qiubai, qiubaiHint, '仇白 S2 专属提示');
  assert.doesNotMatch(qiubai, chenHint, '仇白 S2 不串陈 S2 提示');
  assert.doesNotMatch(qiubai, hsgmaHint, '仇白 S2 不串星熊 S3 提示');
  const chen = renderSkillCard(setup(C_ID, 'sk2', 10));
  assert.match(chen, chenHint, '赤刃明霄陈 S2 专属提示');
  assert.doesNotMatch(chen, qiubaiHint, '陈 S2 不串仇白 S2 提示');
  assert.doesNotMatch(chen, hsgmaHint, '陈 S2 不串星熊 S3 提示');
  const oxi = renderSkillCard(setup(T_ID, 'sk2', 10));
  for (const hint of [qiubaiHint, chenHint, hsgmaHint]) {
    assert.doesNotMatch(oxi, hint, '塔露拉 S2 不串固定分段专属提示');
  }
  for (const [id, skill] of [[Q_ID, 'sk1'], [Q_ID, 'sk3'], [C_ID, 'sk1'], [C_ID, 'sk3']]) {
    const html = renderSkillCard(setup(id, skill, 10));
    assert.doesNotMatch(html, qiubaiHint, `${id}:${skill} 不串仇白 S2 提示`);
    assert.doesNotMatch(html, chenHint, `${id}:${skill} 不串陈 S2 提示`);
  }
});

test('P6 煌 S3 末段爆炸提示不串怒潮凛冬 S3 原技能提示', () => {
  const huang = renderSkillCard(setup('char_017_huang', 'sk3', 10));
  assert.match(huang, /末段爆炸，切割加攻/, '煌 S3 专属提示');
  const headb2 = renderSkillCard(setup('char_1051_headb2', 'sk3', 10));
  assert.match(headb2, /连续 5 锤/, '怒潮凛冬 S3 原技能提示');
  assert.doesNotMatch(headb2, /末段爆炸|切割加攻/, '怒潮凛冬 S3 不串煌 S3 末段爆炸提示');
});
