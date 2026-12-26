import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { describeTalents } from '../src/runtime/mechanics/passives.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { renderTalentCard, renderSkillCard } from '../src/runtime/ui/controls.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import { fmt } from '../src/runtime/engine/format.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const close = (actual, expected, message = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${message} ${actual} != ${expected}`);
const run = state => calculate(state, { adapter: standardAdapter });
const base = (id, skill, level = 10) =>
  setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const withModule = (state, id, type, stage, potential = 1) => {
  const operator = getOperatorById(id);
  const module = operator.modules.find(item => item.type === type);
  assert.ok(module, `${operator.name} ${type}`);
  return setModuleStageSelection(
    setModuleSelection(setPotentialSelection(state, potential), module.id), stage,
  );
};
const talentInputs = (state, id, name) => {
  const operator = getOperatorById(id);
  return describeTalents(id, computeOperatorPanel(operator, state.operator), {
    talentInputs: state.talentInputs ?? {}, skillId: state.skill.id,
  }).find(item => item.name === name);
};

const THORNS = 'char_293_thorns';
const THORNS_SECOND = 'char_293_thorns:skill:sk3:secondActivation';
const THORNS_RANGED = 'char_293_thorns:talent:1:rangedTarget';
const THORNS_TICKS = 'char_293_thorns:talent:1:ticks';
const THORNS_LAYERS = 'char_293_thorns:talent:1:layers';
const THORNS_BURST = 'char_293_thorns:talent:1:neuralBurst';
const THORNS_COUNTER = 'char_293_thorns:skill:sk2:explicitCount';
const firstWithThreeTicks = () => setTalentInput(setTalentInput(base(THORNS, 'sk3'), THORNS_SECOND, false), THORNS_TICKS, 3);

test('棘刺三技能：首次与第二次及以后开启切换攻击力、攻速与期望合计，十档翻倍', () => {
  const firstAtk = [26, 28, 30, 33, 35, 37, 40, 45, 50, 60];
  const firstAspd = [12, 12, 12, 14, 14, 14, 16, 19, 22, 25];
  const secondAtk = [52, 56, 60, 66, 70, 74, 80, 90, 100, 120];
  const secondAspd = [24, 24, 24, 28, 28, 28, 32, 38, 44, 50];
  const state = base(THORNS, 'sk3');
  const panelInputs = talentInputs(state, THORNS, '神经腐蚀');
  assert.deepEqual(panelInputs.inputs.map(input => [input.key, input.type, input.value ?? input.checked]), [
    [THORNS_RANGED, 'checkbox', true], [THORNS_TICKS, 'number', 30],
  ]);
  for (let level = 1; level <= 10; level += 1) {
    const selected = base(THORNS, 'sk3', level);
    const on = run(selected).summary;
    const offState = setTalentInput(selected, THORNS_SECOND, false);
    const off = run(offState).summary;
    close(on.finalAtk, 741 * (1 + secondAtk[level - 1] / 100), `棘刺 Lv${level} 二开攻击`);
    close(on.aspd, 100 + secondAspd[level - 1], `棘刺 Lv${level} 二开攻速`);
    close(off.finalAtk, 741 * (1 + firstAtk[level - 1] / 100), `棘刺 Lv${level} 首开攻击`);
    close(off.aspd, 100 + firstAspd[level - 1], `棘刺 Lv${level} 首开攻速`);
    // 30 秒窗口共 900 帧。间隔后首击，末帧不计，神经腐蚀按全窗 30 跳合计。
    const firstRounds = [25,25,25,26,26,26,26,27,28,29][level - 1];
    const secondRounds = [29,29,29,29,29,29,29,32,33,34][level - 1];
    for (const [m, rounds] of [[off, firstRounds], [on, secondRounds]]) {
      assert.equal(m.measure, 'window');
      assert.equal(m.windowDuration, 30);
      assert.equal(m.attackRounds, rounds);
      close(m.roundDamage, m.finalAtk);
      close(m.totalDamage, m.finalAtk * rounds + 250 * 30);
      close(m.dps, m.totalDamage / 30);
    }
  }
  const offResult = run(setTalentInput(state, THORNS_SECOND, false));
  assert.match(offResult.coverage.missing.join(''), /二次开启加成/);
  const onResult = run(state);
  const immediate = run({ ...state, skill: { ...state.skill, firstHit: 'immediate' } }).summary;
  assert.equal(immediate.attackRounds, 35);
  close(immediate.totalDamage, 1630.2 * 35 + 7500);
  // 二开观察 13 秒时共 390 帧，第 15 轮恰好落到末帧，毒伤也改按 13 跳。
  const short = run({ ...state, skill: { ...state.skill, windowDuration: 13 } });
  assert.deepEqual(short.executions.map(row => row.expectedCount), [14, 13]);
  close(short.summary.totalDamage, 1630.2 * 14 + 250 * 13);
  assert.doesNotMatch(onResult.coverage.missing.join(''), /二次开启加成/);
  assert.ok(decodeState(encodeState(setTalentInput(state, THORNS_SECOND, false))).talentInputs?.[THORNS_SECOND] === false);
});

