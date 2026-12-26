import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { ok } from 'node:assert/strict';
import { PRTS_INTRINSICS } from './source/prts-intrinsics.js';
import { TALENT_CATALOG, TALENT_RULES, TALENT_TEMPLATES } from '../runtime/data/passives.generated.js';
import { SPECIAL_TALENT_RULES } from '../runtime/mechanics/special-cases.js';
import { talentInputOf } from '../runtime/data/talent-input.js';
import { writeReport } from './write-report.mjs';

const root = new URL('../../', import.meta.url);
const readText = async path => (await readFile(new URL(path, root), 'utf8')).replaceAll('\r\n', '\n');

export function buildTalentCoverage(catalog, rules, specialRules, intrinsics, reviews) {
  const operators = new Map(intrinsics.map(op => [op.id, op]));
  const rulesByOperator = new Map();
  for (const source of [rules, specialRules]) {
    for (const [id, entries] of source) {
      rulesByOperator.set(id, [...(rulesByOperator.get(id) ?? []), ...entries]);
    }
  }
  const reviewKind = new Map();
  for (const [id, , , effects] of reviews) {
    const priority = ['stat','scale','penetration','extra','debuff','behavior','resource','other'];
    reviewKind.set(id, priority.find(kind => effects.some(effect => effect[0] === kind)) ?? 'other');
  }
  const rows = [];
  let blocks = 0;
  for (const [operatorId, entries] of catalog) {
    const op = operators.get(operatorId);
    ok(op, `天赋目录存在未知干员：${operatorId}`);
    for (const block of entries) {
      blocks += 1;
      const baseName = block.baseName || block.variants[0]?.name;
      const names = new Set(block.variants.map(variant => variant.name));
      const matched = (rulesByOperator.get(operatorId) ?? []).filter(rule => names.has(rule.name) || rule.name === baseName);
      const templates = [...new Set(matched.map(rule => rule.template))];
      const inputs = matched.flatMap(rule => {
        const input = talentInputOf(rule);
        return input ? [{ key: input.key, type: input.type, label: input.label }] : [];
      });
      const status = matched.length ? (inputs.length ? 'input' : 'modeled') : 'unmodeled';
      rows.push({
        id: block.id,
        operatorId,
        operator: op.name,
        revision: op.source.revid,
        order: block.order,
        label: block.label,
        name: baseName,
        kind: reviewKind.get(block.id) ?? 'other',
        status,
        templates,
        inputs,
        reason: status === 'unmodeled' ? '尚未接入数值模型；仅展示原文与未计入状态。'
          : status === 'input' ? '已接入，部分数值需要条件输入。'
            : '已接入运行时天赋模板。',
      });
    }
  }
  ok(blocks === 629, `天赋块数量变化：${blocks}`);
  ok(rows.length === new Set(rows.map(row => row.id)).size, '天赋覆盖清单出现重复 ID');
  return {
    schemaVersion: 1,
    snapshot: { fetchedAt: intrinsics[0]?.source?.timestamp ?? null },
    total: { operators: catalog.size, blocks, modeled: rows.filter(row => row.status === 'modeled').length,
      input: rows.filter(row => row.status === 'input').length, unmodeled: rows.filter(row => row.status === 'unmodeled').length },
    rows,
  };
}

export function renderTalentCoverage(data) {
  const labels = { modeled: '已计入 · 无需输入', input: '已计入 · 需要输入', unmodeled: '仅展示 · 不计入' };
  const kinds = { stat: '属性', scale: '倍率', penetration: '穿透', extra: '附加/独立效果', debuff: '减益',
    behavior: '攻击行为', resource: '战斗资源', other: '其他' };
  const lines = [
    '# 干员天赋覆盖清单',
    '',
    '由 `npm run data:passives` 生成。每个天赋块在目录中有明确状态；本清单与网页「干员天赋」分组使用同一份冻结目录与运行时规则。',
    '',
    `共 ${data.total.operators} 名干员、${data.total.blocks} 个天赋块：已计入且无需输入 ${data.total.modeled}、已计入且需要条件或手动开关输入 ${data.total.input}、仅展示 ${data.total.unmodeled}。`,
    '',
    '| 状态 | 天赋块数 | 含义 |',
    '|---|---:|---|',
    `| ${labels.modeled} | ${data.total.modeled} | 当前版本有运行时规则，直接参与计算 |`,
    `| ${labels.input} | ${data.total.input} | 有运行时规则，至少一项规则需要条件勾选、层数或手动常驻开关输入 |`,
    `| ${labels.unmodeled} | ${data.total.unmodeled} | 页面逐条展示当前版本原文、状态与原因，数值不计入结果 |`,
    '',
    '## 仅展示条目的语义类型分布',
    '',
    '按[天赋效果语义盘点](talent-inventory.md)中的类别统计，供查阅与归类。',
    '',
    '| 类型 | 仅展示天赋块 |',
    '|---|---:|',
  ];
  for (const [kind, label] of Object.entries(kinds)) {
    lines.push(`| ${label} | ${data.rows.filter(row => row.status === 'unmodeled' && row.kind === kind).length} |`);
  }
  for (const status of ['input','modeled','unmodeled']) {
    const rows = data.rows.filter(row => row.status === status);
    lines.push('', `## ${labels[status]}（${rows.length}）`, '');
    if (!rows.length) continue;
    for (const row of rows) {
      const templates = row.templates.length ? ` · ${row.templates.join(' / ')}` : '';
      const inputs = row.inputs.length ? ` · 输入：${row.inputs.map(input => input.label).join('、')}` : '';
      lines.push(`- [${row.operator} · ${row.name}](https://prts.wiki/index.php?oldid=${row.revision})（${row.label}）${templates}${inputs}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const reviews = JSON.parse(await readText('src/tools/talent-reviews.json'));
  const data = buildTalentCoverage(TALENT_CATALOG, TALENT_RULES, SPECIAL_TALENT_RULES, PRTS_INTRINSICS, reviews);
  const outputs = {
    'reports/talent-coverage.json': `${JSON.stringify(data, null, 2)}\n`,
    'reports/talent-coverage.md': renderTalentCoverage(data),
  };
  for (const [path, text] of Object.entries(outputs)) {
    if (process.argv.includes('--check')) {
      ok(await readText(path) === text, `${path} 已过期，请运行 npm run data:passives`);
    } else {
      await writeReport(new URL(path, root), text, 'utf8');
    }
  }
  console.log(`天赋覆盖：${data.total.blocks} 块 / 已接入 ${data.total.modeled} / 条件输入 ${data.total.input} / 未接入 ${data.total.unmodeled}`);
}
