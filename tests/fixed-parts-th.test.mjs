import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { encodeState, decodeState, readStoredState } from '../src/runtime/application/share.js';
import { renderSkillCard } from '../src/runtime/ui/skill-card.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const close = (actual, expected, label = '') =>
  assert.ok(Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
    `${label}${actual} != ${expected}`);
const run = (state, withCurve = false) => calculate(state, { adapter: standardAdapter, withCurve });
const rawOf = state => JSON.parse(Buffer.from(encodeState(state), 'base64url').toString('utf8'));
const roundsFor = (seconds, frames, firstHit = 'after', fps = 30) =>
  Math.max(0, Math.ceil(seconds * fps / frames - 1e-9) - (firstHit === 'immediate' ? 0 : 1));
const rowsEnding = (result, suffix) =>
  result.executions.filter(row => row.id === suffix || row.id.endsWith(`-${suffix}`));
const partRows = (result, partId) => result.executions.filter(row => row.partId === partId);
const primaryRow = (result, partId) => {
  const rows = partId ? partRows(result, partId) : result.executions;
  const row = rows.find(item => item.id === 'primary' || item.id.endsWith('-primary'));
  assert.ok(row, `${partId ?? 'default'} primary row`);
  return row;
};

// ---------------------------------------------------------------- 塔露拉 S2
const OXI_ID = 'char_4247_oxi';
const OXI_ATK = 965;
const OXI_DAMAGE_SCALE = 1.15;
const OXI_FOOTPRINT_SCALE = 0.12;
const OXI_LAYER_ATK = [30, 32, 35, 37, 40, 43, 47, 50, 55, 60];
const OXI_OPEN_SCALE = [1.4, 1.5, 1.6, 1.7, 1.9, 2.1, 2.3, 2.5, 2.7, 3];
const OXI_MAX_STACKS = 'char_4247_oxi:skill:sk2:maxStacks';
const OXI_IDLE_RAMP = 'char_4247_oxi:talent:1:idleRamp';
const OXI_TICKS = 'char_4247_oxi:talent:2:ticks';

function oxiState(level = 10, {
  maxStacks = true, idleRamp = true, ticks, measure = 'window',
  firstHit = 'after', windowDuration, effects = [],
} = {}) {
  let state = setSkillLevelSelection(
    setSkillSelection(setOperatorSelection(createInitialState(), OXI_ID), 'sk2'), level);
  state = setTalentInput(state, OXI_IDLE_RAMP, idleRamp);
  state = setTalentInput(state, OXI_MAX_STACKS, maxStacks);
  if (ticks !== undefined) state = setTalentInput(state, OXI_TICKS, ticks);
  if (measure !== 'window') state = { ...state, skill: { ...state.skill, measure } };
  if (firstHit !== 'after' || windowDuration !== undefined) {
    state = {
      ...state,
      skill: {
        ...state.skill,
        ...(firstHit !== 'after' ? { firstHit } : {}),
        ...(windowDuration !== undefined ? { windowDuration } : {}),
      },
    };
  }
  if (effects.length) state = { ...state, offense: { ...state.offense, effects: [...(state.offense.effects ?? []), ...effects] } };
  return state;
}

function oxiExpected(level, {
  maxStacks, rounds, ticks = 10, atkBonusPct = 0, resistance = 0,
}) {
  const per = OXI_LAYER_ATK[level - 1];
  const openScale = OXI_OPEN_SCALE[level - 1];
  const openLayers = maxStacks ? 4 : 0;
  const windowLayers = maxStacks ? 5 : 1;
  const openAtk = OXI_ATK * (1 + (openLayers * per + atkBonusPct) / 100);
  const windowAtk = OXI_ATK * (1 + (windowLayers * per + atkBonusPct) / 100);
  const factor = Math.max(1 - resistance / 100, 0.05);
  const openHit = openAtk * openScale * OXI_DAMAGE_SCALE * factor;
  const windowHit = windowAtk * OXI_DAMAGE_SCALE * factor;
  const footprintTick = windowAtk * OXI_FOOTPRINT_SCALE * OXI_DAMAGE_SCALE * factor;
  const footprint = ticks * footprintTick;
  const windowTotal = rounds * windowHit + footprint;
  return {
    openAtk, windowAtk, openHit, windowHit, footprintTick, footprint,
    windowTotal, total: openHit + windowTotal,
  };
}

