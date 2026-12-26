import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { ok, strictEqual } from 'node:assert/strict';
import { PRTS_INTRINSICS, INTRINSICS_SNAPSHOT } from './source/prts-intrinsics.js';
import { extractPassives } from './build-passives.mjs';
import { writeReport } from './write-report.mjs';

const kinds = { stat: '属性', scale: '倍率', penetration: '穿透', debuff: '减益', extra: '附加或独立效果（含回复等）',
  behavior: '攻击行为', resource: '战斗资源', other: '其他' };
const targets = ['self', 'ally', 'enemy', 'summon', 'other'];
const CORRECTION_BASIS = '项目校正假设';
const projectTalentCorrection = (key, name) => [key, {
  name, basis: CORRECTION_BASIS, correctionId: `talent-link|${key}`,
}];
const projectTalentCorrections = new Map([
  projectTalentCorrection('char_214_kafka|char_214_kafka:module:mod1|EXE-Y|2|注意力诱导', '注意力误导'),
  projectTalentCorrection('char_214_kafka|char_214_kafka:module:mod1|EXE-Y|3|注意力诱导', '注意力误导'),
  projectTalentCorrection('char_4019_ncdeer|char_4019_ncdeer:module:mod1|BLS-X|2|缥缈彩云', '飘渺彩云'),
  projectTalentCorrection('char_4019_ncdeer|char_4019_ncdeer:module:mod1|BLS-X|3|缥缈彩云', '飘渺彩云'),
]);
const text = s => typeof s === 'string' && s.trim().length > 0;
const selected = t => t.variants.findLast(v => !v.requirements.moduleType) ?? t.variants.at(-1);
const talentLinkKey = (op, m, change) => [op.id, m.id, m.type, change.stage, change.targetTalent].join('|');

function resolveTalentLink(op, m, change) {
  const matches = op.talents.filter(t => change.targetTalent && t.variants.some(v => v.name === change.targetTalent));
  if (matches.length === 1) return { talentId: matches[0].id };
  if (matches.length === 0) {
    const key = talentLinkKey(op, m, change);
    const correction = projectTalentCorrections.get(key);
    if (correction) {
      if (correction.basis !== CORRECTION_BASIS || correction.correctionId !== `talent-link|${key}`) {
        throw new Error(`天赋关联校正项与目标身份不一致：${op.name} ${m.type} Lv.${change.stage}`);
      }
      const matched = op.talents.filter(t => t.variants.some(v => v.name === correction.name));
      if (matched.length === 1) return { talentId: matched[0].id, correction };
    }
  }
  return { talentId: null };
}

