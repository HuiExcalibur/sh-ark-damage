import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { getSkill, getOperatorById, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { encodeState, decodeState, readStoredState } from '../src/runtime/application/share.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import { shareCardData } from '../src/runtime/ui/share-image.js';
import { sustainedMetrics, permanentReferenceState } from '../src/runtime/application/skill-sustained.js';
import { needsSkillTimeInput, isIndependentSkillReference } from '../src/runtime/application/skill-output-status.js';
import { createSkillAmmoRules, skillAmmoRule } from '../src/runtime/mechanics/rules/skill-ammo.js';
import { skillOutputResolver } from '../src/runtime/application/registries/skill-output.js';
import { createContributionRegistry } from '../src/runtime/mechanics/factories/contribution.js';
import { SKILL_OUTPUT_CONTRIBUTIONS, SKILL_OUTPUT_REFERENCES } from '../src/runtime/mechanics/rules/skill-output.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setModuleSelection,
  setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = (state, options = {}) => calculate(state, { adapter: standardAdapter, ...options });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), skill === 'normal' ? 1 : level);
const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), `${label} ${actual} != ${expected}`);
const inputOf = (output, key) => {
  const row = output.inputs.find(item => item.key === key);
  assert.ok(row, `缺少输入项 ${key}`);
  for (const field of ['label', 'unit', 'hint']) assert.equal(typeof row[field], 'string');
  for (const field of ['value', 'min', 'max', 'step']) assert.equal(typeof row[field], 'number');
  return row;
};
const META = { single: ['单次释放', '循环 DPS'], permanent: ['永续', '稳定 DPS'], duration: ['持续技能', '技能 DPS'], ammo: ['弹药', '整匣 DPS'] };
const expectOutput = (output, type) => {
  assert.equal(output.type, type);
  assert.equal(output.label, META[type][0]);
  assert.equal(output.dpsLabel, META[type][1]);
  assert.equal(typeof output.note, 'string');
  assert.ok(Array.isArray(output.inputs));
};

test('能天使 S1 攻回强化下一击无输入按4+1自动循环，旧周期与轮数不生效', () => {
  const state = setup('char_103_angel', 'sk1');
  const result = run(state);
  const m = result.summary;
  const total = m.finalAtk * 1.45 * 3;
  const normalHit = m.finalAtk;
  close(total, 2904.93);
  const auto = result.skillOutput;
  expectOutput(auto, 'single');
  close(auto.totalDamage, total);
  const interval = m.actualInterval;
  assert.equal(result.facts.spCost, 4);
  const autoSeconds = 5 * interval;
  close(auto.seconds, autoSeconds);
  assert.equal(auto.normalRounds, 4);
  close(auto.normalDamage, 4 * normalHit);
  close(auto.dps, (total + 4 * normalHit) / autoSeconds);
  assert.deepEqual(auto.inputs, []);
  const key = field => `char_103_angel:skill:sk1:${field}`;
  const legacyStates = [
    setTalentInput(state, key('cycleSeconds'), 12),
    setTalentInput(state, key('normalRounds'), 5),
    setTalentInput(setTalentInput(state, key('cycleSeconds'), 12), key('normalRounds'), 5),
  ];
  for (const legacyState of legacyStates) {
    const legacy = run(legacyState).skillOutput;
    assert.deepEqual(legacy.inputs, []);
    assert.equal(legacy.seconds, auto.seconds);
    assert.equal(legacy.normalRounds, auto.normalRounds);
    close(legacy.totalDamage, auto.totalDamage);
    close(legacy.normalDamage, auto.normalDamage);
    close(legacy.dps, auto.dps);
  }
});

test('非适用循环的单次释放只给本次伤害且不显示循环，时间与普攻字段为空', () => {
  const expectNoCycle = (output, label) => {
    assert.equal(output.type, 'single', label);
    assert.equal(output.label, '单次释放', label);
    assert.equal(output.dpsLabel, null, label);
    assert.equal(output.dps, null, label);
    assert.equal(output.seconds, null, label);
    assert.equal(output.normalRounds, null, label);
    assert.equal(output.normalDamage, null, label);
    assert.equal(typeof output.note, 'string', label);
    assert.deepEqual(output.inputs, [], label);
    assert.doesNotMatch(output.note, /(?:循环|周期)[^；]*(?:待补|手填)|普攻手填/, label);
  };
  const complete = (id, skill, label) => {
    const output = run(setup(id, skill)).skillOutput;
    expectNoCycle(output, label);
    assert.ok(Number.isFinite(output.totalDamage) && output.totalDamage > 0, label);
    assert.doesNotMatch(output.note, /待补/, label);
    return output;
  };
  complete('char_134_ifrit', 'sk2', '伊芙利特 S2');

  const chenState = setup('char_010_chen', 'sk2');
  const chenResult = run(chenState);
  const chen = chenResult.skillOutput;
  expectNoCycle(chen, '陈 S2');
  assert.ok(Number.isFinite(chen.totalDamage) && chen.totalDamage > 0);
  assert.doesNotMatch(chen.note, /待补/);
  const html = renderResultPanel(chenResult, chenState, standardAdapter);
  assert.doesNotMatch(html, /循环/);
  const card = shareCardData({ state: chenState, result: chenResult, adapter: standardAdapter, versions: {} });
  assert.doesNotMatch(JSON.stringify(card), /循环/);

  complete('char_311_mudrok', 'sk2', '泥岩 S2');

  const weedy = run(setup('char_400_weedy', 'sk3')).skillOutput;
  expectNoCycle(weedy, '温蒂 S3');
  assert.equal(weedy.totalDamage, null);

  const singleCases = [
    ['char_332_archet', 'sk2', 4326],
    ['char_2023_ling', 'sk2', 2628.9],
    ['char_245_cello', 'sk1', 1575],
    ['char_4026_vulpis', 'sk2', 2052.6],
    ['char_1045_svash2', 'sk2', 2481.4],
    ['char_113_cqbw', 'sk1', 4179.56],
    ['char_113_cqbw', 'sk3', 3701.896],
    ['char_206_gnosis', 'sk2', 1605],
    ['char_4116_blkkgt', 'sk2', 6795.2],
    ['char_4152_morphs', 'sk1', 7717.5],
    ['char_2024_chyue', 'sk1', 12870],
    ['char_2024_chyue', 'sk3', 8151],
  ];
  const expectSingle = (result, label) => {
    const output = result.skillOutput;
    expectNoCycle(output, label);
    assert.ok(Number.isFinite(output.totalDamage) && output.totalDamage > 0, label);
    close(output.totalDamage, result.summary.roundDamage, `${label} 本次伤害`);
    assert.doesNotMatch(output.note, /待补/, label);
    return output;
  };
  for (const [id, skill, expected] of singleCases) {
    const label = `${id} ${skill}`;
    const state = setup(id, skill);
    const base = run(state);
    close(expectSingle(base, label).totalDamage, expected, label);
    for (let level = 1; level <= 10; level++) {
      expectSingle(run(setup(id, skill, level)), `${label} Lv${level}`);
    }
    const armoredState = { ...state, enemy: { ...state.enemy, defense: 500, resistance: 30 } };
    const armored = run(armoredState);
    expectSingle(armored, `${label} 非零防抗`);
    assert.ok(armored.summary.roundDamage < base.summary.roundDamage, `${label} 非零防抗生效`);
  }
});