test('塔露拉 S2 十档单独手算：965 基础、1.15 法伤倍率、4+1/0+1 层与足迹仅一次', () => {
  for (let level = 1; level <= 10; level += 1) {
    for (const maxStacks of [true, false]) {
      const state = oxiState(level, { maxStacks });
      const result = run(state);
      assert.equal(result.ok, true, `Lv${level} ${maxStacks}`);
      const m = result.summary;
      const composition = result.facts.composition;
      assert.equal(composition.type, 'fixed', `Lv${level}`);
      assert.equal(composition.duration, 5, `Lv${level}`);
      assert.deepEqual(composition.parts.map(part => ({
        id: part.id, name: part.name, atk: part.atk, scale: part.scale, hits: part.hits, damageType: part.damageType,
      })), [
        { id: 'open', name: '受击反击', atk: 0, scale: OXI_OPEN_SCALE[level - 1], hits: 1, damageType: 'arts' },
        { id: 'window', name: '阻挡普攻', atk: OXI_LAYER_ATK[level - 1], scale: 1, hits: 1, damageType: 'arts' },
      ], `Lv${level} ${maxStacks} 分段`);

      const frames = m.frames;
      assert.ok(Number.isInteger(frames) && frames > 0, `Lv${level} frames`);
      const rounds = roundsFor(5, frames, 'after', m.fps ?? 30);
      const expected = oxiExpected(level, { maxStacks, rounds });
      assert.equal(m.measure, 'window', `Lv${level}`);
      assert.equal(m.attackRounds, rounds, `Lv${level} 普通轮数`);
      assert.equal(m.hitCount, 1 + rounds, `Lv${level} 主命中`);
      close(m.totalDamage, expected.total, `Lv${level} ${maxStacks} 总伤 `);
      assert.equal(m.dps, null, `Lv${level} 含开场 dps`);
      close(m.primary.value, expected.total, `Lv${level} 主指标 `);

      assert.deepEqual(m.parts.map(part => part.id), ['open', 'window'], `Lv${level}`);
      assert.ok(m.parts.every(part => part.damageType === 'arts'), `Lv${level} 伤害类型`);
      const [openPart, windowPart] = m.parts;
      assert.equal(openPart.hitCount, 1, `Lv${level} 开场命中`);
      assert.equal(windowPart.hitCount, rounds, `Lv${level} 持续命中`);
      assert.equal(windowPart.duration, 5, `Lv${level} 持续秒数`);
      assert.equal(windowPart.attackRounds, rounds, `Lv${level} 持续轮数`);
      close(openPart.finalAtk, expected.openAtk, `Lv${level} 反击攻击 `);
      close(windowPart.finalAtk, expected.windowAtk, `Lv${level} 普攻攻击 `);
      close(openPart.totalDamage, expected.openHit, `Lv${level} 反击伤害 `);
      close(windowPart.totalDamage, expected.windowTotal, `Lv${level} 普攻段伤害 `);
      close(windowPart.dps, expected.windowTotal / 5, `Lv${level} 普攻段 DPS `);

      const openPrimary = primaryRow(result, 'open');
      assert.equal(openPrimary.expectedCount, 1, `Lv${level} 反击次数`);
      close(openPrimary.singleDamage, expected.openHit, `Lv${level} 反击单次 `);
      close(openPrimary.total, expected.openHit, `Lv${level} 反击合计 `);
      const windowPrimary = primaryRow(result, 'window');
      assert.equal(windowPrimary.expectedCount, rounds, `Lv${level} 普攻次数`);
      close(windowPrimary.singleDamage, expected.windowHit, `Lv${level} 普攻单次 `);
      close(windowPrimary.total, expected.windowHit * rounds, `Lv${level} 普攻主击合计 `);

      const footprintRows = rowsEnding(result, 'oxi-flame-footprint');
      assert.equal(footprintRows.length, 1, `Lv${level} 足迹仅一行`);
      assert.equal(footprintRows[0].partId, 'window', `Lv${level} 足迹归属`);
      assert.equal(footprintRows[0].trigger, 'explicitCount', `Lv${level} 足迹独立次数`);
      assert.equal(footprintRows[0].expectedCount, 10, `Lv${level} 足迹 10 跳`);
      close(footprintRows[0].singleDamage, expected.footprintTick, `Lv${level} 足迹单跳 `);
      close(footprintRows[0].total, expected.footprint, `Lv${level} 足迹合计 `);
      close(result.executions.reduce((sum, row) => sum + row.total, 0), expected.total, `Lv${level} 分项合计 `);
    }
  }
});