test('棘刺神经腐蚀：固定法伤单跳、独立法抗与保底、有效跳数与远程加倍', () => {
  const offSecond = firstWithThreeTicks();
  const { summary: full, executions: fullRows } = run(offSecond);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 29], ['thorns-neurotoxin', 'arts', 'explicitCount', 3]]);
  close(fullRows[1].singleDamage, 250); // 125 × 2（远程目标）
  close(fullRows[1].total, 750);
  close(full.roundDamage, 1185.6);
  close(full.totalDamage, 1185.6 * 29 + 750);

  for (const [defense, resistance, expectedTick, expectedMain] of [
    [500, 30, 175, 685.6], // 250 × 70% = 175；主击 1185.6 − 500
    [0, 50, 125, 1185.6],
    [0, 99, 12.5, 1185.6], // 250 × 1% = 2.5 低于 5% 保底 12.5
    [0, 100, 12.5, 1185.6],
  ]) {
    const s = { ...offSecond, enemy: { ...offSecond.enemy, defense, resistance } };
    const { summary: m, executions: mRows } = run(s);
    close(mRows[0].singleDamage, expectedMain, `主击 ${defense}/${resistance}`);
    close(mRows[1].singleDamage, expectedTick, `单跳 ${defense}/${resistance}`);
    close(mRows[1].total, expectedTick * 3);
    close(m.roundDamage, expectedMain);
    close(m.totalDamage, expectedMain * 29 + expectedTick * 3);
  }

  const { summary: melee, executions: meleeRows } = run(setTalentInput(offSecond, THORNS_RANGED, false));
  close(meleeRows[1].singleDamage, 125);
  close(meleeRows[1].total, 375);
  close(melee.totalDamage, 1185.6 * 29 + 375);
  assert.match(run(setTalentInput(offSecond, THORNS_RANGED, false)).coverage.missing.join(''), /未勾选「目标会远程攻击」/);

  for (const [raw, expectedTicks, expectedTotal] of [[0, 0, 0], [1, 1, 250], [2, 2, 500], [3, 3, 750], [9, 9, 2250], [31, 30, 7500], [-2, 0, 0]]) {
    const s = setTalentInput(offSecond, THORNS_TICKS, raw);
    const result = run(s);
    const poison = result.executions?.find(row => row.id === 'thorns-neurotoxin');
    close(result.summary.totalDamage, 1185.6 * 29 + expectedTotal);
    close(result.summary.roundDamage, 1185.6);
    if (expectedTicks === 0) {
      assert.equal(poison, undefined);
      assert.match(result.coverage.missing.join(''), /有效跳数为 0/);
    } else {
      assert.equal(poison.expectedCount, expectedTicks);
      close(poison.total, expectedTotal);
    }
  }
});

