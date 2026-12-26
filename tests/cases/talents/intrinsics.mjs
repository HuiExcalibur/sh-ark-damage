import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PRTS_OPERATORS } from '../../../src/runtime/data/prts-dataset.js';
import { PRTS_INTRINSICS, INTRINSICS_SNAPSHOT } from '../../../src/tools/source/prts-intrinsics.js';
import { EMPTY_SKILL_FIELDS } from '../../../src/public/skill-fields.js';
import {
  MECHANIC_TAGS, INTRINSIC_SCHEMA, computeIntrinsicStats,
  classifyText, extractSignals, cleanIntrinsic, parseCondition, applyIntrinsicEvidence,
} from '../../../src/tools/parsers/intrinsic-extract.mjs';

const intrinsicEvidence = JSON.parse(await readFile(new URL('../../../src/tools/intrinsic-evidence.json', import.meta.url), 'utf8'));
const CORRECTION_BASIS = '项目校正假设';
const correctionTargetNames = ['蕾缪安', '浊心斯卡蒂', '菲亚梅塔', '圣聆初雪', '莫菲丝'];
const cloneCorrectionTargets = () => structuredClone(PRTS_INTRINSICS.filter((operator) => correctionTargetNames.includes(operator.name)));

const byName = (name) => {
  const found = PRTS_INTRINSICS.find((operator) => operator.name === name);
  assert.ok(found, `缺少干员 ${name}`);
  return found;
};
const withSkillDefaults = (fields) => ({ ...EMPTY_SKILL_FIELDS, ...fields });

test('固有能力快照：443 干员全部有结构化条目，计数与数据一致', () => {
  assert.equal(INTRINSICS_SNAPSHOT.schema, INTRINSIC_SCHEMA);
  assert.equal(PRTS_INTRINSICS.length, PRTS_OPERATORS.length);
  assert.equal(PRTS_INTRINSICS.length, 443);
  assert.deepEqual(INTRINSICS_SNAPSHOT.counts, computeIntrinsicStats(PRTS_INTRINSICS));
  assert.equal(INTRINSICS_SNAPSHOT.counts.talentGroups, 629);
  assert.equal(INTRINSICS_SNAPSHOT.counts.talentVariants, 2249);
  assert.equal(INTRINSICS_SNAPSHOT.counts.enhancedVariants, 1434);
  assert.equal(INTRINSICS_SNAPSHOT.counts.modules, 515);
  assert.equal(INTRINSICS_SNAPSHOT.counts.skills, 978);
  assert.equal(INTRINSICS_SNAPSHOT.counts.skillLevels, 9729);
  assert.equal(INTRINSICS_SNAPSHOT.anomalyCounts.missingEnhancedVariants, 0);
  assert.equal(INTRINSICS_SNAPSHOT.anomalyCounts.moduleTalentTargetUnspecified, 0);
  const tagIds = new Set(MECHANIC_TAGS.map((tag) => tag.id));
  for (let index = 0; index < PRTS_INTRINSICS.length; index += 1) {
    const operator = PRTS_INTRINSICS[index];
    const baseline = PRTS_OPERATORS[index];
    assert.equal(operator.id, baseline.id);
    assert.ok(operator.trait.text, `${operator.name} 缺少基础特性文本`);
    for (const tag of operator.trait.tags) assert.ok(tagIds.has(tag), `未知标签 ${tag}`);
    assert.ok(operator.talents.length >= 1, `${operator.name} 没有天赋`);
    for (const talent of operator.talents) {
      assert.ok(talent.label && talent.variants.length >= 1);
      for (const variant of talent.variants) {
        assert.ok(variant.text, `${operator.name} ${talent.label} 缺少文本`);
        assert.ok(variant.requirements && typeof variant.requirements.text === 'string');
        for (const tag of variant.tags) assert.ok(tagIds.has(tag));
        for (const signal of variant.signals) assert.ok(Number.isFinite(signal.value));
        if (variant.enhanced) {
          assert.ok(variant.enhanced.text);
          assert.ok(Number.isInteger(variant.enhanced.requirements.potentialMin));
          for (const tag of variant.enhanced.tags) assert.ok(tagIds.has(tag));
        }
      }
    }
    assert.equal(operator.modules.length, baseline.modules.length);
    for (const module of operator.modules) {
      assert.equal(module.stages.length, 3);
      const baselineModule = baseline.modules.find((item) => item.id === module.moduleId);
      assert.ok(baselineModule && baselineModule.type === module.type);
      for (let i = 0; i < 3; i += 1) {
        const stage = module.stages[i];
        assert.equal(stage.atk, baselineModule.stages[i].atk);
        assert.equal(stage.hp, baselineModule.stages[i].hp);
        assert.equal(stage.def, baselineModule.stages[i].def);
        assert.equal(stage.res, baselineModule.stages[i].res);
        assert.equal(stage.aspd, baselineModule.stages[i].aspd);
        assert.ok(Number.isFinite(stage.redeployTime) && Number.isFinite(stage.deployCost) && Number.isFinite(stage.block));
      }
      assert.ok(module.trait.text);
      assert.ok(['append', 'update'].includes(module.trait.mode));
      assert.deepEqual(module.talents.map((talent) => talent.stage), [2, 3]);
      for (const talent of module.talents) {
        assert.ok(talent.text);
        assert.ok(['add', 'update', 'unspecified'].includes(talent.change));
      }
    }
    const realSkills = baseline.skills.filter((skill) => skill.id !== 'normal');
    assert.equal(operator.skills.length, realSkills.length);
    for (const skill of operator.skills) {
      const source = realSkills.find((item) => item.id === skill.id);
      assert.equal(skill.levels.length, source.levels.length);
      assert.ok(skill.levels.every((level) => level.fields && Number.isFinite(withSkillDefaults(level.fields).attackScale)));
      for (const tag of skill.tags) assert.ok(tagIds.has(tag));
    }
  }
});