test('塔露拉 S2 秒边界、立即首击、足迹跳数、外部增益、抗性与限伤', () => {
  const state = oxiState(10, { maxStacks: true });
  const base = run(state);
  const frames = base.summary.frames;
  const fps = base.summary.fps ?? 30;
  const rounds = roundsFor(5, frames, 'after', fps);
  const expected = oxiExpected(10, { maxStacks: true, rounds });
  assert.equal(base.summary.attackRounds, rounds);

  const immediateRounds = roundsFor(5, frames, 'immediate', fps);
  const immediate = run(oxiState(10, { maxStacks: true, firstHit: 'immediate' }));
  assert.equal(immediate.summary.attackRounds, immediateRounds);
  assert.equal(immediate.summary.attackRounds, rounds + 1);
  assert.equal(immediate.summary.hitCount, 1 + immediateRounds);
  close(immediate.summary.totalDamage,
    oxiExpected(10, { maxStacks: true, rounds: immediateRounds }).total, '立即首击总伤 ');

  // 恰好落在窗口末端（两倍间隔）的攻击不计入，左闭右开。
  const boundarySeconds = 2 * frames / fps;
  assert.ok(boundarySeconds <= 5, '边界秒数在技能时长内');
  const boundary = run(oxiState(10, { maxStacks: true, windowDuration: boundarySeconds }));
  assert.equal(boundary.summary.attackRounds, 1, '末端命中不计');
  assert.deepEqual(boundary.summary.parts.map(part => part.id), ['open', 'window']);
  assert.equal(boundary.summary.parts.find(part => part.id === 'window').attackRounds, 1);
  const boundaryImmediate = run(oxiState(10, {
    maxStacks: true, windowDuration: boundarySeconds, firstHit: 'immediate',
  }));
  assert.equal(boundaryImmediate.summary.attackRounds, 2, '立即首击末端不计');
  close(boundary.summary.totalDamage,
    oxiExpected(10, { maxStacks: true, rounds: 1 }).total, '边界总伤 ');
  close(boundaryImmediate.summary.totalDamage,
    oxiExpected(10, { maxStacks: true, rounds: 2 }).total, '边界立即总伤 ');

  const threeTicks = run(oxiState(10, { maxStacks: true, ticks: 3 }));
  const threeExpected = oxiExpected(10, { maxStacks: true, rounds, ticks: 3 });
  close(threeTicks.summary.totalDamage, threeExpected.total, '3 跳总伤 ');
  const threeRow = rowsEnding(threeTicks, 'oxi-flame-footprint');
  assert.equal(threeRow.length, 1);
  assert.equal(threeRow[0].expectedCount, 3);
  close(threeRow[0].total, threeExpected.footprint, '3 跳合计 ');

  const noFootprint = run(oxiState(10, { maxStacks: true, ticks: 0 }));
  const noFootprintExpected = oxiExpected(10, { maxStacks: true, rounds, ticks: 0 });
  close(noFootprint.summary.totalDamage, noFootprintExpected.total, '0 跳总伤 ');
  assert.equal(rowsEnding(noFootprint, 'oxi-flame-footprint').length, 0, '0 跳不计足迹');

  // 外部加攻 +30%，敌方法抗 30 与 100 保底分别独立结算。
  const buffed = run({ ...oxiState(10, { maxStacks: true, effects: [
    { id: 'atk', label: '测试加攻 +30%', enabled: true, type: 'atkPct', value: 30 },
  ] }), enemy: { ...state.enemy, resistance: 30 } });
  const buffedExpected = oxiExpected(10, {
    maxStacks: true, rounds, atkBonusPct: 30, resistance: 30,
  });
  close(buffed.summary.totalDamage, buffedExpected.total, '外部加攻/法抗总伤 ');
  const buffedParts = Object.fromEntries(buffed.summary.parts.map(part => [part.id, part]));
  close(buffedParts.open.totalDamage, buffedExpected.openHit, '反击法抗 ');
  close(buffedParts.window.totalDamage, buffedExpected.windowTotal, '普攻法抗/足迹 ');

  const floor = run({ ...state, enemy: { ...state.enemy, resistance: 100 } });
  const floorExpected = oxiExpected(10, { maxStacks: true, rounds, resistance: 100 });
  close(floor.summary.totalDamage, floorExpected.total, '法抗 100 保底总伤 ');

  // 限伤钩子按段独立作用于每次命中，足迹独立次数不被乘轮数。
  const capAdapter = { ...standardAdapter,
    evaluate: () => ({ effects: [], hooks: { afterFinalDamage: [{ id: 'cap', label: '限伤 1000', run: value => Math.min(value, 1000) }] } }) };
  const capped = calculate(oxiState(10, { maxStacks: false }), { adapter: capAdapter });
  const cappedExpected = oxiExpected(10, { maxStacks: false, rounds });
  const cappedOpen = Math.min(cappedExpected.openHit, 1000);
  const cappedWindow = Math.min(cappedExpected.windowHit, 1000);
  const cappedTick = Math.min(cappedExpected.footprintTick, 1000);
  close(capped.summary.totalDamage, cappedOpen + cappedWindow * rounds + cappedTick * 10, '限伤分段合计 ');
  close(capped.summary.parts.find(part => part.id === 'open').totalDamage, cappedOpen, '限伤开场 ');
  close(capped.summary.parts.find(part => part.id === 'window').totalDamage,
    cappedWindow * rounds + cappedTick * 10, '限伤普攻段 ');
});

test('塔露拉 S2 原 hit 模式保留、分享恢复与曲线', () => {
  const hit = run(oxiState(10, { maxStacks: true, measure: 'hit' }));
  assert.equal(hit.facts.composition, undefined, 'hit 无组合');
  assert.equal(hit.facts.closeAt, undefined, 'hit 无 closeAt');
  assert.equal(hit.summary.measure, 'hit');
  assert.equal(hit.summary.parts, undefined);
  assert.equal(hit.summary.totalDamage, null);
  close(hit.summary.roundDamage, 9765.8, 'hit 原单击保留 ');
  const hitPrimary = primaryRow(hit);
  assert.equal(hitPrimary.expectedCount, 1);
  const hitFootprint = rowsEnding(hit, 'oxi-flame-footprint');
  assert.equal(hitFootprint.length, 1);
  assert.equal(hitFootprint[0].expectedCount, 10);
  const hitRaw = rawOf(oxiState(10, { maxStacks: true, measure: 'hit' }));
  assert.ok(!hitRaw.requiredFeatures.includes('fixed-parts-v1'), 'hit 不声明固定分段');

  const sharedState = oxiState(10, { maxStacks: false, ticks: 3 });
  const raw = rawOf(sharedState);
  assert.ok(raw.requiredFeatures.includes('fixed-parts-v1'), '窗口声明固定分段');
  const restored = decodeState(encodeState(sharedState));
  assert.ok(restored);
  assert.equal(restored.talentInputs[OXI_MAX_STACKS], false);
  assert.equal(restored.talentInputs[OXI_TICKS], 3);
  close(run(restored).summary.totalDamage, run(sharedState).summary.totalDamage, '分享恢复总伤 ');
  const tampered = JSON.parse(JSON.stringify(raw));
  tampered.requiredFeatures = tampered.requiredFeatures.filter(key => key !== 'fixed-parts-v1');
  assert.equal(readStoredState(tampered).state, null, '缺少固定分段能力被拒绝');

  const curveState = { ...oxiState(10, { maxStacks: true }), enemy: {
    ...oxiState(10, { maxStacks: true }).enemy, resistance: 20,
  } };
  const curved = run(curveState, true);
  const curve = curved.resistanceCurve;
  const curveFrames = curved.summary.frames;
  const curveRounds = roundsFor(5, curveFrames, 'after', curved.summary.fps ?? 30);
  const baseline = oxiExpected(10, { maxStacks: true, rounds: curveRounds }).total;
  assert.ok(curve, '塔露拉曲线缺失');
  assert.equal(curve.damageType, 'arts');
  assert.equal(curve.axisKey, 'resistance');
  assert.equal(curve.points.length, 41);
  assert.equal(curve.currentX, 20);
  close(curve.currentY, curved.summary.totalDamage, '曲线当前值 ');
  close(curved.summary.totalDamage, baseline * 0.8, '抗性 20 线性 ');
  close(curve.baselineY, baseline, '曲线基线 ');
  close(curve.points.at(-1).y, baseline * 0.5, '曲线法抗上限 ');
  for (let index = 1; index < curve.points.length; index += 1) {
    assert.ok(curve.points[index].y <= curve.points[index - 1].y + 1e-9, '曲线单调');
  }
});

