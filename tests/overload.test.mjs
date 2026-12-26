import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { evaluatePlan, calculationSteps } from '../src/runtime/engine/calculator.js';
import { encodeState, readStoredState } from '../src/runtime/application/share.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const close = (actual, expected, label = '') =>
  assert.ok(Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), `${label}${actual} != ${expected}`);
const run = state => calculate(state, { adapter: standardAdapter });
const horn = (level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), 'char_4039_horn'), 'sk3'), level);
const wisdel = () => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), 'char_1035_wisdel'), 'sk2'), 10);
const talulah = () => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), 'char_4247_oxi'), 'sk3'), 10);
const windowed = (state, windowDuration = 24, firstHit = 'after') => ({
  ...state,
  skill: { ...state.skill, measure: 'window', windowDuration, firstHit },
});
const withEffects = (state, effects) => ({
  ...state,
  offense: { ...state.offense, effects: [...(state.offense.effects ?? []), ...effects] },
});
const withEnemy = (state, enemy) => ({ ...state, enemy: { ...state.enemy, ...enemy } });

// 号角 S3：基础攻击 1006、间隔 2.8 秒；军事要塞 +20%，血战 +18 攻速。
const BASE_ATK = 1006;
const BASE_INTERVAL = 2.8;
const TALENT_ATK_PCT = 20;
const TALENT_ASPD = 18;
const FPS = 30;
const DURATION = 24;
const SPLIT_RATIO = 0.5;
const NORMAL_ATK_PCT = [10, 15, 20, 25, 30, 35, 40, 50, 60, 70];
const OVERLOAD_ATK_PCT = [20, 30, 40, 50, 60, 70, 80, 100, 120, 140];
const INTERVAL_ADD = [-0.6, -0.6, -0.6, -1.2, -1.2, -1.2, -1.8, -1.8, -1.8, -1.8];

function framesFor(level, aspdBonus = 0) {
  const interval = BASE_INTERVAL + INTERVAL_ADD[level - 1];
  const raw = interval / ((100 + TALENT_ASPD + aspdBonus) / 100);
  return Math.max(1, Math.round(raw * FPS * (1 + 4 * Number.EPSILON)));
}
function finalAtkFor(level, overload) {
  const bonus = overload ? OVERLOAD_ATK_PCT[level - 1] : NORMAL_ATK_PCT[level - 1];
  return BASE_ATK * (1 + TALENT_ATK_PCT / 100 + bonus / 100);
}
function phaseRounds(frames, {
  windowFrames = DURATION * FPS,
  splitFrames = DURATION * SPLIT_RATIO * FPS,
  firstHit = 'after',
} = {}) {
  const offset = firstHit === 'immediate' ? 0 : 1;
  let normal = 0;
  let overload = 0;
  for (let index = offset; index * frames < windowFrames; index += 1) {
    if (index * frames < splitFrames) normal += 1;
    else overload += 1;
  }
  return [normal, overload];
}

