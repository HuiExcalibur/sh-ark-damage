import { ok, strictEqual, deepStrictEqual } from 'node:assert/strict';
import { fingerprint, parameter } from './skill-source.mjs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { writeReport } from './write-report.mjs';
import { PRTS_OPERATORS } from '../runtime/data/prts-operators.js';
import { cleanInline } from './parsers/wikitext.mjs';
import { extractSkillFields } from './parsers/skill-extract.mjs';
import { resolveCoverage } from '../runtime/mechanics/coverage.js';
import { markers } from './build-skill-inventory.mjs';
import { installStagingDataPackage } from './load-staging-data.mjs';

const operators = new Map(PRTS_OPERATORS.map(o => [o.id, o]));
const attrs = 'atk aspd interval def res hp block move redeploy cost taunt heal sp damage other'.split(' ');
const targets = ['self','ally','enemy','summon','mixed','unknown'];
const states = { direct: '自身固定输出属性', conditional: '自身条件输出', external: '其他对象', review: '其他属性或待核' };
const operations = { '+': 'directAdd', '*': 'directPct', '++': 'finalAdd', '**': 'finalMult' };
const numeric = l => l.markers.filter(m => m.symbol !== '±');
export const selected = rows => rows.filter(r => r.levels.some(l => numeric(l).length));
export { fingerprint, parameter };

function issues(m, attributes) {
  const { percent, value } = parameter(m.algorithm);
  const flags = [];
  if (m.symbol === '*' && !percent || ['+','++'].includes(m.symbol) && percent) flags.push('单位需核对');
  if (['*','+','++'].includes(m.symbol) && /^[+-]?\d+(?:\.\d+)?%?$/.test(m.display)) {
    const shown = parameter(m.display);
    if (shown.value !== value || shown.percent !== percent) flags.push('算法与显示不符');
  }
  if (m.symbol === '**' && /^-\d+(?:\.\d+)?%$/.test(m.display) &&
      Math.abs(1 + parameter(m.display).value - value) > 1e-8) flags.push('算法与显示不符');
  if (attributes.includes('interval') && m.symbol !== '+') flags.push('间隔乘区需独立审核');
  if (attributes.includes('aspd') && percent) flags.push('攻速百分比不能直接当点数');
  return flags;
}

function checkTuple(tuple, id) {
  ok(Array.isArray(tuple) && tuple.length === 4, id);
  const [keys,target,state,condition] = tuple;
  const attributes = keys.split(',');
  ok(attributes.every(a => attrs.includes(a)) && new Set(attributes).size === attributes.length, `${id} 属性 ${keys}`);
  ok(targets.includes(target) && Object.hasOwn(states,state), `${id} ${target}/${state}`);
  ok(typeof condition === 'string' && (state === 'direct' || condition.trim()), `${id} 缺少说明`);
  if (['direct','conditional'].includes(state)) ok(target === 'self', `${id} 非自身`);
  if (state === 'direct') ok(attributes.some(a => ['atk','aspd','interval'].includes(a)), `${id} 非输出属性`);
  if (state === 'external') ok(!['self','unknown'].includes(target), `${id} 外部对象不明确`);
  return { attributes, target, state, condition };
}

// Only emit replacements for a complete, unambiguous description, never an additive second copy.
function replacement(row, level, effects, values) {
  if (row.note || !values.length || effects.some(e => e.state !== 'direct' || e.attributes.length !== 1)) return null;
  const [opId, skillId] = row.id.split(':');
  const op = operators.get(opId);
  const skill = op.skills.find(s => s.id === skillId);
  const current = skill.levels.find(l => l.level === level.level);
  // These branches need an explicit attack/heal decision beyond stat equivalence.
  if (['护佑者','咒愈师','驭械术师'].includes(op.subProfession)) return null;
  const desc = cleanInline(level.source);
  strictEqual(current.desc, desc, row.id);
  const { fields } = extractSkillFields(op,skill,current);
  const clauses = desc.split('，');
  if (clauses.length !== values.length) return null;
  const mapped = [];
  for (const [i, v] of values.entries()) {
    const attr = effects[i].attributes[0];
    const spec = {
      atk: ['攻击力','*','attack','directPct',fields.selfAtkPct / 100],
      aspd: ['攻击速度','+','aspd','add',fields.selfAspd],
    }[attr];
    if (!spec || v.flags.length || v.symbol !== spec[1] || v.value !== spec[4] ||
        clauses[i] !== spec[0] + v.display || !/^\+\d+(?:\.\d+)?%?$/.test(v.display) || mapped.some(e => e.type === spec[2])) return null;
    mapped.push({ type: spec[2], mode: spec[3], value: v.value });
  }
  const coverage = resolveCoverage({ operator: { id: opId, moduleId: 'none', potential: 1 },
    skill: { id: skillId, level: level.level, ...fields } });
  return ['unsupported', 'zero', 'input'].includes(coverage.status) ? null : mapped;
}

