import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { ok, strictEqual } from 'node:assert/strict';
import { fingerprint, selected } from './build-skill-effects.mjs';
import { writeReport } from './write-report.mjs';
import { PRTS_OPERATORS } from '../runtime/data/prts-operators.js';
import { createSkillState } from '../runtime/state/defaults.js';
import { SKILL_RULES } from '../runtime/data/skill-rules.generated.js';
import { ENGINE_VERSION, DATASET_VERSION } from '../runtime/data/versions.js';
import { resolveCoverage } from '../runtime/mechanics/coverage.js';
import { SKILL_TEMPLATES } from './skill-templates.mjs';
import { installStagingDataPackage } from './load-staging-data.mjs';

const actions = {next:'下次攻击',buff:'属性或普攻强化',burst:'单次或有限段',periodic:'周期与持续',support:'辅助或控制',passive:'被动',complex:'复合待核'};
const sources = ['self','ally','enemy','summon','mixed','unknown','none'];
const tags = 'scale hits interval ammo charge stop extra targets probability stack phase heal sp element summon control other'.split(' ');
const labels = {partial:'部分估算',estimate:'自动估算',zero:'零直接伤害',input:'待填面板或条件',unsupported:'仅面板',verified:'已验证'};
const kinds = {stats:'等价替换',interval:'间隔乘区',strike:'下次攻击',volley:'同倍率多段',sequence:'异倍率或异种独立段',barrage:'有限连续斩击',ammo:'固定基础弹药',burst:'独立释放',progression:'命中推进'};
const roster = new Map(PRTS_OPERATORS.map(o=>[o.id,o]));
kinds.primary='独立主击、单发或单跳';
kinds.steady='已复核的固定状态攻击窗口';
Object.assign(kinds,{procWindow:'概率强化窗口',drone:'本体与浮游单元',droneVolley:'本体连击与单元情景',droneScenarios:'本体或单元普通首击（另列自爆情景）'});
Object.assign(kinds,{periodic:'独立周期单跳',follow:'主击与后续伤害',fixedWindow:'固定属性窗口',healingStrike:'攻击附带治疗',nextHit:'单次强化主击',shock:'物理余震',scatter:'霰弹与双击',solo:'单目标条件强化'});

export function coverageRows(inventory, reviews) {
  const marked = new Set(selected(inventory).map(r=>r.id));
  const mapping = new Map(reviews.map(([id,digest,action,source,raw,note])=>[id,{digest,action,source,tags:raw.split(','),note}]));
  strictEqual(mapping.size,reviews.length,'重复审核');
  const seen = new Set();
  const rows = inventory.map(r=>{
    ok(!seen.has(r.id),r.id);
    seen.add(r.id);
    const [id,sk]=r.id.split(':');
    const op=roster.get(id), skill=op.skills.find(s=>s.id===sk);
    strictEqual(skill.name,r.name);
    strictEqual(op.source.revid,r.revision);
    const semantics = mapping.get(r.id);
    if (!marked.has(r.id)) {
      ok(semantics && semantics.digest===fingerprint(r),`${r.id} 未审核或原文变化`);
      ok(Object.hasOwn(actions,semantics.action) && sources.includes(semantics.source),`${r.id} 行为或来源`);
      ok(semantics.tags.every(k=>tags.includes(k)) && new Set(semantics.tags).size===semantics.tags.length && semantics.note.trim(),`${r.id} 标签或摘要`);
      mapping.delete(r.id);
    }
    const levels=skill.levels.map(level=>{
      const state={operator:{id,moduleId:'none',potential:1},skill:createSkillState(op,skill,level)};
      const coverage=resolveCoverage(state);
      ok(!coverage.invalid && Object.hasOwn(labels,coverage.status),r.id);
      return coverage;
    });
    const last=levels.at(-1);
    const compiled=SKILL_RULES.get(r.id);
    const rule=compiled?.kind ?? null;
    const risks=[];
    if (!rule && ['estimate','partial'].includes(last.status)) {
      if (semantics && (['complex','support','periodic'].includes(semantics.action) ||
          ['summon','mixed','none','unknown'].includes(semantics.source))) risks.push('核实主击与伤害来源');
      if (r.warnings.length) risks.push(...r.warnings);
      if (semantics?.tags.some(t=>['phase','stack','ammo','extra','hits'].includes(t))) risks.push('核实阶段、段数或额外来源');
    }
    return {id:r.id,operator:r.operator,name:r.name,revision:r.revision,rule,template:compiled?.template ?? null,semantics,
      status:last.status,reason:last.reason,missing:last.missing,levels:levels.map(l=>l.status),risks};
  });
  strictEqual(mapping.size,0,'存在多余审核');
  strictEqual(rows.length,PRTS_OPERATORS.flatMap(o=>o.skills).filter(s=>s.id!=='normal').length,'技能遗漏');
  return rows;
}

