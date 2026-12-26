import { calculationSteps } from '../../../src/runtime/engine/calculator.js';
import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePlan } from '../../../src/runtime/engine/calculator.js';
import { parseModuleReplacement } from '../../../src/runtime/engine/module-overrides.js';
import { createInitialState, normalizeState } from '../../../src/runtime/state/defaults.js';
import { buildEnemyModule, buildOffenseModule, collectModules } from '../../../src/runtime/application/modules.js';
import { encodeState, decodeShare } from '../../../src/runtime/application/share.js';
import { renderOffenseCard } from '../../../src/runtime/ui/controls.js';
import { SHARE_VERSION } from '../../../src/runtime/data/versions.js';

const facts = {
  baseAttack: 1000,
  baseInterval: 1,
  damageType: 'physical',
  hitsPerAttack: 1,
  measure: 'hit',
  windowDuration: 15,
  firstHit: 'after',
};

const run = (effects, overrides = {}) => evaluatePlan({ facts: { ...facts, ...overrides }, effects });
const effect = (type, mode, value, extra = {}) => ({ type, mode, value, ...extra });
const near = (actual, expected, epsilon = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
};

test('增伤按来源组相加，不同组和独立倍率相乘', () => {
  const sameGroup = run([
    effect('damageIncrease', 'add', 0.2, { groupKey: 'common', source: '通用 A' }),
    effect('damageIncrease', 'add', 0.3, { groupKey: 'common', source: '通用 B' }),
  ]);
  near(sameGroup.summary.finalDamage, 1500);
  near(sameGroup.summary.damageIncreaseFactor, 1.5);
  assert.equal(sameGroup.summary.damageIncreaseGroups.length, 1);
  near(sameGroup.summary.damageIncreaseGroups[0].factor, 1.5);
  assert.match(calculationSteps(sameGroup).find((step) => step.id === 'final-mods').symbolic, /增伤分组/);

  const differentGroups = run([
    effect('damageIncrease', 'add', 0.2, { groupKey: 'talent' }),
    effect('damageIncrease', 'add', 0.3, { groupKey: 'skill' }),
  ]);
  near(differentGroups.summary.finalDamage, 1560);
  near(differentGroups.summary.damageIncreaseFactor, 1.56);
  assert.deepEqual(
    differentGroups.summary.damageIncreaseGroups.map((group) => group.groupKey).sort(),
    ['skill', 'talent'],
  );

  const independent = run([
    effect('damageIncrease', 'add', 0.2, { groupKey: 'independent' }),
    effect('damageIncrease', 'add', 0.3, { groupKey: 'independent' }),
  ]);
  near(independent.summary.finalDamage, 1560);
  near(independent.summary.damageIncreaseFactor, 1.56);

  const mixed = run([
    effect('damageIncrease', 'add', 0.2, { groupKey: 'common' }),
    effect('damageIncrease', 'add', 0.1, { groupKey: 'common' }),
    effect('damageIncrease', 'add', 0.3, { groupKey: 'talent' }),
    effect('damageIncrease', 'add', 0.2, { groupKey: 'independent' }),
  ]);
  near(mixed.summary.finalDamage, 1000 * 1.3 * 1.3 * 1.2);

  const legacyShape = run([
    effect('damageIncrease', 'add', 0.2),
    effect('damageIncrease', 'add', 0.3),
  ]);
  near(legacyShape.summary.finalDamage, 1500, 1e-8);
  assert.equal(legacyShape.summary.damageIncreaseGroups[0].groupKey, 'common');

  const scale = run([
    effect('damageScale', 'mult', 1.2),
    effect('damageScale', 'mult', 1.3),
  ]);
  near(scale.summary.finalDamage, 1560);
  near(scale.summary.damageIncreaseFactor, 1);
});

