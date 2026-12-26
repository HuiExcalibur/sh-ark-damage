import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { PRTS_INTRINSICS, INTRINSICS_SNAPSHOT } from '../../../src/tools/source/prts-intrinsics.js';
import { PRTS_SNAPSHOT } from '../../../src/runtime/data/prts-dataset.js';
import { DATASET_VERSION } from '../../../src/runtime/data/versions.js';
import {
  CLASSIFICATIONS, INVENTORY_SCHEMA, ANOMALY_LABELS,
  buildTemplateInventory, renderTemplateInventoryReport,
  normalizeTraitLayout, normalizeTraitText, stripTrailingAnnotation,
} from '../../../src/tools/build-template-inventory.mjs';

const reviews = JSON.parse(await readFile(new URL('../../../src/tools/template-reviews.json', import.meta.url), 'utf8'));
const snapshot = { ...INTRINSICS_SNAPSHOT, datasetVersion: DATASET_VERSION, datasetFetchedAt: PRTS_SNAPSHOT.fetchedAt };
const inventory = buildTemplateInventory(PRTS_INTRINSICS, { snapshot, reviews });
const branchById = new Map(inventory.branches.map(group => [group.id, group]));
const moduleById = new Map(inventory.moduleTypes.map(group => [group.id, group]));

function validModule(overrides = {}) {
  return {
    id: 'mod1', name: '测试模组', type: 'TST-X', unlockLevel: 50, unlockCondition: null,
    stages: [1, 2, 3].map(stage => ({ stage, hp: 0, atk: stage, def: 0, res: 0, aspd: 0 })),
    trait: { mode: 'append', text: '攻击时无视敌人100点防御力' },
    talents: [2, 3].map(stage => ({
      stage, targetTalent: '测试天赋', change: 'update', text: `第${stage}级更新`,
      potential: { text: `潜能第${stage}级更新` },
    })),
    ...overrides,
  };
}

function operator(overrides = {}) {
  return {
    id: 'op_test_a', name: '测试甲', profession: '近卫', subProfession: '测试分支',
    source: { revid: 123, timestamp: '2026-12-18T00:00:00Z' },
    trait: { text: '普通攻击造成物理伤害' },
    modules: [validModule()],
    ...overrides,
  };
}

function reviewed(overrides = {}) {
  return {
    classification: 'direct_calculation', scope: 'self_all_damage', conditions: [],
    summary: '测试摘要', applicability: '测试适用范围', risks: ['测试风险'], ...overrides,
  };
}

test('模板盘点覆盖 443 人、74 分支、515 个模组与 140 个完整类型', () => {
  assert.equal(inventory.schema, INVENTORY_SCHEMA);
  assert.equal(inventory.status, 'offline-inventory-only');
  assert.equal(inventory.branches.length, 74);
  assert.equal(inventory.moduleTypes.length, 140);
  assert.equal(inventory.branches.reduce((sum, group) => sum + group.operatorCount, 0), 443);
  assert.equal(inventory.moduleTypes.reduce((sum, group) => sum + group.moduleCount, 0), 515);
  assert.equal(new Set(inventory.branches.flatMap(group => group.operatorIds)).size, 443);
  assert.equal(new Set(inventory.moduleTypes.flatMap(group => group.operatorIds)).size, 395);
  for (const group of inventory.branches) {
    assert.equal(group.operatorRows.length, group.operatorCount);
    assert.equal(group.rawVariants.reduce((sum, variant) => sum + variant.count, 0), group.operatorCount);
    assert.ok(group.operatorRows.every(row => row.operatorId && row.revision > 0 && row.timestamp
      && row.datasetVersion === DATASET_VERSION && row.traitText));
  }
  for (const group of inventory.moduleTypes) {
    assert.equal(group.moduleRows.length, group.moduleCount);
    assert.equal(group.rawVariants.reduce((sum, variant) => sum + variant.count, 0), group.moduleCount);
    assert.ok(group.moduleRows.every(row => row.operatorId && row.revision > 0 && row.timestamp
      && row.datasetVersion === DATASET_VERSION && row.traitText && row.moduleId));
    assert.ok(group.moduleRows.every(row => row.stages.length === 3));
    assert.ok(group.moduleRows.every(row => row.talents.length === 2));
  }
  assert.deepEqual(inventory.stats.crossProfessionTypes, ['ISW-α', 'RA-α', 'SO-α']);
  assert.equal(inventory.stats.modules.payloadIdenticalGroups, 0);
});

