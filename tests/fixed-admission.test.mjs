import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPlanEvaluator, evaluatePlan,
} from '../src/runtime/engine/calculator.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { collectModules } from '../src/runtime/application/modules.js';
import { resolveFixedReference } from '../src/runtime/mechanics/fixed-approval.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
  `${label ? `${label}: ` : ''}${actual} != ${expected}`,
);
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const planFor = state => collectModules(state, { adapter: standardAdapter });
const mutateComposition = (plan, mutate) => {
  const composition = structuredClone(plan.facts.composition);
  mutate(composition);
  return { ...plan, facts: { ...plan.facts, composition } };
};

const approvedPlan = planFor(setup('char_4082_qiubai', 'sk2'));
assert.equal(approvedPlan.facts.composition?.type, 'fixed');
const evaluate = createPlanEvaluator(undefined, { resolveFixedReference });

test('获准固定分段通过装配后的低层入口，未装配与伪造标记拒绝', () => {
  const result = evaluate(approvedPlan);
  assert.deepEqual(result.summary.parts.map(part => part.id), ['open', 'window', 'end']);
  assert.equal(result.summary.dps, null);
  close(result.summary.totalDamage, 15575.04, '仇白 S2 分段合计');

  assert.throws(() => evaluatePlan(approvedPlan), /未获批准/);
  assert.throws(() => evaluatePlan(approvedPlan, { resolveFixedReference: () => 'open' }), /未获批准/);
  assert.throws(() => createPlanEvaluator(undefined, { resolveFixedReference: 'open' }), /函数/);

  const forged = mutateComposition(approvedPlan, composition => {
    composition.approved = true;
  });
  assert.throws(() => evaluate(forged), /未支持字段/);
  const forgedFacts = {
    ...approvedPlan,
    facts: { ...approvedPlan.facts, operatorId: 'char_103_angel', skillId: 'sk1', approved: true, executionType: 'fixed' },
  };
  assert.throws(() => evaluate(forgedFacts),
    /固定分段技能未获批准.*char_103_angel:sk1.*预期已审核技能.*实际无对应审核声明/);
});

test('未获准同构技能、错误参考段/时点/时长/类型命中均拒绝', () => {
  const isomorphic = {
    ...approvedPlan,
    facts: { ...approvedPlan.facts, operatorId: 'char_1050_chen3', skillId: 'sk3' },
  };
  assert.throws(() => evaluate(isomorphic),
    /固定分段技能未获批准.*char_1050_chen3:sk3.*预期已审核技能.*实际无对应审核声明/);

  const wrongReference = createPlanEvaluator(undefined, { resolveFixedReference: () => 'missing' });
  assert.throws(() => wrongReference(approvedPlan), /参考阶段/);
  assert.throws(() => createPlanEvaluator(undefined, { resolveFixedReference: () => '' })(approvedPlan), /参考阶段/);

  assert.throws(() => evaluate(mutateComposition(approvedPlan, composition => {
    composition.parts.find(part => part.id === 'end').at = 4;
  })), /固定分段阶段时点无效.*char_4082_qiubai:sk2.*parts\[2\]\.at.*预期 4\.88.*实际 4/);
  assert.throws(() => evaluate(mutateComposition(approvedPlan, composition => {
    composition.duration = 6;
  })), /固定分段阶段次序或结构无效.*char_4082_qiubai:sk2.*duration.*预期 5.*实际 6/);
  assert.throws(() => evaluate(mutateComposition(approvedPlan, composition => {
    composition.parts.find(part => part.id === 'window').damageType = 'arts';
  })), /固定分段阶段伤害类型无效.*char_4082_qiubai:sk2.*parts\[1\]\.damageType.*预期 physical.*实际 arts/);
  assert.throws(() => evaluate(mutateComposition(approvedPlan, composition => {
    composition.parts.find(part => part.id === 'window').hits = 2;
  })), /固定分段阶段命中次数无效.*char_4082_qiubai:sk2.*parts\[1\]\.hits.*预期 1.*实际 2/);
  assert.throws(() => evaluate(mutateComposition(approvedPlan, composition => {
    composition.parts.find(part => part.id === 'end').at = 0;
  })), /时点/);
});

