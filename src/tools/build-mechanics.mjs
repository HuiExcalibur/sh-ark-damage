import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { deepStrictEqual, ok } from 'node:assert/strict';
import { SPECIAL_MODULE_RULES } from '../runtime/mechanics/special-cases.js';
import { writeReport } from './write-report.mjs';

const json = async name => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
const rules = await json('mechanic-rules.json');
const reviews = await json('template-reviews.json');

function validateEffect(key, rule) {
  const { text, status, type, mode, value, when, threshold } = rule;
  const expected = [
    [/^生命值高于(\d+)%时攻击速度\+(\d+)$/, 'active', 'aspd', 'add', 'hpAbove', 'self-hp-v1'],
    [/^攻击速度\+(\d+)$/, 'active', 'aspd', 'add', 'always', 'module-trait-v1'],
    [/^攻击空中单位时攻击力提升至(\d+)%$/, 'conditional', 'attackScale', 'mult', 'targetAir'],
    [/^范围内存在地面敌人时攻击速度\+(\d+)$/, 'conditional', 'aspd', 'add', 'groundInRange'],
    [/^攻击时无视敌人(\d+)点的防御力$/, 'review', 'defPen', 'flat', 'always'],
    [/^无视目标(\d+)点法术抗性$/, 'review', 'resPen', 'flat', 'always'],
  ].find(([pattern]) => pattern.test(text));
  ok(expected, `${key} 无已审核的效果模式`);
  const [pattern, state, kind, operation, condition, feature] = expected;
  const values = pattern.exec(text).slice(1).map(Number);
  deepStrictEqual([status, type, mode, when, rule.feature, value, threshold],
    [state, kind, operation, condition, feature, values.pop() / (kind === 'attackScale' ? 100 : 1), values.pop()],
    `${key} 原文与效果不一致`);
  if (state !== 'active') ok(rule.missing?.trim(), `${key} 需要漏项说明`);
}