test('项目校正假设：蕾缪安潜能模组档与两条模组天赋目标可追溯', () => {
  const lemuen = byName('蕾缪安');
  const talent = lemuen.talents[0];
  assert.deepEqual(
    talent.variants.filter((variant) => [3, 4].includes(variant.index)).map((variant) => [
      variant.index,
      variant.enhanced.requirements.potentialMin,
      variant.enhanced.evidence.values.interval,
      variant.enhanced.evidence.values.damage_scale,
      variant.enhanced.evidence.values.damage_scale_add,
    ]),
    [[3, 5, 5, 1.22, 0.06], [4, 5, 4, 1.25, 0.1]],
  );
  assert.equal(talent.variants[2].enhanced.text, '精英或领袖敌人在拉特兰干员的攻击范围内停留超过5（-2）秒后被通缉，受到来自拉特兰干员的伤害提升22%（+3%），来自蕾缪安的伤害改为提升28%（+3%）；蕾缪安可以攻击到所有被通缉的目标');
  const dea = lemuen.modules.find((module) => module.type === 'DEA-X');
  assert.deepEqual(dea.talents.map((row) => [row.stage, row.potential.targetTalent, row.potential.evidence.values.damage_scale]), [
    [2, '跨境追缉许可', 1.22],
    [3, '跨境追缉许可', 1.25],
  ]);

  const skadi = byName('浊心斯卡蒂');
  assert.deepEqual(skadi.modules.find((module) => module.type === 'BAR-Y').talents.map((row) => [row.stage, row.targetTalent, row.change]), [
    [2, '捕食习性', 'update'],
    [3, '捕食习性', 'update'],
  ]);
  const fiammetta = byName('菲亚梅塔');
  assert.deepEqual(fiammetta.modules.find((module) => module.type === 'ISW-α').talents.map((row) => [row.stage, row.targetTalent, row.change]), [
    [2, '陈述苦难', 'update'],
    [3, '陈述苦难', 'update'],
  ]);
});