test('减伤逐来源相乘，汇总值只作为等效展示', () => {
  const both = run([
    effect('damageReduction', 'final', 0.2, { source: '减伤 A' }),
    effect('damageReduction', 'final', 0.3, { source: '减伤 B' }),
  ]);
  near(both.summary.finalDamage, 560);
  near(both.summary.damageReductionFactor, 0.56);
  near(both.summary.damageReduction, 0.44);
  const step = calculationSteps(both).find((item) => item.id === 'final-mods');
  assert.match(step.symbolic, /逐来源/);
  assert.match(step.expression, /× \(1 − 20\.00%\) × \(1 − 30\.00%\)/);

  const single = run([effect('damageReduction', 'final', 0.2)]);
  near(single.summary.finalDamage, 800);
  near(single.summary.damageReductionFactor, 0.8);

  const clamped = run([
    effect('damageReduction', 'final', 1.2),
    effect('damageReduction', 'final', -0.2),
    effect('damageReduction', 'final', 0.5),
  ]);
  near(clamped.summary.damageReductionFactor, 0);
  near(clamped.summary.finalDamage, 0);
});

test('攻击倍率按合并后下限结算，原生附加攻击受倍率门控，工具固定基数保持独立', () => {
  const multiplied = run([
    effect('attackScale', 'mult', 1.2),
    effect('attackScale', 'mult', 1.5),
  ]);
  near(multiplied.summary.finalDamage, 1800);
  near(multiplied.summary.attackScale, 1.8);

  const nativeZero = run([
    effect('attackScale', 'mult', 0),
    effect('attackAddition', 'add', 100),
  ]);
  near(nativeZero.summary.finalDamage, 0);

  const nativePositive = run([
    effect('attackScale', 'mult', 1.2),
    effect('attackAddition', 'add', 100),
  ]);
  near(nativePositive.summary.finalDamage, 1300);

  const negative = run([
    effect('attackScale', 'mult', -0.5),
    effect('attackAddition', 'add', 100),
  ]);
  near(negative.summary.attackScale, 0);
  near(negative.summary.finalDamage, 0);

  const successiveNegative = run([
    effect('attackScale', 'mult', -0.5),
    effect('attackScale', 'mult', -0.5),
  ]);
  near(successiveNegative.summary.attackScale, 0);

  const fixedBase = run([
    effect('attackScale', 'mult', 0),
    effect('attackAddition', 'add', 100),
    effect('flatDamage', 'add', 100),
  ]);
  near(fixedBase.summary.finalDamage, 100);
});

test('技能附加攻击走原生字段，固定直接附伤不被原生门控吞掉', () => {
  const withSkillAddition = createInitialState();
  withSkillAddition.skill.attackScale = 0;
  withSkillAddition.skill.flatDamage = 100;
  const plan = collectModules(withSkillAddition);
  assert.ok(plan.effects.some((row) => row.type === 'attackAddition' && row.value === 100));
  assert.ok(!plan.effects.some((row) => row.type === 'flatDamage'));
  near(evaluatePlan(plan).summary.finalDamage, 0);

  const direct = run(
    [
      effect('attackScale', 'mult', 2),
      effect('attackAddition', 'add', 100),
      effect('flatDamage', 'add', 50),
    ],
    {},
  );
  const withFixed = evaluatePlan({
    facts,
    effects: [
      effect('attackScale', 'mult', 2),
      effect('attackAddition', 'add', 100),
      effect('flatDamage', 'add', 50),
    ],
    damageComponents: [{
      id: 'fixed', name: '固定附伤', kind: 'additional', damageType: 'true',
      base: { value: 500 }, trigger: { type: 'onAttack' }, hits: 1,
    }],
  });
  near(direct.summary.finalDamage, 2150);
  near(withFixed.executions[1].singleDamage, 500);
});

