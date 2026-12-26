import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fixedCloseAt, prepareExecution, resolveBuildContributions, resolveSkillSegments,
  resolveWindowComposition,
} from '../src/runtime/mechanics/execution-bindings.js';
import {
  collectModules, fixedCloseAt as modulesFixedCloseAt, resolveWindowComposition as modulesResolveWindowComposition,
} from '../src/runtime/application/modules.js';
import { fixedApproval } from '../src/runtime/mechanics/fixed-approval.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { OXI_S3_REPEAT_PER_WAVE } from '../src/runtime/mechanics/skill-assumptions.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const run = state => calculate(state, {
  adapter: standardAdapter, trace: false, withBreakdown: false, withCurve: false, withSkillOutput: false,
});

test('塔露拉 S3 每波追加上限由技能假设冻结导出', () => {
  assert.deepEqual(OXI_S3_REPEAT_PER_WAVE, { normal: 4, overload: 12 });
  assert.equal(Object.isFrozen(OXI_S3_REPEAT_PER_WAVE), true);
});

test('关闭时点由固定审批推导 after 资格与自然时长，保持模块原导出', () => {
  assert.equal(modulesFixedCloseAt, fixedCloseAt);
  assert.equal(modulesResolveWindowComposition, resolveWindowComposition);
  const approval = fixedApproval('char_1044_hsgma2', 'sk3');
  assert.ok(approval.parts.some(part => part.id === 'after'));
  const stateFor = closeAt => ({
    operator: { id: 'char_1044_hsgma2' },
    skill: { id: 'sk3' },
    talentInputs: { 'char_1044_hsgma2:skill:sk3:closeAt': closeAt },
  });
  assert.equal(fixedCloseAt(stateFor(8)), 8);
  assert.equal(fixedCloseAt(stateFor(99)), approval.duration);
  assert.equal(fixedCloseAt(stateFor(-5)), 0);
  assert.equal(fixedCloseAt(stateFor(undefined)), approval.duration);
  assert.equal(fixedCloseAt({
    operator: { id: 'char_4082_qiubai' }, skill: { id: 'sk2' }, talentInputs: {},
  }), 0);

  const rule = { data: { composition: { type: 'fixed', duration: approval.duration } } };
  const operator = { id: 'char_1044_hsgma2' };
  const skill = { id: 'sk3' };
  assert.deepEqual(
    resolveWindowComposition(rule, stateFor(approval.duration), operator, skill, 'window', approval.duration),
    { composition: null, closeAt: null },
  );
  const early = resolveWindowComposition(rule, stateFor(8), operator, skill, 'window', approval.duration);
  assert.equal(early.composition, rule.data.composition);
  assert.equal(early.closeAt, 8);
  assert.deepEqual(
    resolveWindowComposition(rule, stateFor(8), operator, skill, 'window', 7.99),
    { composition: null, closeAt: null },
  );
  assert.deepEqual(
    resolveWindowComposition(rule, stateFor(8), operator, skill, 'hit', approval.duration),
    { composition: null, closeAt: null },
  );

  const qiubaiRule = { data: { composition: { type: 'fixed', duration: 5 } } };
  const qiubai = resolveWindowComposition(
    qiubaiRule, {}, { id: 'char_4082_qiubai' }, { id: 'sk2' }, 'window', 5,
  );
  assert.equal(qiubai.composition, qiubaiRule.data.composition);
  assert.equal(qiubai.closeAt, null);
  const overloadRule = { data: { composition: { type: 'overload', timing: 'waves' } } };
  assert.equal(
    resolveWindowComposition(overloadRule, {}, { id: 'char_4247_oxi' }, { id: 'sk3' }, 'window', 36).composition,
    overloadRule.data.composition,
  );
});

test('斩业星熊 S3 自然结束、提前关闭与短窗口切换互不沿用', () => {
  const base = setup('char_1044_hsgma2', 'sk3');
  const natural = collectModules(base, { adapter: standardAdapter });
  assert.equal(natural.facts.composition, undefined);
  assert.equal(natural.facts.closeAt, undefined);

  const earlyState = setTalentInput(base, 'char_1044_hsgma2:skill:sk3:closeAt', 8);
  const early = collectModules(earlyState, { adapter: standardAdapter });
  assert.equal(early.facts.composition?.type, 'fixed');
  assert.equal(early.facts.closeAt, 8);

  const short = collectModules({
    ...earlyState,
    skill: { ...earlyState.skill, windowDuration: 7.99 },
  }, { adapter: standardAdapter });
  assert.equal(short.facts.composition, undefined);
  assert.equal(short.facts.closeAt, undefined);

  const restored = collectModules(base, { adapter: standardAdapter });
  assert.equal(restored.facts.composition, undefined);
  assert.equal(restored.facts.closeAt, undefined);
});