test('棘刺 LOR-X：阶位、潜能与叠层上限，附加法伤只计一次，卸下无残留', () => {
  const offSecond = firstWithThreeTicks();
  const cases = [
    // type, stage, potential, atk, finalAtk, tick, ticksTotal, moduleArts, round
    ['LOR-X', 1, 1, 780, 1248, 250, 750, 124.8, 1372.8],
    ['LOR-X', 2, 1, 789, 1262.4, 750, 2250, 126.24, 1388.64],
    ['LOR-X', 2, 5, 815, 1304, 840, 2520, 130.4, 1434.4],
    ['LOR-X', 3, 1, 796, 1273.6, 1080, 3240, 127.36, 1400.96],
    ['LOR-X', 3, 5, 822, 1315.2, 1200, 3600, 131.52, 1446.72],
    ['LOR-X', 3, 6, 822, 1315.2, 1200, 3600, 131.52, 1446.72],
  ];
  for (const [type, stage, potential, atk, finalAtk, tick, ticksTotal, moduleArts, round] of cases) {
    const s = withModule(offSecond, THORNS, type, stage, potential);
    assert.equal(computeOperatorPanel(getOperatorById(THORNS), s.operator).baseAtk, atk, `${type}${stage} P${potential} 面板`);
    const result = run(s);
    const { summary: m, executions: mRows } = result;
    close(m.finalAtk, finalAtk, `${type}${stage} P${potential} 攻击`);
    assert.deepEqual(mRows.map(row => row.id), ['primary', 'thorns-neurotoxin', 'module-lor-x-arts']);
    close(mRows[1].singleDamage, tick, `${type}${stage} P${potential} 每跳`);
    close(mRows[1].total, ticksTotal, `${type}${stage} P${potential} 毒伤合计`);
    close(mRows[2].singleDamage, moduleArts, `${type}${stage} P${potential} 模组法伤`);
    assert.equal(m.frames, 30);
    assert.equal(mRows[2].expectedCount, 29, '末帧不计，模组法伤每次攻击只计一次');
    close(m.roundDamage, round, `${type}${stage} P${potential} 单轮`);
    close(m.totalDamage, round * 29 + ticksTotal, `${type}${stage} P${potential} 合计`);
  }

  const x3 = withModule(offSecond, THORNS, 'LOR-X', 3, 1);
  const layersInput = talentInputs(x3, THORNS, '神经腐蚀').inputs.find(input => input.key === THORNS_LAYERS);
  assert.deepEqual([layersInput.type, layersInput.value, layersInput.max], ['number', 4, 4]);
  const x2 = withModule(offSecond, THORNS, 'LOR-X', 2, 1);
  assert.equal(talentInputs(x2, THORNS, '神经腐蚀').inputs.find(input => input.key === THORNS_LAYERS).max, 3);
  assert.equal(talentInputs(offSecond, THORNS, '神经腐蚀').inputs.some(input => input.key === THORNS_LAYERS), false);

  for (const [raw, expectedLayers, expectedPoison] of [[0, 0, 0], [1, 1, 810], [2, 2, 1620], [4, 4, 3240], [99, 4, 3240], [-3, 0, 0]]) {
    const result = run(setTalentInput(x3, THORNS_LAYERS, raw));
    const poison = result.executions.find(row => row.id === 'thorns-neurotoxin');
    close(result.summary.roundDamage, 1273.6 + 127.36);
    close(result.summary.totalDamage, (1273.6 + 127.36) * 29 + expectedPoison);
    if (expectedLayers === 0) {
      assert.equal(poison, undefined);
      assert.match(result.coverage.missing.join(''), /叠加层数为 0/);
    } else {
      assert.equal(poison.expectedCount, 3);
      close(poison.total, expectedPoison, `层数 ${raw}`);
    }
  }

  const { summary: remounted, executions: remountedRows } = run(setModuleSelection(x3, 'none'));
  close(remounted.roundDamage, 1185.6);
  close(remounted.totalDamage, 1185.6 * 29 + 750);
  assert.deepEqual(remountedRows.map(row => row.id), ['primary', 'thorns-neurotoxin']);
  assert.equal(talentInputs(setModuleSelection(x3, 'none'), THORNS, '神经腐蚀').inputs.some(input => input.key === THORNS_LAYERS), false);
  // 换成 Δ 模组后，残余的 X 层数输入按 Δ 上限 1 层钳制，不出现额外层数。
  const delta = withModule(setTalentInput(x3, THORNS_LAYERS, 4), THORNS, 'LOR-Δ', 2, 1);
  close(run(delta).executions.find(row => row.id === 'thorns-neurotoxin').singleDamage, 200 * 2 * 2);
});