// ---------------------------------------------------------------- 斩业星熊 S3
const HS_ID = 'char_1044_hsgma2';
const HS_MODULE = setModuleStageSelection(
  setModuleSelection(setOperatorSelection(createInitialState(), HS_ID), 'mod1'), 1);
const HS_NO_MODULE = setOperatorSelection(createInitialState(), HS_ID);
const HS_CLOSE_AT = 'char_1044_hsgma2:skill:sk3:closeAt';
const HS_ASTX_COUNT = 'char_1044_hsgma2:module:astx:explicitCount';
const HS_BASE_ATK = 722;
const HS_MODULE_ATK = 55;
const HS_ATK = HS_BASE_ATK + HS_MODULE_ATK;
const HS_TALENT_ATK = 0.35;
const HS_LEVEL_ATK = [120, 130, 140, 150, 160, 170, 180, 190, 210, 230];
const HS_FRAMES = 48;

function hsState(level = 10, closeAt, {
  measure = 'window', firstHit = 'after', windowDuration, explicitCount, effects = [],
  withModule = true,
} = {}) {
  let state = setSkillLevelSelection(
    setSkillSelection(withModule ? HS_MODULE : HS_NO_MODULE, 'sk3'), level);
  if (closeAt !== undefined) state = setTalentInput(state, HS_CLOSE_AT, closeAt);
  if (explicitCount !== undefined) state = setTalentInput(state, HS_ASTX_COUNT, explicitCount);
  if (measure !== 'window') state = { ...state, skill: { ...state.skill, measure } };
  if (firstHit !== 'after' || windowDuration !== undefined) {
    state = {
      ...state,
      skill: {
        ...state.skill,
        ...(firstHit !== 'after' ? { firstHit } : {}),
        ...(windowDuration !== undefined ? { windowDuration } : {}),
      },
    };
  }
  if (effects.length) state = { ...state, offense: { ...state.offense, effects: [...(state.offense.effects ?? []), ...effects] } };
  return state;
}

function hsExpected({
  level = 10, closeAt = 32, firstHit = 'after', windowDuration = 32,
  resistance = 0, atkBonusPct = 0, explicitCount = 1,
} = {}) {
  const atk = HS_ATK * (1 + HS_TALENT_ATK + HS_LEVEL_ATK[level - 1] / 100 + atkBonusPct / 100);
  const factor = Math.max(1 - resistance / 100, 0.05);
  const hit = atk * factor;
  const astxHit = hit * 0.1;
  const counter = explicitCount * astxHit;
  const segmented = closeAt < 32 && windowDuration >= closeAt;
  if (segmented) {
    const preRounds = roundsFor(closeAt, HS_FRAMES, firstHit);
    const afterRounds = roundsFor(11, HS_FRAMES, firstHit);
    const preHits = preRounds * 2;
    const afterHits = afterRounds * 4;
    const windowTotal = preHits * (hit + astxHit) + counter;
    const afterTotal = afterHits * (hit + astxHit);
    return {
      atk, hit, astxHit, counter, segmented,
      preRounds, afterRounds, preHits, afterHits,
      attackRounds: preRounds + afterRounds,
      hitCount: preHits + afterHits,
      windowTotal, afterTotal,
      total: windowTotal + afterTotal,
      duration: closeAt + 11,
    };
  }
  const rounds = roundsFor(windowDuration, HS_FRAMES, firstHit);
  const hits = rounds * 2;
  return {
    atk, hit, astxHit, counter, segmented,
    rounds, hits, attackRounds: rounds, hitCount: hits,
    total: hits * (hit + astxHit) + counter,
    duration: windowDuration,
  };
}