export function basicEntry(rule,status) {
  if(status==='input') return 'input';
  if(status==='zero') return 'zero';
  if(status==='unsupported') return 'panel';
  return rule ? 'rule' : 'review';
}

export function summarize(rows) {
  const list = rows.filter(r=>r.semantics);
  const flagged = rows.filter(r=>r.risks.length);
  const count = fn=>rows.filter(fn).length;
  const link = r=>`[${r.operator} · ${r.name}](https://prts.wiki/index.php?oldid=${r.revision})`;
  const lines=['# 技能计算覆盖','',
    `引擎 ${ENGINE_VERSION} · 数据 ${DATASET_VERSION}。${rows.length} 个技能、${rows.flatMap(r=>r.levels).length} 档；最高等级、潜能 1、无模组、单目标，不含普通攻击占位。`, '',
    '部分估算表示按当前规则计算已分离的主击、单跳或窗口；自动估算按文本提取的初始参数推算。按等级查看 [JSON](skill-coverage.json)；标记效果详见[算法初审](skill-effects.md)。','',
    '| 输出口径 | 最高等级技能数 | 全部等级档数 |','|---|---:|---:|'];
  const levels=rows.flatMap(r=>r.levels);
  for(const [key,label] of Object.entries(labels))lines.push(`| ${label} | ${count(r=>r.status===key)} | ${levels.filter(k=>k===key).length} |`);
  const entries=rows.map(r=>r.levels.map(status=>basicEntry(r.rule,status)));
  lines.push('','## 基础计算入口','',
    '按默认配置逐档运行，统计每档可用的输出口径。具体适用条件、手动假设和缺项以结果提示为准；独立面板与借用规则见[计算主体依据](subject-sources.md)。','',
    '| 入口 | 全档一致的技能 | 等级档 |','|---|---:|---:|');
  for(const [key,label] of Object.entries({rule:'有规则且出数',zero:'确认零直接伤害',input:'独立输入后可算，默认不出数',review:'有数值但无专门规则，待复核',panel:'仅面板或情景'})) {
    lines.push(`| ${label} | ${entries.filter(a=>a.every(v=>v===key)).length} | ${entries.flat().filter(v=>v===key).length} |`);
  }
  lines.push(`| 各档入口不同 | ${entries.filter(a=>new Set(a).size>1).length} | — |`);
  lines.push('','## 技能模板来源','',
    `模板生成 ${count(r=>r.template)} 个技能 / ${rows.filter(r=>r.template).reduce((n,r)=>n+r.levels.length,0)} 档；其余正伤规则由逐技能规则定义。模板表示规则来源，详见[技能模板覆盖](skill-templates.md)。`,'');
  for(const template of SKILL_TEMPLATES){
    const group=rows.filter(r=>r.template===template.id);
    lines.push(`- ${template.label}（\`${template.id}\`, ${group.length} 个技能）：${group.map(r=>r.operator).join('、')}`);
  }
  lines.push('','## 技能规则','',`共 ${count(r=>r.rule)} 个技能按审核的运行规则生成；规则输出替代对应的初始提取字段。`,'');
  for(const [key,label] of Object.entries(kinds)){
    const group=rows.filter(r=>r.rule===key);
    lines.push(`- ${label}（${group.length}）：${group.map(r=>r.operator).join('、')}`);
  }
  lines.push('','## 无数值标记技能的行为分类','',`共 ${list.length} 个。按最高等级的主要行为归一类，标签可重叠，用于逐技能核对口径。`,'');
  for(const [key,label] of Object.entries(actions))lines.push(`- ${label}：${list.filter(r=>r.semantics.action===key).length}`);
  lines.push('','## 估算口径的复核线索','',`共 ${flagged.length} 个。按当前口径和语义初审交叉筛选，列出需要核对的技能。`,'');
  for(const r of flagged)lines.push(`- ${link(r)}：${r.risks.join('、')}${r.semantics ? `。${r.semantics.note}` : ''}`);
  return `${lines.join('\n').trimEnd()}\n`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  installStagingDataPackage();
  const file=path=>new URL('../../'+path,import.meta.url);
  const read=async path=>JSON.parse(await readFile(file(path),'utf8'));
  const rows=coverageRows((await read('src/tools/source/skill-inventory.json')).rows,await read('src/tools/plain-skill-reviews.json'));
  const json=`{"engine":"${ENGINE_VERSION}","dataset":"${DATASET_VERSION}","rows":[\n${rows.map(r=>JSON.stringify(r)).join(',\n')}\n]}\n`;
  const md=summarize(rows);
  for(const [ext,s] of [['json',json],['md',md]]) {
    const url=file(`reports/skill-coverage.${ext}`);
    if(process.argv.includes('--check'))ok((await readFile(url,'utf8')).replaceAll('\r\n','\n')===s,'技能覆盖报告已过期');
    else await writeReport(url,s);
  }
  console.log(md.split('\n').slice(2,12).join('\n'));
}
