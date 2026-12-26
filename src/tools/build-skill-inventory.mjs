import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { ok, strictEqual } from 'node:assert/strict';
import { PRTS_OPERATORS, PRTS_SNAPSHOT } from '../runtime/data/prts-operators.js';
import { cleanInline, parsePageTemplates, scanTopLevelTemplates, splitTopLevel } from './parsers/wikitext.mjs';
import { extractSkillFields } from './parsers/skill-extract.mjs';
import { writeReport } from './write-report.mjs';

const modes = { '*': '直接乘算', '+': '直接加算', '**': '最终乘算', '++': '最终加算', '±': '算法补充文字' };
const signals = {
  下次攻击: /下次攻击|下一次攻击/,
  攻击力倍率: /攻击力(?:提高至|提升至|变为|的?\d+(?:\.\d+)?%)/,
  连击: /连射|连发|连续(?:射击|攻击)|[两二三四五六七八九十\d]次伤害/,
  固定间隔变化: /攻击间隔[^。；，()（）]{0,24}[（(][+-]?\d+(?:\.\d+)?s?[）)]/,
  百分比间隔: /攻击间隔[^。；，()（）]{0,24}[（(][+*\-]?[\d.]+%[）)]/,
  间隔倍率: /攻击间隔[^。；，()（）]{0,24}[（(]\*[\d.]+%?[）)]/,
  弹药: /弹药|装填|子弹/, 充能: /充能/, 停攻: /停止(?:主动|普通)?攻击|不再攻击/,
  额外伤害: /(?:额外|附带)[^。；]{0,30}伤害/, 周期效果: /每[\d.]*秒/,
  独立来源: /召唤|浮游单元|战术点|陷阱|装置|替身|残影|Mon3tr/,
  多目标: /多个目标|所有敌人|所有目标|额外攻击|同时攻击|群体攻击/,
  概率或叠层: /概率|几率|叠加|逐渐|每层/, 分阶段: /过载|技能结束时|技能结束后|蓄力/,
};

export function markers(raw) {
  const result = [];
  for (const block of scanTopLevelTemplates(raw)) {
    const [symbol, algorithm, display] = splitTopLevel(block.raw.slice(2, -2)).map(s => s.trim());
    if (Object.hasOwn(modes, symbol)) result.push({ symbol, algorithm, display: cleanInline(display ?? ''), before: raw.slice(0, block.start).slice(-16) });
    result.push(...markers(block.raw.slice(2, -2)));
  }
  return result;
}

export function inspectLevel(desc, fields) {
  const tags = Object.keys(signals).filter(k => signals[k].test(desc));
  const warnings = [];
  const scale = desc.match(/攻击力(?:提高至|提升至|变为)\s*([\d.]+)%/);
  if (scale && Number(scale[1]) / 100 !== fields.attackScale) warnings.push('倍率与提取值不同');
  const hits = desc.match(/连续(?:攻击|射击)(\d+)次/);
  if (hits && Number(hits[1]) !== fields.hitsPerAttack) warnings.push('连续攻击次数与提取值不同');
  if (tags.includes('百分比间隔') || tags.includes('间隔倍率')) warnings.push('间隔乘区待核');
  if (new Set(desc.match(/(?:物理|法术|真实|元素)伤害/g)).size > 1) warnings.push('多种伤害类型');
  return { tags, warnings };
}

export function fromCache(cache, roster = PRTS_OPERATORS) {
  const rows = [];
  for (const op of roster) {
    let title = op.page;
    for (let i = 0; i < 3; i++) title = cache.normalized[title] ?? cache.redirects[title] ?? title;
    const page = cache.pages[title];
    strictEqual(page?.revid, op.source.revid, `${op.name} 缓存修订不一致`);
    const templates = parsePageTemplates(page.wikitext).filter(({ parsed: t }) => /^技能\d*$/.test(t.name) && t.params.技能名);
    const skills = op.skills.filter(s => s.id !== 'normal');
    strictEqual(templates.length, skills.length, op.name);
    for (const [index, skill] of skills.entries()) {
      const { parsed, raw } = templates[index];
      const p = parsed.params;
      strictEqual(cleanInline(p.技能名), skill.name, op.name);
      const range = raw.match(/\|技能范围改\s*=\s*(<tabber>[\s\S]*?<\/tabber>)/)?.[1];
      if (p.技能范围改) ok(range, `${op.name} 技能范围改格式变化`);
      const levels = skill.levels.map(l => {
        const key = l.level <= 7 ? l.level : `专精${l.level - 7}`;
        const source = p[`技能${key}描述`];
        strictEqual(cleanInline(source), l.desc, `${op.name} ${skill.name} ${key}`);
        return { level: l.level, source };
      });
      rows.push({ id: `${op.id}:${skill.id}`, operator: op.name, name: skill.name, revision: page.revid,
        template: parsed.name, range: range ?? p.技能范围 ?? null, note: p.备注 || null, levels });
    }
  }
  return rows;
}

