import { calculationSteps } from '../src/runtime/engine/calculator.js';
import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';
import { calculate, calculateFromRawState } from '../src/runtime/application/calculate.js';
import { collectModules } from '../src/runtime/application/modules.js';
import { parseModuleReplacement } from '../src/runtime/engine/module-overrides.js';
import { normalizeEffect } from '../src/runtime/engine/effect-schema.js';
import { weishuAdapter } from '../src/runtime/adapters/weishu.js';
import { createInitialState, normalizeState } from '../src/runtime/state/defaults.js';
import { SHARE_VERSION } from '../src/runtime/data/versions.js';

// Additional engine suites share this test entry so data loading and process startup happen once.
import './cases/engine/overload-frames.mjs';
import './cases/engine/formula-pipeline.mjs';
import './cases/engine/direct-damage.mjs';
import './cases/engine/attack-proc.mjs';
import './cases/engine/branch-window.mjs';
import './cases/engine/penetration.mjs';
import './cases/engine/progression.mjs';
import './cases/engine/self-hp.mjs';

function facts(overrides = {}) {
  return {
    operatorName: '测试干员',
    skillName: '测试技能',
    damageType: 'physical',
    baseAttack: 1000,
    baseInterval: 1,
    hitsPerAttack: 1,
    measure: 'hit',
    windowDuration: 15,
    firstHit: 'after',
    ...overrides,
  };
}

function plan(effects, factOverrides = {}) {
  return { facts: facts(factOverrides), effects, warnings: [], notes: [], hooks: {}, modules: [] };
}