test('校正项按项目校正假设与目标身份对应，拒绝错配', () => {
  for (const group of ['moduleTalentTargets', 'enhancedTalentVariants', 'labelInferences']) {
    assert.ok(Array.isArray(intrinsicEvidence[group]) && intrinsicEvidence[group].length > 0);
    for (const item of intrinsicEvidence[group]) {
      assert.equal(item.basis, CORRECTION_BASIS);
      assert.ok(typeof item.correctionId === 'string' && item.correctionId.length > 0);
      assert.ok(!Object.hasOwn(item, 'source'));
    }
  }
  const modulePatch = intrinsicEvidence.moduleTalentTargets[0];
  assert.equal(modulePatch.correctionId, ['module-talent-target', modulePatch.operatorId, modulePatch.moduleType, modulePatch.stage, modulePatch.targetTalent].join('|'));
  const enhancedPatch = intrinsicEvidence.enhancedTalentVariants[0];
  assert.equal(enhancedPatch.correctionId, ['enhanced-talent-variant', enhancedPatch.operatorId, enhancedPatch.talentOrder, enhancedPatch.variant, enhancedPatch.moduleType, enhancedPatch.stage, enhancedPatch.name].join('|'));
  const labelPatch = intrinsicEvidence.labelInferences[0];
  assert.equal(labelPatch.correctionId, ['label-inference', labelPatch.operatorId, labelPatch.talentOrder, labelPatch.label].join('|'));

  const operators = cloneCorrectionTargets();
  applyIntrinsicEvidence(operators, { moduleTalentTargetUnspecified: [], missingEnhancedVariants: [] }, intrinsicEvidence);
  const find = (name) => operators.find((operator) => operator.name === name);

  const skadi = find('浊心斯卡蒂');
  const barY = skadi.modules.find((module) => module.type === 'BAR-Y');
  assert.deepEqual(barY.talents.map((row) => [row.stage, row.targetTalent, row.change, row.targetTalentCorrection.basis]), [
    [2, '捕食习性', 'update', CORRECTION_BASIS],
    [3, '捕食习性', 'update', CORRECTION_BASIS],
  ]);
  assert.ok(barY.talents.every((row) => !Object.hasOwn(row, 'targetTalentEvidence')));
  const fiammetta = find('菲亚梅塔');
  const isw = fiammetta.modules.find((module) => module.type === 'ISW-α');
  assert.deepEqual(isw.talents.map((row) => [row.stage, row.targetTalent, row.change]), [
    [2, '陈述苦难', 'update'],
    [3, '陈述苦难', 'update'],
  ]);

  const lemuen = find('蕾缪安');
  const enhanced3 = lemuen.talents[0].variants.find((variant) => variant.index === 3).enhanced;
  assert.deepEqual(enhanced3.evidence.values, { interval: 5, damage_scale: 1.22, damage_scale_add: 0.06 });
  assert.equal(enhanced3.evidence.basis, CORRECTION_BASIS);
  assert.equal(enhanced3.evidence.correctionId, enhancedPatch.correctionId);
  assert.ok(!Object.hasOwn(enhanced3.evidence, 'source'));
  const dea = lemuen.modules.find((module) => module.type === 'DEA-X');
  assert.deepEqual(dea.talents.map((row) => [row.stage, row.potential.targetTalent, row.potential.evidence.values.damage_scale]), [
    [2, '跨境追缉许可', 1.22],
    [3, '跨境追缉许可', 1.25],
  ]);
  assert.ok(dea.talents.every((row) => row.potential.evidence.basis === CORRECTION_BASIS && !Object.hasOwn(row.potential.evidence, 'source')));

  for (const name of ['圣聆初雪', '莫菲丝']) {
    const operator = find(name);
    const talent = operator.talents[0];
    const expectedLabelPatch = intrinsicEvidence.labelInferences.find((patch) => patch.operatorId === operator.id);
    assert.equal(talent.label, '第一天赋');
    assert.equal(talent.labelCorrection.basis, CORRECTION_BASIS);
    assert.equal(talent.labelCorrection.correctionId, expectedLabelPatch.correctionId);
    assert.ok(!Object.hasOwn(talent, 'labelSource') && !Object.hasOwn(talent, 'labelEvidence'));
  }

  const attempt = (mutate) => {
    const draft = structuredClone(intrinsicEvidence);
    mutate(draft);
    return () => applyIntrinsicEvidence(cloneCorrectionTargets(), {}, draft);
  };
  assert.throws(attempt((draft) => { draft.moduleTalentTargets[0].correctionId += '-x'; }), /身份/);
  assert.throws(attempt((draft) => { draft.moduleTalentTargets[0].stage = 3; }), /身份/);
  assert.throws(attempt((draft) => { draft.enhancedTalentVariants[0].variant = 4; }), /身份/);
  assert.throws(attempt((draft) => { draft.enhancedTalentVariants[0].potentialMin = 4; }), /潜能门槛/);
  assert.throws(attempt((draft) => { draft.enhancedTalentVariants[0].text += '变更'; }), /强化文本/);
  assert.throws(attempt((draft) => { draft.labelInferences[0].label = '第二天赋'; }), /身份/);
  assert.throws(attempt((draft) => { draft.labelInferences[0].basis = '其他'; }), /项目校正假设/);
});