test('棘刺 LOR-Δ：神经损伤爆发改为元素伤害与倍率，按 EpDamageResistance 结算', () => {
  for (const [stage, potential, atk, finalAtk, baseTick, burstMultiplier, burstTick] of [
    [2, 1, 810, 1296, 200, 2, 800],
    [2, 5, 836, 1337.6, 215, 2, 860],
    [3, 1, 816, 1305.6, 300, 2.5, 1500],
    [3, 5, 842, 1347.2, 315, 2.5, 1575],
  ]) {
    const state = withModule(firstWithThreeTicks(), THORNS, 'LOR-Δ', stage, potential);
    assert.equal(computeOperatorPanel(getOperatorById(THORNS), state.operator).baseAtk, atk);
    const onResult = run(state);
    const { summary: on, executions: onRows } = onResult;
    assert.deepEqual(onRows.map(row => row.id), ['primary', 'thorns-neurotoxin'], 'Δ 模组不产生 X 附加法伤段');
    assert.equal(onRows[1].damageType, 'elemental');
    assert.equal(onRows[1].expectedCount, 3);
    close(on.finalAtk, finalAtk);
    close(onRows[1].singleDamage, burstTick, `Δ${stage} P${potential} 爆发每跳`);
    close(onRows[1].total, burstTick * 3);
    close(on.totalDamage, finalAtk * 29 + burstTick * 3);
    assert.doesNotMatch(onResult.coverage.missing.join(''), /未勾选「目标处于神经损伤爆发期间」/);

    const offState = setTalentInput(state, THORNS_BURST, false);
    const offResult = run(offState);
    const { summary: off, executions: offRows } = offResult;
    assert.equal(offRows[1].damageType, 'arts');
    close(offRows[1].singleDamage, baseTick * 2, `Δ${stage} P${potential} 普通每跳`);
    close(off.totalDamage, finalAtk * 29 + baseTick * 2 * 3);
    assert.match(offResult.coverage.missing.join(''), /未勾选「目标处于神经损伤爆发期间」/);
  }
  const burst = withModule(firstWithThreeTicks(), THORNS, 'LOR-Δ', 3, 1);
  const target = state => ({ ...state, enemy: { ...state.enemy, defense: 0, resistance: 90, elementalResistance: 20 } });
  const { summary: m, executions: mRows } = run(target(burst));
  assert.equal(mRows[1].damageType, 'elemental');
  close(mRows[1].singleDamage, 1500 * 0.01 * (100 - 20), '元素抗性 20 → 每跳 1200');
  close(m.totalDamage, 1305.6 * 29 + 1200 * 3, '法抗 90 不参与元素毒伤');
  const { summary: offBurst, executions: offBurstRows } = run(target(setTalentInput(burst, THORNS_BURST, false)));
  close(offBurstRows[1].singleDamage, 600 * 0.01 * (100 - 90), '关闭爆发按法术与法抗 90 结算');
  close(offBurst.totalDamage, 1305.6 * 29 + 60 * 3);
});

test('棘刺一技能：毒伤只按全窗跳数结算，普攻仍限单次中毒三跳', () => {
  const sk1 = base(THORNS, 'sk1');
  const w = run(sk1);
  assert.equal(w.summary.measure, 'window');
  assert.equal(w.summary.attackRounds, 23);
  close(w.summary.finalAtk, 741 * 2);
  close(w.summary.roundDamage, 741 * 2);
  close(w.summary.totalDamage, 741 * 2 * 23 + 250 * 30);
  assert.equal(w.executions.find(row => row.id === 'thorns-neurotoxin').expectedCount, 30);
  close(run(setTalentInput(sk1, THORNS_TICKS, 0)).summary.totalDamage, 741 * 2 * 23);
  const normal = run(setSkillSelection(setTalentInput(sk1, THORNS_TICKS, 30), 'normal'));
  assert.equal(normal.executions.find(row => row.id === 'thorns-neurotoxin').expectedCount, 3);
  close(normal.summary.roundDamage, 741 + 750);
});