test('文本一致性口径复现前期统计，且保留全部差异层级', () => {
  assert.equal(inventory.stats.branches.multiSample.groups, 72);
  assert.equal(inventory.stats.branches.multiSample.units, 441);
  assert.equal(inventory.stats.branches.exact.groups, 58);
  assert.equal(inventory.stats.branches.exact.units, 310);
  assert.equal(inventory.stats.branches.normalized.groups, 59);
  const regular = inventory.stats.modules.regularXY;
  assert.equal(regular.types, 128);
  assert.equal(regular.modules, 486);
  assert.equal(regular.multiSample.groups, 109);
  assert.equal(regular.multiSample.units, 467);
  assert.deepEqual(regular.exact, { groups: 87, units: 368, groupPct: 79.8, unitPct: 78.8 });
  assert.deepEqual(regular.annotationRemoved, { groups: 100, units: 430, groupPct: 91.7, unitPct: 92.1 });
  assert.deepEqual(regular.normalized, { groups: 105, units: 450, groupPct: 96.3, unitPct: 96.4 });
  assert.equal(inventory.stats.modules.allTypes.types, undefined);
  assert.equal(inventory.stats.modules.allTypes.multiSample.groups, 112);
  assert.equal(inventory.stats.modules.allTypes.multiSample.units, 487);
  assert.equal(inventory.stats.modules.allTypes.normalized.groups, 105);
  assert.equal(inventory.stats.modules.allTypes.normalized.units, 450);
});

test('五类审核覆盖完整且每条保留适用范围、条件与风险', () => {
  const allowed = new Set(CLASSIFICATIONS.map(item => item.id));
  let branchUnits = 0;
  let moduleUnits = 0;
  for (const group of [...inventory.branches, ...inventory.moduleTypes]) {
    assert.ok(allowed.has(group.classification), `${group.id} 分类无效`);
    assert.ok(group.scope && group.summary && group.applicability);
    assert.ok(Array.isArray(group.conditions) && Array.isArray(group.risks) && group.risks.length > 0);
  }
  for (const item of CLASSIFICATIONS) {
    branchUnits += inventory.stats.classifications.branchOperators[item.id];
    moduleUnits += inventory.stats.classifications.moduleUnits[item.id].modules;
  }
  assert.equal(branchUnits, 443);
  assert.equal(moduleUnits, 515);
  const bad = inventory.anomalies.filter(anomaly =>
    ['missingReview', 'invalidReview', 'unexpectedReviewEntry', 'reviewOperatorScopeMismatch', 'snapshotCountMismatch'].includes(anomaly.code));
  assert.deepEqual(bad, []);
});

test('原文差异、注释、嵌入天赋与跨组类型均被保留并标记', () => {
  assert.ok(!('payloadIdentical' in branchById.get('剑豪')));
  assert.equal(moduleById.get('FGT-Y').variation, 'identical');
  assert.equal(moduleById.get('MAR-X').variation, 'identical');
  assert.equal(moduleById.get('MAR-Y').variation, 'identical');
  assert.equal(moduleById.get('ART-Y').variation, 'identical');
  assert.deepEqual([...moduleById.get('ART-Y').rawVariants[0].operatorIds].sort(), [
    'char_113_cqbw', 'char_118_yuki', 'char_219_meteo', 'char_300_phenxi', 'char_4078_bdhkgt',
  ].sort());
  for (const id of ['AFT-Y', 'ISW-α', 'LOR-Y', 'RA-α', 'SO-α', 'SWO-X', 'TRP-X']) {
    assert.equal(moduleById.get(id).variation, 'content_diff', `${id} 应保留内容差异`);
  }
  for (const id of ['处决者', '剑豪', '投掷手', '傀儡师', '链术师', '战术家', '吟游者', '中坚术师']) {
    assert.equal(moduleById.has(id), false, `${id} 不是完整模组类型名`);
    assert.ok(branchById.has(id), `${id} 分支存在`);
  }
  assert.equal(branchById.get('处决者').variation, 'content_diff');
  assert.ok(branchById.get('处决者').rawVariants.some(variant => variant.operatorNames.includes('THRM-EX')
    && variant.traitText.includes('不进行攻击')));
  const aft = moduleById.get('AFT-Y');
  assert.ok(aft.rawVariants.some(variant => variant.traitText.includes('10%的法术脆弱')));
  assert.ok(aft.rawVariants.some(variant => variant.traitText.includes('10%的脆弱')
    && variant.operatorIds.includes('char_1019_siege2')));
  const lor = moduleById.get('LOR-Y');
  assert.ok(lor.rawVariants.some(variant => variant.traitText.startsWith('初始攻击范围')));
  assert.ok(lor.rawVariants.filter(variant => /\u203b/.test(variant.traitText)).length >= 4);
  const swo = moduleById.get('SWO-X');
  assert.ok(swo.rawVariants.some(variant => variant.traitText === '技能期间造成的伤害提升10%'));
  assert.ok(swo.rawVariants.some(variant => variant.traitText === '技能造成的伤害提升10%'));
  const trp = moduleById.get('TRP-X');
  assert.deepEqual(trp.traitModes, ['update']);
  const dorothy = trp.moduleRows.find(row => row.operatorName === '多萝西');
  assert.match(dorothy.traitText, /天赋【共振装置】更新/);
  assert.match(dorothy.traitText, /\+3/);
  assert.ok(trp.moduleRows.find(row => row.operatorName === '望').traitText.includes('+1'));
  assert.ok(inventory.anomalies.some(anomaly => anomaly.code === 'moduleTalentMarkerInTrait'
    && anomaly.templateId === 'TRP-X' && anomaly.operatorId === 'char_4048_doroth' && anomaly.revision === 446415));
  assert.equal(inventory.stats.anomalyCounts.iconResidue, 16);
  assert.equal(moduleById.get('ISW-α').operatorCount, 14);
  assert.equal(moduleById.get('ISW-A').operatorCount, 1);
  assert.equal(moduleById.get('SO-α').operatorCount, 2);
  assert.equal(moduleById.get('SO-β').operatorCount, 1);
  assert.equal(inventory.anomalies.filter(anomaly => anomaly.code === 'moduleTalentTargetMissing').length, 0);
});