test('能天使：天赋条件、潜能强化、模组追加与模组潜能文本可区分', () => {
  const angel = byName('能天使');
  assert.equal(angel.trait.text, '优先攻击空中单位');
  assert.deepEqual(angel.potential.map((step) => [step.step, step.kind, step.talentIndex ?? step.stat, step.value]),
    [[2, 'stat', 'deployCost', -1], [3, 'talentEnhancement', 1, undefined], [4, 'stat', 'attack', 27], [5, 'stat', 'deployCost', -1], [6, 'talentEnhancement', 2, undefined]]);
  const first = angel.talents[0];
  assert.equal(first.label, '第一天赋');
  assert.equal(first.variants[0].name, '快速弹匣');
  assert.equal(first.potentialEnhanceAt, 3);
  assert.deepEqual(first.variants[1].requirements, { text: '精英2', elite: 2 });
  assert.equal(first.variants[1].text, '攻击速度+12');
  assert.equal(first.variants[1].enhanced.requirements.potentialMin, 3);
  assert.equal(first.variants[1].enhanced.text, '攻击速度+15（+3）');
  assert.equal(first.variants[1].enhanced.signals.find((signal) => signal.stat === 'attackSpeed').value, 15);
  const second = angel.talents[1];
  assert.equal(second.label, '第二天赋');
  assert.equal(second.potentialEnhanceAt, 6);
  assert.match(second.variants[0].text, /^攻击力\+6%，生命上限\+10%/);
  assert.equal(second.variants[0].enhanced.signals.find((signal) => signal.stat === 'attack').value, 8);
  assert.equal(second.variants[0].enhanced.signals.find((signal) => signal.stat === 'maxHp').value, 13);
  const xModule = angel.modules.find((module) => module.type === 'MAR-X');
  assert.equal(xModule.name, '能天使的杰作');
  assert.equal(xModule.stages[2].atk, 41);
  assert.equal(xModule.stages[2].hp, 190);
  assert.equal(xModule.trait.mode, 'append');
  assert.equal(xModule.trait.text, '攻击空中单位时攻击力提升至110%');
  assert.ok(xModule.trait.tags.includes('attack.scale'));
  const xTalent3 = xModule.talents.find((talent) => talent.stage === 3);
  assert.equal(xTalent3.targetTalent, '天使的祝福');
  assert.equal(xTalent3.change, 'update');
  assert.match(xTalent3.text, /^攻击力\+8%，生命上限\+14%/);
  assert.match(xTalent3.potential.text, /^攻击力\+10%（\+2%），生命上限\+17%（\+3%）/);
  assert.equal(xTalent3.potential.signals.find((signal) => signal.stat === 'attack').value, 10);
  const yModule = angel.modules.find((module) => module.type === 'MAR-Y');
  assert.equal(yModule.trait.text, '范围内存在地面敌人时攻击速度+8');
  assert.equal(yModule.trait.signals.find((signal) => signal.stat === 'attackSpeed').value, 8);
  const yStage3 = yModule.talents.find((talent) => talent.stage === 3);
  assert.equal(yStage3.targetTalent, '快速弹匣');
  assert.match(yStage3.text, /最高无视250点防御力（每次造成伤害提升10点）/);
  assert.ok(yStage3.tags.includes('defense.penetration'));
  const overload = angel.skills.find((skill) => skill.name === '过载模式');
  assert.ok(overload.tags.includes('interval.modifier') && overload.tags.includes('attack.multiHit') && overload.tags.includes('attack.scale'));
  const overloadFields = withSkillDefaults(overload.levels.at(-1).fields);
  assert.equal(overloadFields.attackScale, 1.1);
  assert.equal(overloadFields.intervalAdd, -0.22);
  assert.equal(overloadFields.hitsPerAttack, 5);
});