test('保守条件档沿用单次释放，七项条件默认关闭后数值正确', () => {
  const cases = [
    ['char_113_cqbw', 'sk1', 3542],
    ['char_113_cqbw', 'sk3', 3137.2],
    ['char_206_gnosis', 'sk2', 1070],
    ['char_4116_blkkgt', 'sk2', 6795.2],
    ['char_4152_morphs', 'sk1', 4410],
    ['char_2024_chyue', 'sk1', 2600],
    ['char_2024_chyue', 'sk3', 2470],
  ];
  setConditionDefaultMode('conservative');
  try {
    for (const [id, skill, expected] of cases) {
      const label = `${id} ${skill} 保守`;
      const output = run(setup(id, skill)).skillOutput;
      assert.equal(output.type, 'single', label);
      close(output.totalDamage, expected, label);
      assert.doesNotMatch(output.note, /待补/, label);
    }
  } finally {
    setConditionDefaultMode('full');
  }
});

test('塑心 S1 模组三级额外独立爆发按情景合计，本次单次释放仍待补', () => {
  const state = setModuleStageSelection(setModuleSelection(setup('char_245_cello', 'sk1'), 'mod2'), 3);
  const result = run(state);
  assert.ok(Number.isFinite(result.summary.scenarioDamage) && result.summary.scenarioDamage > 0);
  assert.equal(result.skillOutput.type, 'single');
  assert.equal(result.skillOutput.totalDamage, null);
  assert.match(result.skillOutput.note, /本次伤害待补/);
});

test('煌 S2 永续只给稳定 DPS，忽略首击观察窗与曲线窗口口径', () => {
  const state = setup('char_017_huang', 'sk2');
  const base = run(state);
  const m = base.summary;
  const expected = m.roundDamage / m.actualInterval;
  close(expected, 1375);
  const out = base.skillOutput;
  expectOutput(out, 'permanent');
  assert.equal(out.totalDamage, null);
  assert.equal(out.seconds, null);
  close(out.dps, expected);
  const alteredState = { ...state, skill: { ...state.skill, windowDuration: 13, firstHit: 'immediate' } };
  const altered = run(alteredState);
  assert.notEqual(altered.summary.attackRounds, m.attackRounds);
  close(altered.skillOutput.dps, expected);
  const curved = run(state, { withCurve: true });
  assert.equal(curved.resistanceCurve.metricLabel, '稳定 DPS');
  close(curved.resistanceCurve.currentY, expected);
});

test('煌 S3 持续技能按 10 秒给分段总伤与技能 DPS', () => {
  const state = setup('char_017_huang', 'sk3');
  const result = run(state);
  const op = getOperatorById(state.operator.id);
  const rule = skillRule(op, getSkill(op, 'sk3'), 10);
  const baseAtk = computeOperatorPanel(op, state.operator).baseAtk;
  const data = rule.data;
  const cuts = data.segments.reduce((sum, segment) => sum + 1 + segment.attackPct, 0);
  const expected = baseAtk * ((1 + data.atk / 100) * data.scale + cuts);
  close(expected, 15194.748603351956);
  const out = result.skillOutput;
  expectOutput(out, 'duration');
  assert.equal(out.seconds, 10);
  assert.equal(out.normalRounds, null);
  assert.equal(out.normalDamage, null);
  close(out.totalDamage, expected);
  close(out.dps, expected / 10);
});

test('提丰 S2 永续默认两箭且不计首箭增伤，额外箭可调到 0', () => {
  const state = setup('char_2012_typhon', 'sk2');
  const base = run(state);
  const m = base.summary;
  const twoArrows = m.finalAtk * 2 / m.actualInterval;
  close(twoArrows, 1443.75);
  const out = base.skillOutput;
  expectOutput(out, 'permanent');
  assert.equal(out.totalDamage, null);
  close(out.dps, twoArrows);
  assert.match(out.note, /重如沼泥|首箭/);
  const key = 'char_2012_typhon:skill:sk2:explicitCount';
  const oneArrow = run(setTalentInput(state, key, 0)).skillOutput;
  close(oneArrow.dps, m.finalAtk / m.actualInterval);
});

test('提丰 S2 双箭与主击提示均标明首开 20 秒未计入且保持稳定 DPS', () => {
  const state = setup('char_2012_typhon', 'sk2');
  const two = run(state);
  const twoArrows = two.summary.finalAtk * 2 / two.summary.actualInterval;
  expectOutput(two.skillOutput, 'permanent');
  close(two.skillOutput.dps, twoArrows);
  close(two.skillOutput.dps, 1443.75);
  assert.match(two.skillOutput.note, /重如沼泥首击增伤不计入稳定 DPS。首开 20 秒未计入。$/);
  const one = run(setTalentInput(state, 'char_2012_typhon:skill:sk2:explicitCount', 0));
  const oneArrow = one.summary.finalAtk / one.summary.actualInterval;
  expectOutput(one.skillOutput, 'permanent');
  close(one.skillOutput.dps, oneArrow);
  assert.match(one.skillOutput.note, /重如沼泥首击增伤不计入稳定 DPS。首开 20 秒未计入。$/);
});

test('卡涅利安 S3 仅保留满攻参考，不推算 21 秒总伤与 DPS', () => {
  const out = run(setup('char_426_billro', 'sk3')).skillOutput;
  expectOutput(out, 'duration');
  assert.equal(out.totalDamage, null);
  assert.equal(out.dps, null);
  assert.equal(out.seconds, null);
  assert.equal(out.note, '21 秒内逐秒加攻与逐击增伤时点未核实，仅保留满攻参考。');
});

test('提丰 S3 弹药给整匣总伤，手填 ammoSeconds 控制整匣 DPS', () => {
  const state = setup('char_2012_typhon', 'sk3');
  const base = run(state);
  const m = base.summary;
  const expected = m.roundDamage * m.castRounds;
  close(expected, 101062.5);
  const out = base.skillOutput;
  expectOutput(out, 'ammo');
  close(out.totalDamage, expected);
  close(out.seconds, m.castRounds * m.actualInterval);
  close(out.dps, expected / (m.castRounds * m.actualInterval));
  const key = 'char_2012_typhon:skill:sk3:ammoSeconds';
  const manual = run(setTalentInput(state, key, 40)).skillOutput;
  assert.equal(manual.seconds, 40);
  close(manual.totalDamage, expected);
  close(manual.dps, expected / 40);
  assert.equal(inputOf(manual, key).value, 40);
});

test('棘刺 S3 永续按二开最终形态切换稳定 DPS，毒伤每秒另计', () => {
  const state = setup('char_293_thorns', 'sk3');
  const stable = result => {
    const m = result.summary;
    const poison = result.executions.find(row => row.id === 'thorns-neurotoxin');
    return m.roundDamage / m.actualInterval + poison.singleDamage * poison.hits;
  };
  const on = run(state);
  const out = on.skillOutput;
  expectOutput(out, 'permanent');
  assert.equal(out.totalDamage, null);
  close(out.dps, stable(on));
  close(out.dps, 2131);
  const off = run(setTalentInput(state, 'char_293_thorns:skill:sk3:secondActivation', false));
  expectOutput(off.skillOutput, 'duration');
  assert.equal(off.skillOutput.seconds, 30);
  close(off.skillOutput.totalDamage, off.summary.totalDamage);
  close(off.skillOutput.dps, off.summary.dps);
  assert.ok(out.dps > off.skillOutput.dps);
});

