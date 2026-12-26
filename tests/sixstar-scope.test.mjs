import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSixstarScope, renderSixstarScope } from '../src/tools/build-sixstar-scope.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const coverage = read('reports/talent-coverage.json');
const classification = read('src/tools/sixstar-scope.json');
const operators = await import('../src/runtime/data/prts-operators.js').then((module) => module.PRTS_OPERATORS);
const data = buildSixstarScope(coverage, classification, operators);

test('6★ 未接入天赋全部有范围结论，且范围外不计入缺口', () => {
  assert.equal(data.total, 147);
  assert.deepEqual(data.counts, { inScope: 0, outOfScope: 39, notDamage: 108 });
  assert.equal(data.rows.length, new Set(data.rows.map((row) => row.id)).size);
  const scopeBy = new Map(data.rows.map((row) => [row.id, row]));
  assert.equal(scopeBy.has('char_293_thorns:talent:1'), false, '神经腐蚀已接入并移出未接入清单');
  assert.equal(scopeBy.has('char_4133_logos:talent:1'), false, '语汇演化已接入并移出未接入清单');
  assert.equal(scopeBy.has('char_1041_angel2:talent:1'), false, '火力电台已接入并移出未接入清单');
  assert.equal(scopeBy.has('char_4230_mcnist:talent:8'), false, '战斗精通Ⅱ已接入并移出未接入清单');
  for (const id of [
    'char_1014_nearl2:talent:1', 'char_4064_mlynar:talent:2', 'char_4065_judge:talent:2',
    'char_4080_lin:talent:1', 'char_1040_blaze2:talent:1', 'char_1043_leizi2:talent:2',
    'char_4204_mantra:talent:1', 'char_1046_sbell2:talent:1',
  ]) assert.equal(scopeBy.has(id), false, `${id} 已接入并移出未接入清单`);
  assert.equal(scopeBy.get('char_1023_ghost2:talent:1').scope, 'outOfScope');
  assert.equal(scopeBy.has('char_2013_cerber:talent:1'), false);
  assert.equal(scopeBy.get('char_1038_whitw2:talent:1').scope, 'outOfScope');
  assert.equal(scopeBy.get('char_1038_whitw2:talent:1').subtype, 'summon');
  assert.equal(scopeBy.get('char_479_sleach:talent:1').subtype, 'teamOnly');
  for (const id of [
    'char_1013_chen2:talent:1', 'char_420_flamtl:talent:1',
    'char_1032_excu2:talent:1', 'char_1048_orchd2:talent:1',
  ]) assert.equal(scopeBy.has(id), false, `${id} 已接入并移出未接入清单`);
  assert.equal(scopeBy.get('char_4123_ela:talent:1').subtype, 'summon');
  assert.match(scopeBy.get('char_4123_ela:talent:1').reason, /本体.*脆弱/);
  assert.equal(scopeBy.has('char_206_gnosis:talent:1'), false);
  assert.equal(scopeBy.has('char_2025_shu:talent:2'), false);
  assert.equal(scopeBy.has('char_4037_demetr:talent:1'), false);
  assert.equal(scopeBy.has('char_1047_halo2:talent:1'), false);
});

test('范围报告由未接入清单与分类表生成，始终可复核', () => {
  assert.equal(readFileSync(new URL('../reports/sixstar-scope.json', import.meta.url), 'utf8').replaceAll('\r\n', '\n'),
    `${JSON.stringify(data, null, 2)}\n`);
  assert.equal(readFileSync(new URL('../reports/sixstar-scope.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n'),
    renderSixstarScope(data));
});