test('条件解析、信号提取与清洗：区分强化增量、倍率、间隔和穿透', () => {
  assert.deepEqual(parseCondition('精英2 Y模组3级'), { text: '精英2 Y模组3级', elite: 2, moduleType: 'Y', moduleStage: 3 });
  assert.deepEqual(parseCondition('精英0 潜能2'), { text: '精英0 潜能2', elite: 0, potentialMin: 2 });
  assert.deepEqual(parseCondition('精英1 55级'), { text: '精英1 55级', elite: 1, level: 55 });
  assert.deepEqual(parseCondition('精英2 ISW-α 2级'), { text: '精英2 ISW-α 2级', elite: 2, moduleType: 'ISW-α', moduleStage: 2 });
  assert.deepEqual(parseCondition('{{mdi|cards-diamond}} 精英1'), { text: '精英1', elite: 1 });
  assert.equal(parseCondition('精英2 提升Ⅰ').special, '提升Ⅰ');
  assert.equal(parseCondition('——').always, true);

  const mixed = classifyText('攻击速度+9（+3），攻击间隔缩短(-0.22)，无视敌人22点法术抗性');
  assert.ok(mixed.tags.includes('aspd.modifier') && mixed.tags.includes('interval.modifier') && mixed.tags.includes('resistance.penetration'));
  assert.equal(mixed.signals.find((signal) => signal.stat === 'attackSpeed').value, 9);
  assert.deepEqual(mixed.signals.find((signal) => signal.stat === 'interval'), {
    kind: 'statModifier', stat: 'interval', value: -0.22, unit: 'seconds', snippet: '攻击间隔缩短(-0.22)',
  });
  assert.deepEqual(mixed.signals.find((signal) => signal.kind === 'penetration'), {
    kind: 'penetration', stat: 'resistance', value: 22, unit: 'flat', snippet: '无视敌人22点法术抗性',
  });

  const scale = classifyText('攻击力提升至150%，造成相当于攻击力200%的物理伤害');
  assert.ok(scale.tags.includes('attack.scale') && scale.tags.includes('damage.attackScale') && scale.tags.includes('damage.physical'));
  assert.ok(!scale.tags.includes('attack.modifier'));
  assert.deepEqual(scale.signals.map((signal) => [signal.kind, signal.value]), [['attackScale', 150], ['attackBasedDamage', 200]]);

  const compound = classifyText('生命上限和防御力各+12%');
  assert.ok(compound.tags.includes('hp.modifier') && compound.tags.includes('defense.modifier'));

  assert.equal(cleanIntrinsic('{{修正|改为提升至|原文=攻击力提升至|name=t1}}'), '改为提升至');
  assert.equal(cleanIntrinsic('[[数值范围|嘲讽等级]]'), '嘲讽等级');
  assert.equal(cleanIntrinsic('攻击力{{color|#00B0FF|+8%}}{{color|#0098DC|（+2%）}}'), '攻击力+8%（+2%）');
  assert.deepEqual(extractSignals('攻击力+50%'), [
    { kind: 'statModifier', stat: 'attack', value: 50, unit: 'percent', snippet: '攻击力+50%' },
  ]);
});

test('特殊形态：旧天赋模板、缺失强化、新增天赋、模组额外属性与隐藏术语清洗', () => {
  const tiger = byName('虎狼丸');
  assert.equal(tiger.talents[0].label, '第一天赋');
  assert.equal(tiger.talents[0].variants.length, 6);
  assert.deepEqual(tiger.talents[0].variants.at(-1).requirements, { text: '精英0 潜能6', elite: 0, potentialMin: 6 });
  assert.match(tiger.talents[0].note, /无法因闪避取消/);
  assert.match(tiger.talents[0].variants[0].text, /总计6次/);

  const lemuen = byName('蕾缪安');
  const missing = lemuen.talents[0].variants.filter((variant) => variant.enhancementMissing);
  assert.equal(missing.length, 0);
  const xModuleVariants = lemuen.talents[0].variants.filter((variant) => variant.requirements.moduleType === 'X');
  assert.equal(xModuleVariants.length, 2);
  assert.ok(xModuleVariants.every((variant) => variant.enhanced?.evidence.values.damage_scale > 1));

  const snow = byName('白雪');
  const shuriken = snow.modules.find((module) => module.name === '手里剑');
  assert.deepEqual(shuriken.talents.map((talent) => [talent.stage, talent.change, talent.targetTalent]),
    [[2, 'add', '风旭'], [3, 'update', '风旭']]);
  assert.match(shuriken.talents[0].text, /^击倒敌人后10秒内技力回复速度\+0\.2\/s$/);

  const sugar = byName('酸糖');
  const module = sugar.modules.find((item) => item.name === '“自由、洋葱圈和我”');
  assert.deepEqual(module.stages.map((stage) => [stage.def, stage.aspd, stage.redeployTime]),
    [[30, 3, -25], [40, 4, -25], [50, 5, -25]]);
  assert.equal(module.trait.text, '再部署时间减少 ※已计入基础数值');
  assert.ok(module.trait.tags.includes('redeploy.modifier'));

  const lyn = byName('巡林者');
  assert.match(lyn.talents[0].note, /攻击倍率提升而非攻击力加成/);
  assert.equal(lyn.talents[0].variants[0].text, '攻击飞行目标时，攻击力+50%');

  const christine = byName('Miss.Christine');
  const black = christine.modules.find((item) => item.name === '“黑色”贩卖机');
  assert.equal(black.trait.text, '对处于元素爆发期间的敌人造成的伤害提升至110%');
  assert.match(black.talents[0].text, /^攻击处于麻痹状态的目标时/);
  assert.doesNotMatch(black.talents[0].text, /术语:|每层麻痹|data-size|style=/);
  assert.ok(black.talents[0].text.length < 160);

  const genericPotential = PRTS_INTRINSICS.flatMap((operator) => operator.potential
    .filter((step) => step.kind === 'talentEnhancement' && step.talentIndex == null)
    .map((step) => ({ operator: operator.name, step: step.step })));
  assert.equal(genericPotential.length, 13);
  assert.ok(genericPotential.every((item) => item.step === 5));
});