test('锏 S3 末段按天赋档位缩放，切换模组生效且同模板技能不被污染', () => {
  const base = setup('char_4116_blkkgt', 'sk3');
  const operator = getOperatorById('char_4116_blkkgt');
  const module = operator.modules.find(item => item.type === 'SWO-X');
  assert.ok(module);
  const withStage = stage => collectModules(
    setModuleStageSelection(setModuleSelection(base, module.id), stage),
    { adapter: standardAdapter },
  );
  const stage2 = withStage(2);
  const stage3 = withStage(3);
  assert.equal(stage2.skillSegments.length, 1);
  assert.equal(stage2.skillSegments[0].name, '末段');
  // 专三末段基础 3.3（见 stage-three-c1）；SWO-X 二/三级天赋倍率 1.65 / 1.7。
  assert.equal(stage2.skillSegments[0].scale, 5.445);
  assert.equal(stage3.skillSegments[0].scale, 5.61);

  const panel = { module: { type: 'SWO-X' }, moduleStage: 3, selectedPotential: 0 };
  const renamed = [{ name: '改名后的独立段', damageType: 'physical', scale: 3.3, hits: 1 }];
  const renamedResult = resolveSkillSegments(
    { id: 'char_4116_blkkgt' }, { id: 'sk3' }, panel, renamed,
  );
  assert.equal(renamedResult.length, 1);
  assert.equal(renamedResult[0].name, '改名后的独立段');
  assert.equal(renamedResult[0].scale, 5.61);

  for (const unexpected of [
    [],
    [
      { name: '末段', damageType: 'physical', scale: 3.3, hits: 1 },
      { name: '额外段', damageType: 'physical', scale: 1, hits: 1 },
    ],
    [{ name: '末段', damageType: 'arts', scale: 3.3, hits: 1 }],
    [{ name: '末段', damageType: 'physical', scale: 3.3, hits: 2 }],
  ]) {
    assert.equal(
      resolveSkillSegments({ id: 'char_4116_blkkgt' }, { id: 'sk3' }, panel, unexpected),
      unexpected,
    );
  }

  const foreign = [{ name: '爆炸', damageType: 'physical', scale: 3, hits: 1 }];
  assert.equal(resolveSkillSegments({ id: 'char_456_ash' }, { id: 'sk3' }, null, foreign), foreign);
  const notArray = 'segments';
  assert.equal(resolveSkillSegments({ id: 'char_4116_blkkgt' }, { id: 'sk3' }, null, notArray), notArray);
});

test('resolveBuildContributions 以 skill.normal 与业务 id 判定普攻绑定', () => {
  const rosmonNormal = resolveBuildContributions({
    operator: { id: 'char_391_rosmon' },
    skill: { id: 'normal', normal: { kind: 'damage' } },
    rule: null, mod: 'BOM-X',
  });
  assert.equal(rosmonNormal.components.length, 1);
  assert.equal(rosmonNormal.components[0].id, 'rosmon-aftershock');
  assert.equal(rosmonNormal.components[0].hits, 2);

  const rosmonMetricOnly = resolveBuildContributions({
    operator: { id: 'char_391_rosmon' },
    skill: { id: 'normal' },
    rule: null, mod: 'BOM-X', isNormalAttack: true,
  });
  assert.deepEqual(rosmonMetricOnly.components, []);

  const rosmonOtherSkill = resolveBuildContributions({
    operator: { id: 'char_391_rosmon' },
    skill: { id: 'sk3', normal: { kind: 'damage' } },
    rule: null, mod: 'BOM-X',
  });
  assert.deepEqual(rosmonOtherSkill.components, []);

  const hunter = { id: 'char_test_hunter', subProfession: '猎手' };
  const hunterNormal = resolveBuildContributions({
    operator: hunter, skill: { id: 'normal', normal: { kind: 'damage' } }, rule: null, mod: 'HUN-Y',
  });
  assert.deepEqual(hunterNormal.effects, [{
    type: 'attackScale', mode: 'mult', value: 1.33,
    source: '猎手 · 消耗一发子弹', primaryOnly: true,
  }]);

  const hunterMetricOnly = resolveBuildContributions({
    operator: hunter, skill: { id: 'normal' }, rule: null, mod: 'HUN-Y', isNormalAttack: true,
  });
  assert.deepEqual(hunterMetricOnly.effects, []);
});

