import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { PRTS_SNAPSHOT, PRTS_OPERATORS as roster } from '../runtime/data/prts-dataset.js';
import { PRTS_INTRINSICS, INTRINSICS_SNAPSHOT } from './source/prts-intrinsics.js';
import { buildIntrinsics, INTRINSIC_SCHEMA } from './parsers/intrinsic-extract.mjs';
import { buildDataset } from './sync-prts-data.mjs';
import { renderIntrinsicReport } from './build-intrinsic-report.mjs';
import { loadDataPackageSync } from './node-data.mjs';
import { writeReport } from './write-report.mjs';

loadDataPackageSync();
const [rows, modules, cache] = await Promise.all(['operators-cargo', 'modules-cargo', 'pages-cache'].map(async name =>
  JSON.parse(await readFile(new URL(`../../.cache/prts/${name}.json`, import.meta.url), 'utf8'))));
const errors = [];
const counts = { operators: roster.length, skills: 0, levels: 0, potentialOnly: 0, traits: 0, talentVariants: 0, enhancedVariants: 0, modules: modules.length, moduleTexts: 0 };
if (!isDeepStrictEqual(buildDataset(rows, modules, cache), roster)) errors.push('缓存重建与发布数据不一致');
if (new Set(roster.map(o => o.id)).size !== rows.length) errors.push('干员 ID 重复或缺失');
for (const op of roster) {
  const check = (key, a, b) => { if (a !== b) errors.push(`${op.page} ${key}: ${a} != ${b}`); };
  let title = op.page;
  for (let i = 0; i < 3; i++) title = cache.normalized[title] ?? cache.redirects[title] ?? title;
  const page = cache.pages[title];
  if (!page?.revid || !page.wikitext) { errors.push(`${title} 无修订`); continue; }
  const text = page.wikitext.replace(/<!--[\s\S]*?-->/g, '');
  const fields = new Map([...text.matchAll(/^\s*\|\s*([^=|\n]+?)\s*=(.*)$/gm)].map(m => [m[1], m[2].trim()]));
  const elite = [2, 1, 0].find(n => fields.get(`精英${n}_满级_攻击`));
  for (const [stat, label] of Object.entries({ atk: '攻击', hp: '生命上限', def: '防御', res: '法术抗性' })) {
    check(stat, op.maxStats[stat], Number(fields.get(`精英${elite}_满级_${label}`)));
    if (stat !== 'res') check(`信赖${label}`, op.trust[stat], Number(fields.get(`信赖加成_${label}`)));
  }
  check('间隔', op.maxStats.interval, Number(text.match(/\{\{属性\s*\|[\s\S]*?\|攻击速度=([\d.]+)s/)?.[1]));
  const labels = [2,3,4,5,6].filter(n => fields.get(`潜能${n}`));
  check('潜能数量', op.potential.length, labels.length);
  if (labels.length && !fields.get('潜能类型')?.replaceAll(',', '')) counts.potentialOnly++;
  const values = fields.get('潜能')?.split(',') ?? [];
  const types = fields.get('潜能类型')?.split(',') ?? [];
  op.potential.forEach((p, i) => {
    check(`潜能${i+2}类型`, p.type, types[i] ?? '');
    check(`潜能${i+2}数值`, p.value, values[i] ? Number(values[i]) : null);
  });
  if (fields.get('特性')) counts.traits++;
  else errors.push(`${title} 无特性文本`);
  const variants = text.match(/^\s*\|(?:第[一二三])?天赋\d+效果=.+$/gm) ?? [];
  if (!variants.length) errors.push(`${title} 天赋格式待查`);
  counts.talentVariants += variants.length;
  counts.enhancedVariants += (text.match(/^\s*\|潜能增强_天赋\d+效果=.+$/gm) ?? []).length;
  const skills = op.skills.filter(s => s.id !== 'normal');
  counts.skills += skills.length;
  const levels = skills.reduce((n, s) => n + s.levels.length, 0);
  counts.levels += levels;
  check('技能', skills.length, (text.match(/^\s*\|技能名=.+$/gm) ?? []).length);
  check('技能等级', levels, (text.match(/^\s*\|技能(?:专精)?\d+描述=.+$/gm) ?? []).length);
  const equipment = modules.filter(m => m.page === op.page);
  check('模组数', op.modules.length, equipment.length);
  for (const m of equipment) {
    if (m.trait && m.talent2 && m.talent3) counts.moduleTexts++;
    else errors.push(`${title} ${m.type} 描述不全`);
    const item = op.modules.find(x => x.type === m.type && x.name === m.name);
    for (const key of ['hp','def','res','atk','atkspd']) {
      const triple = m[key]?.split(';') ?? [];
      check(`${m.type} ${key}等级数`, triple.length, 3);
      triple.forEach((v, i) => check(`${m.type} ${key} Lv${i+1}`, item?.stages[i]?.[key === 'atkspd' ? 'aspd' : key], v ? Number(v) : NaN));
    }
  }
}
const evidence = JSON.parse(await readFile(new URL('./intrinsic-evidence.json', import.meta.url), 'utf8'));
const intrinsics = buildIntrinsics(roster, modules, cache, evidence);
if (!isDeepStrictEqual(intrinsics.operators, PRTS_INTRINSICS)) errors.push('固有能力生成数据与缓存重建不一致');
if (!isDeepStrictEqual(intrinsics.stats, INTRINSICS_SNAPSHOT.counts)) errors.push('固有能力快照统计与数据不一致');
const anomalyCounts = Object.fromEntries(Object.entries(intrinsics.anomalies).map(([key, rows]) => [key, rows.length]));
if (!isDeepStrictEqual(anomalyCounts, INTRINSICS_SNAPSHOT.anomalyCounts)) errors.push('固有能力异常计数与快照不一致');
const expectedReport = renderIntrinsicReport({
  snapshot: { ...PRTS_SNAPSHOT, schema: INTRINSIC_SCHEMA },
  stats: intrinsics.stats,
  anomalies: intrinsics.anomalies,
  operators: intrinsics.operators,
});
const reportUrl = new URL('../../reports/intrinsic-data-report.md', import.meta.url);
try {
  const report = (await readFile(reportUrl, 'utf8')).replace(/\r\n/g, '\n');
  if (report !== expectedReport) errors.push('固有能力报告与当前数据不一致');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  if (!errors.length) await writeReport(reportUrl, expectedReport, { flag: 'wx' });
}
console.log(counts, {
  intrinsics: INTRINSICS_SNAPSHOT.counts.units,
  tags: Object.keys(INTRINSICS_SNAPSHOT.counts.tags).length,
  anomalies: anomalyCounts,
}, `差异 ${errors.length}`);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