test('斩业星熊 S3 默认与 closeAt=32 不分段，保留原 32 秒二连窗口与 AST-X 单次反伤', () => {
  const atk = HS_ATK * (1 + HS_TALENT_ATK + HS_LEVEL_ATK[9] / 100);
  close(HS_BASE_ATK, 722, '无模组面板 ');
  close(HS_ATK, 777, '模组一级面板 ');
  close(atk, 2836.05, '模组一级最终攻击 ');
  const baseState = hsState(10);
  assert.equal(baseState.operator.moduleId, 'mod1', '默认装备 mod1');
  assert.equal(baseState.operator.moduleStage, 1, '模组 1 级');
  const base = run(baseState);
  const explicit32 = run(hsState(10, 32));
  close(base.summary.baseAttack, 777, '模组一级基础面板 ');
  for (const [label, result] of [['默认', base], ['closeAt=32', explicit32]]) {
    assert.equal(result.ok, true, label);
    assert.equal(result.facts.composition, undefined, `${label} 无组合`);
    assert.equal(result.facts.closeAt, undefined, `${label} 无 closeAt`);
    const m = result.summary;
    assert.equal(m.measure, 'window', label);
    assert.equal(m.windowDuration, 32, label);
    assert.equal(m.attackRounds, 19, label);
    assert.equal(m.hitCount, 38, label);
    assert.equal(m.parts, undefined, label);
    close(m.finalAtk, atk, `${label} 最终攻击 `);
    close(m.roundDamage, atk * 2.2, `${label} 每轮 `);
    close(m.totalDamage, atk * 41.9, `${label} 总伤 `);
    close(m.dps, atk * 41.9 / 32, `${label} DPS `);

    const attackRows = rowsEnding(result, 'astx-attack');
    assert.equal(attackRows.length, 1, `${label} 攻击附伤一行`);
    assert.equal(attackRows[0].expectedCount, 38, `${label} 攻击附伤按命中`);
    assert.equal(attackRows[0].trigger, 'onHit', label);
    close(attackRows[0].singleDamage, atk * 0.1, `${label} 攻击附伤单次 `);
    close(attackRows[0].total, atk * 0.1 * 38, `${label} 攻击附伤合计 `);
    const counterRows = rowsEnding(result, 'astx-counter');
    assert.equal(counterRows.length, 1, `${label} 受击反伤一行`);
    assert.equal(counterRows[0].expectedCount, 1, `${label} 受击一次`);
    assert.equal(counterRows[0].trigger, 'explicitCount', label);
    close(counterRows[0].total, atk * 0.1, `${label} 受击合计 `);
  }
  close(base.summary.totalDamage, explicit32.summary.totalDamage, 'closeAt=32 与原计算一致 ');
});

test('斩业星熊 S3 无模组专三默认基准：722×3.65=2635.3、38 击 100141.4', () => {
  const base = run(hsState(10, undefined, { withModule: false }));
  assert.equal(base.ok, true);
  assert.equal(base.facts.composition, undefined, '无组合');
  assert.equal(base.facts.closeAt, undefined, '无 closeAt');
  const m = base.summary;
  assert.equal(m.measure, 'window');
  assert.equal(m.windowDuration, 32);
  assert.equal(m.attackRounds, 19);
  assert.equal(m.hitCount, 38);
  close(m.baseAttack, 722, '无模组基础面板 ');
  close(m.finalAtk, 2635.3, '无模组最终攻击 ');
  close(m.roundDamage, 2635.3 * 2, '无模组每轮 ');
  close(m.totalDamage, 100141.4, '无模组默认总伤 ');
  close(m.dps, 100141.4 / 32, '无模组默认 DPS ');
  close(m.primary.value, 100141.4 / 32, '无模组默认主指标 ');
  assert.equal(base.executions.length, 1, '无模组仅主击一行');
  assert.equal(base.executions[0].expectedCount, 38, '无模组主击次数');
  assert.equal(rowsEnding(base, 'astx-attack').length, 0, '无模组无 AST-X 攻击附伤');
  assert.equal(rowsEnding(base, 'astx-counter').length, 0, '无模组无 AST-X 受击反伤');
});