test('号角 S3 十档：composition 编译、半程切换、默认 0 防 63378/28 轮', () => {
  for (let level = 1; level <= 10; level += 1) {
    const result = run(horn(level));
    assert.equal(result.ok, true, `Lv${level}`);
    assert.equal(result.facts.skillId, 'sk3');
    assert.equal(result.facts.skillName, '终极防线');
    const composition = result.facts.composition;
    assert.ok(composition, `Lv${level} composition`);
    assert.equal(composition.type, 'overload');
    assert.equal(composition.splitRatio, 0.5);
    assert.equal(composition.timing, 'continuous');
    assert.equal(composition.duration, 24);
    assert.deepEqual(composition.parts.map(part => ({
      id: part.id, name: part.name, atk: part.atk, scale: part.scale, hits: part.hits,
    })), [
      { id: 'normal', name: '普通阶段', atk: NORMAL_ATK_PCT[level - 1], scale: 1, hits: 1 },
      { id: 'overload', name: '过载阶段', atk: OVERLOAD_ATK_PCT[level - 1], scale: 1, hits: 1 },
    ]);

    const m = result.summary;
    const frames = framesFor(level);
    const rounds = phaseRounds(frames);
    const normalAtk = finalAtkFor(level, false);
    const overloadAtk = finalAtkFor(level, true);
    assert.equal(m.measure, 'window', `Lv${level} measure`);
    assert.equal(m.windowDuration, 24);
    assert.equal(m.frames, frames);
    assert.equal(m.attackRounds, rounds[0] + rounds[1]);
    assert.equal(m.hitCount, rounds[0] + rounds[1]);
    close(m.finalAtk, normalAtk);
    close(m.finalDamage, normalAtk);
    close(m.roundDamage, normalAtk);
    close(m.totalDamage, rounds[0] * normalAtk + rounds[1] * overloadAtk);
    close(m.dps, m.totalDamage / 24);
    assert.equal(m.primary.label, '窗口 DPS');
    close(m.primary.value, m.dps);

    assert.deepEqual(m.parts.map(part => part.id), ['normal', 'overload']);
    assert.deepEqual(m.parts.map(part => part.name), ['普通阶段', '过载阶段']);
    assert.deepEqual(m.parts.map(part => part.duration), [12, 12]);
    for (const [index, part] of m.parts.entries()) {
      const expectedAtk = index === 0 ? normalAtk : overloadAtk;
      const expectedRounds = rounds[index];
      assert.equal(part.attackRounds, expectedRounds, `Lv${level} ${part.id}`);
      assert.equal(part.hitCount, expectedRounds, `Lv${level} ${part.id}`);
      close(part.finalAtk, expectedAtk);
      close(part.roundDamage, expectedAtk);
      close(part.totalDamage, expectedAtk * expectedRounds);
      close(part.dps, expectedAtk * expectedRounds / 12);
    }

    assert.equal(result.executions.length, 2, `Lv${level} executions`);
    for (const part of m.parts) {
      const row = result.executions.find(item => item.name.includes(part.name));
      assert.ok(row, `Lv${level} ${part.name} execution`);
      assert.equal(row.expectedCount, part.attackRounds);
      close(row.singleDamage, part.roundDamage);
      close(row.total, part.totalDamage);
    }
    if (level === 10) {
      assert.equal(m.attackRounds, 28);
      close(m.totalDamage, 63378);
    }
  }
});

test('半程、提前与 0 轮窗口按原 24 秒分界连续结算', () => {
  const level = 10;
  const frames = framesFor(level);
  const normalAtk = finalAtkFor(level, false);
  const overloadAtk = finalAtkFor(level, true);
  const scenarios = [
    { name: '半程', windowDuration: 12, rounds: [14, 0], total: 14 * normalAtk },
    {
      name: '提前结束于过载后', windowDuration: 18, rounds: [14, 7],
      total: 14 * normalAtk + 7 * overloadAtk,
    },
    { name: '提前结束于过载前', windowDuration: 6, rounds: [7, 0], total: 7 * normalAtk },
    { name: '0 轮', windowDuration: 0.5, rounds: [0, 0], total: 0 },
  ];
  for (const item of scenarios) {
    const result = run(windowed(horn(level), item.windowDuration));
    const m = result.summary;
    assert.deepEqual(
      phaseRounds(frames, { windowFrames: item.windowDuration * FPS }),
      item.rounds, item.name,
    );
    assert.equal(m.attackRounds, item.rounds[0] + item.rounds[1], item.name);
    assert.equal(m.hitCount, item.rounds[0] + item.rounds[1], item.name);
    assert.deepEqual(m.parts.map(part => part.attackRounds), item.rounds, item.name);
    assert.deepEqual(m.parts.map(part => part.hitCount), item.rounds, item.name);
    close(m.totalDamage, item.total, item.name);
    close(m.dps, item.total / item.windowDuration, item.name);
    for (const part of m.parts) {
      assert.ok(Number.isFinite(part.duration), item.name);
      assert.ok(Number.isFinite(part.dps), item.name);
      assert.ok(Number.isFinite(part.totalDamage), item.name);
    }
    if (item.rounds.every(count => count === 0)) {
      assert.equal(result.executions.length, 2, '0 轮仍保留两阶段行');
      assert.ok(result.executions.every(row => row.total === 0));
    }
  }
});

