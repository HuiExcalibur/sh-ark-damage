import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildTalents } from '../../../src/tools/build-talent-inventory.mjs';
import { PRTS_INTRINSICS } from '../../../src/tools/source/prts-intrinsics.js';

const reviews = JSON.parse(await readFile(new URL('../../../src/tools/talent-reviews.json', import.meta.url), 'utf8'));
const { data: { rows, links }, report } = buildTalents(reviews);

test('天赋初盘每块只选一个版本，保留潜能、模组专属及原目标', () => {
  assert.equal(rows.length, 629);
  assert.equal(rows.flatMap(r => r.versions).length, 2249);
  assert.equal(rows.filter(r => r.requirements.moduleType).length, 14);
  assert.equal(rows.filter(r => r.requirements.potentialMin).length, 12);
  assert.equal(links.length, 1030);
  assert.equal(links.filter(l => l.hasPotential).length, 324);
  assert.equal(links.filter(l => !l.talentId).length, 0);
  assert.equal(links.filter(l => l.talentId && !l.alias).length, 1026);
  assert.equal(links.filter(l => l.alias).length, 4);
  assert.equal(links.filter(l => !l.target).length, 0);
  assert.equal(rows.find(r => r.operator === '白雪' && r.requirements.moduleType).requirements.moduleStage, 3);
});

test('仅按项目校正假设关联卡夫卡与九色鹿，保留原目标、真实天赋 ID 与逻辑标识', () => {
  const corrected = links.filter(l => l.alias);
  assert.deepEqual(corrected.map(l => [l.module, l.type, l.stage, l.target, l.alias.name, l.alias.basis, l.alias.correctionId, l.talentId]), [
    ['char_214_kafka:module:mod1', 'EXE-Y', 2, '注意力诱导', '注意力误导', '项目校正假设', 'talent-link|char_214_kafka|char_214_kafka:module:mod1|EXE-Y|2|注意力诱导', 'char_214_kafka:talent:1'],
    ['char_214_kafka:module:mod1', 'EXE-Y', 3, '注意力诱导', '注意力误导', '项目校正假设', 'talent-link|char_214_kafka|char_214_kafka:module:mod1|EXE-Y|3|注意力诱导', 'char_214_kafka:talent:1'],
    ['char_4019_ncdeer:module:mod1', 'BLS-X', 2, '缥缈彩云', '飘渺彩云', '项目校正假设', 'talent-link|char_4019_ncdeer|char_4019_ncdeer:module:mod1|BLS-X|2|缥缈彩云', 'char_4019_ncdeer:talent:1'],
    ['char_4019_ncdeer:module:mod1', 'BLS-X', 3, '缥缈彩云', '飘渺彩云', '项目校正假设', 'talent-link|char_4019_ncdeer|char_4019_ncdeer:module:mod1|BLS-X|3|缥缈彩云', 'char_4019_ncdeer:talent:1'],
  ]);
  assert.ok(corrected.every(l => !l.candidates));
  assert.match(report, /直接匹配 1026 条、别名匹配 4 条、未匹配 0 条/);
  assert.ok(report.includes('卡夫卡 EXE-Y mod1 Lv.2：注意力诱导 → 注意力误导（char_214_kafka:talent:1）；项目校正假设，标识：talent-link|char_214_kafka|char_214_kafka:module:mod1|EXE-Y|2|注意力诱导'));
  assert.ok(report.includes('九色鹿 BLS-X mod1 Lv.3：缥缈彩云 → 飘渺彩云（char_4019_ncdeer:talent:1）；项目校正假设，标识：talent-link|char_4019_ncdeer|char_4019_ncdeer:module:mod1|BLS-X|3|缥缈彩云'));
});

test('未登记的别名不回退匹配同名天赋', () => {
  const attempt = (mutate, stage) => {
    const operators = PRTS_INTRINSICS.map(op => op.id === 'char_214_kafka' ? structuredClone(op) : op);
    const kafka = operators.find(op => op.id === 'char_214_kafka');
    mutate(kafka.modules[0], kafka.modules[0].talents.find(c => c.stage === 2));
    return buildTalents(reviews, operators).data.links.find(l => l.operator === '卡夫卡' && l.stage === stage);
  };
  const wrongType = attempt(m => { m.type = 'EXE-Z'; }, 2);
  assert.deepEqual([wrongType.type, wrongType.target, wrongType.talentId, wrongType.alias], ['EXE-Z', '注意力诱导', null, undefined]);
  const wrongStage = attempt((m, c) => { c.stage = 1; }, 1);
  assert.deepEqual([wrongStage.stage, wrongStage.target, wrongStage.talentId, wrongStage.alias], [1, '注意力诱导', null, undefined]);
  const wrongTarget = attempt((m, c) => { c.targetTalent = '注意力引导'; }, 2);
  assert.deepEqual([wrongTarget.target, wrongTarget.talentId, wrongTarget.alias], ['注意力引导', null, undefined]);
  const wrongModule = attempt(m => { m.id = 'char_214_kafka:module:mod2'; }, 2);
  assert.deepEqual([wrongModule.module, wrongModule.target, wrongModule.talentId, wrongModule.alias],
    ['char_214_kafka:module:mod2', '注意力诱导', null, undefined]);
});

test('天赋初盘不合并友方与自身，也不把模组强化写进基础效果', () => {
  const blessing = rows.find(r => r.name === '天使的祝福');
  assert.ok(blessing.effects.some(e => e.target === 'self' && e.summary.includes('6%')));
  assert.ok(blessing.effects.some(e => e.target === 'ally' && e.condition.includes('随机')));
  const shell = rows.find(r => r.operator === '刻俄柏' && r.name === '剥壳');
  assert.match(shell.effects[0].summary, /40%/);
  assert.doesNotMatch(shell.effects[0].summary, /连续|叠加/);
});

test('拒绝天赋漏项、重复、原文漂移和未知对象', () => {
  assert.throws(() => buildTalents(reviews.slice(1)), /缺少初盘/);
  assert.throws(() => buildTalents([...reviews, reviews[0]]), /重复/);
  const draft = structuredClone(reviews);
  draft[0][2] += '变更';
  assert.throws(() => buildTalents(draft), /版本变更/);
  draft[0][2] = reviews[0][2];
  draft[0][3][0][1] = 'unknown';
  assert.throws(() => buildTalents(draft), /talent/);
});