test('斩业星熊 S3 closeAt=0/8/31：关闭前二连 + 11 秒四连，AST-X 命中与受击仅一次', () => {
  for (const closeAt of [0, 8, 31]) {
    const result = run(hsState(10, closeAt));
    assert.equal(result.ok, true, `closeAt=${closeAt}`);
    const expected = hsExpected({ closeAt });
    const m = result.summary;
    const composition = result.facts.composition;
    assert.equal(result.facts.closeAt, closeAt, `closeAt=${closeAt} facts`);
    assert.equal(composition.type, 'fixed', `closeAt=${closeAt}`);
    assert.equal(composition.duration, 32, `closeAt=${closeAt} 原时长`);
    assert.deepEqual(composition.parts.map(part => ({
      id: part.id, name: part.name, atk: part.atk, scale: part.scale,
      hits: part.hits, damageType: part.damageType, duration: part.duration,
    })), [
      { id: 'window', name: '关闭前二连', atk: 230, scale: 1, hits: 2, damageType: 'arts', duration: undefined },
      { id: 'after', name: '关闭后四连', atk: 230, scale: 1, hits: 4, damageType: 'arts', duration: 11 },
    ], `closeAt=${closeAt} 分段`);

    assert.deepEqual(m.parts.map(part => part.id), ['window', 'after'], `closeAt=${closeAt}`);
    assert.deepEqual(m.parts.map(part => part.damageType), ['arts', 'arts'], `closeAt=${closeAt} 类型`);
    assert.deepEqual(m.parts.map(part => part.duration), [closeAt, 11], `closeAt=${closeAt} 时长`);
    assert.equal(m.attackRounds, expected.attackRounds, `closeAt=${closeAt} 轮数`);
    assert.equal(m.hitCount, expected.hitCount, `closeAt=${closeAt} 命中`);
    assert.equal(m.attackRounds, expected.preRounds + expected.afterRounds, `closeAt=${closeAt} 仅计连续段`);
    close(m.totalDamage, expected.total, `closeAt=${closeAt} 总伤 `);
    close(m.primary.value, expected.total, `closeAt=${closeAt} 主指标 `);
    close(m.dps, expected.total / expected.duration, `closeAt=${closeAt} 整组 DPS `);

    const [windowPart, afterPart] = m.parts;
    assert.equal(windowPart.attackRounds, expected.preRounds, `closeAt=${closeAt} 关闭前轮数`);
    assert.equal(windowPart.hitCount, expected.preHits, `closeAt=${closeAt} 关闭前命中`);
    assert.equal(afterPart.attackRounds, expected.afterRounds, `closeAt=${closeAt} 关闭后轮数`);
    assert.equal(afterPart.hitCount, expected.afterHits, `closeAt=${closeAt} 关闭后命中`);
    close(windowPart.finalAtk, expected.atk, `closeAt=${closeAt} 前攻击 `);
    close(afterPart.finalAtk, expected.atk, `closeAt=${closeAt} 后攻击 `);
    if (expected.preRounds > 0) {
      close(windowPart.roundDamage, expected.hit * 2.2, `closeAt=${closeAt} 前每轮 `);
    }
    close(afterPart.roundDamage, expected.hit * 4.4, `closeAt=${closeAt} 后每轮 `);
    close(windowPart.totalDamage, expected.windowTotal, `closeAt=${closeAt} 前段总伤 `);
    close(afterPart.totalDamage, expected.afterTotal, `closeAt=${closeAt} 后段总伤 `);
    if (closeAt > 0) close(windowPart.dps, expected.windowTotal / closeAt, `closeAt=${closeAt} 前段 DPS `);
    close(afterPart.dps, expected.afterTotal / 11, `closeAt=${closeAt} 后段 DPS `);

    if (expected.preHits > 0) {
      const prePrimary = primaryRow(result, 'window');
      assert.equal(prePrimary.expectedCount, expected.preHits, `closeAt=${closeAt} 前主击次数`);
      close(prePrimary.singleDamage, expected.hit, `closeAt=${closeAt} 前主击单次 `);
      close(prePrimary.total, expected.hit * expected.preHits, `closeAt=${closeAt} 前主击合计 `);
    }
    const afterPrimary = primaryRow(result, 'after');
    assert.equal(afterPrimary.expectedCount, expected.afterHits, `closeAt=${closeAt} 后主击次数`);
    close(afterPrimary.singleDamage, expected.hit, `closeAt=${closeAt} 后主击单次 `);
    close(afterPrimary.total, expected.hit * expected.afterHits, `closeAt=${closeAt} 后主击合计 `);

    const attackRows = rowsEnding(result, 'astx-attack');
    assert.equal(attackRows.reduce((sum, row) => sum + row.expectedCount, 0),
      expected.hitCount, `closeAt=${closeAt} AST-X 攻击附伤按命中合计`);
    const afterAttack = attackRows.find(row => row.partId === 'after');
    assert.ok(afterAttack, `closeAt=${closeAt} 后段攻击附伤`);
    assert.equal(afterAttack.expectedCount, expected.afterHits, `closeAt=${closeAt} 后段附伤次数`);
    const windowAttack = attackRows.find(row => row.partId === 'window');
    if (expected.preHits > 0) {
      assert.ok(windowAttack, `closeAt=${closeAt} 前段攻击附伤`);
      assert.equal(windowAttack.expectedCount, expected.preHits, `closeAt=${closeAt} 前段附伤次数`);
    }
    for (const row of attackRows) {
      close(row.singleDamage, expected.astxHit, `closeAt=${closeAt} 攻击附伤单次 `);
    }

    const counterRows = rowsEnding(result, 'astx-counter');
    assert.equal(counterRows.length, 1, `closeAt=${closeAt} 反伤整窗一行`);
    assert.equal(counterRows[0].partId, 'window', `closeAt=${closeAt} 反伤归属前段`);
    assert.equal(counterRows[0].expectedCount, 1, `closeAt=${closeAt} 反伤一次`);
    assert.equal(counterRows[0].trigger, 'explicitCount', `closeAt=${closeAt}`);
    close(counterRows[0].singleDamage, expected.astxHit, `closeAt=${closeAt} 反伤单次 `);
    close(counterRows[0].total, expected.astxHit, `closeAt=${closeAt} 反伤合计 `);
    close(result.executions.reduce((sum, row) => sum + row.total, 0), expected.total, `closeAt=${closeAt} 分项合计 `);
  }
});