test('边界：末帧命中不计，阶段分界命中归过载阶段', () => {
  const level = 10;
  const frames = framesFor(level);
  const endWindow = frames / FPS;
  const after = run(windowed(horn(level), endWindow, 'after')).summary;
  assert.equal(after.attackRounds, 0);
  assert.deepEqual(after.parts.map(part => part.attackRounds), [0, 0]);
  close(after.totalDamage, 0);

  const immediate = run(windowed(horn(level), endWindow, 'immediate')).summary;
  assert.equal(immediate.attackRounds, 1);
  assert.deepEqual(immediate.parts.map(part => part.attackRounds), [1, 0]);
  close(immediate.totalDamage, finalAtkFor(level, false));

  const boundary = run(withEffects(windowed(horn(level)), [
    { id: 'spd', label: '测试攻速 +7', enabled: true, type: 'aspd', value: 7 },
  ]));
  const m = boundary.summary;
  assert.equal(m.aspd, 125);
  assert.equal(m.frames, 24);
  assert.deepEqual(phaseRounds(24), [14, 15]);
  assert.deepEqual(m.parts.map(part => part.attackRounds), [14, 15]);
  assert.equal(m.attackRounds, 29);
  close(m.totalDamage, 14 * finalAtkFor(level, false) + 15 * finalAtkFor(level, true));
});

test('即时首击保持连续节拍，跨阶段不重置间隔', () => {
  const level = 10;
  const result = run(windowed(horn(level), 24, 'immediate'));
  const m = result.summary;
  assert.equal(m.firstHit, 'immediate');
  assert.deepEqual(m.parts.map(part => part.attackRounds), [15, 14]);
  assert.equal(m.attackRounds, 29);
  assert.equal(m.hitCount, 29);
  close(m.totalDamage, 15 * finalAtkFor(level, false) + 14 * finalAtkFor(level, true));
  const normalRow = result.executions.find(row => row.name.includes('普通阶段'));
  const overloadRow = result.executions.find(row => row.name.includes('过载阶段'));
  assert.ok(normalRow && overloadRow);
  close(normalRow.total, 15 * finalAtkFor(level, false));
  close(overloadRow.total, 14 * finalAtkFor(level, true));
});

test('攻速变化同步改变两阶段轮数与伤害', () => {
  const level = 10;
  const state = withEffects(windowed(horn(level)), [
    { id: 'spd', label: '测试攻速 +12', enabled: true, type: 'aspd', value: 12 },
  ]);
  const result = run(state);
  const m = result.summary;
  assert.equal(m.aspd, 130);
  assert.equal(m.frames, 23);
  assert.deepEqual(phaseRounds(23), [15, 16]);
  assert.deepEqual(m.parts.map(part => part.attackRounds), [15, 16]);
  assert.equal(m.attackRounds, 31);
  close(m.totalDamage, 15 * finalAtkFor(level, false) + 16 * finalAtkFor(level, true));
});