export function buildTalents(reviews, operators = PRTS_INTRINSICS) {
  const entries = new Map(reviews.map(([id, index, original, effects]) => [id, { index, original, effects }]));
  strictEqual(entries.size, reviews.length, '天赋 ID 重复');
  const rows = [], links = [];
  for (const op of operators) {
    for (const t of op.talents) {
      const v = selected(t);
      const item = entries.get(t.id);
      ok(item && item.index === v.index && item.original === v.text, `${op.name} ${t.id} 缺少初盘或版本变更`);
      entries.delete(t.id);
      ok(Array.isArray(item.effects) && item.effects.length, `${t.id} 没有效果`);
      const effects = item.effects.map(tuple => {
        ok(Array.isArray(tuple) && tuple.length === 4, t.id);
        const [kind, target, condition, summary] = tuple;
        ok(Object.hasOwn(kinds, kind) && targets.includes(target) && typeof condition === 'string' && text(summary), t.id);
        return { kind, target, condition, summary };
      });
      rows.push({ id: t.id, operator: op.name, revision: op.source.revid, name: v.name, index: v.index,
        requirements: v.requirements, original: v.text, note: t.note, potentialAt: t.potentialEnhanceAt,
        enhanced: v.enhanced?.text ?? null, versions: t.variants.map(x => ({ index: x.index,
          requirements: x.requirements.text, hasEnhanced: Boolean(x.enhanced) })), effects });
    }
    for (const m of op.modules) for (const change of m.talents) {
      const resolved = resolveTalentLink(op, m, change);
      links.push({ module: m.id, type: m.type, operator: op.name, stage: change.stage, change: change.change,
        target: change.targetTalent, talentId: resolved.talentId,
        candidates: resolved.talentId ? undefined : [...new Set(op.talents.flatMap(t => t.variants.map(v => v.name)))],
        potentialTarget: change.potential?.targetTalent ?? null, hasPotential: Boolean(change.potential),
        alias: resolved.correction ? {
          name: resolved.correction.name, basis: resolved.correction.basis, correctionId: resolved.correction.correctionId,
        } : undefined });
    }
  }
  strictEqual(entries.size, 0, '存在多余天赋');
  const effects = rows.flatMap(r => r.effects);
  const direct = links.filter(l => l.talentId && !l.alias);
  const aliased = links.filter(l => l.alias);
  const unresolved = links.filter(l => !l.talentId);
  const report = ['# 天赋效果语义盘点', '',
    `共 ${rows.length} 个天赋块，拆出 ${effects.length} 条语义条目。取最后一个非模组版本；仅有模组版的 ${rows.filter(r => r.requirements.moduleType).length} 块取末版。条目保留所选版本的潜能、精英及模组要求。`, '',
    '条目来自文本整理，供机制查阅与规则核对；空条件表示原文未单列条件。原文、注释和版本索引见 [JSON](talent-inventory.json)。', '',
    '| 类别 | 效果条数 | 其中自身 | 明列条件 |', '|---|---:|---:|---:|'];
  for (const [key, label] of Object.entries(kinds)) {
    const group = effects.filter(e => e.kind === key);
    report.push(`| ${label} | ${group.length} | ${group.filter(e => e.target === 'self').length} | ${group.filter(e => e.condition).length} |`);
  }
  report.push('', '## 模组天赋关联', '',
    `共 ${links.length} 条二、三级记录：直接匹配 ${direct.length} 条、别名匹配 ${aliased.length} 条、未匹配 ${unresolved.length} 条。关联仅作索引，基础版本的完整原文另行保留。`);
  if (aliased.length) report.push('', '项目校正假设映射：', '',
    ...aliased.map(l => `- ${l.operator} ${l.type} ${l.module.split(':').at(-1)} Lv.${l.stage}：${l.target} → ${l.alias.name}（${l.talentId}）；${l.alias.basis}，标识：${l.alias.correctionId}`));
  if (unresolved.length) report.push('', '未匹配：', '',
    ...unresolved.map(l => `- ${l.operator} ${l.type} Lv.${l.stage}：${l.target ?? '未指明天赋'}；候选天赋：${l.candidates.join('、')}`));
  report.push('', '## 自身属性筛选', '');
  const active = new Set(extractPassives(operators).records.filter(r => r.status === '已接入').map(r => r.talent));
  const buckets = new Map();
  for (const row of rows) for (const e of row.effects) {
    if (e.kind !== 'stat' || e.target !== 'self') continue;
    const label = !/攻击力|攻速|攻击速度|攻击间隔/.test(e.summary) ? '其他属性' : e.condition ? '明列条件' :
      active.has(row.id) ? '常驻已计入' : '未单列条件';
    if (!buckets.has(label)) buckets.set(label, []);
    buckets.get(label).push(`- [${row.operator} · ${row.name}](https://prts.wiki/index.php?oldid=${row.revision})（${row.requirements.text}）：${e.summary}`);
  }
  report.push('按自身属性效果条数统计，攻击力、攻速和攻击间隔按摘要关键词分类。明列条件包含独立生命规则。', '',
    ...[...buckets].map(([label, items]) => `- ${label}：${items.length}`));
  for (const label of ['未单列条件', '常驻已计入']) report.push('', `### ${label}`, '', ...(buckets.get(label) ?? []));
  return { data: { status: 'draft', snapshot: INTRINSICS_SNAPSHOT.fetchedAt, rows, links }, report: report.join('\n') + '\n' };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const reviews = JSON.parse(await readFile(new URL('talent-reviews.json', import.meta.url), 'utf8'));
  const { data, report } = buildTalents(reviews);
  for (const [ext, output] of [['json', JSON.stringify(data, null, 2) + '\n'], ['md', report]]) {
    const file = new URL(`../../reports/talent-inventory.${ext}`, import.meta.url);
    if (process.argv.includes('--check')) ok((await readFile(file, 'utf8')).replaceAll('\r\n', '\n') === output, `天赋 ${ext} 已过期`);
    else await writeReport(file, output);
  }
  console.log(report.split('\n')[2]);
}