test('乌尔比安 S3 有效攻击时间待输入，零伤与普攻不进入四类输出', () => {
  const ulpianState = setup('char_4145_ulpia', 'sk3');
  const ulpian = run(ulpianState);
  assert.ok(ulpian.summary && ulpian.summary.roundDamage > 0);
  assert.ok(ulpian.executions.length > 0);
  const out = ulpian.skillOutput;
  expectOutput(out, 'duration');
  assert.equal(out.totalDamage, null);
  assert.equal(out.dps, null);
  assert.equal(out.seconds, null);
  assert.equal(inputOf(out, 'char_4145_ulpia:skill:sk3:durationSeconds').value, 0);
  assert.match(out.note, /待输入|待补/);
  assert.match(renderResultPanel(ulpian, ulpianState, standardAdapter), /待输入/);
  const zero = run(setup('char_003_kalts', 'sk2'));
  assert.equal(zero.coverage.status, 'zero');
  assert.equal(zero.skillOutput, null);
  const normal = run(setup('char_103_angel', 'normal', 1));
  assert.ok(normal.summary);
  assert.equal(normal.skillOutput, null);
});

test('技能攻击参考四人：反伤改次数与模组普通附伤、有效攻击时间输入与高防抗分享', () => {
  for (const [id, skill, expected] of [
    ['char_136_hsguma', 'sk2', 490 / 1.2],
    ['char_1044_hsgma2', 'sk1', 1480.1 / 1.6],
  ]) {
    const state = setup(id, skill);
    const result = run(state);
    const out = result.skillOutput;
    expectOutput(out, 'permanent');
    assert.equal(out.totalDamage, null, `${id} 总伤不适用`);
    assert.equal(out.seconds, null, `${id} 秒数不适用`);
    close(out.dps, expected, `${id} 稳定 DPS`);
    assert.match(out.note, /主动稳定 DPS|反伤/, id);
    if (id === 'char_1044_hsgma2') assert.equal(result.summary.damageType, 'arts');
    const armoredState = { ...state, enemy: { ...state.enemy, defense: 5000, resistance: 95 } };
    const armored = run(armoredState).skillOutput;
    expectOutput(armored, 'permanent');
    assert.ok(armored.dps > 0 && armored.dps < out.dps, `${id} 高防抗`);
    const restoredState = decodeState(encodeState(armoredState));
    assert.ok(restoredState, `${id} 分享`);
    close(run(restoredState).skillOutput.dps, armored.dps, `${id} 分享高防抗`);
  }
  const hsState = setup('char_1044_hsgma2', 'sk1');
  const hsDps = run(hsState).skillOutput.dps;
  const skillCountKey = 'char_1044_hsgma2:skill:sk1:explicitCount';
  for (const count of [0, 3]) {
    close(run(setTalentInput(hsState, skillCountKey, count)).skillOutput.dps, hsDps, `反伤次数 ${count}`);
  }
  const astModule = getOperatorById('char_1044_hsgma2').modules.find(item => item.type === 'AST-X');
  assert.ok(astModule, 'AST-X 模组缺失');
  const astState = setModuleStageSelection(setModuleSelection(hsState, astModule.id), 1);
  const astResult = run(astState);
  const ast = astResult.skillOutput;
  expectOutput(ast, 'permanent');
  assert.equal(ast.totalDamage, null);
  close(ast.dps, astResult.summary.finalAtk * 1.1 / astResult.summary.actualInterval, 'AST-X 保留普通附伤');
  const astCountKey = 'char_1044_hsgma2:module:astx:explicitCount';
  for (const count of [0, 3]) {
    close(run(setTalentInput(astState, astCountKey, count)).skillOutput.dps, ast.dps, `AST-X 反伤次数 ${count}`);
  }
  const astRestored = decodeState(encodeState(setTalentInput(astState, astCountKey, 3)));
  assert.ok(astRestored, 'AST-X 分享');
  close(run(astRestored).skillOutput.dps, ast.dps, 'AST-X 分享 DPS');
  const astArmored = run({ ...astState, enemy: { ...astState.enemy, resistance: 95 } }).skillOutput;
  assert.ok(astArmored.dps > 0 && astArmored.dps < ast.dps, 'AST-X 高抗');
  for (const [id, expectedTen, expectedShort] of [
    ['char_4145_ulpia', 11053.44 + 6908.4 * 3, 11053.44],
    ['char_4179_monstr', 2399.4 * 8, 0],
  ]) {
    const key = `${id}:skill:sk3:durationSeconds`;
    const state = setup(id, 'sk3');
    const result = run(state);
    const out = result.skillOutput;
    expectOutput(out, 'duration');
    for (const field of ['totalDamage', 'dps', 'seconds']) assert.equal(out[field], null, `${id} 默认 ${field}`);
    const input = inputOf(out, key);
    assert.equal(input.value, 0, `${id} 未填`);
    assert.equal(input.min, 0, `${id} 下限`);
    assert.equal(input.max, 25, `${id} 标称上限`);
    assert.match(input.label, /有效攻击时间/, id);
    assert.match(out.note, /待输入|待补/, id);
    assert.match(renderResultPanel(result, state, standardAdapter), /待输入/, `${id} 文案`);
    const tenState = setTalentInput(state, key, 10);
    const ten = run(tenState).skillOutput;
    expectOutput(ten, 'duration');
    assert.equal(ten.seconds, 10, `${id} 10 秒`);
    close(ten.totalDamage, expectedTen, `${id} 10 秒总伤`);
    close(ten.dps, expectedTen / 10, `${id} 10 秒 DPS`);
    const shortState = setTalentInput(state, key, 0.1);
    const short = run(shortState).skillOutput;
    expectOutput(short, 'duration');
    assert.equal(short.seconds, 0.1, `${id} 0.1 秒`);
    close(short.totalDamage, expectedShort, `${id} 0.1 秒总伤`);
    close(short.dps, expectedShort / 0.1, `${id} 0.1 秒 DPS`);
    if (expectedShort === 0) {
      assert.equal(short.totalDamage, 0, `${id} 合法零总伤`);
      assert.equal(short.dps, 0, `${id} 合法零 DPS`);
    }
    const restoredState = decodeState(encodeState(tenState));
    assert.ok(restoredState, `${id} 分享`);
    assert.equal(restoredState.talentInputs[key], 10, `${id} 分享输入`);
    const restored = run(restoredState).skillOutput;
    close(restored.totalDamage, ten.totalDamage, `${id} 分享总伤`);
    close(restored.dps, ten.dps, `${id} 分享 DPS`);
    const armoredState = { ...tenState, enemy: { ...tenState.enemy, defense: 5000, resistance: 95 } };
    const armored = run(armoredState).skillOutput;
    if (id === 'char_4145_ulpia') {
      assert.ok(armored.totalDamage > 0 && armored.totalDamage < ten.totalDamage, `${id} 高防抗`);
    } else {
      close(armored.totalDamage, ten.totalDamage, `${id} 真伤无视防抗`);
    }
  }
});

test('提丰 S3 手填 ammoSeconds 分享往返，缺失 skill-output-v1 被拒绝且旧单次输入仍兼容', () => {
  const base = setup('char_2012_typhon', 'sk3');
  const key = 'char_2012_typhon:skill:sk3:ammoSeconds';
  const manual = setTalentInput(base, key, 40);
  const autoRestored = decodeState(encodeState(base));
  assert.ok(autoRestored);
  close(run(autoRestored).skillOutput.dps, run(base).skillOutput.dps);
  const manualRestored = decodeState(encodeState(manual));
  assert.ok(manualRestored);
  assert.equal(manualRestored.talentInputs[key], 40);
  close(run(manualRestored).skillOutput.dps, run(manual).skillOutput.dps);
  const rawOf = state => JSON.parse(Buffer.from(encodeState(state), 'base64url').toString('utf8'));
  const autoRaw = rawOf(base);
  const manualRaw = rawOf(manual);
  assert.ok(!autoRaw.requiredFeatures.includes('skill-output-v1'));
  assert.ok(manualRaw.requiredFeatures.includes('skill-output-v1'));
  const tampered = { ...manualRaw,
    requiredFeatures: manualRaw.requiredFeatures.filter(feature => feature !== 'skill-output-v1') };
  assert.equal(readStoredState(tampered).state, null);
  const legacyBase = setup('char_103_angel', 'sk1');
  const legacyCycle = 'char_103_angel:skill:sk1:cycleSeconds';
  const legacyRounds = 'char_103_angel:skill:sk1:normalRounds';
  const legacyRaw = rawOf(setTalentInput(setTalentInput(legacyBase, legacyCycle, 12), legacyRounds, 5));
  assert.ok(legacyRaw.requiredFeatures.includes('skill-output-v1'));
  const legacyRestored = readStoredState(legacyRaw);
  assert.ok(legacyRestored.state);
  assert.equal(legacyRestored.state.talentInputs[legacyCycle], 12);
  assert.equal(legacyRestored.state.talentInputs[legacyRounds], 5);
  const legacyOutput = run(legacyRestored.state).skillOutput;
  close(legacyOutput.dps, run(legacyBase).skillOutput.dps);
  assert.deepEqual(legacyOutput.inputs, []);
});