test('直接审核拒绝时定位技能、字段或阶段及预期实际并保留原错误关键词', () => {
  const reject = (mutate, pattern) => assert.throws(
    () => resolveFixedReference(mutateComposition(approvedPlan, mutate).facts),
    pattern,
  );

  assert.throws(() => resolveFixedReference({
    ...approvedPlan.facts, operatorId: 'char_103_angel', skillId: 'sk1',
  }), /固定分段技能未获批准.*char_103_angel:sk1.*预期已审核技能.*实际无对应审核声明/);
  reject(composition => { composition.type = 'overload'; },
    /固定分段类型无效.*char_4082_qiubai:sk2.*字段 type.*预期 fixed.*实际 overload/);
  reject(composition => { composition.duration = 6; },
    /固定分段阶段次序或结构无效.*char_4082_qiubai:sk2.*字段 duration.*预期 5.*实际 6/);
  reject(composition => { composition.parts[2].at = 5; },
    /固定分段阶段时点无效.*char_4082_qiubai:sk2.*字段 parts\[2\]\.at.*预期 4\.88.*实际 5/);
  reject(composition => { delete composition.parts[2].at; },
    /固定分段阶段时点无效.*char_4082_qiubai:sk2.*字段 parts\[2\]\.at.*预期 4\.88.*实际 缺失/);
  reject(composition => { composition.parts[0].at = 0; },
    /固定分段阶段时点无效.*char_4082_qiubai:sk2.*字段 parts\[0\]\.at.*预期 缺失.*实际 0/);
  reject(composition => { composition.parts[1].hits = 2; },
    /固定分段阶段命中次数无效.*char_4082_qiubai:sk2.*字段 parts\[1\]\.hits.*预期 1.*实际 2/);
  reject(composition => { composition.parts[1].damageType = 'arts'; },
    /固定分段阶段伤害类型无效.*char_4082_qiubai:sk2.*字段 parts\[1\]\.damageType.*预期 physical.*实际 arts/);
  reject(composition => { composition.approved = true; },
    /固定分段接口包含未支持字段.*char_4082_qiubai:sk2.*字段 approved.*预期仅含 type\/duration\/parts.*实际出现 approved/);
  reject(composition => { composition.parts[0].approved = true; },
    /固定分段阶段包含未支持字段.*char_4082_qiubai:sk2.*字段 parts\[0\]\.approved.*实际出现 approved/);
  assert.throws(() => resolveFixedReference({
    ...approvedPlan.facts, composition: [],
  }), /固定分段接口无效.*char_4082_qiubai:sk2.*字段 composition.*预期对象.*实际 数组\(0\)/);

  const steadyPlan = planFor(setTalentInput(setup('char_1044_hsgma2', 'sk3'), 'char_1044_hsgma2:skill:sk3:closeAt', 8));
  assert.throws(() => resolveFixedReference(mutateComposition(steadyPlan, composition => {
    composition.parts[1].duration = 10;
  }).facts), /固定分段阶段持续时间无效.*char_1044_hsgma2:sk3.*字段 parts\[1\]\.duration.*预期 11.*实际 10/);
});

test('应用入口经同一装配继续解释获准技能并保留手调窗口', () => {
  const state = setup('char_4082_qiubai', 'sk2');
  const result = calculate(state, {
    adapter: standardAdapter, trace: false, withBreakdown: false, withCurve: false, withSkillOutput: false,
  });
  assert.equal(result.ok, true);
  assert.equal(result.summary.dps, null);
  close(result.summary.totalDamage, 15575.04, '应用入口固定分段');
  const manual = calculate({
    ...state,
    skill: { ...state.skill, windowDuration: 2.5 },
  }, {
    adapter: standardAdapter, manual: true, trace: false, withBreakdown: false, withCurve: false, withSkillOutput: false,
  });
  assert.equal(manual.summary.attackRounds, 1);
  close(manual.summary.windowDuration, 2.5, '手调窗口');
});