test('攻防与最终减伤：两阶段分别扣防、保底并乘减伤', () => {
  const level = 10;
  const base = withEffects(windowed(horn(level)), [
    { id: 'atk', label: '测试加攻 +30%', enabled: true, type: 'atkPct', value: 30 },
  ]);
  const normalAtk = BASE_ATK * (1 + TALENT_ATK_PCT / 100 + NORMAL_ATK_PCT[level - 1] / 100 + 30 / 100);
  const overloadAtk = BASE_ATK * (1 + TALENT_ATK_PCT / 100 + OVERLOAD_ATK_PCT[level - 1] / 100 + 30 / 100);

  const armored = run(withEnemy(base, { defense: 500 })).summary;
  close(armored.finalAtk, normalAtk);
  close(armored.parts[0].finalAtk, normalAtk);
  close(armored.parts[1].finalAtk, overloadAtk);
  close(armored.parts[0].roundDamage, normalAtk - 500);
  close(armored.parts[1].roundDamage, overloadAtk - 500);
  close(armored.totalDamage, 14 * ((normalAtk - 500) + (overloadAtk - 500)));

  const guarded = run(withEnemy(base, { defense: 9999 })).summary;
  close(guarded.parts[0].roundDamage, normalAtk * 0.05);
  close(guarded.parts[1].roundDamage, overloadAtk * 0.05);
  close(guarded.totalDamage, 14 * (normalAtk * 0.05 + overloadAtk * 0.05));

  const reduced = run(withEnemy(base, { defense: 500, damageReduction: 20 })).summary;
  close(reduced.parts[0].roundDamage, (normalAtk - 500) * 0.8);
  close(reduced.parts[1].roundDamage, (overloadAtk - 500) * 0.8);
  close(reduced.totalDamage, 14 * ((normalAtk - 500) * 0.8 + (overloadAtk - 500) * 0.8));
});

test('限伤：模式最终伤害钩子分别作用于两阶段', () => {
  const plan = {
    facts: {
      baseAttack: 1000, baseInterval: 1, measure: 'window', windowDuration: 4, firstHit: 'immediate',
      damageType: 'physical',
      composition: {
        type: 'overload', splitRatio: 0.5, timing: 'continuous', duration: 4,
        parts: [
          { id: 'normal', name: '普通阶段', atk: 0, scale: 1, hits: 1 },
          { id: 'overload', name: '过载阶段', atk: 100, scale: 1, hits: 1 },
        ],
      },
    },
    effects: [],
    hooks: { afterFinalDamage: [{ id: 'cap', label: '限伤 1500', run: value => Math.min(value, 1500) }] },
  };
  const result = evaluatePlan(plan);
  const m = result.summary;
  assert.deepEqual(m.parts.map(part => part.attackRounds), [2, 2]);
  close(m.parts[0].finalAtk, 1000);
  close(m.parts[1].finalAtk, 2000);
  close(m.parts[0].roundDamage, 1000);
  close(m.parts[1].roundDamage, 1500);
  close(m.parts[0].totalDamage, 2000);
  close(m.parts[1].totalDamage, 3000);
  close(m.totalDamage, 5000);
  close(m.dps, 1250);
  assert.equal(result.executions.length, 2);
  assert.ok(result.executions.every(row => row.name.includes('普通阶段') || row.name.includes('过载阶段')));
});

test('引擎 composition：倍率比值追加主击倍率，后段段数覆盖并保留相同用户段数', () => {
  const baseFacts = {
    baseAttack: 100, baseInterval: 1, measure: 'window', windowDuration: 4, firstHit: 'immediate',
    damageType: 'physical',
  };
  const overloadPlan = (normalHits, overloadHits, factsHits) => ({
    facts: {
      ...baseFacts,
      hitsPerAttack: factsHits,
      composition: {
        type: 'overload', splitRatio: 0.5, timing: 'continuous', duration: 4,
        parts: [
          { id: 'normal', name: '普通阶段', atk: 0, scale: 1, hits: normalHits },
          { id: 'overload', name: '过载阶段', atk: 0, scale: 2, hits: overloadHits },
        ],
      },
    },
    effects: [],
  });

  const overridden = evaluatePlan(overloadPlan(1, 3, 1));
  assert.deepEqual(overridden.summary.parts.map(part => part.attackRounds), [2, 2]);
  assert.deepEqual(overridden.summary.parts.map(part => part.hitCount), [2, 6]);
  close(overridden.summary.parts[0].finalAtk, 100);
  close(overridden.summary.parts[1].finalAtk, 100);
  close(overridden.summary.parts[0].roundDamage, 100);
  close(overridden.summary.parts[1].roundDamage, 600);
  close(overridden.summary.totalDamage, 1400);
  assert.equal(overridden.summary.hitCount, 8);
  const overloadRow = overridden.executions.find(row => row.name.includes('过载阶段'));
  assert.ok(overloadRow);
  assert.equal(overloadRow.expectedCount, 6);
  close(overloadRow.singleDamage, 200);
  close(overloadRow.total, 1200);

  const inherited = evaluatePlan(overloadPlan(1, 1, 2));
  assert.equal(inherited.summary.hitsPerAttack, 2);
  assert.deepEqual(inherited.summary.parts.map(part => part.attackRounds), [2, 2]);
  assert.deepEqual(inherited.summary.parts.map(part => part.hitCount), [4, 4]);
  close(inherited.summary.parts[0].roundDamage, 200);
  close(inherited.summary.parts[1].roundDamage, 400);
  close(inherited.summary.totalDamage, 1200);
  assert.equal(inherited.summary.hitCount, 8);
});