test('提丰 S2 重如沼泥首击开启与关闭稳定 DPS 一致，限伤钩子下两箭与单箭分别结算', () => {
  const state = setup('char_2012_typhon', 'sk2');
  const firstKey = 'char_2012_typhon:talent:2:alwaysActive';
  const arrowKey = 'char_2012_typhon:skill:sk2:explicitCount';
  const off = run(state);
  const on = run(setTalentInput(state, firstKey, true));
  expectOutput(off.skillOutput, 'permanent');
  expectOutput(on.skillOutput, 'permanent');
  assert.equal(on.skillOutput.totalDamage, null);
  assert.equal(on.skillOutput.seconds, null);
  close(on.skillOutput.dps, off.skillOutput.dps);
  assert.match(on.skillOutput.note, /重如沼泥|首箭/);
  const oneOff = run(setTalentInput(state, arrowKey, 0));
  const oneOn = run(setTalentInput(setTalentInput(state, firstKey, true), arrowKey, 0));
  close(oneOn.skillOutput.dps, oneOff.skillOutput.dps);
  close(off.skillOutput.dps, 2 * oneOff.skillOutput.dps);
  const cap = 1000;
  const capAdapter = { ...standardAdapter,
    evaluate: () => ({ effects: [], hooks: { afterFinalDamage: [{ id: 'cap', label: '限伤 1000', run: value => Math.min(value, cap) }] } }) };
  const interval = off.summary.actualInterval;
  const cappedTwo = run(setTalentInput(state, firstKey, true), { adapter: capAdapter });
  const cappedTwoOff = run(state, { adapter: capAdapter });
  const cappedOne = run(setTalentInput(setTalentInput(state, firstKey, true), arrowKey, 0), { adapter: capAdapter });
  close(cappedTwoOff.summary.roundDamage, cap);
  close(cappedTwoOff.skillOutput.dps, 2 * cap / interval);
  close(cappedTwo.skillOutput.dps, cappedTwoOff.skillOutput.dps);
  close(cappedOne.skillOutput.dps, cap / interval);
  const extra = cappedTwo.executions.find(row => row.id === 'typhon2-extra-arrow');
  assert.ok(extra);
  close(extra.total, cap);
});

test('棘刺 S3 显式 0 毒伤不计神经腐蚀，保守档按首开且毒伤默认 0', () => {
  const state = setup('char_293_thorns', 'sk3');
  const tickKey = 'char_293_thorns:talent:1:ticks';
  const activeKey = 'char_293_thorns:skill:sk3:secondActivation';
  const full = run(state);
  const zero = run(setTalentInput(state, tickKey, 0));
  expectOutput(zero.skillOutput, 'permanent');
  assert.equal(zero.skillOutput.totalDamage, null);
  close(zero.skillOutput.dps, zero.summary.roundDamage / zero.summary.actualInterval);
  assert.ok(zero.skillOutput.dps < full.skillOutput.dps);
  assert.equal(zero.executions.some(row => row.id === 'thorns-neurotoxin'), false);
  assert.match(zero.skillOutput.note, /神经腐蚀未计入|毒伤/);
  setConditionDefaultMode('conservative');
  try {
    const conservative = run(state);
    expectOutput(conservative.skillOutput, 'duration');
    assert.equal(conservative.skillOutput.seconds, 30);
    close(conservative.skillOutput.totalDamage, conservative.summary.totalDamage);
    close(conservative.skillOutput.dps, conservative.skillOutput.totalDamage / 30);
    assert.equal(conservative.executions.some(row => row.id === 'thorns-neurotoxin'), false);
    const explicit = run(setTalentInput(setTalentInput(state, activeKey, false), tickKey, 0));
    close(conservative.skillOutput.totalDamage, explicit.summary.totalDamage);
    close(conservative.skillOutput.dps, explicit.skillOutput.dps);
  } finally {
    setConditionDefaultMode('full');
  }
});

test('永续稳定 DPS 结构化口径：提丰额外箭按 total，三种每秒贡献读 singleDamage', () => {
  const forged = (operatorId, skillId, executions) => sustainedMetrics('permanent',
    { operator: { id: operatorId }, skill: { id: skillId } },
    { summary: { roundDamage: 100, actualInterval: 2 }, facts: {}, executions });
  const extra = forged('char_2012_typhon', 'sk2',
    [{ id: 'typhon2-extra-arrow', total: 60, singleDamage: 999, expectedCount: 3 }]);
  close(extra.dps, 80); assert.equal(extra.totalDamage, null); assert.equal(extra.seconds, null);
  const noExtra = forged('char_2012_typhon', 'sk2', []);
  close(noExtra.dps, 50); assert.match(noExtra.note, /仅计一支主击箭/);
  const lostExtra = forged('char_2012_typhon', 'sk2', [{ id: 'typhon2-extra-arrow', singleDamage: 60 }]);
  assert.equal(lostExtra.dps, null); assert.match(lostExtra.note, /额外箭矢缺少伤害/);
  for (const [operatorId, skillId, rowId] of [
    ['char_293_thorns', 'sk3', 'thorns-neurotoxin'],
    ['char_4246_dminon', 'sk2', 'dminon-collapse'],
    ['char_1046_sbell2', 'sk2', 'sbell2-sk2-snow'],
  ]) {
    const hit = forged(operatorId, skillId, [{ id: rowId, singleDamage: 7, total: 999, count: 3 }]);
    close(hit.dps, 57, rowId); assert.equal(hit.totalDamage, null, rowId);
    const noRow = forged(operatorId, skillId, []);
    close(noRow.dps, 50, rowId); assert.match(noRow.note, /未计入/, rowId);
    const zero = forged(operatorId, skillId, [{ id: rowId, singleDamage: 7, expectedCount: 0, count: 3 }]);
    close(zero.dps, 50, `${rowId} 次数0`); assert.match(zero.note, /未计入/, rowId);
    const invalid = forged(operatorId, skillId, [{ id: rowId, expectedCount: 2 }]);
    assert.equal(invalid.dps, null, rowId); assert.match(invalid.note, /缺少单跳伤害/, rowId);
  }
});