test('关键模板的主分类已按统一口径校正', () => {
  assert.equal(branchById.get('术战者').classification, 'direct_calculation');
  assert.equal(branchById.get('中坚术师').classification, 'direct_calculation');
  assert.equal(branchById.get('削弱者').classification, 'direct_calculation');
  assert.equal(moduleById.get('FGT-Y').classification, 'conditional_calculation');
  assert.equal(moduleById.get('MAR-X').classification, 'conditional_calculation');
  assert.equal(moduleById.get('MAR-Y').classification, 'conditional_calculation');
  assert.equal(moduleById.get('ART-Y').classification, 'direct_calculation');
  for (const id of ['AFT-Y', 'ISW-α', 'RA-α', 'SO-α', 'SWO-X', 'LOR-Y', 'TRP-X', 'BLA-Δ', 'CCR-Δ', 'MSC-Δ', 'DEA-X', 'SIE-Y']) {
    assert.equal(moduleById.get(id).classification, 'special_review', `${id} 应为特殊待核`);
  }
  for (const id of ['GEE-X', 'ALC-X', 'HES-X', 'DEC-X', 'UMD-Y', 'CCR-Y']) {
    assert.equal(moduleById.get(id).classification, 'conditional_calculation', `${id} 应按已知条件计算`);
    assert.equal(moduleById.get(id).scope, 'self_skill', `${id} 的作用范围应为技能资源`);
  }
  assert.equal(moduleById.get('ISW-A').classification, 'description_only');
  assert.equal(moduleById.get('SO-β').classification, 'special_review');
  assert.match(moduleById.get('ISW-α').summary, /14 名干员/);
  assert.match(moduleById.get('RA-α').summary, /4 人 4 套/);
  assert.match(moduleById.get('SO-α').summary, /同名两套机制/);
});

test('归一化只用于统计，不吞掉注释或语义差异', () => {
  assert.equal(stripTrailingAnnotation('攻击速度+12 ※仅初始范围'), '攻击速度+12');
  assert.equal(normalizeTraitLayout('攻击速度＋8／秒。'), normalizeTraitLayout('攻击速度+8/s '));
  assert.equal(normalizeTraitLayout('持续20秒'), normalizeTraitLayout('持续20s'));
  assert.equal(normalizeTraitLayout('阻挡数为0但plus-circle攻击力提升'), normalizeTraitLayout('阻挡数为0但攻击力提升'));
  assert.notEqual(normalizeTraitText('初始攻击范围内存在2名敌人时攻击速度+12'), normalizeTraitText('攻击范围内存在2名敌人时攻击速度+12'));
  assert.notEqual(normalizeTraitText('技能期间造成的伤害提升10%'), normalizeTraitText('技能造成的伤害提升10%'));
  assert.ok(inventory.stats.contentVariation.module.includes('LOR-Y'));
  assert.ok(inventory.stats.contentVariation.module.includes('SWO-X'));
  assert.ok(inventory.anomalies.every(anomaly => Object.hasOwn(ANOMALY_LABELS, anomaly.code)));
});

