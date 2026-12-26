import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strictEqual } from 'node:assert/strict';
import { SKILL_TEMPLATES, templatesForKind } from './skill-templates.mjs';
import { writeReport } from './write-report.mjs';
import { SKILL_RULES } from '../runtime/data/skill-rules.generated.js';
import { PRTS_OPERATORS } from '../runtime/data/prts-operators.js';
import { ENGINE_VERSION, DATASET_VERSION } from '../runtime/data/versions.js';

const file = path => new URL('../../' + path, import.meta.url);
const roster = new Map(PRTS_OPERATORS.map(operator => [operator.id, operator]));

export function summarizeTemplates(rules = SKILL_RULES) {
  const templates = SKILL_TEMPLATES.map(template => ({
    id: template.id,
    label: template.label,
    kinds: [...template.kinds],
    summary: template.summary,
    slots: [...template.slots],
    boundary: template.boundary,
    skills: [],
    levels: 0,
  }));
  const index = new Map(templates.map(template => [template.id, template]));
  const exceptionByKind = {};
  const candidates = [];
  let templateLevels = 0;
  let exceptionLevels = 0;

  for (const [id, rule] of rules) {
    const [operatorId, skillId] = id.split(':');
    const operator = roster.get(operatorId);
    const skill = operator?.skills.find(entry => entry.id === skillId);
    if (!operator || !skill) throw new Error(`${id} 找不到干员或技能`);
    const row = { id, operator: operator.name, name: rule.name, levels: rule.levels.length };
    if (rule.template) {
      const template = index.get(rule.template);
      if (!template) throw new Error(`${id} 使用未登记模板 ${rule.template}`);
      template.skills.push(row);
      template.levels += row.levels;
      templateLevels += row.levels;
    } else {
      const bucket = exceptionByKind[rule.kind] ??= { skills: 0, levels: 0 };
      bucket.skills++;
      bucket.levels += row.levels;
      exceptionLevels += row.levels;
      const available = templatesForKind(rule.kind);
      if (available.length) candidates.push({ ...row, kind: rule.kind, templates: available.map(template => template.id) });
    }
  }

  const rosterSkills = PRTS_OPERATORS.flatMap(operator => operator.skills.filter(skill => skill.id !== 'normal').map(skill => ({ operator, skill })));
  const totalSkills = rosterSkills.length;
  const totalLevels = rosterSkills.reduce((sum, entry) => sum + entry.skill.levels.length, 0);
  const ruleSkills = rules.size;
  const ruleLevels = [...rules.values()].reduce((sum, rule) => sum + rule.levels.length, 0);
  const zeroSkills = totalSkills - ruleSkills;
  const zeroLevels = totalLevels - ruleLevels;
  return {
    schema: 'sh-ark-damage.skill-templates/v1',
    status: 'initial',
    engine: ENGINE_VERSION,
    dataset: DATASET_VERSION,
    totals: {
      totalSkills,
      totalLevels,
      damageRuleSkills: ruleSkills,
      damageRuleLevels: ruleLevels,
      templateSkills: templates.reduce((sum, template) => sum + template.skills.length, 0),
      templateLevels,
      exceptionSkills: ruleSkills - templates.reduce((sum, template) => sum + template.skills.length, 0),
      exceptionLevels,
      zeroSkills,
      zeroLevels,
    },
    templates,
    exceptions: {
      byKind: exceptionByKind,
      unmatchedCandidates: candidates,
    },
  };
}

export function renderTemplateReport(data) {
  const { totals } = data;
  const pct = (part, whole) => `${(part * 100 / whole).toFixed(1)}%`;
  const lines = [
    '# 技能模板覆盖',
    '',
    `引擎 ${data.engine} · 数据 ${data.dataset}。本报告统计技能伤害核心规则由通用模板或逐技能规则生成的比例，以及各模板的适用句式和读取槽位。`,
    '',
    '> 技能伤害核心句式被模板完整识别且逐级参数核对后，由对应模板生成规则；其余技能由逐技能规则定义。控制、回费、范围等效果以各技能的覆盖说明为准。',
    '',
    '## 当前覆盖',
    '',
    '| 来源 | 技能 | 等级档 | 占全部技能 |',
    '|---|---:|---:|---:|',
    `| 模板生成 | ${totals.templateSkills} | ${totals.templateLevels} | ${pct(totals.templateSkills, totals.totalSkills)} |`,
    `| 逐技能例外 | ${totals.exceptionSkills} | ${totals.exceptionLevels} | ${pct(totals.exceptionSkills, totals.totalSkills)} |`,
    `| 已审核零直接伤害 | ${totals.zeroSkills} | ${totals.zeroLevels} | ${pct(totals.zeroSkills, totals.totalSkills)} |`,
    `| 合计 | ${totals.totalSkills} | ${totals.totalLevels} | 100.0% |`,
    '',
    '模板生成占比描述规则来源；各技能的计算口径与适用范围见[技能计算覆盖](skill-coverage.md)。',
    '',
    '## 模板清单',
    '',
    '| 模板 | 适用规则类型 | 技能 | 等级档 | 读取槽位 | 适用范围 |',
    '|---|---|---:|---:|---|---|',
  ];
  for (const template of data.templates) {
    lines.push(`| [${template.id}](skill-templates.json) ${template.label} | ${template.kinds.join('、')} | ${template.skills.length} | ${template.levels} | ${template.slots.join('、')} | ${template.boundary} |`);
  }
  lines.push('', '模板说明：', '');
  for (const template of data.templates) lines.push(`- **${template.id}**：${template.summary} 已生成：${template.skills.map(skill => `${skill.operator}·${skill.name}`).join('、') || '无'}。`);
  lines.push('', '## 逐技能规则', '',
    `共 ${totals.exceptionSkills} 个技能、${totals.exceptionLevels} 档由逐技能规则定义。下表按规则类型列出数量与对应模板。`, '',
    '| 规则类型 | 技能 | 等级档 | 对应模板 |', '|---|---:|---:|---|');
  for (const [kind, row] of Object.entries(data.exceptions.byKind).sort((a, b) => b[1].skills - a[1].skills)) {
    const available = templatesForKind(kind);
    const status = available.length ? `相关模板：${available.map(template => template.id).join(' / ')}` : '逐技能规则';
    lines.push(`| \`${kind}\` | ${row.skills} | ${row.levels} | ${status} |`);
  }
  lines.push('', '## 涉及相关模板的逐技能规则', '');
  if (!data.exceptions.unmatchedCandidates.length) lines.push('- 无。');
  for (const row of data.exceptions.unmatchedCandidates) lines.push(`- ${row.operator} · ${row.name}（\`${row.kind}\` → ${row.templates.map(id => `\`${id}\``).join(' / ')}）`);
  return lines.join('\n') + '\n';
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const data = summarizeTemplates();
  const json = JSON.stringify(data, null, 2) + '\n';
  const markdown = renderTemplateReport(data);
  for (const [extension, content] of [['json', json], ['md', markdown]]) {
    const target = file(`reports/skill-templates.${extension}`);
    if (process.argv.includes('--check')) {
      strictEqual((await readFile(target, 'utf8')).replaceAll('\r\n', '\n'), content, '技能模板报告已过期');
    } else await writeReport(target, content);
  }
  console.log(`技能模板：${data.totals.templateSkills} 个技能由模板生成，${data.totals.exceptionSkills} 个技能由逐技能规则定义`);
}
