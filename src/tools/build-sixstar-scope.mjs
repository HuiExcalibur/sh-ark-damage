import { readFile } from 'node:fs/promises';
import { ok } from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { PRTS_OPERATORS } from '../runtime/data/prts-operators.js';
import { DATASET_VERSION } from '../runtime/data/versions.js';
import { writeReport } from './write-report.mjs';

const root = new URL('../../', import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'));

const SCOPE_LABELS = {
  inScope: '本体单目标范围内',
  outOfScope: '范围外',
  notDamage: '非伤害',
};

const OUT_LABELS = {
  summon: '召唤物/独立单位伤害',
  teamOnly: '纯给队友的增益',
  extraTarget: '只作用于额外目标',
  teamEvent: '团队事件',
};

export function buildSixstarScope(coverage, classification, operators) {
  ok(classification?.schema === 'sh-ark-damage.sixstar-scope/v1', '6★ 范围清单 schema 无效');
  const sixstarIds = new Set(operators.filter((operator) => operator.stars === 6).map((operator) => operator.id));
  const coverageById = new Map(coverage.rows.map((row) => [row.id, row]));
  const byId = new Map();
  for (const row of classification.rows) {
    ok(sixstarIds.has(row.id.split(':')[0]), `范围清单包含非 6★ 条目：${row.id}`);
    ok(!byId.has(row.id), `范围清单重复：${row.id}`);
    byId.set(row.id, row);
  }
  const rows = [];
  for (const row of coverage.rows) {
    if (!sixstarIds.has(row.operatorId) || row.status !== 'unmodeled') continue;
    const classified = byId.get(row.id);
    ok(classified, `6★ 未接入天赋缺少范围分类：${row.id}`);
    ok(['inScope', 'outOfScope', 'notDamage'].includes(classified.scope), `范围值非法：${row.id}`);
    if (classified.scope === 'outOfScope') ok(OUT_LABELS[classified.subtype], `范围外子类非法：${row.id}`);
    rows.push({
      id: row.id, operator: row.operator, name: row.name,
      scope: classified.scope, subtype: classified.subtype,
      reason: classified.reason, needed: classified.needed ?? null,
    });
  }
  const count = (scope) => rows.filter((row) => row.scope === scope).length;
  return {
    schema: 'sh-ark-damage.sixstar-scope-report/v1',
    dataset: DATASET_VERSION,
    total: rows.length,
    counts: {
      inScope: count('inScope'),
      outOfScope: count('outOfScope'),
      notDamage: count('notDamage'),
    },
    rows,
  };
}

export function renderSixstarScope(data) {
  const lines = [
    '# 6★ 未接入天赋的范围清单',
    '',
    `数据版本 \`${data.dataset}\`。当前未接入 ${data.total} 块：`,
    '',
    '| 范围 | 数量 | 含义 |',
    '|---|---:|---|',
    `| 本体单目标范围内 | ${data.counts.inScope} | 仍需接入的单目标伤害收益 |`,
    `| 范围外 | ${data.counts.outOfScope} | 召唤物、纯团队、额外目标或团队事件 |`,
    `| 非伤害 | ${data.counts.notDamage} | 不改变本体对当前目标的 HP 伤害 |`,
    '',
    '本清单只决定取舍，不代表范围内项目已经完成。已接入项会自动从本表移除。范围定义见[本版目标与范围规范](version-scope.md)。',
    '',
  ];
  for (const scope of ['inScope', 'outOfScope', 'notDamage']) {
    const rows = data.rows.filter((row) => row.scope === scope);
    lines.push(`## ${SCOPE_LABELS[scope]}（${rows.length}）`, '');
    for (const row of rows) {
      const subtype = scope === 'outOfScope' ? ` · ${OUT_LABELS[row.subtype]}` : '';
      const plan = row.needed && typeof row.needed === 'object'
        ? [row.needed.mechanism, row.needed.inputs?.length ? `输入：${row.needed.inputs.join('；')}` : ''].filter(Boolean).join(' ')
        : row.needed;
      const needed = scope === 'inScope' && plan ? ` · 最小接入方式：${plan}` : '';
      lines.push(`- **${row.operator} · ${row.name}**（\`${row.id}\`${subtype}）— ${row.reason}${needed}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const coverage = await readJson('reports/talent-coverage.json');
  const classification = await readJson('src/tools/sixstar-scope.json');
  const data = buildSixstarScope(coverage, classification, PRTS_OPERATORS);
  const outputs = {
    'reports/sixstar-scope.json': `${JSON.stringify(data, null, 2)}\n`,
    'reports/sixstar-scope.md': renderSixstarScope(data),
  };
  for (const [path, text] of Object.entries(outputs)) {
    if (process.argv.includes('--check')) ok(await readFile(new URL(path, root), 'utf8') === text, `${path} 已过期，请运行 npm run data:scope`);
    else await writeReport(new URL(path, root), text, 'utf8');
  }
  console.log(`6★ 未接入天赋：${data.total}（范围内 ${data.counts.inScope} / 范围外 ${data.counts.outOfScope} / 非伤害 ${data.counts.notDamage}）`);
}