test('提丰参考输入仅复制并关闭常驻开关，保留原对象与合法 0', () => {
  const alwaysKey = 'char_2012_typhon:talent:2:alwaysActive';
  const countKey = 'char_2012_typhon:skill:sk2:explicitCount';
  const state = { operator: { id: 'char_2012_typhon' }, skill: { id: 'sk2' },
    talentInputs: { [alwaysKey]: true, [countKey]: 0 } };
  const snapshot = structuredClone(state);
  const ref = permanentReferenceState(state);
  assert.deepEqual(state, snapshot);
  assert.notEqual(ref.talentInputs, state.talentInputs);
  assert.equal(ref.talentInputs[alwaysKey], false);
  assert.equal(ref.talentInputs[countKey], 0);
  assert.equal(permanentReferenceState({ ...state, talentInputs: { ...state.talentInputs, [alwaysKey]: 0 } }), null);
  assert.equal(permanentReferenceState({ ...state, skill: { id: 'sk3' } }), null);
});

test('弹药规则拒绝重复键，特殊技能手填耗时保持原提示', () => {
  assert.throws(() => createSkillAmmoRules([['a:sk1', {}], ['a:sk1', {}]]), /技能弹药规则重复：a:sk1/);
  const expected = [
    ['char_4194_rmixer', 'sk3', 30, '受击反击不按攻击间隔，整匣实际耗时需手填'],
    ['char_4193_lemuen', 'sk2', undefined, '瞄准狙击不受攻击间隔影响，整匣实际耗时需手填'],
    ['char_4193_lemuen', 'sk3', undefined, '每0.5秒耗弹锁定后轰炸，不按攻击间隔，整匣实际耗时需手填'],
  ];
  for (const [operatorId, skillId, rounds, note] of expected) {
    const rule = skillAmmoRule(operatorId, skillId);
    assert.equal(rule.manualTimeNote, note);
    assert.equal(rule.counterMagazineRounds, rounds);
  }
  assert.equal(skillAmmoRule('char_2012_typhon', 'sk3'), null);
  const state = setup('char_4193_lemuen', 'sk2');
  const auto = run(state).skillOutput;
  assert.equal(auto.seconds, null); assert.equal(auto.dps, null);
  assert.match(auto.note, /瞄准狙击不受攻击间隔影响，整匣实际耗时需手填/);
  const manual = run(setTalentInput(state, 'char_4193_lemuen:skill:sk2:ammoSeconds', 40)).skillOutput;
  assert.equal(manual.seconds, 40); close(manual.dps, manual.totalDamage / 40);
  assert.match(manual.note, /实际耗时按手填 40 秒计算/);
  assert.doesNotMatch(manual.note, /瞄准狙击不受攻击间隔影响/);
});

test('技能输出解析器重算：单次继承手填，永续关闭首击且不继承，无关持续不重算', () => {
  const spy = () => {
    const calls = [];
    return { calls, recalculate: (state, options) => (calls.push({ state, options }), run(state, options)) };
  };
  const angelState = setup('char_103_angel', 'sk1');
  const angel = spy();
  const single = skillOutputResolver.resolve('single', { state: angelState, result: run(angelState), recalculate: angel.recalculate });
  assert.equal(angel.calls.length, 1);
  assert.equal(angel.calls[0].state.skill.id, 'normal');
  assert.equal(angel.calls[0].options?.inheritManual, true);
  assert.equal(single.type, 'single');
  const key = 'char_2012_typhon:talent:2:alwaysActive';
  const typhonState = setTalentInput(setup('char_2012_typhon', 'sk2'), key, true);
  const typhon = spy();
  const permanent = skillOutputResolver.resolve('permanent', { state: typhonState, result: run(typhonState), recalculate: typhon.recalculate });
  assert.equal(typhon.calls.length, 1);
  assert.equal(typhon.calls[0].state.talentInputs[key], false);
  assert.equal(typhon.calls[0].options, undefined);
  assert.equal(permanent.type, 'permanent');
  const durationState = setup('char_017_huang', 'sk3');
  const duration = spy();
  const output = skillOutputResolver.resolve('duration', { state: durationState, result: run(durationState), recalculate: duration.recalculate });
  assert.equal(duration.calls.length, 0);
  assert.equal(output.type, 'duration');
});

test('贡献注册拒绝重复键、重复参考与未知类型，独立实例互不污染', () => {
  const [first, second] = SKILL_OUTPUT_CONTRIBUTIONS;
  const [reference] = SKILL_OUTPUT_REFERENCES;
  assert.throws(() => createContributionRegistry([...SKILL_OUTPUT_CONTRIBUTIONS, first]), /贡献声明键重复/);
  assert.throws(() => createContributionRegistry(SKILL_OUTPUT_CONTRIBUTIONS, [...SKILL_OUTPUT_REFERENCES, reference]), /参考状态声明键重复/);
  assert.throws(() => createContributionRegistry([...SKILL_OUTPUT_CONTRIBUTIONS, { ...first, key: 'unknown:sk1', type: 'unknown' }]), /未知贡献类型/);
  const base = createContributionRegistry(SKILL_OUTPUT_CONTRIBUTIONS, SKILL_OUTPUT_REFERENCES);
  const extended = createContributionRegistry([first, { ...first, key: 'test:extra' }], []);
  assert.equal(typeof base.resolve(first.key), 'function');
  assert.notEqual(base.resolve(first.key), extended.resolve(first.key));
  assert.equal(typeof extended.resolve('test:extra'), 'function');
  assert.equal(base.resolve('test:extra'), null);
  assert.equal(extended.resolve(second.key), null);
  const input = { operator: { id: 'char_2012_typhon' }, skill: { id: 'sk2' }, talentInputs: { [reference.inputKey]: reference.when } };
  assert.equal(base.referenceState(reference.key, input).talentInputs[reference.inputKey], reference.value);
  assert.equal(extended.referenceState(reference.key, input), null);
});

test('持续与弹药专三保留默认总伤，手填耗时计算 DPS，分享往返且清零恢复', () => {
  const seconds = 40.5;
  const cases = [
    ['char_4082_qiubai', 'sk2', 'duration', 'durationSeconds'],
    ['char_1050_chen3', 'sk2', 'duration', 'durationSeconds'],
    ['char_4247_oxi', 'sk2', 'duration', 'durationSeconds'],
    ['char_4193_lemuen', 'sk2', 'ammo', 'ammoSeconds'],
    ['char_4193_lemuen', 'sk3', 'ammo', 'ammoSeconds'],
  ];
  for (const [id, skill, type, field] of cases) {
    const label = `${id} ${skill}`;
    const state = setup(id, skill);
    const base = run(state).skillOutput;
    expectOutput(base, type);
    assert.ok(Number.isFinite(base.totalDamage) && base.totalDamage > 0, label);
    assert.equal(base.seconds, null, label);
    assert.equal(base.dps, null, label);
    const key = `${id}:skill:${skill}:${field}`;
    assert.equal(inputOf(base, key).value, 0, label);
    const manualState = setTalentInput(state, key, seconds);
    const manual = run(manualState).skillOutput;
    expectOutput(manual, type);
    assert.equal(manual.seconds, seconds, label);
    close(manual.totalDamage, base.totalDamage, `${label} 手填总伤`);
    close(manual.dps, base.totalDamage / seconds, `${label} 手填 DPS`);
    assert.equal(inputOf(manual, key).value, seconds, label);
    const restoredState = decodeState(encodeState(manualState));
    assert.ok(restoredState, label);
    assert.equal(restoredState.talentInputs[key], seconds, label);
    const restored = run(restoredState).skillOutput;
    close(restored.totalDamage, base.totalDamage, `${label} 分享总伤`);
    assert.equal(restored.seconds, seconds, `${label} 分享秒数`);
    close(restored.dps, manual.dps, `${label} 分享 DPS`);
    const cleared = run(setTalentInput(manualState, key, 0)).skillOutput;
    expectOutput(cleared, type);
    close(cleared.totalDamage, base.totalDamage, `${label} 清零总伤`);
    assert.equal(cleared.seconds, null, `${label} 清零秒数`);
    assert.equal(cleared.dps, null, `${label} 清零 DPS`);
    assert.equal(inputOf(cleared, key).value, 0, `${label} 清零输入`);
  }
});