test('异常检测可独立捕获缺修订号、空原文、混合模式、重复与嵌入天赋', () => {
  const ops = [
    operator({
      id: 'op_test_a', name: '测试甲',
      modules: [
        validModule({ id: 'm1', trait: { mode: 'append', text: '攻击时无视敌人100点防御力' } }),
        validModule({ id: 'm2', trait: { mode: 'update', text: '攻击时无视敌人100点防御力 天赋【测试】更新 攻击力+20%' } }),
      ],
    }),
    operator({
      id: 'op_test_b', name: '测试乙', source: {},
      trait: { text: '' },
      modules: [validModule({ id: 'm1', trait: { mode: 'append', text: '{{未清洗}}' } })],
    }),
  ];
  const inv = buildTemplateInventory(ops, {
    strictReviews: true,
    reviews: { branches: { 测试分支: reviewed() }, moduleTypes: { 'TST-X': reviewed() } },
  });
  const codes = new Set(inv.anomalies.map(anomaly => anomaly.code));
  for (const code of [
    'missingRevision', 'missingTrait', 'wikitextResidue', 'moduleDuplicateOnOperator',
    'moduleModeMixed', 'moduleContentVariation', 'moduleTalentMarkerInTrait',
  ]) assert.ok(codes.has(code), `应捕获 ${code}`);
  const group = inv.moduleTypes[0];
  assert.equal(group.variation, 'content_diff');
  assert.deepEqual(group.traitModes.sort(), ['append', 'update']);
  assert.ok(inv.anomalies.some(anomaly => anomaly.code === 'missingRevision' && anomaly.templateKind === 'branch'));
});

test('审核缺失、非法字段、范围不符与多余键不会被静默吞掉', () => {
  const nonStrict = buildTemplateInventory([operator()], { strictReviews: false, reviews: { branches: {}, moduleTypes: {} } });
  assert.ok(nonStrict.anomalies.some(anomaly => anomaly.code === 'missingReview'));
  assert.equal(nonStrict.branches[0].classification, null);
  assert.throws(() => buildTemplateInventory([operator()], { strictReviews: true, reviews: { branches: {}, moduleTypes: {} } }), /缺少人工分类/);

  const invalid = buildTemplateInventory([operator()], {
    strictReviews: false,
    reviews: { branches: { 测试分支: reviewed({ classification: 'made_up' }) }, moduleTypes: { 'TST-X': reviewed() } },
  });
  assert.ok(invalid.anomalies.some(anomaly => anomaly.code === 'invalidReview'));
  assert.throws(() => buildTemplateInventory([operator()], {
    reviews: { branches: { 测试分支: reviewed({ conditions: '不是数组' }) }, moduleTypes: { 'TST-X': reviewed() } },
  }), /分类无效/);

  const mismatch = buildTemplateInventory([operator()], {
    strictReviews: false,
    reviews: { branches: { 测试分支: reviewed({ operatorIds: ['other'] }) }, moduleTypes: { 'TST-X': reviewed() } },
  });
  assert.ok(mismatch.anomalies.some(anomaly => anomaly.code === 'reviewOperatorScopeMismatch'));
  assert.throws(() => buildTemplateInventory([operator()], {
    reviews: { branches: { 测试分支: reviewed() }, moduleTypes: { 'TST-X': reviewed(), 'NOPE-X': reviewed() } },
  }), /不存在的模组类型/);
});

test('已生成 JSON 与 Markdown 和当前快照、审核表一致', async () => {
  const expectedJson = `${JSON.stringify(inventory, null, 2)}\n`;
  const expectedMarkdown = `${renderTemplateInventoryReport(inventory).trimEnd()}\n`;
  const actualJson = (await readFile(new URL('../../../reports/template-inventory.json', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const actualMarkdown = (await readFile(new URL('../../../reports/template-inventory.md', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(actualJson, expectedJson);
  assert.equal(actualMarkdown, expectedMarkdown);
  assert.match(actualMarkdown, /本报告汇总快照中的分支与模组文本/);
  assert.match(actualMarkdown, /450 ÷ 467 = 96\.4%/);
});