test('棘刺二技能：反击次数可调，独立毒伤不重复，模组附加法伤逐次结算', () => {
  const sk2 = base(THORNS, 'sk2');
  const { summary: impact, executions: impactRows } = run(sk2);
  assert.equal(impact.measure, 'hit');
  close(impact.finalAtk, 1185.6);
  close(impactRows[0].singleDamage, 1185.6 * 0.8);
  close(impactRows[1].singleDamage, 250);
  close(impactRows[1].expectedCount, 3);
  close(impact.roundDamage, 948.48);
  close(impact.castDamage, 948.48 + 750);
  // 按零秒即可反击的理论上限，技能结束时同帧触发不计。三十六秒 / 0.75 秒恰好 48 次。
  for (const [i, max] of [38,39,40,42,43,44,48,53,59,67].entries()) {
    const capped = run(setTalentInput(setSkillLevelSelection(sk2, i + 1), THORNS_COUNTER, 100));
    assert.equal(capped.summary.castRounds, max);
    assert.equal(capped.executions[1].expectedCount, [30,31,32,33,34,35,36,37,38,40][i]);
  }

  const x3 = withModule(sk2, THORNS, 'LOR-X', 3, 1);
  const { summary: m, executions: mRows } = run(x3);
  close(m.finalAtk, 1273.6);
  assert.deepEqual(mRows.map(row => row.id), ['primary', 'thorns-neurotoxin', 'module-lor-x-arts']);
  close(mRows[0].singleDamage, 1273.6 * 0.8);
  close(mRows[1].singleDamage, 1080);
  close(mRows[1].expectedCount, 3);
  close(mRows[2].singleDamage, 127.36);
  close(m.roundDamage, 1273.6 * 0.8 + 127.36);
  close(m.castDamage, 1273.6 * 0.8 + 1080 * 3 + 127.36);
  close(run(setTalentInput(x3, THORNS_LAYERS, 1)).summary.castDamage, 1273.6 * 0.8 + 810 + 127.36);
  close(run(setTalentInput(x3, THORNS_COUNTER, 0)).summary.castDamage, 0);
  for (const [raw, count, ticks] of [[2, 2, 6], [14, 14, 40], [68, 67, 40]]) {
    const counter = run(setTalentInput(x3, THORNS_COUNTER, raw));
    assert.equal(counter.summary.castRounds, count);
    assert.deepEqual(counter.executions.map(row => row.expectedCount), [count, ticks, count]);
    close(counter.summary.castDamage, (1273.6 * 0.8 + 127.36) * count + 1080 * ticks);
  }
  const twice = setTalentInput(x3, THORNS_COUNTER, 2);
  close(run(setTalentInput(twice, THORNS_TICKS, 4)).summary.castDamage, 1146.24 * 2 + 1080 * 4);
  close(run(setTalentInput(twice, THORNS_TICKS, 0)).summary.castDamage, 1146.24 * 2);
});

test('棘刺界面：天赋输入与分享往返保留开关、跳数与层数', () => {
  const x3 = withModule(setTalentInput(base(THORNS, 'sk3'), THORNS_SECOND, false), THORNS, 'LOR-X', 3, 1);
  const state = setTalentInput(setTalentInput(x3, THORNS_LAYERS, 2), THORNS_TICKS, 1);
  const html = renderTalentCard(state);
  assert.match(html, new RegExp(`data-talent-input="${THORNS_RANGED}"[^>]*checked`));
  assert.match(html, new RegExp(`data-talent-number="${THORNS_TICKS}"[^>]*value="1"`));
  assert.match(html, new RegExp(`data-talent-number="${THORNS_LAYERS}"[^>]*value="2"`));
  const skillHtml = renderSkillCard(setTalentInput(base(THORNS, 'sk3'), THORNS_SECOND, false));
  assert.match(skillHtml, new RegExp(`data-talent-input="${THORNS_SECOND}"`));
  assert.doesNotMatch(skillHtml, new RegExp(`data-talent-input="${THORNS_SECOND}"[^>]*checked`));
  const restored = decodeState(encodeState(state));
  assert.deepEqual(restored.talentInputs, {
    [THORNS_SECOND]: false, [THORNS_LAYERS]: 2, [THORNS_TICKS]: 1,
  });
  const restoredResult = run(restored);
  const m = restoredResult.summary;
  close(m.roundDamage, 1273.6 + 127.36);
  close(m.totalDamage, (1273.6 + 127.36) * 29 + 270 * 2);
  assert.ok(renderResultPanel(restoredResult, restored, standardAdapter).includes(`hero-number">${fmt(m.dps)}<`));
});

