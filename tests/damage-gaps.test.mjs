import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDamageGaps } from '../src/tools/build-damage-gaps.mjs';

const read = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

test('伤害待补清单排除纯治疗、控制和非伤害模组，只保留可影响伤害的候选', () => {
  const data = buildDamageGaps({
    talentCoverage: read('reports/talent-coverage.json'),
    talentInventory: read('reports/talent-inventory.json'),
    skillCoverage: read('reports/skill-coverage.json'),
    mechanicCoverage: read('reports/mechanic-coverage.json'),
    moduleReviews: read('src/tools/template-reviews.json'),
  });
  assert.deepEqual([
    data.talents.modeled, data.talents.relevant, data.talents.excluded,
  ], [262, 55, 312]);
  assert.deepEqual([data.skills.excludedZero, data.skills.damageRelevant, data.skills.withGaps], [174, 804, 713]);
  const excluded = new Set(read('reports/sixstar-scope.json').rows.filter(row => row.scope !== 'inScope').map(row => row.id));
  assert.ok([...data.talents.own, ...data.talents.support].every(row => !excluded.has(row.id)));
  assert.deepEqual([data.modules.covered, data.modules.relevant, data.modules.excluded], [150, 79, 286]);
  assert.equal(data.modules.types.length, 25);

  const own = data.talents.own.map(row => `${row.operator} · ${row.name}`);
  const support = data.talents.support.map(row => `${row.operator} · ${row.name}`);
  assert.ok(own.includes('慕斯 · 连击'));
  assert.ok(!own.includes('新约能天使 · 火力电台'), '火力电台已接入，不再列入待补');
  assert.ok(!own.includes('逻各斯 · 语汇演化'), '语汇演化已接入，不再列入待补');
  for (const name of ['假日威龙陈 · 节约风气', '焰尾 · 前锋剑术', '圣约送葬人 · 受选之人', '焰狐龙梓兰 · 强击瓶专家', '耀骑士临光 · 不畏苦暗', '玛恩纳 · 无动于衷', '斥罪 · 荆棘环身', '林 · 计出万全', '烛煌 · 熔点引爆', '司霆惊蛰 · 追责', '真言 · 噤声限域', '圣聆初雪 · 无垠的雪景']) {
    assert.ok(!own.includes(name) && !support.includes(name), `${name} 已接入，不再列入待补`);
  }
  assert.ok(own.includes('THRM-EX · 延迟引爆·VI'));
  assert.ok(support.includes('诗怀雅 · 近距离作战指导'));
  for (const excluded of ['芙蓉 · 治疗力提升', '达格达 · 骑士意志', '赤刃明霄陈 · 寒暑觉知', '岳羽由加莉 · 治愈之风']) {
    assert.ok(!own.includes(excluded) && !support.includes(excluded), excluded);
  }
  const types = data.modules.types.map(row => row.key);
  assert.ok(!types.includes('AFT-Δ'));
  assert.ok(types.includes('HOK-X'));
  assert.ok(!types.includes('RIT-Y'));
  assert.ok(!types.includes('CCR-Y'));
  assert.ok(!types.includes('DEC-X'));
});