export function buildEffects(sources, reviews) {
  const approved = new Map(reviews.map(([id, digest, tuples]) => [id,{ digest, tuples }]));
  strictEqual(approved.size, reviews.length, '重复审核');
  const rows = selected(sources).map(row => {
    const entry = approved.get(row.id);
    ok(entry && entry.digest === fingerprint(row), `${row.id} 缺审核或原文变更`);
    approved.delete(row.id);
    const sample = row.levels.findLast(l => numeric(l).length);
    const symbols = numeric(sample).map(m => m.symbol);
    const contexts = l => numeric(l).map(m => m.before.replace(/[0-9.]+/g,'N').slice(-4));
    strictEqual(entry.tuples.length, symbols.length, row.id);
    const effects = entry.tuples.map((tuple,i) => ({ slot: i+1, ...checkTuple(tuple,row.id), operation: operations[symbols[i]] }));
    const levels = row.levels.map(l => {
      deepStrictEqual(markers(l.source), l.markers, `${row.id} 标记不一致`);
      const list = numeric(l);
      if (list.length) {
        deepStrictEqual(list.map(m => m.symbol),symbols,`${row.id} 跨等级标记不一致`);
        deepStrictEqual(contexts(l),contexts(sample),`${row.id} 跨等级属性上下文变化`);
      }
      const values = list.map((m,i) => ({ slot: i+1, symbol: m.symbol, raw: m.algorithm, display: m.display,
        ...parameter(m.algorithm), flags: issues(m,effects[i].attributes) }));
      return { level: l.level, values, replacement: replacement(row,l,effects,values) };
    });
    const warnings = [...new Set(levels.flatMap(l => l.values.flatMap(v => v.flags)))];
    if (levels.some(l => !l.values.length)) warnings.push('部分等级无标记');
    const eligible = levels.every(l => l.replacement !== null);
    if (!eligible) for (const l of levels) delete l.replacement;
    return { id: row.id, operator: row.operator, name: row.name, revision: row.revision, sample: sample.level,
      effects, levels, warnings, eligible };
  });
  strictEqual(approved.size, 0, '存在多余审核');
  return rows;
}

export function report(rows) {
  const effects = rows.flatMap(r => r.effects);
  const levels = rows.flatMap(r => r.levels);
  const eligible = rows.filter(r => r.eligible);
  const link = r => `[${r.operator} · ${r.name}](https://prts.wiki/index.php?oldid=${r.revision})`;
  const lines = ['# 技能算法效果初审', '',
    `覆盖 ${rows.length} 技能、${levels.length} 个等级，${effects.length} 个标记位置、${levels.flatMap(l => l.values).length} 个逐级参数。一个标记可共享给多项属性，不按属性重复计数。`, '',
    '统计描述中的四类数值标记；± 算法补充文字、备注和纯文本效果单独保存。语义以最后一个有标记的等级初审，按位置对应逐级参数。详见[全量候选](skill-effects.json)及[原文索引](../src/tools/source/skill-inventory.json)。', '',
    '| 语义初审 | 标记位置 | 涉及技能（可重叠） |','|---|---:|---:|'];
  for (const [state,label] of Object.entries(states)) lines.push(`| ${label} | ${effects.filter(e => e.state === state).length} | ${rows.filter(r => r.effects.some(e => e.state === state)).length} |`);
  lines.push('', '## 复核提示', '', '以下按技能列出需要复核的条目，具体等级见 JSON；间隔乘区以乘区形式记录。', '');
  for (const r of rows.filter(r => r.warnings.length)) {
    const conflicts = r.levels.flatMap(l => l.values.filter(v => v.flags.includes('算法与显示不符'))
      .map(v => `Lv.${l.level} 算法 ${v.raw} / 显示 ${v.display}`));
    lines.push(`- ${link(r)}：${[...r.warnings,...conflicts].join('、')}`);
  }
  lines.push('', `## 全等级一致的替换候选（${eligible.length} 个技能）`, '',
    '范围为无备注、完整描述仅涉及自身攻击力百分比或攻速点数、标记和显示值一致且与现有技能提取逐级相符的技能；护佑者与咒愈师按攻击和治疗分别审核。候选用于替换对应字段，实际接入状态见[技能覆盖](skill-coverage.md)。', '',
    ...eligible.map(r => `- ${link(r)}：${r.levels.length} 级`));
  return lines.join('\n') + '\n';
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  installStagingDataPackage();
  const file = path => new URL('../../' + path, import.meta.url);
  const read = async path => JSON.parse(await readFile(file(path),'utf8'));
  const rows = buildEffects((await read('src/tools/source/skill-inventory.json')).rows, await read('src/tools/skill-effect-reviews.json'));
  const md = report(rows);
  const json = `{"status":"draft","rows":[\n${rows.map(r=>JSON.stringify(r)).join(',\n')}\n]}\n`;
  for (const [ext, content] of [['md',md],['json',json]]) {
    const url = file(`reports/skill-effects.${ext}`);
    if (process.argv.includes('--check')) ok((await readFile(url,'utf8')).replaceAll('\r\n','\n') === content, '技能效果清单已过期');
    else await writeReport(url, content);
  }
  console.log(md.split('\n')[2]);
}
