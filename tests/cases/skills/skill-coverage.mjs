import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { coverageRows, summarize } from '../../../src/tools/build-skill-coverage.mjs';
import { renderSources } from '../../../src/runtime/ui/workbench.js';
import { createInitialState } from '../../../src/runtime/state/defaults.js';
import { setConditionDefaultMode } from '../../../src/runtime/mechanics/condition-inputs.js';

const read = async path => JSON.parse(await readFile(new URL('../../../'+path,import.meta.url),'utf8'));
const inventory=(await read('src/tools/source/skill-inventory.json')).rows;
const reviews=await read('src/tools/plain-skill-reviews.json');

test('全技能覆盖与网页口径一致，不把初审结果自动当作计算规则',async()=>{
  setConditionDefaultMode('full');
  try {
  const rows=coverageRows(inventory,reviews);
  assert.equal(rows.length,978);
  assert.equal(rows.filter(r=>r.semantics).length,594);
  assert.equal(rows.flatMap(r=>r.levels).length,9729);
  assert.deepEqual(rows.filter(r=>r.levels.includes('unsupported')).map(r=>r.id),[],'存在没有基础入口的等级档');
  assert.deepEqual(rows.filter(r=>r.levels.includes('estimate') || (!r.rule && r.levels.some(s=>s!=='zero'))).map(r=>r.id),[],'有等级档退回了未审核的描述提取');
  const approvals=await read('src/tools/skill-approvals.json');
  assert.deepEqual(rows.filter(r=>r.rule).map(r=>[r.id,r.rule]).sort(),approvals.map(([id,,,kind])=>[id,kind]).sort());
  assert.equal(rows.find(r=>r.operator==='史都华德').rule,'strike');
  assert.equal(rows.find(r=>r.operator==='芬' && r.name==='冲锋号令·α型').status,'zero');
  const html=renderSources(createInitialState());
  assert.match(html,/最高技能等级 · 无模组/);
  assert.ok(html.includes('「部分支持」指按当前条件估算干员对单个目标的伤害。'));
  assert.ok(html.includes('具体计入项见计算详情。'));
  const labels={verified:'已验证',partial:'部分支持',estimate:'自动估算',zero:'无直接伤害',input:'待填面板或条件',unsupported:'暂不支持'};
  for(const [key,label] of Object.entries(labels)) {
    const count=rows.filter(r=>r.status===key).length;
    if(count>0) assert.ok(html.includes(`${label} ${count}`),`来源页缺少 ${label} ${count}`);
    else assert.doesNotMatch(html,new RegExp(`${label}\\s+0`),`来源页不应显示零分类 ${label}`);
  }
  assert.doesNotMatch(html,/已验证\s+0/);
  assert.deepEqual((await read('reports/skill-coverage.json')).rows,JSON.parse(JSON.stringify(rows)));
  assert.match(summarize(rows),/用于逐技能核对口径/);
  } finally {
    setConditionDefaultMode('conservative');
  }
});

test('纯文本清单拒绝漏审、重复和错误来源',()=>{
  assert.throws(()=>coverageRows(inventory,reviews.slice(1)),/未审核/);
  assert.throws(()=>coverageRows(inventory,[...reviews,reviews[0]]),/重复/);
  const bad=structuredClone(reviews);
  bad[0][3]='bad';
  assert.throws(()=>coverageRows(inventory,bad),/行为或来源/);
});