test('过载组合：固定独立次数只计普通阶段一次', () => {
  const result = evaluatePlan({
    facts: {
      baseAttack: 100, baseInterval: 1, measure: 'window', windowDuration: 4, firstHit: 'immediate',
      damageType: 'physical',
      composition: {
        type: 'overload', splitRatio: 0.5, timing: 'continuous', duration: 4,
        parts: [
          { id: 'normal', name: '普通阶段', atk: 0, scale: 1, hits: 1 },
          { id: 'overload', name: '过载阶段', atk: 0, scale: 1, hits: 1 },
        ],
      },
    },
    effects: [],
    damageComponents: [{
      id: 'fixed', name: '固定独立伤害', kind: 'additional', damageType: 'physical',
      base: { ref: 'finalAtk', scale: 0.5 }, trigger: { type: 'explicitCount', count: 3 },
    }],
  });
  const m = result.summary;
  close(m.parts[0].totalDamage, 350);
  close(m.parts[1].totalDamage, 200);
  close(m.totalDamage, 550);
  const rows = result.executions.filter(row => row.id.endsWith('-fixed'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'normal-fixed');
  assert.equal(rows[0].expectedCount, 3);
  close(rows[0].total, 150);
});

test('过载组合：跨界限时附伤按全局轮次，timeline 末尾累计等于总伤', () => {
  const result = evaluatePlan({
    facts: {
      baseAttack: 100, baseInterval: 1, measure: 'window', windowDuration: 6, firstHit: 'immediate',
      damageType: 'physical',
      composition: {
        type: 'overload', splitRatio: 0.5, timing: 'continuous', duration: 6,
        parts: [
          { id: 'normal', name: '普通阶段', atk: 0, scale: 1, hits: 1 },
          { id: 'overload', name: '过载阶段', atk: 0, scale: 1, hits: 1 },
        ],
      },
    },
    effects: [],
    damageComponents: [{
      id: 'timed', name: '限时附伤', kind: 'additional', damageType: 'physical',
      base: { ref: 'finalAtk', scale: 0.5 }, trigger: { type: 'onAttack' }, duration: 4.5,
    }],
  });
  const m = result.summary;
  assert.deepEqual(m.parts.map(part => part.attackRounds), [3, 3]);
  close(m.parts[0].totalDamage, 450);
  close(m.parts[1].totalDamage, 400);
  close(m.totalDamage, 850);
  const timed = result.executions.filter(row => row.id.endsWith('-timed'));
  assert.deepEqual(timed.map(row => [row.id, row.expectedCount, row.total]), [
    ['normal-timed', 3, 150], ['overload-timed', 2, 100],
  ]);
  assert.ok(m.samples);
  assert.equal(m.samples.count, 6);
  close(m.samples.totals.at(-1), m.totalDamage);
});

test('过载组合拒绝非法切分', () => {
  const baseFacts = {
    baseAttack: 100, baseInterval: 1, measure: 'window', windowDuration: 4,
    firstHit: 'immediate', damageType: 'physical',
  };
  const parts = [
    { id: 'normal', name: '普通阶段', atk: 0, scale: 1, hits: 1 },
    { id: 'overload', name: '过载阶段', atk: 0, scale: 1, hits: 1 },
  ];
  const compositions = [
    { type: 'overload', splitRatio: 0.4, timing: 'continuous', duration: 4, parts },
    { type: 'overload', splitRatio: 0.6, timing: 'continuous', duration: 4, parts },
    {
      type: 'overload', splitRatio: 0.4, timing: 'waves', duration: 4, repeatScale: 0.15,
      parts: parts.map((part, index) => ({ ...part, intervalFrames: index ? 60 : 80 })),
    },
  ];
  for (const composition of compositions) {
    assert.throws(() => evaluatePlan({ facts: { ...baseFacts, composition }, effects: [] }), /splitRatio|切分/);
  }
});

test('维什戴尔 S2：continuous 过载 8+9 轮、44 主击，过载仅切换主击倍率', () => {
  const result = run(wisdel());
  assert.equal(result.ok, true);
  const composition = result.facts.composition;
  assert.equal(composition.type, 'overload');
  assert.equal(composition.timing, 'continuous');
  assert.equal(composition.splitRatio, 0.5);
  assert.equal(composition.duration, 25);
  assert.deepEqual(composition.parts.map(part => ({
    id: part.id, name: part.name, atk: part.atk, scale: part.scale, hits: part.hits,
  })), [
    { id: 'normal', name: '普通阶段', atk: 35, scale: 1, hits: 1 },
    { id: 'overload', name: '过载阶段', atk: 35, scale: 0.8, hits: 4 },
  ]);
  const m = result.summary;
  assert.equal(m.frames, 42);
  assert.deepEqual(m.parts.map(part => part.attackRounds), [8, 9]);
  assert.deepEqual(m.parts.map(part => part.hitCount), [8, 36]);
  assert.equal(m.hitCount, 44);
  close(m.totalDamage, m.parts[0].totalDamage + m.parts[1].totalDamage);
  const normalShock = result.executions.find(row => row.id === 'normal-wisdel-aftershock');
  const overloadShock = result.executions.find(row => row.id === 'overload-wisdel-aftershock');
  assert.ok(normalShock && overloadShock);
  assert.equal(normalShock.expectedCount, 8);
  assert.equal(overloadShock.expectedCount, 36);
  close(normalShock.singleDamage, overloadShock.singleDamage);
  const overloadPrimary = result.executions.find(row => row.id === 'overload-primary');
  assert.ok(overloadPrimary);
  assert.equal(overloadPrimary.expectedCount, 36);
  const overloadBomb = result.executions.find(row => row.id === 'overload-wisdel-bomb');
  assert.ok(overloadBomb);
  close(overloadBomb.expectedCount, 36 * 0.15);
  assert.ok(m.samples);
  close(m.samples.totals.at(-1), m.totalDamage);
});

test('塔露拉 S3 波次组合：默认/立即波数、缩短与延长窗口上限及足迹独立次数', () => {
  const base = setTalentInput(talulah(), 'char_4247_oxi:talent:2:ticks', 0);
  const full = run(base);
  const composition = full.facts.composition;
  assert.equal(composition.timing, 'waves');
  assert.equal(composition.duration, 36);
  assert.equal(composition.repeatScale, 0.15);
  assert.deepEqual(composition.parts.map(part => ({
    id: part.id, name: part.name, atk: part.atk, scale: part.scale,
    hits: part.hits, intervalFrames: part.intervalFrames,
  })), [
    { id: 'normal', name: '普通阶段', atk: 140, scale: 2.5, hits: 1, intervalFrames: 80 },
    { id: 'overload', name: '过载阶段', atk: 140, scale: 2.5, hits: 1, intervalFrames: 60 },
  ]);
  assert.deepEqual(full.facts.waveCounts, { normal: 6, overload: 8, normalExtra: 0, overloadExtra: 0 });
  assert.deepEqual(full.summary.parts.map(part => part.attackRounds), [6, 8]);
  assert.deepEqual(full.summary.parts.map(part => part.hitCount), [6, 8]);
  assert.deepEqual(full.summary.parts.map(part => part.duration), [18, 18]);
  assert.equal(full.summary.damageType, 'arts');

  const immediate = run(windowed(base, 36, 'immediate'));
  assert.deepEqual(immediate.facts.waveCounts, { normal: 7, overload: 9, normalExtra: 0, overloadExtra: 0 });
  assert.deepEqual(immediate.summary.parts.map(part => part.attackRounds), [7, 9]);

  const burning = run(setTalentInput(base, 'char_4247_oxi:skill:sk3:burningBurst', true));
  assert.equal(burning.summary.damageType, 'elemental');
  assert.equal(burning.facts.composition.timing, 'waves');

  const shortBase = windowed(base, 12);
  const short = run(shortBase);
  assert.deepEqual(short.facts.waveCounts, { normal: 4, overload: 0, normalExtra: 0, overloadExtra: 0 });
  assert.deepEqual(short.summary.parts.map(part => part.attackRounds), [4, 0]);
  assert.deepEqual(short.summary.parts.map(part => part.hitCount), [4, 0]);
  assert.deepEqual(short.summary.parts.map(part => part.duration), [12, 0]);
  const shortCapped = run([
    ['normalWaves', 9], ['overloadWaves', 9], ['normalExtra', 999], ['overloadExtra', 999],
  ].reduce((state, [key, value]) => (
    setTalentInput(state, `char_4247_oxi:skill:sk3:${key}`, value)
  ), shortBase));
  assert.deepEqual(shortCapped.facts.waveCounts, { normal: 5, overload: 0, normalExtra: 20, overloadExtra: 0 });
  assert.deepEqual(shortCapped.summary.parts.map(part => part.hitCount), [25, 0]);
  assert.equal(shortCapped.summary.windowDuration, 12);

  const longBase = windowed(base, 48);
  const long = run(longBase);
  assert.deepEqual(long.facts.waveCounts, { normal: 6, overload: 8, normalExtra: 0, overloadExtra: 0 });
  assert.deepEqual(long.summary.parts.map(part => part.duration), [18, 18]);
  assert.equal(long.summary.windowDuration, 36);
  const longCapped = run([
    ['normalWaves', 99], ['overloadWaves', 99], ['normalExtra', 999], ['overloadExtra', 999],
  ].reduce((state, [key, value]) => (
    setTalentInput(state, `char_4247_oxi:skill:sk3:${key}`, value)
  ), longBase));
  assert.deepEqual(longCapped.facts.waveCounts, { normal: 7, overload: 9, normalExtra: 28, overloadExtra: 108 });
  assert.deepEqual(longCapped.summary.parts.map(part => part.hitCount), [35, 117]);
  assert.equal(longCapped.summary.hitCount, 152);

  const footprint = run(setTalentInput(talulah(), 'char_4247_oxi:talent:2:ticks', 3));
  const footRows = footprint.executions.filter(row => row.id.includes('oxi-flame-footprint'));
  assert.equal(footRows.length, 1);
  assert.equal(footRows[0].id, 'normal-oxi-flame-footprint');
  assert.equal(footRows[0].expectedCount, 3);
  assert.ok(footRows[0].total > 0);
});

test('曲线按整窗 DPS 输出并对两阶段防御单调', () => {
  const level = 10;
  const state = withEnemy(windowed(horn(level)), { defense: 500 });
  const result = calculate(state, { adapter: standardAdapter, withCurve: true });
  const curve = result.resistanceCurve;
  const m = result.summary;
  assert.ok(curve);
  assert.equal(curve.damageType, 'physical');
  assert.equal(curve.axisKey, 'defense');
  assert.equal(curve.maxX, 3000);
  assert.equal(curve.points.length, 41);
  assert.equal(curve.currentX, 500);
  assert.equal(curve.currentInRange, true);
  assert.equal(curve.metricLabel, '技能 DPS');
  assert.equal(result.skillOutput.dpsLabel, '技能 DPS');

  const expectedDps = defense => {
    const hit = atk => Math.max(atk - defense, atk * 0.05);
    return (14 * hit(finalAtkFor(level, false)) + 14 * hit(finalAtkFor(level, true))) / 24;
  };
  close(curve.currentY, m.dps);
  close(m.dps, expectedDps(500));
  close(curve.baselineY, expectedDps(0));
  const point = curve.points.find(item => item.x === 750);
  assert.ok(point);
  close(point.y, expectedDps(750));
  close(curve.points.at(-1).y, expectedDps(3000));
  for (let index = 1; index < curve.points.length; index += 1) {
    assert.ok(curve.points[index].y <= curve.points[index - 1].y + 1e-9);
  }
});

test('分享回读与 overload-v1 能力声明', () => {
  const state = windowed(horn(10));
  const raw = JSON.parse(Buffer.from(encodeState(state), 'base64url').toString('utf8'));
  assert.equal(raw.skill.id, 'sk3');
  assert.ok(raw.requiredFeatures.includes('overload-v1'));
  const restored = readStoredState(raw);
  assert.ok(restored.state);
  assert.equal(restored.state.skill.id, 'sk3');
  assert.equal(restored.state.skill.measure, 'window');
  close(run(restored.state).summary.totalDamage, 63378);

  const earlyRaw = JSON.parse(Buffer.from(encodeState(windowed(horn(10), 18)), 'base64url').toString('utf8'));
  assert.ok(earlyRaw.requiredFeatures.includes('overload-v1'));
  const early = readStoredState(earlyRaw);
  assert.ok(early.state);
  close(run(early.state).summary.totalDamage, 45068.8);

  const hit = { ...state, skill: { ...state.skill, measure: 'hit' } };
  const hitRaw = JSON.parse(Buffer.from(encodeState(hit), 'base64url').toString('utf8'));
  assert.ok(!hitRaw.requiredFeatures.includes('overload-v1'));

  const sk1 = setSkillLevelSelection(
    setSkillSelection(setOperatorSelection(createInitialState(), 'char_4039_horn'), 'sk1'), 10);
  const sk1Raw = JSON.parse(Buffer.from(encodeState(sk1), 'base64url').toString('utf8'));
  assert.ok(!sk1Raw.requiredFeatures.includes('overload-v1'));

  const tampered = JSON.parse(JSON.stringify(raw));
  tampered.requiredFeatures = tampered.requiredFeatures.filter(key => key !== 'overload-v1');
  assert.equal(readStoredState(tampered).state, null);
});

test('trace 与按轮附伤按阶段独立追溯', () => {
  const level = 10;
  const base = run(windowed(horn(level)));
  const steps = calculationSteps(base);
  assert.ok(steps.length > 0);
  const traceText = JSON.stringify(steps);
  assert.match(traceText, /普通阶段/);
  assert.match(traceText, /过载阶段/);
  assert.doesNotMatch(traceText, /NaN|Infinity/);
  assert.ok(steps.some(step =>
    Number.isFinite(step.value) && Math.abs(step.value - base.summary.totalDamage) <= 1e-6));

  const extra = run(withEffects(windowed(horn(level)), [
    { id: 'extra', label: '每轮真伤', enabled: true, type: 'extra_true_onAttack_fixed', value: 100 },
  ]));
  const m = extra.summary;
  close(m.totalDamage, 66178);
  close(m.dps, 66178 / 24);
  assert.equal(extra.executions.length, 4);
  for (const row of extra.executions) {
    assert.ok(row.name.includes('普通阶段') || row.name.includes('过载阶段'), row.name);
  }
  const extraRows = extra.executions.filter(row => Math.abs(row.total - 1400) <= 1e-6);
  assert.equal(extraRows.length, 2);
  assert.ok(extraRows.some(row => row.name.includes('普通阶段')));
  assert.ok(extraRows.some(row => row.name.includes('过载阶段')));
  for (const row of extraRows) {
    assert.equal(row.expectedCount, 14);
    close(row.singleDamage, 100);
  }
  const extraTrace = JSON.stringify(calculationSteps(extra));
  assert.match(extraTrace, /每轮真伤/);
  assert.match(extraTrace, /普通阶段/);
  assert.match(extraTrace, /过载阶段/);
});