const unique = arr => [...new Set(arr)];
export function analyze(sources, roster = PRTS_OPERATORS) {
  const skills = new Map(roster.flatMap(o => o.skills.filter(s => s.id !== 'normal').map(s => [`${o.id}:${s.id}`, [o,s]])));
  const rows = sources.map(row => {
    const [op, skill] = skills.get(row.id) ?? [];
    ok(op && row.revision === op.source.revid && row.name === skill.name && row.operator === op.name, row.id);
    skills.delete(row.id);
    strictEqual(row.levels.length, skill.levels.length);
    const levels = row.levels.map(({ level, source }, i) => {
      const l = skill.levels[i];
      strictEqual(level, l.level);
      strictEqual(cleanInline(source), l.desc, row.id);
      const { fields } = extractSkillFields(op, skill, l);
      return { level, source, init: l.init, spCost: l.spCost, duration: l.duration, markers: markers(source), ...inspectLevel(l.desc, fields) };
    });
    const variants = unique(levels.map(l => JSON.stringify([l.tags, l.markers.map(m => m.symbol)]))).length;
    return { ...row, noteMarkers: markers(row.note ?? ''), spType: skill.spType, trigger: skill.trigger, unlock: skill.unlock, variants,
      tags: unique(levels.flatMap(l => l.tags)), warnings: unique(levels.flatMap(l => l.warnings)), levels };
  });
  strictEqual(skills.size, 0, '遗漏技能');
  return rows;
}

export function render(rows) {
  const levels = rows.flatMap(r => r.levels);
  const count = fn => rows.filter(fn).length;
  const hasMode = m => m.symbol !== '±';
  const marked = r => r.levels.some(l => l.markers.some(hasMode));
  const lines = ['# PRTS 战斗技能行为盘点', '',
    `快照 ${PRTS_SNAPSHOT.fetchedAt}：${rows.length} 个战斗技能、${levels.length} 个等级记录，不含普通攻击占位。按技能计数，标签可重叠。`, '',
    `技能2 模板 ${count(r => r.template === '技能2')}；描述含四种算法符号之一 ${count(marked)}；带备注 ${count(r => r.note)}；普通范围 ${count(r => r.range && !r.range.startsWith('<tabber>'))}；分段范围 ${count(r => r.range?.startsWith('<tabber>'))}。`, '',
    `另有 ${count(r => r.noteMarkers.some(hasMode))} 个技能的备注含算法符号，其中 ${count(r => !marked(r) && r.noteMarkers.some(hasMode))} 个仅备注有。备注作为独立字段保留。下表统计等级描述。`, '',
    '来源：[技能](https://prts.wiki/w/模板:技能?action=raw) · [技能2](https://prts.wiki/w/模板:技能2?action=raw) · [全等级 JSON](../src/tools/source/skill-inventory.json)。source 为清洗后的描述源码，markers 分列算法参数与显示文字；± 表示算法补充文字。标记的作用对象与乘区由运行规则确定。', '',
    '| 标记 | 含义 | 技能数 | 等级数 |', '|---|---|---:|---:|'];
  for (const [symbol, label] of Object.entries(modes)) {
    const has = l => l.markers.some(m => m.symbol === symbol);
    lines.push(`| \`${symbol}\` | ${label} | ${count(r => r.levels.some(has))} | ${levels.filter(has).length} |`);
  }
  lines.push('', '## 描述行为线索', '', '按各级描述关键词识别，备注单独记录。', '',
    ...Object.keys(signals).map(k => `- ${k}：${count(r => r.tags.includes(k))}`), '',
    `跨等级标签或算法符号序列发生变化：${count(r => r.variants > 1)} 个技能。纯数值变化不单列。`, '',
    ...rows.filter(r => r.variants > 1).map(r => `- ${r.operator} · ${r.name}：${r.variants} 种组合`), '',
    '## 攻击间隔算法证据', '', '只列标记紧跟“攻击间隔”的最高等级描述；同一技能可包含多个阶段。算法参数与显示文案是同一效果。', '',
    ...rows.flatMap(r => r.levels.at(-1).markers.filter(m => m.before.endsWith('攻击间隔')).map(m =>
      `- [${r.operator} · ${r.name}](https://prts.wiki/index.php?oldid=${r.revision})：${modes[m.symbol]} \`${m.algorithm}\`，显示为 \`${m.display}\``)), '',
    '## 描述差异线索', '', `共 ${count(r => r.warnings.length)} 个技能。差异来自原文线索与初始提取结果的对比，供逐项复核。等级 8–10 对应专精一至三。`, '');
  for (const r of rows) for (const warning of r.warnings) {
    const at = r.levels.filter(l => l.warnings.includes(warning)).map(l => l.level);
    lines.push(`- [${r.operator} · ${r.name}](https://prts.wiki/index.php?oldid=${r.revision})：${warning}（${at.length === r.levels.length ? '全等级' : at.join('、')}）`);
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const file = name => new URL('../../' + name, import.meta.url);
  const check = process.argv.includes('--check');
  const reportsOnly = process.argv.includes('--reports-only');
  const json = file('src/tools/source/skill-inventory.json');
  const reportUrl = file('reports/skill-inventory.md');
  const sources = reportsOnly || (check && !process.argv.includes('--cache'))
    ? JSON.parse(await readFile(json, 'utf8')).rows
    : fromCache(JSON.parse(await readFile(file('.cache/prts/pages-cache.json'), 'utf8')));
  const rows = analyze(sources);
  const report = render(rows);
  if (reportsOnly) {
    if (check) ok((await readFile(reportUrl, 'utf8')).replaceAll('\r\n', '\n') === report, '技能盘点已过期，请运行 npm run data:skills');
    else await writeReport(reportUrl, report);
  } else {
    const data = `{"modes":${JSON.stringify(modes)},"rows":[\n${rows.map(r => JSON.stringify(r)).join(',\n')}\n]}\n`;
    for (const [url, output, isReport] of [[json, data, false], [reportUrl, report, true]]) {
      if (check) ok((await readFile(url, 'utf8')).replaceAll('\r\n', '\n') === output, '技能盘点已过期，请运行 npm run data:skills');
      else if (isReport) await writeReport(url, output);
      else await writeFile(url, output);
    }
  }
  console.log(report.split('\n').slice(2, 5).join('\n'));
}