const SV = 'char_172_svrash';
const SV_ELITE = 'char_172_svrash:talent:1:eliteTarget';

test('银灰领袖：潜能与 LOR-X 换阶改变攻击力，精英/领袖条件只乘主击', () => {
  const state = base(SV, 'sk3');
  close(run(state).summary.finalAtk, 763 * 3.1, 'P1 无模组');
  close(run(setPotentialSelection(state, 5)).summary.finalAtk, (763 + 26) * 3.12, 'P5 无模组（潜能 4 攻击 +26）');
  assert.equal(talentInputs(state, SV, '领袖').inputs.some(input => input.key === SV_ELITE), false, '无模组不出现精英开关');
  assert.equal(talentInputs(setModuleStageSelection(setModuleSelection(state, 'mod1'), 1), SV, '领袖').inputs.some(input => input.key === SV_ELITE), false, 'X1 不出现精英开关');

  for (const [stage, potential, atk, rate, scale] of [
    [2, 1, 823, 3.2, 1.1], [2, 5, 849, 3.22, 1.1],
    [3, 1, 833, 3.25, 1.15], [3, 5, 859, 3.27, 1.15], [3, 6, 859, 3.27, 1.15],
  ]) {
    const s = withModule(state, SV, 'LOR-X', stage, potential);
    const panel = computeOperatorPanel(getOperatorById(SV), s.operator);
    assert.equal(panel.baseAtk, atk, `银灰 X${stage} P${potential} 面板`);
    const input = talentInputs(s, SV, '领袖').inputs.find(item => item.key === SV_ELITE);
    assert.deepEqual([input?.type, input?.checked, input?.label], ['checkbox', true, '目标为精英或领袖敌人']);
    const onResult = run(s);
    const offResult = run(setTalentInput(s, SV_ELITE, false));
    const { summary: on, executions: onRows } = onResult;
    const { summary: off, executions: offRows } = offResult;
    close(on.finalAtk, atk * rate, `银灰 X${stage} P${potential} 最终攻击`);
    close(off.finalAtk, on.finalAtk, '精英条件不改变面板攻击力');
    assert.deepEqual(onRows.map(row => row.id), ['primary', 'module-lor-x-arts']);
    assert.equal(onRows[1].damageType, 'arts');
    close(onRows[0].singleDamage, on.finalAtk * scale, `银灰 X${stage} P${potential} 精英主击`);
    close(offRows[0].singleDamage, off.finalAtk, `银灰 X${stage} P${potential} 普通主击`);
    close(onRows[1].singleDamage, on.finalAtk * 0.1, 'X 模组附加法伤只按最终攻击 10% 计一次');
    close(offRows[1].singleDamage, off.finalAtk * 0.1);
    close(on.roundDamage, onRows[0].singleDamage + on.finalAtk * 0.1);
    close(off.roundDamage, off.finalAtk + off.finalAtk * 0.1);
    assert.doesNotMatch(onResult.coverage.missing.join(''), /未勾选「目标为精英或领袖敌人」/);
    assert.match(offResult.coverage.missing.join(''), /未勾选「目标为精英或领袖敌人」/);
  }
});