test('持续三项手填短于已知窗口的耗时仍保留总伤且不输出 DPS', () => {
  const cases = [
    ['char_4082_qiubai', 'sk2', 5],
    ['char_1050_chen3', 'sk2', 6],
    ['char_4247_oxi', 'sk2', 5],
  ];
  for (const [id, skill, window] of cases) {
    const label = `${id} ${skill}`;
    const state = setup(id, skill);
    const key = `${id}:skill:${skill}:durationSeconds`;
    const base = run(state).skillOutput;
    const short = run(setTalentInput(state, key, 1)).skillOutput;
    expectOutput(short, 'duration');
    close(short.totalDamage, base.totalDamage, `${label} 过短总伤`);
    assert.equal(short.seconds, null, `${label} 过短秒数`);
    assert.equal(short.dps, null, `${label} 过短 DPS`);
    assert.equal(inputOf(short, key).value, 1, label);
    assert.match(short.note, new RegExp(`短于已知窗口 ${window} 秒`), label);
  }
});

test('第三批单次释放：老鲤/莱伊/重岳/司霆/圣聆沿用既有数值，附伤仅取同次已确认行', () => {
  const expectSingle = (result, expected, label) => {
    const out = result.skillOutput;
    assert.equal(out.type, 'single', label);
    assert.equal(out.label, '单次释放', label);
    assert.equal(out.dpsLabel, null, label);
    assert.equal(typeof out.note, 'string', label);
    close(out.totalDamage, expected, label);
    for (const field of ['dps', 'seconds', 'normalRounds', 'normalDamage']) {
      assert.equal(out[field], null, `${label} ${field}`);
    }
    assert.deepEqual(out.inputs, [], label);
    assert.doesNotMatch(out.note, /待补/, label);
    return out;
  };
  const sourceOf = (result, label, mode) => {
    if (mode === 'scenario') {
      assert.ok(Number.isFinite(result.summary.scenarioDamage), `${label} 有限 scenarioDamage`);
      close(result.skillOutput.totalDamage, result.summary.scenarioDamage, `${label} scenarioDamage`);
    } else {
      close(result.skillOutput.totalDamage, result.summary.roundDamage, `${label} roundDamage`);
    }
  };
  const defaults = [
    ['char_322_lmlee', 'sk2', 2532, 'round'],
    ['char_4117_ray', 'sk1', 9178.8768, 'round'],
    ['char_2024_chyue', 'sk2', 11797.5, 'scenario'],
    ['char_1043_leizi2', 'sk1', 5614.245, 'scenario'],
    ['char_1046_sbell2', 'sk1', 5450.2, 'scenario'],
  ];
  for (const [id, skill, expected, mode] of defaults) {
    const result = run(setup(id, skill));
    expectSingle(result, expected, `${id} ${skill}`);
    sourceOf(result, `${id} ${skill}`, mode);
  }
  const changed = (id, skill, key, value, expected, mode) => {
    const result = run(setTalentInput(setup(id, skill), key, value));
    const label = `${id} ${key}=${value}`;
    expectSingle(result, expected, label);
    sourceOf(result, label, mode);
  };
  changed('char_322_lmlee', 'sk2', 'char_322_lmlee:skill:sk2:explicitCount', 30, 7596, 'round');
  changed('char_2024_chyue', 'sk2', 'char_2024_chyue:skill:sk2:floatedTarget', false, 4826.25, 'round');
  changed('char_1043_leizi2', 'sk1', 'char_1043_leizi2:talent:2:explicitCount', 0, 4444.245, 'round');
  changed('char_1046_sbell2', 'sk1', 'char_1046_sbell2:talent:1:explicitCount', 0, 4763.2, 'round');
  changed('char_1046_sbell2', 'sk1', 'char_1046_sbell2:talent:1:explicitCount', 3, 6824.2, 'scenario');
  const threeDuty = run(setTalentInput(setup('char_1043_leizi2', 'sk1'),
    'char_1043_leizi2:talent:2:explicitCount', 3));
  assert.equal(threeDuty.skillOutput.type, 'single');
  assert.equal(threeDuty.skillOutput.totalDamage, null, '司霆 3 次追责非单次释放');
});

test('维伊 S3 已确认单次参考，不完整整匣保留原因且手填耗时仍无效', () => {
  const id = 'char_4226_veen';
  const state = setup(id, 'sk3');
  const key = `${id}:skill:sk3:ammoSeconds`;
  const note = '当前只计所选的一次弹射和实际有效命中次数；储存与转置能量分别消耗 1 发和 3 发弹药，不能据此推出整匣轮数、总伤或 DPS。';
  const coverage = run(state).coverage;
  assert.match(coverage.reason, /优先不同目标/);
  assert.match(coverage.reason, /仅在发射每个储存能量时消耗1发弹药，发射转置能量消耗3发弹药/);
  for (const nextState of [state, setTalentInput(state, key, 40)]) {
    const output = run(nextState).skillOutput;
    expectOutput(output, 'ammo');
    assert.equal(output.totalDamage, null);
    assert.equal(output.dps, null);
    assert.equal(output.seconds, null);
    assert.deepEqual(output.inputs, []);
    assert.equal(output.note, note);
    assert.equal(needsSkillTimeInput(output), false);
  }
});

test('望 S3 单枚棋子参考不适用于整匣总伤与 DPS', () => {
  const id = 'char_2027_wang';
  const state = setup(id, 'sk3');
  const key = `${id}:skill:sk3:ammoSeconds`;
  const note = '当前只计手动放置的一枚棋子触发一次伤害；棋子数量不是攻击次数，不能据此计算整匣总伤和整匣 DPS。';
  for (const nextState of [state, setTalentInput(state, key, 40)]) {
    const result = run(nextState);
    const output = result.skillOutput;
    expectOutput(output, 'ammo');
    assert.equal(output.totalDamage, null);
    assert.equal(output.dps, null);
    assert.equal(output.seconds, null);
    assert.deepEqual(output.inputs, []);
    assert.equal(output.note, note);
    assert.equal(isIndependentSkillReference(result), true);
    assert.doesNotMatch(output.note, /待补/);
    assert.equal(needsSkillTimeInput(output), false);
  }
});