test('prepareExecution 保留 subject/tickOnly 过滤时点与斥罪例外', () => {
  const components = () => [
    { id: 'judge-thorns', trigger: { type: 'explicitCount', count: 2 } },
    { id: 'judge-thorns', trigger: { type: 'onAttack' } },
    { id: 'other', trigger: { type: 'explicitCount', count: 1 } },
  ];
  const judgeS2 = { operator: { id: 'char_4065_judge' }, skill: { id: 'sk2' } };
  const tickPlan = { facts: { tickOnly: true }, damageComponents: components() };
  assert.equal(prepareExecution(tickPlan, judgeS2), tickPlan);
  assert.deepEqual(tickPlan.damageComponents.map(item => [item.id, item.trigger.type]), [
    ['judge-thorns', 'explicitCount'],
  ]);

  const subjectPlan = { facts: { subject: '荆棘', tickOnly: true }, damageComponents: components() };
  prepareExecution(subjectPlan, judgeS2);
  assert.deepEqual(subjectPlan.damageComponents.map(item => [item.id, item.trigger.type]), [
    ['judge-thorns', 'explicitCount'],
  ]);

  const subjectOnly = { facts: { subject: '荆棘' }, damageComponents: components() };
  prepareExecution(subjectOnly, judgeS2);
  assert.deepEqual(subjectOnly.damageComponents, []);

  const judgeS3 = { operator: { id: 'char_4065_judge' }, skill: { id: 'sk3' } };
  const crossSkill = { facts: { tickOnly: true }, damageComponents: components() };
  prepareExecution(crossSkill, judgeS3);
  assert.deepEqual(crossSkill.damageComponents, []);

  for (const facts of [{ subject: '独立面板' }, { tickOnly: true }]) {
    const plan = { facts, damageComponents: components() };
    prepareExecution(plan, { operator: { id: 'char_110_deepcl' }, skill: { id: 'sk1' } });
    assert.deepEqual(plan.damageComponents, []);
  }
  const unchanged = components();
  const untouched = { facts: {}, damageComponents: unchanged };
  prepareExecution(untouched, { operator: { id: 'char_4065_judge' }, skill: { id: 'sk2' } });
  assert.equal(untouched.damageComponents, unchanged);
});

