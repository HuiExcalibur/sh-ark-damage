import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strict as assert } from 'node:assert';
import { fingerprint } from './skill-source.mjs';
import { releaseMatrix } from './check-release.mjs';
import { loadDataPackageSync } from './node-data.mjs';
import { writeReport } from './write-report.mjs';
import { ENGINE_VERSION, DATASET_VERSION } from '../runtime/data/versions.js';

const groups = {zero:'非输出或停攻',normal:'固定属性与普通攻击',strike:'下次攻击',burst:'独立释放与有限连击',periodic:'周期与持续伤害',ammo:'弹药与装填',phase:'蓄力和阶段转换',summon:'召唤物或独立攻击单位',conditional:'条件、概率与叠层',special:'其他特殊行为'};
const labels = {zero:'直接伤害零',partial:'部分口径',estimate:'自动估算',input:'待填面板或条件',unsupported:'仅面板',verified:'已实机验证'};
const file = p=>new URL('../../'+p,import.meta.url);
const load = async p=>JSON.parse(await readFile(file(p),'utf8'));

export function combine(inventory,coverage,matrix,reviews) {
  const index = new Map(reviews.map(([id,digest,group,note])=>[id,{digest,group,note}]));
  assert.equal(index.size,reviews.length,'审核 ID 重复');
  assert.equal(index.size,inventory.length,'审核条目数不符');
  const sources = new Map(inventory.map(r=>[r.id,r]));
  const info = new Map(coverage.map(r=>[r.id,r]));
  const rows = matrix.map(r=>{
    const item=index.get(r.id), source=sources.get(r.id), c=info.get(r.id);
    assert(item && c && source && fingerprint(source)===item.digest,`${r.id} 缺少审核或原文变化`);
    assert(Object.hasOwn(groups,item.group) && typeof item.note==='string' && item.note.trim().length>=5,r.id);
    assert.deepEqual(r.levels.map(l=>l.status),c.levels,r.id);
    assert.equal(r.levels.length,source.levels.length,r.id);
    index.delete(r.id);
    const open=r.levels.filter(l=>!l.ready).map(l=>l.level);
    const risk = [];
    if(item.group==='zero' && ['estimate','partial'].includes(c.status)) risk.push('核实是否误算普攻');
    if(item.group!=='zero' && c.status==='zero') risk.push('核实零伤边界');
    if(!c.rule && ['estimate','partial'].includes(c.status) && !['normal','strike'].includes(item.group)) risk.push('核对独立行为');
    const levelCounts={};
    for(const status of c.levels) levelCounts[status]=(levelCounts[status]??0)+1;
    return {id:r.id,profession:r.profession,operator:c.operator,name:c.name,revision:c.revision,group:item.group,note:item.note,rule:c.rule,status:c.status,ready:r.ready,open,levelCount:r.levels.length,levelCounts,omissions:c.missing,risk};
  });
  assert.equal(index.size,0,'审核有多余条目');
  return rows;
}

export function report(rows) {
  const levelCounts={};
  for(const r of rows) for(const [status,count] of Object.entries(r.levelCounts)) levelCounts[status]=(levelCounts[status]??0)+count;
  const lines=['# 技能口径清单','',`引擎 ${ENGINE_VERSION} · 数据 ${DATASET_VERSION}。共 ${rows.length} 个技能、${rows.reduce((n,r)=>n+r.levelCount,0)} 个等级档：部分口径 ${rows.filter(r=>r.status==='partial').length} 个技能 / ${levelCounts.partial??0} 档，零直接伤害 ${rows.filter(r=>r.status==='zero').length} 个技能 / ${levelCounts.zero??0} 档，待填面板或条件 ${rows.filter(r=>r.status==='input').length} 个技能 / ${levelCounts.input??0} 档。`,'',
    '按最高档主要行为分组。每条说明记录该技能的主要行为、适用范围、假设与口径摘要；逐档状态见[覆盖明细](skill-coverage.json)，明细字段见[口径明细](skill-readiness.json)。','',
    '部分口径按注明的条件计算主击、单跳或窗口；待填面板或条件的技能在填入合法数值后输出指标；零直接伤害表示本次技能释放不产生对敌直接伤害。','',
    '| 主要行为 | 技能 | 仅面板 | 待填面板或条件 | 自动估算 | 部分口径 | 直接伤害零 |','|---|---:|---:|---:|---:|---:|---:|'];
  for (const [group,label] of Object.entries(groups)) {
    const list=rows.filter(r=>r.group===group);
    lines.push(`| ${label} | ${list.length} | ${['unsupported','input','estimate','partial','zero'].map(s=>list.filter(r=>r.status===s).length).join(' | ')} |`);
  }
  lines.push('','## 口径核对提示','');
  for(const r of rows.filter(r=>r.risk.length)) lines.push(`- ${r.operator} · ${r.name}：${r.risk.join('；')}。${r.note}`);
  for(const [group,label] of Object.entries(groups)) {
    lines.push('',`## ${label}`,'');
    for(const r of rows.filter(r=>r.group===group)) lines.push(`- [${r.operator} · ${r.name}](https://prts.wiki/index.php?oldid=${r.revision}) · ${labels[r.status]}${r.omissions.length?` · 口径说明 ${r.omissions.length} 条`:''}：${r.note}`);
  }
  return lines.join('\n')+'\n';
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  loadDataPackageSync();
  const rows=combine((await load('src/tools/source/skill-inventory.json')).rows,(await load('reports/skill-coverage.json')).rows,releaseMatrix(),await load('src/tools/behavior-reviews.json'));
  const md=report(rows);
  const json='[\n'+rows.map(r=>JSON.stringify(r)).join(',\n')+'\n]\n';
  for(const [ext,content] of [['md',md],['json',json]]) {
    const path=file('reports/skill-readiness.'+ext);
    if(process.argv.includes('--check')) assert((await readFile(path,'utf8')).replaceAll('\r\n','\n')===content,'验收清单已过期');
    else await writeReport(path,content);
  }
  console.log(md.split('\n')[2]);
}