export function buildMechanics(operators, roster) {
  const groups = new Map();
  const byId = new Map(roster.map(o => [o.id, o]));
  for (const op of operators) for (const mod of op.modules) {
    if (!groups.has(mod.type)) groups.set(mod.type, []);
    groups.get(mod.type).push({ op, mod });
  }
  const runtime = [];
  for (const [key, rule] of Object.entries(rules)) {
    const rows = groups.get(key) ?? [];
    const members = rows.map(({ op }) => op.id).sort();
    const review = reviews.moduleTypes[key];
    deepStrictEqual(members, [...review.operatorIds].sort(), `${key} 审核名单变更`);
    ok(['direct_calculation', 'conditional_calculation'].includes(review.classification), `${key} 分类待核`);
    validateEffect(key, rule);
    for (const { op, mod } of rows) {
      const data = byId.get(op.id);
      const selected = data?.modules.find(m => m.id === mod.moduleId);
      ok(selected?.type === key && selected.traitAdd && mod.trait.mode === 'append' && mod.trait.text === rule.text,
        `${op.name} ${key} 原文、模式或模组身份变更，停止生成`);
      if (rule.when === 'hpAbove') {
        const texts = [op.trait.text, mod.trait.text, ...data.skills.flatMap(s => s.levels.map(l => l.desc)),
          ...op.talents.flatMap(t => t.variants.flatMap(v => [v.text, v.enhanced?.text])),
          ...mod.talents.flatMap(t => [t.text, t.potential?.text])];
        ok(!texts.some(t => /流失|损失|扣除|失去生命|消耗.{0,10}生命|生命.{0,10}降低/.test(t)), `${op.name} 失血条件需复核`);
      }
    }
    const template = rule.when === 'hpAbove' ? 'module.trait.hp-threshold'
      : rule.when === 'always' ? rule.status === 'review' ? 'module.trait.review-penetration' : 'module.trait.self-stat'
      : rule.when === 'targetAir' ? 'module.trait.air-attack-scale' : 'module.trait.ground-aspd';
    runtime.push([key, { ...rule, members, template }]);
  }
  const specialByType = new Map();
  for (const rule of SPECIAL_MODULE_RULES) {
    if (!specialByType.has(rule.moduleType)) specialByType.set(rule.moduleType, []);
    specialByType.get(rule.moduleType).push(rule);
  }
  const rows = [...groups].map(([key, list]) => {
    const specials = (specialByType.get(key) ?? []).filter(rule =>
      list.some(({ op }) => op.id === rule.operatorId));
    const covered = new Set(specials.map(rule => rule.operatorId));
    let status = rules[key]?.status ?? 'unmodeled';
    if (!rules[key] && covered.size === list.length && specials.length) {
      const templates = new Set(specials.map(rule => rule.template));
      status = templates.has('module.conditional-effect') ? 'conditional'
        : templates.has('module.special-penetration') ? 'review' : 'active';
    }
    return {
      key, status,
      classification: reviews.moduleTypes[key]?.classification, count: list.length,
      specialCount: covered.size,
      sources: list.map(({ op, mod }) => [op.id, mod.moduleId, op.source.revid]),
    };
  });
  const report = ['# 模组特性覆盖', '',
    'active：按所选配置直接计入；conditional：按场景条件计入，条件项由模式或技能规则提供；review：穿透范围按具体来源核对；unmodeled：绑定通用特性模板并展示原文。', '',
    '| 状态 | 类型 | 实例 |', '|---|---:|---:|'];
  for (const status of ['active','conditional','review','unmodeled']) {
    const group = rows.filter(r => r.status === status);
    report.push(`| ${status} | ${group.length} | ${group.reduce((n,r) => n+r.count, 0)} |`);
  }
  report.push('', '| 模组 | 实例 | 原文 | 状态 |', '|---|---:|---|---|');
  for (const [key, r] of runtime) report.push(`| ${key} | ${r.members.length} | ${r.text} | ${r.status} |`);
  for (const row of rows.filter(row => row.specialCount > 0 && !rules[row.key])) {
    report.push(`| ${row.key} | ${row.specialCount} | 专属补充规则见 \`src/runtime/mechanics/special-cases.js\` | ${row.status} |`);
  }
  const templates = new Map([...groups.keys()].sort().map(key => [key, rules[key]
    ? runtime.find(([type]) => type === key)[1].template
    : 'module.trait.unmodeled']));
  return { rows, data: ['// Generated by src/tools/build-mechanics.mjs', 'export const MODULE_RULES = new Map([',
    ...runtime.map(pair => `  ${JSON.stringify(pair)},`), ']);', '',
    '// Every module type is bound; unreviewed types explicitly use the no-op template.',
    'export const MODULE_TEMPLATES = new Map([',
    ...[...templates].map(pair => `  ${JSON.stringify(pair)},`), ']);', ''].join('\n'), report: report.join('\n') + '\n' };
}

export async function saveMechanics({ data, report, rows }, check = false, reportsOnly = false) {
  for (const [name, text, isReport] of [['src/runtime/data/mechanics.generated.js', data, false],
    ['reports/mechanic-coverage.md', report, true], ['reports/mechanic-coverage.json', JSON.stringify(rows, null, 2) + '\n', true]]) {
    if (reportsOnly && !isReport) continue;
    const url = new URL('../../' + name, import.meta.url);
    if (!check) {
      if (isReport) await writeReport(url, text);
      else await writeFile(url, text);
    }
    else ok((await readFile(url, 'utf8')).replaceAll('\r\n', '\n') === text, `${name} 已过期，请运行 npm run data:mechanics`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { PRTS_INTRINSICS } = await import('./source/prts-intrinsics.js');
  const { PRTS_OPERATORS } = await import('../runtime/data/prts-operators.js');
  const output = buildMechanics(PRTS_INTRINSICS, PRTS_OPERATORS);
  await saveMechanics(output, process.argv.includes('--check'), process.argv.includes('--reports-only'));
  console.log(output.report.split('\n').slice(4, 10).join('\n'));
}
