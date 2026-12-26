import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strictEqual } from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { compileSkillTemplates } from './skill-templates.mjs';
import { writeReport } from './write-report.mjs';
import { SKILL_RULES } from '../runtime/data/skill-rules.generated.js';
import { PRTS_OPERATORS } from '../runtime/data/prts-operators.js';
import { ENGINE_VERSION, DATASET_VERSION } from '../runtime/data/versions.js';
import { cleanInline } from './parsers/wikitext.mjs';

const file = path => new URL('../../' + path, import.meta.url);
const inventory = JSON.parse(await readFile(file('src/tools/source/skill-inventory.json'), 'utf8')).rows;
const inventoryById = new Map(inventory.map(row => [row.id, row]));
const FIELDS = ['damageType', 'atk', 'scale', 'hits'];
const LEGACY_PRIMARY_TEMPLATES = new Set(['extracted-primary-hit', 'contextual-primary-hit']);
const ROUND_TEMPLATES = new Set(['primary-phrase-variant', 'primary-main-clause']);
const B_IDS = new Set([
  'char_1040_blaze2:sk3',
  'char_4229_aphris:sk3',
  'char_345_folnic:sk2',
  'char_423_blemsh:sk2',
  'char_322_lmlee:sk3',
  'char_1023_ghost2:sk3',
  'char_1028_texas2:sk2',
  'char_4072_ironmn:sk1',
  'char_499_kaitou:sk1',
  'char_499_kaitou:sk2',
  'char_4146_nymph:sk1',
  'char_4081_warmy:sk2',
  'char_180_amgoat:sk2',
  'char_252_bibeak:sk1',
]);

function mismatch(candidate, rule) {
  const fields = new Set();
  for (let i = 0; i < candidate.levels.length; i++) {
    for (const field of FIELDS) {
      if (!isDeepStrictEqual(candidate.levels[i][field], rule.levels[i]?.[field])) fields.add(field);
    }
  }
  return [...fields].sort();
}

function bestMismatch(candidates, rule) {
  let best = null;
  for (const candidate of candidates) {
    const fields = mismatch(candidate, rule);
    if (best === null || fields.length < best.length) best = fields;
  }
  return best ?? [...FIELDS];
}

function exceptionReason(rule, desc) {
  if (rule.subject || rule.basis || rule.profile) return '特殊主体、面板或条件口径';
  if (/蓄力|过载|切换|音色|形态|第二次|第三次|随机|停止攻击|受到攻击|技能结束|主动关闭|叠|层|概率|天赋|模组|特性|召唤|陷阱|棋子|浮游|摄影|眠兽|Mon3tr|心烛|触手|装置|屏障|治疗|防御力|法抗|生命值|阻挡/.test(desc)) return '条件、状态或特殊来源';
  return '包含通用句式之外的专属修正';
}

export function buildPrimaryTriage() {
  const rows = [];
  for (const [id, rule] of SKILL_RULES) {
    if (rule.kind !== 'primary') continue;
    if (rule.template && !ROUND_TEMPLATES.has(rule.template)) continue;
    const [operatorId, skillId] = id.split(':');
    const operator = PRTS_OPERATORS.find(item => item.id === operatorId);
    const skill = operator.skills.find(item => item.id === skillId);
    const candidates = compileSkillTemplates({ id, row: inventoryById.get(id), skill, operator, kind: 'primary' });
    const desc = cleanInline(skill.levels.at(-1).desc);
    const bucket = ROUND_TEMPLATES.has(rule.template) ? 'A' : B_IDS.has(id) ? 'B' : 'C';
    const fields = bucket === 'A'
      ? bestMismatch(candidates.filter(candidate => LEGACY_PRIMARY_TEMPLATES.has(candidate.id)), rule)
      : bestMismatch(candidates, rule);
    const reason = bucket === 'A'
      ? `由 ${rule.template} 生成`
      : bucket === 'B'
        ? '主伤句清晰，按逐技能规则定义'
        : exceptionReason(rule, desc);
    rows.push({ id, operator: operator.name, name: rule.name, skill: `${operator.name}·${rule.name}`, bucket, fields, levels: rule.levels.length, template: rule.template, reason });
  }
  rows.sort((a, b) => a.bucket.localeCompare(b.bucket) || a.fields.join('+').localeCompare(b.fields.join('+')) || a.skill.localeCompare(b.skill, 'zh-CN'));
  const counts = Object.fromEntries(['A', 'B', 'C'].map(bucket => {
    const selected = rows.filter(row => row.bucket === bucket);
    return [bucket, { skills: selected.length, levels: selected.reduce((sum, row) => sum + row.levels, 0) }];
  }));
  return { engine: ENGINE_VERSION, dataset: DATASET_VERSION, total: rows.length, counts, rows };
}

export function renderPrimaryTriage(data) {
  const label = { A: '主伤模板', B: '逐技能规则 · 主伤句清晰', C: '逐技能规则 · 专属修正' };
  const lines = [
    '# 主伤规则来源',
    '',
    `引擎 ${data.engine} · 数据 ${data.dataset}。${data.total} 个 primary 规则技能中，${data.counts.A.skills} 个由主伤模板生成，${data.counts.C.skills + data.counts.B.skills} 个由逐技能规则定义。`,
    '',
    '> 每项规则都结合原文、字段与审核数据生成；本表给出规则来源及相应的字段说明。',
    '',
    '## 来源汇总',
    '',
    '| 来源 | 含义 | 技能 | 等级档 |',
    '|---|---|---:|---:|',
    `| A | 由通用百分比语序、显式段数或主伤条款模板生成 | ${data.counts.A.skills} | ${data.counts.A.levels} |`,
    `| B | 主伤句清晰，由逐技能规则定义 | ${data.counts.B.skills} | ${data.counts.B.levels} |`,
    `| C | 包含特殊主体、状态或专属修正，由逐技能规则定义 | ${data.counts.C.skills} | ${data.counts.C.levels} |`,
    '',
    `合计 ${data.total} 个技能。`,
    '',
  ];
  for (const bucket of ['A', 'B', 'C']) {
    const selected = data.rows.filter(row => row.bucket === bucket);
    lines.push(`## ${label[bucket]}（${selected.length}）`, '');
    if (bucket === 'A') {
      lines.push('| 技能 | 当前模板 |', '|---|---|');
      for (const row of selected) lines.push(`| ${row.skill} | \`${row.template}\` |`);
    } else {
      lines.push(`| 技能 | 说明 |`, '|---|---|');
      for (const row of selected) lines.push(`| ${row.skill} | ${bucket === 'B' ? '主伤句清晰，按逐技能规则定义。' : row.reason} |`);
    }
    lines.push('');
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const data = buildPrimaryTriage();
  strictEqual(data.total, 110, 'primary 分诊条目数与已审核范围不符');
  const json = JSON.stringify(data, null, 2) + '\n';
  const markdown = renderPrimaryTriage(data);
  for (const [extension, content] of [['json', json], ['md', markdown]]) {
    const target = file(`reports/primary-triage.${extension}`);
    if (process.argv.includes('--check')) {
      strictEqual((await readFile(target, 'utf8')).replaceAll('\r\n', '\n'), content, 'primary 分诊报告已过期');
    } else await writeReport(target, content);
  }
  console.log(`主伤规则来源：${data.counts.A.skills} 个由主伤模板生成，${data.counts.B.skills + data.counts.C.skills} 个由逐技能规则定义`);
}