test('prepareExecution 塔露拉足迹仅对应组合整窗一次，不污染其他组件与技能', () => {
  const footprint = { id: 'oxi-flame-footprint', trigger: { type: 'onAttack' }, hits: 3, damageType: 'arts' };
  const other = { id: 'other', trigger: { type: 'onAttack' }, hits: 2 };
  const oxiS2 = { operator: { id: 'char_4247_oxi' }, skill: { id: 'sk2' } };
  const fixedComponents = [footprint, other];
  const fixedPlan = {
    facts: { composition: { type: 'fixed', duration: 5 } },
    damageComponents: fixedComponents,
  };
  prepareExecution(fixedPlan, oxiS2);
  assert.deepEqual(fixedPlan.damageComponents[0], {
    id: 'oxi-flame-footprint',
    trigger: { type: 'explicitCount', count: 3 },
    hits: 1,
    damageType: 'arts',
  });
  assert.equal(fixedPlan.damageComponents[1], other);
  assert.deepEqual(footprint.trigger, { type: 'onAttack' });

  const noHits = { id: 'oxi-flame-footprint', trigger: { type: 'onAttack' } };
  const noHitsPlan = {
    facts: { composition: { type: 'fixed', duration: 5 } },
    damageComponents: [noHits],
  };
  prepareExecution(noHitsPlan, oxiS2);
  assert.deepEqual(noHitsPlan.damageComponents[0], {
    id: 'oxi-flame-footprint',
    trigger: { type: 'explicitCount', count: 1 },
    hits: 1,
  });

  const nonFixed = [footprint];
  const nonFixedPlan = {
    facts: { composition: { type: 'overload', timing: 'continuous' } },
    damageComponents: nonFixed,
  };
  prepareExecution(nonFixedPlan, oxiS2);
  assert.equal(nonFixedPlan.damageComponents, nonFixed);
  assert.deepEqual(nonFixed[0].trigger, { type: 'onAttack' });

  const oxiS3 = { operator: { id: 'char_4247_oxi' }, skill: { id: 'sk3' } };
  const waves = {
    facts: { composition: { type: 'overload', timing: 'waves' } },
    damageComponents: [footprint],
  };
  prepareExecution(waves, oxiS3);
  assert.deepEqual(waves.damageComponents[0].trigger, { type: 'explicitCount', count: 3 });
  assert.equal(waves.damageComponents[0].hits, 1);
  const continuous = {
    facts: { composition: { type: 'overload', timing: 'continuous' } },
    damageComponents: [footprint],
  };
  prepareExecution(continuous, oxiS3);
  assert.deepEqual(continuous.damageComponents[0].trigger, { type: 'onAttack' });

  for (const input of [
    { operator: { id: 'char_4247_oxi' }, skill: { id: 'sk1' } },
    { operator: { id: 'char_456_ash' }, skill: { id: 'sk3' } },
  ]) {
    const plan = {
      facts: { composition: { type: 'fixed', duration: 5 } },
      damageComponents: [footprint],
    };
    prepareExecution(plan, input);
    assert.equal(plan.damageComponents[0], footprint);
    assert.deepEqual(plan.damageComponents[0].trigger, { type: 'onAttack' });
  }
});

test('prepareExecution impact 仅留显式次数并回填 astx-counter，固定分段不触发', () => {
  const counter = { id: 'astx-counter', trigger: { type: 'explicitCount', count: 2 } };
  const onHit = { id: 'astx-attack', trigger: { type: 'onHit' } };
  const extra = { id: 'other', trigger: { type: 'explicitCount', count: 1 } };
  const input = { operator: { id: 'char_1044_hsgma2' }, skill: { id: 'sk1' } };
  const plan = { facts: { primaryUnit: 'impact' }, damageComponents: [onHit, counter, extra] };
  prepareExecution(plan, input);
  assert.deepEqual(plan.damageComponents.map(item => item.id), ['astx-counter', 'other']);
  assert.equal(plan.facts.primaryTrigger, counter.trigger);

  const noCounter = { facts: { primaryUnit: 'impact' }, damageComponents: [onHit, extra] };
  prepareExecution(noCounter, input);
  assert.deepEqual(noCounter.damageComponents.map(item => item.id), ['other']);
  assert.equal(noCounter.facts.primaryTrigger, undefined);

  const fixedComponents = [onHit, counter, extra];
  const fixed = {
    facts: { primaryUnit: 'impact', composition: { type: 'fixed' } },
    damageComponents: fixedComponents,
  };
  prepareExecution(fixed, input);
  assert.equal(fixed.damageComponents, fixedComponents);
  assert.equal(fixed.facts.primaryTrigger, undefined);
});

test('应用入口接入 prepareExecution：斥罪条件与星熊关闭切换互不污染', () => {
  const judge = setup('char_4065_judge', 'sk2');
  assert.deepEqual(run(judge).executions.map(row => row.id), ['primary', 'judge-thorns']);
  const noBarrier = setTalentInput(judge, 'char_4065_judge:talent:2:hasBarrier', false);
  assert.deepEqual(run(noBarrier).executions.map(row => row.id), ['primary']);

  const hs = setup('char_1044_hsgma2', 'sk3');
  const natural = run(hs);
  assert.equal(natural.facts.composition, undefined);
  const earlyState = setTalentInput(hs, 'char_1044_hsgma2:skill:sk3:closeAt', 8);
  const early = run(earlyState);
  assert.equal(early.facts.composition?.type, 'fixed');
  assert.equal(early.facts.closeAt, 8);
  assert.deepEqual(early.summary.parts.map(part => part.id), ['window', 'after']);
  assert.notEqual(early.summary.totalDamage, natural.summary.totalDamage);
  const restored = run(hs);
  assert.equal(restored.facts.composition, undefined);
  assert.equal(restored.summary.totalDamage, natural.summary.totalDamage);
});