test('斩业星熊 S3 秒边界、立即首击与短窗口不触发分段', () => {
  const segmentedAt8 = run(hsState(10, 8));
  const exactWindow = run(hsState(10, 8, { windowDuration: 8 }));
  const expected8 = hsExpected({ closeAt: 8 });
  assert.equal(exactWindow.facts.composition?.type, 'fixed', '窗口等于关闭时点触发分段');
  assert.equal(exactWindow.facts.closeAt, 8);
  close(exactWindow.summary.totalDamage, segmentedAt8.summary.totalDamage, '窗口 8 秒一致 ');
  close(exactWindow.summary.totalDamage, expected8.total, '窗口 8 秒总伤 ');
  assert.equal(exactWindow.summary.attackRounds, expected8.attackRounds);

  // 8 秒为 240 帧，恰好 5 个间隔：左闭右开，间隔后首击为 4 轮。
  assert.equal(expected8.preRounds, 4);
  const nearMiss = run(hsState(10, 8, { windowDuration: 7.99 }));
  assert.equal(nearMiss.facts.composition, undefined, '窗口短于关闭时点不分段');
  assert.equal(nearMiss.facts.closeAt, undefined);
  assert.equal(nearMiss.summary.parts, undefined);
  assert.equal(nearMiss.summary.windowDuration, 7.99);
  const nearMissExpected = hsExpected({ closeAt: 8, windowDuration: 7.99 });
  assert.equal(nearMissExpected.segmented, false);
  assert.equal(nearMiss.summary.attackRounds, nearMissExpected.attackRounds);
  assert.equal(nearMiss.summary.hitCount, nearMissExpected.hitCount);
  close(nearMiss.summary.totalDamage, nearMissExpected.total, '短窗口总伤 ');
  close(rowsEnding(nearMiss, 'astx-attack')[0].expectedCount, nearMissExpected.hitCount);
  const nearMissCounter = rowsEnding(nearMiss, 'astx-counter');
  assert.equal(nearMissCounter.length, 1);
  assert.equal(nearMissCounter[0].expectedCount, 1);

  const immediate = run(hsState(10, 8, { firstHit: 'immediate' }));
  const immediateExpected = hsExpected({ closeAt: 8, firstHit: 'immediate' });
  assert.equal(immediate.facts.composition?.type, 'fixed');
  assert.equal(immediate.facts.closeAt, 8);
  assert.equal(immediate.summary.attackRounds, immediateExpected.attackRounds);
  assert.equal(immediate.summary.hitCount, immediateExpected.hitCount);
  assert.equal(immediateExpected.preRounds, 5, '8 秒立即首击 5 轮');
  assert.equal(immediateExpected.afterRounds, 7, '11 秒立即首击 7 轮');
  close(immediate.summary.totalDamage, immediateExpected.total, '立即首击总伤 ');
  assert.deepEqual(immediate.summary.parts.map(part => [part.duration, part.attackRounds, part.hitCount]), [
    [8, 5, 10], [11, 7, 28],
  ]);
  close(immediate.summary.parts[1].dps, immediateExpected.afterTotal / 11, '立即后段 DPS ');
});