function close(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${expected}, got ${actual}`);
}

test('PRTS 属性四则运算示例：真银斩 + 慕斯 + 槐琥 = 1560', () => {
  const result = evaluatePlan(plan([
    { type: 'attack', mode: 'directPct', value: 2.0, source: '真银斩 +200%' },
    { type: 'attack', mode: 'directPct', value: -0.4, source: '挠伤 -40%（直接乘算）' },
    { type: 'attack', mode: 'finalMult', value: -0.4, source: '寸劲 -40%（最终乘算）' },
  ]));
  assert.equal(result.summary.finalAtk, 1560);
  // 源伤害 = 1560，目标 0 防
  assert.equal(result.summary.finalDamage, 1560);
});

test('属性四则运算的顺序：最终加算在直接乘算后，最终乘算最后', () => {
  const result = evaluatePlan(plan([
    { type: 'attack', mode: 'directAdd', value: 100, source: '直接加算' },
    { type: 'attack', mode: 'directPct', value: 0.5, source: '直接乘算' },
    { type: 'attack', mode: 'finalAdd', value: 200, source: '最终加算' },
    { type: 'attack', mode: 'finalMult', value: 1.2, source: '最终乘算' },
  ]));
  // ((1000 + 100) * 1.5 + 200) * 1.2 = (1650 + 200) * 1.2 = 2220
  assert.equal(result.summary.finalAtk, 2220);
});

test('直接乘算的 1+Σ 小于 0 时按 0 计', () => {
  const result = evaluatePlan(plan([
    { type: 'attack', mode: 'directPct', value: -2, source: '超量减攻' },
    { type: 'attack', mode: 'finalAdd', value: 300, source: '最终加算' },
  ]));
  assert.equal(result.summary.finalAtk, 300);
});

test('物理：防御减伤、5% 保底与后续乘区', () => {
  const withDefense = evaluatePlan(plan(
    [
      { type: 'defense', mode: 'base', value: 1200 },
      { type: 'damageScale', mode: 'mult', value: 1.2 },
      { type: 'fragile', mode: 'namedMax', value: 0.4, effectKey: '脆弱', scope: 'all' },
    ],
    { baseAttack: 1000, damageType: 'physical' },
  ));
  // max(50, 1000 - 1200) = 50；50 * 1.2 * 1.4 = 84
  assert.equal(withDefense.summary.isMinimum, true);
  assert.equal(withDefense.summary.mitigatedDamage, 50);
  assert.equal(withDefense.summary.finalDamage, 84);

  const normal = evaluatePlan(plan([{ type: 'defense', mode: 'base', value: 800 }]));
  assert.equal(normal.summary.finalDamage, 200);
  assert.equal(normal.summary.isMinimum, false);
});

test('物理穿透：先固定穿透，再乘 (1 - 百分比穿透)', () => {
  const result = evaluatePlan(plan(
    [
      { type: 'defense', mode: 'base', value: 1000 },
      { type: 'defense', mode: 'pctReduce', value: 0.2 },
      { type: 'defPen', mode: 'flat', value: 100 },
      { type: 'defPen', mode: 'pct', value: 0.3 },
    ],
    { baseAttack: 1000 },
  ));
  // 减防后 = 800；有效防御 = (1 - .3) * (800 - 100) = 490；伤害 = 510
  close(result.summary.effectiveDefense, 490);
  close(result.summary.finalDamage, 510);
});

test('法术：有效法抗与 5% 保底，法抗不为负也不超过 100', () => {
  const half = evaluatePlan(plan(
    [{ type: 'resistance', mode: 'base', value: 50 }],
    { damageType: 'arts' },
  ));
  assert.equal(half.summary.finalDamage, 500);

  const immune = evaluatePlan(plan(
    [{ type: 'resistance', mode: 'base', value: 120 }],
    { damageType: 'arts' },
  ));
  assert.equal(immune.summary.effectiveRes, 100);
  assert.equal(immune.summary.finalDamage, 50);
  assert.equal(immune.summary.isMinimum, true);

  const zero = evaluatePlan(plan(
    [{ type: 'resistance', mode: 'base', value: 0 }, { type: 'resistance', mode: 'flatReduce', value: 30 }],
    { damageType: 'arts' },
  ));
  assert.equal(zero.summary.effectiveRes, 0);
  assert.equal(zero.summary.finalDamage, 1000);

  const pen = evaluatePlan(plan(
    [
      { type: 'resistance', mode: 'base', value: 50 },
      { type: 'resPen', mode: 'flat', value: 10 },
      { type: 'resPen', mode: 'pct', value: 0.2 },
    ],
    { damageType: 'arts' },
  ));
  // 有效法抗 = (1-.2)*(50-10)=32 → 680
  assert.equal(pen.summary.effectiveRes, 32);
  close(pen.summary.finalDamage, 680);
});

test('真实伤害无视防御法抗，但仍吃最终乘区', () => {
  const result = evaluatePlan(plan(
    [
      { type: 'defense', mode: 'base', value: 5000 },
      { type: 'resistance', mode: 'base', value: 100 },
      { type: 'damageScale', mode: 'mult', value: 1.5 },
      { type: 'damageReduction', mode: 'final', value: 0.2 },
    ],
    { damageType: 'true' },
  ));
  assert.equal(result.summary.finalDamage, 1200);
});

test('元素伤害：元素抗性与 5% 保底', () => {
  const result = evaluatePlan(plan(
    [{ type: 'elementResistance', mode: 'base', value: 60 }],
    { damageType: 'elemental' },
  ));
  assert.equal(result.summary.finalDamage, 400);

  const high = evaluatePlan(plan(
    [{ type: 'elementResistance', mode: 'base', value: 100 }],
    { damageType: 'elemental' },
  ));
  assert.equal(high.summary.finalDamage, 50);
  assert.equal(high.summary.isMinimum, true);
});

test('攻击力倍率与倍率提升相乘，附加攻击力加在基本伤害上', () => {
  const result = evaluatePlan(plan(
    [
      { type: 'attackScale', mode: 'mult', value: 1.1, source: '技能倍率' },
      { type: 'attackScale', mode: 'mult', value: 1.2, source: '倍率提升' },
      { type: 'flatDamage', mode: 'add', value: 100, source: '附加攻击力' },
    ],
    { baseAttack: 1000 },
  ));
  assert.equal(result.summary.basicDamage, 1000 * 1.1 * 1.2 + 100);
  assert.equal(result.summary.finalDamage, 1420);
});

test('脆弱：同名同 scope 取最高；不同名/不同 scope 分别相乘', () => {
  const artsResult = evaluatePlan(plan(
    [
      { type: 'fragile', mode: 'namedMax', value: 0.4, effectKey: '脆弱', scope: 'all' },
      { type: 'fragile', mode: 'namedMax', value: 0.25, effectKey: '脆弱', scope: 'all' },
      { type: 'fragile', mode: 'namedMax', value: 0.3, effectKey: '法术脆弱', scope: 'all' },
      { type: 'fragile', mode: 'namedMax', value: 0.5, effectKey: '法术脆弱', scope: 'arts' },
    ],
    { damageType: 'arts' },
  ));
  // 通用「脆弱」最高 0.4；「法术脆弱」同组（all 与 arts 是不同 scope 组）分别生效：
  // 1.4 * 1.3 * 1.5 = 2.73
  assert.ok(Math.abs(artsResult.summary.fragileFactor - 2.73) < 1e-12);

  const physicalResult = evaluatePlan(plan(
    [
      { type: 'fragile', mode: 'namedMax', value: 0.4, effectKey: '脆弱', scope: 'all' },
      { type: 'fragile', mode: 'namedMax', value: 0.25, effectKey: '脆弱', scope: 'all' },
    ],
    { damageType: 'physical' },
  ));
  assert.equal(physicalResult.summary.fragileFactor, 1.4);
});

test('脆弱回归：显式 effectKey 改名后同组取高；缺键旧裸输入同源取高、异源相乘', () => {
  const explicit = evaluatePlan(plan([
    { type: 'fragile', mode: 'namedMax', value: 0.4, effectKey: '同名', source: '旧来源', name: '旧名', scope: 'all' },
    { type: 'fragile', mode: 'namedMax', value: 0.25, effectKey: '同名', source: '新来源', name: '新名', scope: 'all' },
  ]));
  assert.equal(explicit.summary.fragileFactor, 1.4);
  assert.equal(explicit.summary.finalDamage, 1400);

  const sameSource = evaluatePlan(plan([
    { type: 'fragile', mode: 'namedMax', value: 0.2, source: '旧裸来源' },
    { type: 'fragile', mode: 'namedMax', value: 0.1, source: '旧裸来源' },
  ]));
  assert.equal(sameSource.summary.fragileFactor, 1.2);
  assert.equal(sameSource.summary.finalDamage, 1200);

  const differentSources = evaluatePlan(plan([
    { type: 'fragile', mode: 'namedMax', value: 0.2, source: '来源甲' },
    { type: 'fragile', mode: 'namedMax', value: 0.1, source: '来源乙' },
  ]));
  close(differentSources.summary.fragileFactor, 1.32);
  close(differentSources.summary.finalDamage, 1320);
});

test('通用暴击已移除：不再输出暴击因子，也不再把 critRate/critDamage 计入或追溯', () => {
  const result = evaluatePlan(plan([
    { type: 'damageScale', mode: 'mult', value: 1.2 },
    { type: 'critRate', mode: 'add', value: 1 },
    { type: 'critDamage', mode: 'add', value: 1 },
  ]));
  assert.equal(result.summary.finalDamage, 1200);
  for (const key of ['critFactor', 'critRate', 'critDamage']) {
    assert.equal(key in result.summary, false);
  }
  const output = JSON.stringify({
    summary: result.summary, shared: result.shared, executions: result.executions,
  });
  assert.doesNotMatch(output, /critFactor|critRate|critDamage|暴击/);
});

test('攻速、攻击间隔和帧量化（30 fps）', () => {
  const result = evaluatePlan(plan(
    [
      { type: 'attackScale', mode: 'mult', value: 0.89 / 0.78 },
    ],
    { baseAttack: 1000, baseInterval: 0.78, firstHit: 'after', windowDuration: 10, measure: 'window' },
  ));
  // 0.78s × 30 = 23.4 → 23 帧（round）→ 0.7667s；10s 窗口：ceil(300/23)-1 = 14-1? 300/23=13.04 → ceil=14 → 13 轮
  assert.equal(result.summary.frames, 23);
  assert.equal(result.summary.attackRounds, 13);
  assert.ok(Math.abs(result.summary.actualInterval - 23 / 30) < 1e-12);
});

test('攻速加成与攻击间隔缩短、首击口径', () => {
  const after = evaluatePlan(plan(
    [
      { type: 'attackScale', mode: 'mult', value: 1.1 },
      { type: 'interval', mode: 'add', value: -0.11 },
      { type: 'aspd', mode: 'add', value: 0 },
    ],
    { baseAttack: 630, baseInterval: 1, hitsPerAttack: 5, windowDuration: 15, firstHit: 'after', measure: 'window' },
  ));
  assert.equal(after.summary.frames, 27);
  assert.equal(after.summary.actualInterval, 0.9);
  assert.equal(after.summary.attackRounds, 16);
  assert.equal(after.summary.hitCount, 80);
  assert.equal(after.summary.totalDamage, 630 * 1.1 * 0 + 0 + 80 * 693);
  assert.equal(after.summary.dps, (80 * 693) / 15);

  const immediate = evaluatePlan(plan(
    [
      { type: 'attackScale', mode: 'mult', value: 1.1 },
      { type: 'interval', mode: 'add', value: -0.11 },
    ],
    { baseAttack: 630, baseInterval: 1, hitsPerAttack: 5, windowDuration: 15, firstHit: 'immediate', measure: 'window' },
  ));
  assert.equal(immediate.summary.attackRounds, 17);
  assert.equal(immediate.summary.hitCount, 85);
});

test('窗口恰好等于间隔：左闭右开，不把窗口末端的命中算进去', () => {
  const after = evaluatePlan(plan([], { baseAttack: 1000, baseInterval: 1, windowDuration: 5, firstHit: 'after', measure: 'window' }));
  assert.equal(after.summary.frames, 30);
  assert.equal(after.summary.attackRounds, 4); // t=1,2,3,4（t=5 不计）
  const immediate = evaluatePlan(plan([], { baseAttack: 1000, baseInterval: 1, windowDuration: 5, firstHit: 'immediate', measure: 'window' }));
  assert.equal(immediate.summary.attackRounds, 5); // t=0,1,2,3,4
});

test('窗口非正按 15 秒、超限按 3600 秒告警并给出对应边界结果；hit 非正不告警', () => {
  for (const windowDuration of [0, -5]) {
    const result = evaluatePlan(plan([], {
      baseAttack: 1000, baseInterval: 1, windowDuration, firstHit: 'immediate', measure: 'window',
    }));
    assert.equal(result.summary.windowDuration, 15);
    assert.equal(result.summary.attackRounds, 15);
    assert.equal(result.summary.dps, 1000);
    assert.ok(result.warnings.some((warning) => warning.includes('窗口时长必须大于 0')));
  }

  const over = evaluatePlan(plan([], {
    baseAttack: 1000, baseInterval: 1, windowDuration: 4000, firstHit: 'after', measure: 'window',
  }));
  assert.equal(over.summary.windowDuration, 3600);
  assert.equal(over.summary.attackRounds, 3599);
  close(over.summary.dps, (1000 * 3599) / 3600);
  assert.ok(over.warnings.some((warning) => warning.includes('窗口时长超过 3600 秒')));

  const hit = evaluatePlan(plan([], { baseAttack: 1000, windowDuration: -5, measure: 'hit' }));
  assert.equal(hit.summary.measure, 'hit');
  assert.equal(hit.warnings.some((warning) => warning.includes('窗口时长')), false);
});

test('攻速低于 20 被钳制，最终攻击力乘区顺序与属性范围', () => {
  const result = evaluatePlan(plan(
    [{ type: 'aspd', mode: 'add', value: -500 }],
    { baseInterval: 1 },
  ));
  assert.equal(result.summary.aspd, 20);
  assert.ok(result.warnings.some((warning) => warning.includes('攻击速度')));
});

test('卫戍协议适配器：炎 100 层 → 攻击力 +113%，未达到激活人数时有提示', () => {
  const state = createInitialState();
  state.offense.enabled = false;
  state.enemy.enabled = false;
  state.modeState.weishu = { covenant: 'yan', count: 3, layers: 100, normalEquip: 0, advancedEquip: 0 };
  const result = calculate(state, { adapter: weishuAdapter });
  close(result.summary.finalAtk, 630 * 2.19);
  close(result.summary.finalDamage, 630 * 2.19 * 1.1);

  state.modeState.weishu = { covenant: 'yan', count: 2, layers: 100, normalEquip: 0, advancedEquip: 0 };
  const inactive = calculate(state, { adapter: weishuAdapter });
  close(inactive.summary.finalAtk, 667.8);
  assert.ok(inactive.warnings.some((warning) => warning.includes('炎')));
});

test('卫戍协议适配器：精准 3 人进阶注入 30% 穿透，灵巧注入攻速，单独限制', () => {
  const state = createInitialState();
  state.skill.measure = 'hit';
  state.offense.enabled = false;
  state.enemy.enabled = true;
  state.enemy.defense = 1000;
  state.enemy.fragile = [];
  state.modeState.weishu = { covenant: 'precision', count: 3, layers: 50, normalEquip: 0, advancedEquip: 0 };
  const result = calculate(state, { adapter: weishuAdapter });
  close(result.summary.finalAtk, 630 * 1.76);
  close(result.summary.finalDamage, 630 * 1.76 * 1.1 - 700);
  assert.equal(result.summary.defPctPen, 0.3);
  assert.equal(result.summary.resPctPen, 0.3);

  state.modeState.weishu = { covenant: 'agile', count: 2, layers: 10, normalEquip: 0, advancedEquip: 0 };
  const agile = calculate(state, { adapter: weishuAdapter });
  assert.equal(agile.summary.aspd, 132);

  state.modeState.weishu = { covenant: 'solo', count: 2, layers: 0, normalEquip: 0, advancedEquip: 0 };
  const solo = calculate(state, { adapter: weishuAdapter });
  close(solo.summary.finalAtk, 667.8);
  assert.ok(solo.warnings.some((warning) => warning.includes('独行')));
});

test('卫戍协议不再处理单段限伤：超过 30 万原样输出，旧 bossCap 输入不生效', () => {
  const state = createInitialState();
  state.mode = 'weishu';
  state.offense.enabled = false;
  state.enemy.enabled = false;
  state.skill = {
    ...state.skill, damageType: 'physical', selfAtkPct: 100000, selfAspd: 0, intervalAdd: 0, attackScale: 1,
    flatDamage: 0, hitsPerAttack: 1, selfDamageScale: 1, windowDuration: 15, measure: 'hit', firstHit: 'after',
  };
  state.modeState.weishu = { ...weishuAdapter.defaultState, covenant: 'none', bossCap: true };
  const result = calculate(state, { adapter: weishuAdapter });
  assert.ok(result.summary.damageBeforeHooks > 300000);
  assert.equal(result.summary.finalDamage, result.summary.damageBeforeHooks);
  assert.ok(!calculationSteps(result).some((step) => step.id === 'weishu-boss-cap'));
  assert.equal(result.summary.hookApplied, false);
});

test('卫戍适配器按 20 fps 默认：帧数随 fps 改变，结果仍一致', () => {
  const state = createInitialState();
  state.mode = 'weishu';
  state.offense.enabled = false;
  state.enemy.enabled = false;
  state.modeState.weishu = { ...weishuAdapter.defaultState, covenant: 'none' };
  state.settings = { fps: 20 };
  const result = calculate(state, { adapter: weishuAdapter });
  assert.equal(result.summary.frames, 14);
  assert.equal(result.summary.attackRounds, 21);
  assert.equal(result.summary.hitCount, 105);
  close(result.summary.dps, (21 * 5 * 734.58) / 15);
});

test('干员 / 技能是必选模块：URL 替换会被拒绝，强行写入状态也不会替换本地输出', () => {
  const state = createInitialState();
  const before = calculate(state, { adapter: null });
  assert.throws(() => parseModuleReplacement('operator', {
    facts: { baseAttack: 800, baseInterval: 1.2 },
    effects: [],
  }), /不可替换/);
  assert.throws(() => parseModuleReplacement('skill', { effects: [] }), /不可替换/);

  // 即使旧状态 / 手写状态硬塞了 operator 键，收集模块时也会忽略它。
  state.moduleOverrides.operator = {
    name: '不应生效的外挂干员',
    facts: { operatorName: '外挂干员', baseAttack: 800, baseInterval: 1.2 },
    effects: [{ type: 'aspd', mode: 'add', value: 20, source: '不应生效' }],
  };
  state.moduleOverrides.skill = {
    name: '不应生效的外挂技能',
    facts: { damageType: 'arts', hitsPerAttack: 1, measure: 'hit' },
    effects: [],
  };
  const after = calculate(state, { adapter: null });
  assert.equal(after.summary.totalDamage, before.summary.totalDamage);
  const operatorModule = after.modules.find((module) => module.id === 'operator');
  assert.equal(operatorModule.replaced, undefined);
  assert.equal(operatorModule.facts.operatorName, '能天使');
  assert.equal(after.modules.find((module) => module.id === 'skill').facts.skillName, '过载模式');

  const clean = normalizeState(JSON.parse(JSON.stringify(state)));
  assert.equal('operator' in clean.moduleOverrides, false);
  assert.equal('skill' in clean.moduleOverrides, false);
});

test('可选模块替换 JSON：坏 JSON、缺 effects、未知效果与不可替换模块的处理', () => {
  assert.throws(() => parseModuleReplacement('operator', { effects: [] }), /不可替换/);
  assert.throws(() => parseModuleReplacement('skill', { effects: [] }), /不可替换/);
  assert.throws(() => parseModuleReplacement('offense', '{oops'), /JSON 解析失败/);
  const mod = parseModuleReplacement('offense', {
    effects: [{ type: 'nope', mode: 'x', value: 1 }],
  });
  assert.ok(mod.warnings.length >= 1);
  assert.throws(() => parseModuleReplacement('offense', { name: 'x' }), /effects/);
  assert.throws(() => parseModuleReplacement('offense', { effects: 'bad' }), /effects 必须是数组/);
  assert.throws(() => parseModuleReplacement('unknown', []), /不可替换/);
  assert.deepEqual(mod.facts, {});
});

test('模块替换 JSON：offense / enemy 可替换，且替换优先于本地模块 enabled', () => {
  const state = createInitialState();
  state.skill.measure = 'hit';
  state.enemy.enabled = false;
  state.moduleOverrides.offense = parseModuleReplacement('offense', [
    { type: 'attack', mode: 'directAdd', value: 100, source: '替换 · 攻击力 +100' },
  ]);
  let result = calculate(state, { adapter: null });
  close(result.summary.finalAtk, 730 * 1.06);
  close(result.summary.finalDamage, 730 * 1.06 * 1.1);

  // 本地开关关闭也不会禁用已加载的替换模块：替换的是模块输出本身。
  state.offense.enabled = false;
  state.moduleOverrides.enemy = parseModuleReplacement('enemy', [
    { type: 'defense', mode: 'base', value: 900 },
  ]);
  result = calculate(state, { adapter: null });
  close(result.summary.finalAtk, 730 * 1.06);
  close(result.summary.finalDamage, 730 * 1.06 * 1.1 * 0.05);
  assert.equal(result.modules.find((module) => module.id === 'offense').replaced, true);
  assert.equal(result.modules.find((module) => module.id === 'enemy').replaced, true);
});

test(`normalizeState v${SHARE_VERSION}：选择回退、数值夹取、旧版本状态回退初始、moduleOverrides 清洗`, () => {
  const clean = normalizeState({
    version: SHARE_VERSION,
    mode: 'weishu',
    operator: { id: 'char_103_angel', potential: 99, moduleId: 'bad', moduleStage: 99 },
    skill: {
      id: 'sk3', level: 999, damageType: 'magic', hitsPerAttack: 5.9, measure: 'window',
      firstHit: 'immediate', windowDuration: 9999, selfAtkPct: '30',
    },
    offense: { enabled: true, effects: [{ type: 'atkPct', value: '50', label: '  keep  ' }, { type: 'bad', value: 1 }] },
    enemy: { defense: '-5', resistance: 999, fragile: [{ label: '脆弱', value: 20, scope: 'nope' }] },
    modeState: { weishu: { covenant: 'yan', count: 3, layers: 100, bossCap: false, injected: 'x' } },
    settings: { fps: 999 },
    moduleOverrides: { enemy: { name: 'x', effects: [{ type: 'aspd', mode: 'add', value: 30 }] } },
  });
  assert.equal(clean.version, SHARE_VERSION);
  assert.equal(clean.operator.id, 'char_103_angel');
  assert.equal(clean.operator.potential, 6);
  assert.equal(clean.operator.moduleId, 'none');
  assert.equal(clean.skill.level, 10);
  assert.equal(clean.skill.damageType, 'physical');
  assert.equal(clean.skill.hitsPerAttack, 5);
  assert.equal(clean.skill.selfAtkPct, 30);
  assert.equal(clean.skill.windowDuration, 3600);
  assert.equal(clean.offense.effects.length, 1);
  assert.equal(clean.offense.effects[0].value, 50);
  assert.equal(clean.enemy.defense, 0);
  assert.equal(clean.enemy.resistance, 100);
  assert.equal(clean.enemy.fragile[0].scope, 'all');
  assert.equal(clean.modeState.weishu.layers, 100);
  assert.equal('bossCap' in clean.modeState.weishu, false);
  assert.equal('injected' in clean.modeState.weishu, false);
  assert.equal(clean.settings.fps, 240);
  assert.equal(clean.moduleOverrides.enemy.effects.length, 1);
  assert.equal(clean.moduleOverrides.offense, null);

  // 旧 v1 状态不是当前输入格式 → 安全回退初始演示状态
  const old = normalizeState({ attacker: { baseAtk: 700 }, externalModules: [] });
  assert.equal(old.version, SHARE_VERSION);
  assert.equal(old.operator.id, 'char_103_angel');
  assert.equal('operator' in old.moduleOverrides, false);
});

test('不可信输入经 calculateFromRawState 归一化，严格 calculate 不回退无效选择', () => {
  const raw = {
    version: SHARE_VERSION,
    operator: { id: 'char_103_angel', potential: 99, moduleId: 'missing', moduleStage: 99 },
    skill: {
      id: 'sk3', level: 999, damageType: 'magic', hitsPerAttack: 99,
      measure: 'window', firstHit: 'after', windowDuration: 9999, selfAtkPct: '30',
    },
    offense: {
      enabled: true,
      effects: [{ id: 'row-1', type: 'atkPct', value: '50', label: '  测试  ', enabled: true }],
    },
    enemy: { defense: '-5', resistance: 999 },
    settings: { fps: 999 },
  };
  const normalized = normalizeState(raw);
  const fromRaw = calculateFromRawState(raw, { adapter: null });
  const explicit = calculate(normalized, { adapter: null });
  assert.equal(fromRaw.summary.fps, 240);
  assert.equal(normalized.settings.fps, 240);
  assert.deepEqual(fromRaw, explicit);
  assert.equal(calculate({ ...raw, operator: { ...raw.operator, id: 'missing' } }, { adapter: null }).coverage.status, 'unsupported');
});

test('evaluatePlan 不依赖 UI/模块，纯 JSON 可直接调用', () => {
  const result = evaluatePlan({
    facts: {
      damageType: 'arts', baseAttack: 735, baseInterval: 1.6, hitsPerAttack: 1,
      measure: 'window', windowDuration: 15, firstHit: 'after',
    },
    effects: [
      { type: 'attack', mode: 'directPct', value: 1.3 },
      { type: 'interval', mode: 'add', value: -1.1 },
    ],
    hooks: {},
  }, { settings: { fps: 30 } });
  // 735*2.3=1690.5；interval 0.5s→15帧；15s→ceil(450/15)-1=29 轮
  close(result.summary.finalAtk, 1690.5);
  assert.equal(result.summary.frames, 15);
  assert.equal(result.summary.attackRounds, 29);
  assert.equal(calculationSteps(result)[0].id, 'attribute');
});

test('normalizeEffect 拒绝未知 type/mode 与非有限数值', () => {
  assert.equal(normalizeEffect({ type: 'attack', mode: 'directPct', value: '0.5' }).value, 0.5);
  assert.equal(normalizeEffect({ type: 'nope', mode: 'add', value: 1 }), null);
  assert.equal(normalizeEffect({ type: 'attack', mode: 'add', value: NaN }), null);
  assert.equal(normalizeEffect({ type: 'fragile', mode: 'namedMax', value: 0.4, effectKey: 'A', scope: 'arts' }).scope, 'arts');
  assert.deepEqual(
    normalizeEffect({ type: 'damageScale', mode: 'mult', value: 1.5, skillDamageType: 'arts', primaryOnly: true }),
    { type: 'damageScale', mode: 'mult', value: 1.5, source: '伤害倍率 · 倍率提升（乘算）', skillDamageType: 'arts', primaryOnly: true },
  );
  assert.equal(normalizeEffect({ type: 'resistance', mode: 'pctReduce', value: 0.2, independent: true }).independent, true);
  assert.equal(normalizeEffect({ type: 'damageScale', mode: 'mult', value: 1.5, skillDamageType: 'poison' }), null);
  assert.equal(normalizeEffect({ type: 'resistance', mode: 'pctReduce', value: 0.2, independent: 'yes' }), null);
  assert.equal(normalizeEffect({ type: 'damageScale', mode: 'mult', value: 1.5, primaryOnly: 1 }), null);
});

test('normalizeEffect 缺 effectKey 时 name 优先于 source，并兼容 60 字截断', () => {
  assert.equal(
    normalizeEffect({ type: 'fragile', mode: 'namedMax', value: 0.2, name: '名称', source: '来源' }).effectKey,
    '名称',
  );
  assert.equal(
    normalizeEffect({ type: 'fragile', mode: 'namedMax', value: 0.2, source: '仅来源' }).effectKey,
    '仅来源',
  );
  const longName = '名'.repeat(70);
  assert.equal(
    normalizeEffect({ type: 'fragile', mode: 'namedMax', value: 0.2, name: longName, source: '来源' }).effectKey,
    `${longName.slice(0, 59)}…`,
  );
});

test('facts.isNormalAttack 显式布尔优先 skillId；含 attackProc 时普通与普攻主指标标签', () => {
  const proc = { name: '测试', chance: 0.5, scale: 2 };
  const ordinary = evaluatePlan(plan([], { attackProc: proc }));
  assert.equal(ordinary.summary.primary.label, '每轮期望合计');

  const normal = evaluatePlan(plan([], { skillId: 'normal', attackProc: proc }));
  assert.equal(normal.summary.primary.label, '期望 · 一次普攻合计');

  const forcedOff = evaluatePlan(plan([], { skillId: 'normal', isNormalAttack: false, attackProc: proc }));
  assert.equal(forcedOff.summary.primary.label, '每轮期望合计');

  const forcedOn = evaluatePlan(plan([], { skillId: 'other', isNormalAttack: true, attackProc: proc }));
  assert.equal(forcedOn.summary.primary.label, '期望 · 一次普攻合计');

  const legacy = evaluatePlan(plan([], { skillId: 'normal' }));
  assert.equal(legacy.summary.primary.label, '一次普攻合计');
});