test('元素伤害主路径只读 EpDamageResistance，EpResistance 独立保存但不串用', () => {
  const primary = run([
    effect('elementResistance', 'base', 0),
    effect('elementDirectResistance', 'base', 10),
  ], { damageType: 'elemental' });
  near(primary.summary.finalDamage, 1000);
  near(primary.summary.effectiveElemRes, 0);
  near(primary.summary.effectiveDirectElemRes, 10);

  const otherEnemy = run([
    effect('elementResistance', 'base', 10),
    effect('elementDirectResistance', 'base', 0),
  ], { damageType: 'elemental' });
  near(otherEnemy.summary.finalDamage, 900);
  near(otherEnemy.summary.effectiveDirectElemRes, 0);

  const enemy = buildEnemyModule({ enemy: {
    enabled: true, defense: 0, resistance: 0, elementalResistance: 10, elementDirectResistance: 0,
  } });
  assert.deepEqual(
    enemy.effects.filter((row) => row.type.startsWith('element')).map((row) => [row.type, row.value]),
    [['elementResistance', 10], ['elementDirectResistance', 0]],
  );
});

test('增伤来源组在状态、模块 JSON、外部协议和编辑器中贯通', () => {
  const state = createInitialState();
  state.offense.effects = [
    { id: 'a', enabled: true, label: '旧增伤', type: 'damageIncrease', value: 20 },
    { id: 'b', enabled: true, label: '技能增伤', type: 'damageIncrease', value: 30, groupKey: 'skill' },
    { id: 'c', enabled: true, label: '独立增伤', type: 'damageIncrease', value: 10, groupKey: 'independent' },
  ];
  const normalized = normalizeState(state);
  const offense = buildOffenseModule(normalized);
  assert.deepEqual(
    offense.effects.map((row) => row.groupKey),
    ['common', 'skill', 'independent'],
  );
  const plan = { facts, effects: offense.effects };
  near(evaluatePlan(plan).summary.damageIncreaseFactor, 1.2 * 1.3 * 1.1);

  const override = parseModuleReplacement('offense', [
    effect('damageIncrease', 'add', 0.2, { groupKey: 'talent' }),
    effect('damageIncrease', 'add', 0.3, { groupKey: 'skill' }),
  ]);
  near(evaluatePlan({ facts, effects: override.effects }).summary.finalDamage, 1560);

  const html = renderOffenseCard(normalized, {});
  assert.match(html, /data-bind="offense\.effects\.1\.groupKey"/);
  assert.match(html, /<option value="skill" selected>技能增伤组<\/option>/);
  assert.match(html, /独立（每行相乘）/);
});

test('外部效果归一化保留伤害语义字段，伤害倍率负因子不按属性规则翻正', () => {
  const semantic = [
    effect('damageScale', 'mult', 1.5, { skillDamageType: 'arts', primaryOnly: true }),
    effect('resistance', 'pctReduce', 0.2, { independent: true }),
  ];
  const override = parseModuleReplacement('offense', semantic);
  assert.deepEqual(override.effects.map(({ type, mode, value, skillDamageType, independent, primaryOnly }) => ({
    type, mode, value, skillDamageType, independent, primaryOnly,
  })), [
    { type: 'damageScale', mode: 'mult', value: 1.5, skillDamageType: 'arts', primaryOnly: true, independent: undefined },
    { type: 'resistance', mode: 'pctReduce', value: 0.2, skillDamageType: undefined, primaryOnly: undefined, independent: true },
  ]);
  near(evaluatePlan({ facts, effects: override.effects }).summary.finalDamage, 1000);

  const negative = run([
    effect('damageScale', 'mult', -0.5),
    effect('damageScale', 'mult', 2),
  ]);
  near(negative.summary.damageScale, -1);
  near(negative.summary.finalDamage, 0);
});

test('当前分享包含版本和伤害语义声明', () => {
  const state = createInitialState();
  state.enemy.elementalResistance = 10;
  state.offense.effects = [{
    id: 'legacy', enabled: true, label: '旧增伤', type: 'damageIncrease', value: 20,
  }];
  const raw = JSON.parse(Buffer.from(encodeState(state), 'base64url').toString('utf8'));
  assert.ok(raw.requiredFeatures.includes('damage-semantics-v2'));
  assert.equal(raw.version, SHARE_VERSION);
});