test('机械师 S2 与克莱门莎 S3 固定永续，触发总伤独立列示且不改变稳定 DPS', () => {
  const mcnistState = setup('char_4230_mcnist', 'sk2');
  const mcnist = run(mcnistState).skillOutput;
  expectOutput(mcnist, 'permanent');
  assert.equal(mcnist.totalDamage, null);
  assert.equal(mcnist.seconds, null);
  close(mcnist.dps, 1432.5 / 1.2 + 716.25, '机械师稳定 DPS');
  assert.deepEqual(mcnist.triggerDamage, { label: '破盾总伤', value: 2865, count: 1, unit: '次' });
  assert.deepEqual(mcnist.inputs, []);
  const unblocked = run(setTalentInput(
    mcnistState, 'char_4230_mcnist:talent:8:blockedTarget', false)).skillOutput;
  expectOutput(unblocked, 'permanent');
  close(unblocked.dps, 1432.5 / 1.2, '机械师关阻挡仅计主击');
  assert.deepEqual(unblocked.triggerDamage, { label: '破盾总伤', value: 2865, count: 1, unit: '次' });

  const clemntState = setup('char_4231_clemnt', 'sk3');
  const clemnt = run(clemntState).skillOutput;
  expectOutput(clemnt, 'permanent');
  assert.equal(clemnt.totalDamage, null);
  assert.equal(clemnt.seconds, null);
  close(clemnt.dps, 2844.0875 / 1.2, '克莱门莎稳定 DPS');
  assert.deepEqual(clemnt.triggerDamage, { label: '轰炸总伤', value: 186172.5, count: 30, unit: '跳' });
  assert.match(clemnt.note, /共 60 段/);
  assert.match(clemnt.note, /物理 30 段计 108922\.5/);
  assert.match(clemnt.note, /元素 30 段计 77250/);
  assert.match(clemnt.note, /合计 186172\.5/);
  assert.deepEqual(clemnt.inputs, []);
  const countKey = 'char_4231_clemnt:skill:sk3:explicitCount';
  const three = run(setTalentInput(clemntState, countKey, 3)).skillOutput;
  expectOutput(three, 'permanent');
  close(three.dps, 2844.0875 / 1.2, '克莱门莎 3 跳稳定 DPS');
  assert.deepEqual(three.triggerDamage, { label: '轰炸总伤', value: 18617.25, count: 3, unit: '跳' });
  assert.match(three.note, /共 6 段/);
  const zero = run(setTalentInput(clemntState, countKey, 0)).skillOutput;
  expectOutput(zero, 'permanent');
  close(zero.dps, 2844.0875 / 1.2, '克莱门莎 0 跳稳定 DPS');
  assert.deepEqual(zero.triggerDamage, { label: '轰炸总伤', value: 0, count: 0, unit: '跳' });
  assert.match(zero.note, /共 0 段/);
});

test('克莱门莎 S3 生死定夺增幅轰炸物理：分支扣防保底后取期望，元素独立', () => {
  const id = 'char_4231_clemnt';
  const loweredKey = `${id}:talent:1:defenseLowered`;
  const base = setup(id, 'sk3');
  const physicalBranches = (atk, scale, chance, defense, physicalScale) => {
    const normal = Math.max(atk * physicalScale - defense, atk * physicalScale * 0.05);
    const activeScale = atk * physicalScale * scale;
    const active = Math.max(activeScale - defense, activeScale * 0.05);
    return { normal, active, expected: normal * (1 - chance) + active * chance };
  };
  const expectBomb = (state, {
    defense = 0, chance = 0.5, scale = 1.35, physicalScale = 3, elementalScale = 2.5,
  } = {}) => {
    const result = run({ ...state, enemy: { ...state.enemy, defense } });
    const { summary, executions, skillOutput } = result;
    const atk = summary.finalAtk;
    const physical = physicalBranches(atk, scale, chance, defense, physicalScale).expected;
    const elemental = atk * elementalScale;
    assert.equal(executions.length, 3, '主击加两行轰炸');
    const rows = executions.slice(1);
    assert.deepEqual(rows.map(row => [row.id, row.damageType, row.trigger, row.perRound]), [
      ['clemnt-bombard-physical', 'physical', 'explicitCount', 0],
      ['clemnt-bombard-elemental', 'elemental', 'explicitCount', 0],
    ]);
    assert.deepEqual(rows.map(row => row.expectedCount), [30, 30]);
    close(rows[0].singleDamage, physical, '物理轰炸单跳 ');
    close(rows[1].singleDamage, elemental, '元素轰炸单跳 ');
    close(rows[0].total, 30 * physical, '物理轰炸合计 ');
    close(rows[1].total, 30 * elemental, '元素轰炸合计 ');
    close(summary.scenarioDamage, summary.roundDamage + 30 * (physical + elemental), '本次合计 ');
    const { value: triggerValue, ...triggerFields } = skillOutput.triggerDamage;
    assert.deepEqual(triggerFields, { label: '轰炸总伤', count: 30, unit: '跳' });
    close(triggerValue, 30 * (physical + elemental), '轰炸总伤 ');
    close(skillOutput.dps, summary.roundDamage / summary.actualInterval, '稳定 DPS 不含轰炸 ');
    assert.equal(skillOutput.totalDamage, null);
    return { result, atk, physical, elemental };
  };

  const zeroDefense = expectBomb(base);
  close(zeroDefense.physical, 3630.75, '0 防物理混合期望 ');
  const highBranches = physicalBranches(1030, 1.35, 0.5, 3500, 3);
  close(highBranches.normal, 154.5, '高防未触发 5% 保底 ');
  close(highBranches.active, 671.5, '高防触发分支扣防 ');
  close(highBranches.expected, 413, '高防混合期望 ');
  const high = expectBomb(base, { defense: 3500 });
  close(high.physical, 413, '高防物理单跳 ');
  close(high.elemental, zeroDefense.elemental, '高防元素单跳不变 ');

  const off = expectBomb(setTalentInput(base, loweredKey, false), { chance: 0.25 });
  close(off.physical, 1030 * 3 * (0.75 + 0.25 * 1.35), '关闭降防 25% 概率 ');

  for (const [potential, scale] of [[1, 1.35], [3, 1.5]]) {
    // 潜能 3 面板取 summary.finalAtk，不手填攻击力。
    const result = expectBomb(setPotentialSelection(base, potential), { scale });
    close(result.result.summary.proc.scale, scale, `潜能 ${potential} 主击倍率 `);
  }

  for (const [level, physicalScale, elementalScale] of [[1, 2, 1.5], [10, 3, 2.5]]) {
    const state = setSkillLevelSelection(base, level);
    const result = expectBomb(state, { physicalScale, elementalScale });
    close(result.physical, result.atk * physicalScale * (0.5 + 0.5 * 1.35), `Lv${level} 物理倍率 `);
    close(result.elemental, result.atk * elementalScale, `Lv${level} 元素倍率 `);
  }
});