test('银灰真银斩：高防下精英倍率先于防御结算，模组法伤独立走法抗', () => {
  const state = withModule(base(SV, 'sk3'), SV, 'LOR-X', 3, 1);
  const target = ({ ...state, enemy: { ...state.enemy, defense: 800, resistance: 30 } });
  const { summary: on, executions: onRows } = run(target);
  const { summary: off, executions: offRows } = run(setTalentInput(target, SV_ELITE, false));
  const finalAtk = 833 * 3.25;
  close(on.finalAtk, finalAtk);
  close(onRows[0].singleDamage, finalAtk * 1.15 - 800);
  close(offRows[0].singleDamage, finalAtk - 800);
  close(onRows[1].singleDamage, finalAtk * 0.1 * 0.7, '法伤按法抗 30 单独结算，不吃精英倍率');
  close(on.roundDamage, finalAtk * 1.15 - 800 + finalAtk * 0.07);
  close(off.roundDamage, finalAtk - 800 + finalAtk * 0.07);
  assert.equal(on.attackRounds, 23);
  close(on.totalDamage, on.roundDamage * 23);
  close(on.dps, on.roundDamage * 23 / 30);

  // 5% 保底边界：精英倍率放大基本伤害后仍按放大后主击的 5% 保底。
  const huge = { ...target, enemy: { ...target.enemy, defense: 100000 } };
  const guardedRows = run(huge).executions;
  close(guardedRows[0].singleDamage, finalAtk * 1.15 * 0.05);

  const x1 = withModule(base(SV, 'sk3'), SV, 'LOR-X', 1, 1);
  const x1m = run(x1).summary;
  close(x1m.finalAtk, (763 + 45) * 3.1);
  close(x1m.roundDamage, (763 + 45) * 3.1 + (763 + 45) * 3.1 * 0.1);
  assert.deepEqual(talentInputs(x1, SV, '领袖').inputs, []);
  const { summary: none, executions: noneRows } = run(setModuleSelection(state, 'none'));
  close(none.finalAtk, 763 * 3.1);
  close(none.roundDamage, 763 * 3.1);
  assert.equal(noneRows.length, 1);
});

test('银灰一、二技能同样按精英条件与附加法伤结算，卸下模组不残留且分享可回读', () => {
  const sk1 = base(SV, 'sk1');
  const plain = run(sk1).summary;
  close(plain.finalAtk, 763 * 1.1);
  close(plain.roundDamage, 763 * 1.1 * 2.9);
  const sk1x3 = withModule(sk1, SV, 'LOR-X', 3, 1);
  const { summary: on, executions: onRows } = run(sk1x3);
  const { summary: off, executions: offRows } = run(setTalentInput(sk1x3, SV_ELITE, false));
  close(on.finalAtk, 833 * 1.25, '强力击的 290% 是攻击倍率，不进入最终攻击力');
  close(onRows[0].singleDamage, 833 * 1.25 * 2.9 * 1.15);
  close(offRows[0].singleDamage, 833 * 1.25 * 2.9);
  close(onRows[1].singleDamage, 833 * 1.25 * 0.1);
  const restored = decodeState(encodeState(setTalentInput(sk1x3, SV_ELITE, false)));
  assert.equal(restored.talentInputs?.[SV_ELITE], false);
  close(run(restored).summary.roundDamage, off.roundDamage);

  const sk2 = base(SV, 'sk2');
  const sk2x3 = withModule(sk2, SV, 'LOR-X', 3, 1);
  const { summary: s2on, executions: s2onRows } = run(sk2x3);
  const s2offRows = run(setTalentInput(sk2x3, SV_ELITE, false)).executions;
  close(s2on.finalAtk, 833 * 1.25);
  close(s2onRows[0].singleDamage, 833 * 1.25 * 1.15);
  close(s2offRows[0].singleDamage, 833 * 1.25);
  assert.equal(s2onRows[1].singleDamage, 833 * 1.25 * 0.1);
  const html = renderTalentCard(sk2x3);
  assert.match(html, new RegExp(`data-talent-input="${SV_ELITE}"[^>]*checked`));
  assert.match(html, /目标为精英或领袖敌人/);
});