test('斩业星熊 S3 AST-X 次数、抗性/保底、限伤、分享恢复与曲线', () => {
  const atk = HS_ATK * (1 + HS_TALENT_ATK + HS_LEVEL_ATK[9] / 100);
  // 自定义受击 3 次：整窗仍只一条反伤行、只计一次输入次数。
  const custom = run(hsState(10, 8, { explicitCount: 3 }));
  const customExpected = hsExpected({ closeAt: 8, explicitCount: 3 });
  close(custom.summary.totalDamage, customExpected.total, '3 次反伤总伤 ');
  const customCounter = rowsEnding(custom, 'astx-counter');
  assert.equal(customCounter.length, 1);
  assert.equal(customCounter[0].expectedCount, 3);
  close(customCounter[0].total, atk * 0.1 * 3, '3 次反伤合计 ');
  assert.equal(rowsEnding(custom, 'astx-attack').reduce((sum, row) => sum + row.expectedCount, 0),
    customExpected.hitCount, '自定义反伤不影响攻击附伤次数');

  // 法抗 30 与 100 保底分别作用于每段、每击。
  const resisted = run({ ...hsState(10, 8), enemy: { ...hsState(10, 8).enemy, resistance: 30 } });
  const resistedExpected = hsExpected({ closeAt: 8, resistance: 30 });
  close(resisted.summary.totalDamage, resistedExpected.total, '法抗 30 总伤 ');
  close(resisted.summary.parts.find(part => part.id === 'window').totalDamage,
    resistedExpected.windowTotal, '法抗 30 前段 ');
  const floor = run({ ...hsState(10, 8), enemy: { ...hsState(10, 8).enemy, resistance: 100 } });
  const floorExpected = hsExpected({ closeAt: 8, resistance: 100 });
  close(floor.summary.totalDamage, floorExpected.total, '法抗 100 保底总伤 ');

  // 外部加攻 +30%。
  const buffed = run(hsState(10, 8, { effects: [
    { id: 'atk', label: '测试加攻 +30%', enabled: true, type: 'atkPct', value: 30 },
  ] }));
  const buffedExpected = hsExpected({ closeAt: 8, atkBonusPct: 30 });
  close(buffed.summary.totalDamage, buffedExpected.total, '外部加攻总伤 ');
  close(buffed.summary.parts[0].finalAtk, atk + HS_ATK * 0.3, '外部加攻前段攻击 ');
  close(buffed.summary.parts[1].finalAtk, atk + HS_ATK * 0.3, '外部加攻后段攻击 ');

  // 限伤钩子：每击分别受限，前段二连与后段四连独立结算。
  const capAdapter = { ...standardAdapter,
    evaluate: () => ({ effects: [], hooks: { afterFinalDamage: [{ id: 'cap', label: '限伤 1500', run: value => Math.min(value, 1500) }] } }) };
  const capped = calculate(hsState(10, 8), { adapter: capAdapter });
  const cappedExpected = hsExpected({ closeAt: 8 });
  const cappedHit = Math.min(cappedExpected.hit, 1500);
  const cappedAstx = Math.min(cappedExpected.astxHit, 1500);
  close(capped.summary.totalDamage,
    cappedExpected.hitCount * (cappedHit + cappedAstx) + cappedAstx, '限伤分段合计 ');
  close(capped.summary.parts[0].totalDamage,
    cappedExpected.preHits * (cappedHit + cappedAstx) + cappedAstx, '限伤前段 ');
  close(capped.summary.parts[1].totalDamage,
    cappedExpected.afterHits * (cappedHit + cappedAstx), '限伤后段 ');

  // 分享恢复：closeAt 与 AST-X 次数保留，窗口/自然结束/hit 的能力声明区分。
  const sharedState = hsState(10, 8, { explicitCount: 3 });
  const raw = rawOf(sharedState);
  assert.ok(raw.requiredFeatures.includes('fixed-parts-v1'), '分段窗口声明能力');
  const restored = decodeState(encodeState(sharedState));
  assert.ok(restored);
  assert.equal(restored.talentInputs[HS_CLOSE_AT], 8);
  assert.equal(restored.talentInputs[HS_ASTX_COUNT], 3);
  const restoredRun = run(restored);
  close(restoredRun.summary.totalDamage, custom.summary.totalDamage, '分享恢复总伤 ');
  assert.equal(restoredRun.facts.closeAt, 8);
  const tampered = JSON.parse(JSON.stringify(raw));
  tampered.requiredFeatures = tampered.requiredFeatures.filter(key => key !== 'fixed-parts-v1');
  assert.equal(readStoredState(tampered).state, null, '缺少固定分段能力被拒绝');
  assert.ok(!rawOf(hsState(10, 32)).requiredFeatures.includes('fixed-parts-v1'), '自然结束不声明');
  assert.ok(!rawOf(hsState(10, 8, { windowDuration: 7.99 })).requiredFeatures.includes('fixed-parts-v1'),
    '短窗口不声明');
  assert.ok(!rawOf(hsState(10, 8, { measure: 'hit' })).requiredFeatures.includes('fixed-parts-v1'),
    'hit 不声明');

  // 原 hit 模式保留：closeAt 不生效、不传组合、不改变原单击结果。
  const hitBase = run(hsState(10, undefined, { measure: 'hit' }));
  const hitClose = run(hsState(10, 8, { measure: 'hit' }));
  for (const [label, result] of [['hit 默认', hitBase], ['hit closeAt=8', hitClose]]) {
    assert.equal(result.facts.composition, undefined, `${label} 无组合`);
    assert.equal(result.facts.closeAt, undefined, `${label} 无 closeAt`);
    assert.equal(result.summary.measure, 'hit', label);
    assert.equal(result.summary.parts, undefined, label);
    assert.equal(result.summary.totalDamage, null, label);
  }
  close(hitClose.summary.roundDamage, hitBase.summary.roundDamage, 'hit 原结果保留 ');

  // 曲线：全段法术，按法抗轴对技能 DPS 单调递减。
  const curveState = {
    ...hsState(10, 8),
    enemy: { ...hsState(10, 8).enemy, resistance: 20 },
  };
  const curved = run(curveState, true);
  const curve = curved.resistanceCurve;
  const baseline = hsExpected({ closeAt: 8 }).total;
  assert.ok(curve, '斩业星熊曲线缺失');
  assert.equal(curve.damageType, 'arts');
  assert.equal(curve.axisKey, 'resistance');
  assert.equal(curve.points.length, 41);
  assert.equal(curve.currentX, 20);
  assert.equal(curve.metricLabel, '技能 DPS');
  close(curved.summary.primary.value, curved.summary.totalDamage, '主指标分段合计 ');
  close(curve.currentY, curved.summary.dps, '曲线当前值取技能 DPS ');
  close(curve.currentY, curved.summary.totalDamage / curved.summary.windowDuration, '曲线当前值 ');
  close(curved.summary.totalDamage, baseline * 0.8, '法抗 20 线性 ');
  close(curve.baselineY, baseline / curved.summary.windowDuration, '曲线基线 ');
  close(curve.points.at(-1).y, baseline * 0.5 / curved.summary.windowDuration, '曲线法抗上限 ');
  for (let index = 1; index < curve.points.length; index += 1) {
    assert.ok(curve.points[index].y <= curve.points[index - 1].y + 1e-9, '曲线单调');
  }
});

test('斩业星熊 S3 专属窗口提示不串技能（塔露拉 S2 反例）', () => {
  const hsgmaHint = /关闭后 11 秒四连击追加结算/;
  const multiplierHint = /手调「攻击力倍率」/;
  const hsgma = renderSkillCard(hsState(10));
  assert.match(hsgma, /窗口代表关闭前观测上限/, '星熊 S3 专属窗口提示');
  assert.match(hsgma, hsgmaHint, '星熊 S3 关闭后四连击提示');
  assert.doesNotMatch(hsgma, multiplierHint, '星熊 S3 不串倍率提示');
  for (const skill of ['sk1', 'sk2']) {
    const html = renderSkillCard(setSkillSelection(hsState(10), skill));
    assert.doesNotMatch(html, hsgmaHint, `星熊 ${skill} 不串 S3 提示`);
    assert.doesNotMatch(html, multiplierHint, `星熊 ${skill} 不串倍率提示`);
  }
  const oxi = renderSkillCard(setSkillSelection(
    setOperatorSelection(createInitialState(), OXI_ID), 'sk2'));
  assert.doesNotMatch(oxi, hsgmaHint, '塔露拉 S2 反例不串星熊 S3 提示');
  assert.doesNotMatch(oxi, multiplierHint, '塔露拉 S2 反例不串倍率提示');
});