test('圣约送葬人 S3 整匣按 laterano 与 costFirst 逐发叠攻、追加概率并计结束一击', () => {
  const id = 'char_1032_excu2';
  const state = setup(id, 'sk3');
  const lateranoKey = `${id}:skill:sk3:laterano`;
  const costFirstKey = `${id}:skill:sk3:costFirst`;
  const timeKey = `${id}:skill:sk3:ammoSeconds`;
  const phys = (raw, defense) => Math.max(raw - defense, raw * 0.05);
  // 手算：第 i 发按 costFirst 取已耗层数；攻击 777×(1+180%+6%×层数)，追加概率 min(1,20%+5%×层数)，结束按打完层数一次 250%。
  const expected = ({
    laterano = 4, costFirst = true, defense = 0, baseAtk = 777, baseChance = 0.2, extraPen = 0,
  } = {}) => {
    const rounds = 16 + laterano;
    let total = 0;
    for (let i = 1; i <= rounds; i++) {
      const consumed = costFirst ? i : i - 1;
      const raw = baseAtk * (2.8 + 0.06 * consumed);
      total += phys(raw, defense);
      total += Math.min(1, baseChance + 0.05 * consumed) * phys(raw, defense - extraPen);
    }
    total += phys(baseAtk * (2.8 + 0.06 * rounds) * 2.5, defense);
    return total;
  };
  const base = run(state);
  const out = base.skillOutput;
  expectOutput(out, 'ammo');
  close(out.totalDamage, 99735.72, '默认 20 发整匣');
  close(out.totalDamage, expected(), '默认 20 发手算');
  assert.ok(Number.isFinite(out.seconds) && out.seconds > 0);
  close(out.dps, out.totalDamage / out.seconds, '整匣 DPS');
  const reason = base.coverage.reason;
  assert.match(reason, /单发按所选耗弹叠攻与追加概率计算/);
  assert.match(reason, /原明细保留单发结果/);
  assert.match(reason, /整匣按 16\+0–4 发实际容量计算/);
  assert.match(reason, /逐发叠攻与追加概率/);
  assert.match(reason, /技能结束按耗尽时层数计一次/);
  assert.match(reason, /首发顺序可选/);
  const missing = base.coverage.missing.join('');
  assert.match(missing, /技能结束伤害只在整匣按耗尽层数计一次/);
  assert.match(missing, /首发耗弹与追加判定顺序可在高级配置切换/);

  const sixteenState = setTalentInput(state, lateranoKey, 0);
  const sixteen = run(sixteenState).skillOutput;
  expectOutput(sixteen, 'ammo');
  close(sixteen.totalDamage, 74964.96, '16 发先耗弹整匣');
  close(sixteen.totalDamage, expected({ laterano: 0 }), '16 发先耗弹手算');
  const lateState = setTalentInput(sixteenState, costFirstKey, false);
  const late = run(lateState).skillOutput;
  close(late.totalDamage, 71732.64, '16 发先判定整匣');
  close(late.totalDamage, expected({ laterano: 0, costFirst: false }), '16 发先判定手算');
  const twentyLate = run(setTalentInput(
    setTalentInput(state, lateranoKey, 4), costFirstKey, false)).skillOutput;
  close(twentyLate.totalDamage, 96130.44, '20 发先判定整匣');
  close(twentyLate.totalDamage, expected({ laterano: 4, costFirst: false }), '20 发先判定手算');

  const armored = run({ ...state, enemy: { ...state.enemy, defense: 500 } }).skillOutput;
  close(armored.totalDamage, expected({ defense: 500 }), '20 发逐发扣防');
  assert.ok(armored.totalDamage < out.totalDamage, '防御生效');
  const module = getOperatorById(id).modules.find(item => item.type === 'REA-X');
  assert.ok(module, 'REA-X 模组缺失');
  const reaState = setModuleStageSelection(setModuleSelection(state, module.id), 3);
  close(computeOperatorPanel(getOperatorById(id), reaState.operator).baseAtk, 837, 'REA-X 三级基础攻击');
  const rea = run({ ...reaState, enemy: { ...reaState.enemy, defense: 500 } }).skillOutput;
  close(rea.totalDamage, expected({
    baseAtk: 837, baseChance: 0.35, extraPen: 300, defense: 500,
  }), 'REA-X 三级穿防手算');

  const restoredState = decodeState(encodeState(lateState));
  assert.ok(restoredState, '分享');
  assert.equal(restoredState.talentInputs[lateranoKey], 0, '分享额外弹量');
  assert.equal(restoredState.talentInputs[costFirstKey], false, '分享首发假设');
  const restored = run(restoredState).skillOutput;
  close(restored.totalDamage, late.totalDamage, '分享总伤');
  close(restored.dps, late.dps, '分享 DPS');

  const timedState = setTalentInput(lateState, timeKey, 40);
  const timed = run(timedState).skillOutput;
  expectOutput(timed, 'ammo');
  assert.equal(timed.seconds, 40);
  close(timed.totalDamage, late.totalDamage, '手填耗时总伤');
  close(timed.dps, late.totalDamage / 40, '手填耗时 DPS');
  const timedRestored = decodeState(encodeState(timedState));
  assert.ok(timedRestored, '耗时分享');
  close(run(timedRestored).skillOutput.dps, timed.dps, '耗时分享 DPS');
});

test('信仰搅拌机 S3 默认30发满匣总伤54144待输入耗时，显式0和1仍非满', () => {
  const state = setup('char_4194_rmixer', 'sk3');
  const countKey = 'char_4194_rmixer:skill:sk3:explicitCount';
  const timeKey = 'char_4194_rmixer:skill:sk3:ammoSeconds';
  const defaultOut = run(state).skillOutput;
  expectOutput(defaultOut, 'ammo');
  close(defaultOut.totalDamage, 54144, '默认 30 发满匣总伤');
  assert.equal(defaultOut.seconds, null);
  assert.equal(defaultOut.dps, null);
  assert.equal(inputOf(defaultOut, timeKey).value, 0);
  assert.match(defaultOut.note, /受击反击不按攻击间隔，整匣实际耗时需手填/);
  assert.match(defaultOut.note, /整匣 DPS 待输入/);
  assert.equal(needsSkillTimeInput(defaultOut), true, '满匣缺耗时待输入');
  for (const count of [0, 1]) {
    const output = run(setTalentInput(state, countKey, count)).skillOutput;
    expectOutput(output, 'ammo');
    assert.equal(output.totalDamage, null, `反击 ${count} 次总伤`);
    assert.equal(output.dps, null, `反击 ${count} 次 DPS`);
    assert.equal(output.seconds, null, `反击 ${count} 次秒数`);
    assert.match(output.note, new RegExp(`已计反击 ${count} 次，整匣按 30 次计`));
    assert.equal(inputOf(output, timeKey).value, 0);
    assert.equal(needsSkillTimeInput(output), false, `反击 ${count} 次不误判待输入`);
  }
  const timedState = setTalentInput(state, timeKey, 40);
  const timed = run(timedState).skillOutput;
  expectOutput(timed, 'ammo');
  close(timed.totalDamage, 54144, '手填总伤');
  assert.equal(timed.seconds, 40);
  close(timed.dps, 54144 / 40, '手填 DPS');
  assert.equal(inputOf(timed, timeKey).value, 40);
  assert.doesNotMatch(timed.note, /整匣 DPS 待输入/);
  assert.equal(needsSkillTimeInput(timed), false, '手填后不再待输入');
});

test('乌尔比安 S3 等立即首击多计一轮，超标称时长截断到 25 秒', () => {
  const cases = [
    ['char_4145_ulpia', 11053.44 + 6908.4 * 3, 11053.44 + 6908.4 * 4],
    ['char_4179_monstr', 2399.4 * 8, 2399.4 * 9],
  ];
  for (const [id, afterTenExpected, immediateTenExpected] of cases) {
    const key = `${id}:skill:sk3:durationSeconds`;
    const state = setup(id, 'sk3');
    const afterTen = run(setTalentInput(state, key, 10)).skillOutput;
    expectOutput(afterTen, 'duration');
    close(afterTen.totalDamage, afterTenExpected, `${id} 间隔后首击 10 秒总伤`);
    const immediateState = { ...state, skill: { ...state.skill, firstHit: 'immediate' } };
    const immediate = run(setTalentInput(immediateState, key, 10)).skillOutput;
    expectOutput(immediate, 'duration');
    assert.equal(immediate.seconds, 10, `${id} 立即首击秒数`);
    close(immediate.totalDamage, immediateTenExpected, `${id} 立即首击 10 秒总伤`);
    close(immediate.dps, immediateTenExpected / 10, `${id} 立即首击 10 秒 DPS`);
    assert.match(immediate.note, /立即首击/);
    const atMax = run(setTalentInput(state, key, 25)).skillOutput;
    const over = run(setTalentInput(state, key, 30)).skillOutput;
    expectOutput(over, 'duration');
    assert.equal(atMax.seconds, 25, `${id} 标称 25 秒`);
    assert.equal(over.seconds, 25, `${id} 超长截断秒数`);
    assert.equal(inputOf(over, key).value, 25, `${id} 超长输入回显`);
    assert.equal(inputOf(over, key).max, 25, `${id} 标称上限`);
    close(over.totalDamage, atMax.totalDamage, `${id} 超长按 25 秒总伤`);
    close(over.dps, over.totalDamage / 25, `${id} 超长 DPS 分母`);
    assert.match(over.note, /有效攻击时间 25 秒/);
    assert.doesNotMatch(over.note, /有效攻击时间 30 秒/);
  }
});
