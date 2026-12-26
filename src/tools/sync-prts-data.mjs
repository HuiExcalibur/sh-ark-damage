/**
 * PRTS 数据抓取与解析（纯 Node，无第三方依赖）。
 *
 * 数据来源：PRTS Wiki API
 *   - Cargo API：chara / chara_data（干员、满级面板、信赖、潜能、职业…）、char_mod（模组等级数值）
 *   - 干员页 wikitext：技能各等级描述、初始/消耗/持续、技能类型、潜能文字（{{潜能提升}}）
 *
 * 生成 src/runtime/data/prts-operators.js（运行时数据）与 src/tools/source/prts-intrinsics.js（构建侧原文快照）。
 * 前者存面板与技能原始数据，后者存天赋、特性、潜能、模组与技能的结构化提取：
 *   不存剧情、立绘、基建技能、技能升级材料等与伤害计算无关的数据。
 *
 * 用法：
 *   node src/tools/sync-prts-data.mjs           使用 .cache/prts 缓存；缺失时联网抓取
 *   node src/tools/sync-prts-data.mjs --refresh 忽略缓存，重新从 PRTS 抓取
 *   node src/tools/sync-prts-data.mjs --incremental 刷新 Cargo，页面按 revid 增量抓取
 *   node src/tools/sync-prts-data.mjs --cache-only [--refresh] [--incremental]
 *       只收集三个原始缓存与元信息，不执行解析 / 审核 / 正式源文件写入
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanInline, parseTemplate, scanTopLevelTemplates } from './parsers/wikitext.mjs';
import {
  PRTS_CACHE_SCHEMA,
  getCachedPage,
  resolvePageTitle,
  syncPrtsCache,
  writePrtsSnapshot,
} from './prts-cache.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function numOrNull(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === '' || text === '—' || text === '-' || text === '–') return null;
  const match = text.match(/[-+]?\d+(?:\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : null;
}

function parseTrust(raw) {
  const values = String(raw ?? '').split(',').map((s) => numOrNull(s) ?? 0);
  return { hp: values[0] ?? 0, atk: values[1] ?? 0, def: values[2] ?? 0 };
}

function parsePotential(rawTypes, rawValues, labels) {
  const typeStr = String(rawTypes ?? '').trim();
  // Cargo omits the entire vector for talent-only potential tracks.
  if (typeStr === '') {
    const last = labels.findLastIndex((label) => label?.trim());
    return labels.slice(0, last + 1).map((label, i) => ({
      label: cleanInline(label || `潜能${i + 2}效果`), type: '', value: null,
    }));
  }
  const types = typeStr.split(',');
  const values = String(rawValues ?? '').split(',');
  return types.map((type, index) => {
    const value = numOrNull(values[index]);
    const label = labels[index] ?? `潜能${index + 2}效果`;
    return { label: cleanInline(label), type: type.trim(), value };
  });
}

function parseTriple(raw) {
  const list = String(raw ?? '').split(';').slice(0, 3).map((v) => numOrNull(v) ?? 0);
  while (list.length < 3) list.push(0);
  return list;
}

const LEVEL_DEFS = [
  [1, 'Lv.1', '1'], [2, 'Lv.2', '2'], [3, 'Lv.3', '3'], [4, 'Lv.4', '4'],
  [5, 'Lv.5', '5'], [6, 'Lv.6', '6'], [7, 'Lv.7', '7'],
  [8, '专精一', '专精1'], [9, '专精二', '专精2'], [10, '专精三', '专精3'],
];

function extractPotLabels(templates) {
  const pot = templates.find((item) => item.parsed.name === '潜能提升');
  if (!pot) return [];
  return [2, 3, 4, 5, 6].map((n) => pot.parsed.params[`潜能${n}`] ?? null);
}

const NO_DIRECT_DAMAGE_NORMAL_IDS = new Set(['char_285_medic2', 'char_376_therex', 'char_4091_ulika']);

function extractSkills(templates, pageText, operatorId) {
  const skillTemplates = templates.filter((item) => /^技能\d*$/.test(item.parsed.name) && item.parsed.params['技能名']);
  const skills = [];
  for (const [index, item] of skillTemplates.entries()) {
    const p = item.parsed.params;
    const before = pageText.slice(Math.max(0, item.start - 180), item.start);
    const unlockMatch = before.match(/技能\s*\d+\s*[（(]([^）)]+)[）)]/);
    const levels = [];
    for (const [level, label, key] of LEVEL_DEFS) {
      const desc = cleanInline(p[`技能${key}描述`] ?? '');
      if (!desc) continue;
      levels.push({
        level, label, desc,
        init: numOrNull(p[`技能${key}初始`]),
        spCost: numOrNull(p[`技能${key}消耗`]),
        duration: numOrNull(p[`技能${key}持续`]),
      });
    }
    if (levels.length === 0) continue;
    skills.push({
      id: `sk${index + 1}`,
      name: cleanInline(p['技能名']),
      spType: cleanInline(p['技能类型1'] ?? ''),
      trigger: cleanInline(p['技能类型2'] ?? ''),
      unlock: unlockMatch ? cleanInline(unlockMatch[1]) : '',
      levels,
    });
  }
  if (skills.length === 0) {
    const desc = NO_DIRECT_DAMAGE_NORMAL_IDS.has(operatorId)
      ? '未列出战斗技能，普通攻击无直接伤害。部署效果另行核对。'
      : 'PRTS 页面未列出战斗技能，按普通攻击计算。';
    skills.push({
      id: 'normal',
      name: '普通攻击（无技能）',
      spType: '', trigger: '', unlock: '',
      levels: [{ level: 1, label: '—', desc, init: null, spCost: null, duration: null }],
    });
  }
  return skills;
}

export function buildDataset(cargoOperators, cargoModules, pageCache) {
  const modulesByPage = new Map();
  for (const m of cargoModules) {
    if (!modulesByPage.has(m.page)) modulesByPage.set(m.page, []);
    modulesByPage.get(m.page).push(m);
  }

  const operators = [];
  for (const o of cargoOperators) {
    const title = resolvePageTitle(o.page, pageCache);
    const page = getCachedPage(pageCache, title);
    const wikitext = page?.wikitext ?? '';
    const commentFree = wikitext.replace(/<!--[\s\S]*?-->/g, '');
    const templates = scanTopLevelTemplates(commentFree).map((item) => ({ ...item, parsed: parseTemplate(item.raw) }));

    const potLabels = extractPotLabels(templates);
    const [potTypes = '', potValues = ''] = String(o.potential ?? '').split('`');
    const potential = parsePotential(potTypes, potValues, potLabels);

    // Cargo 的返回顺序不作为稳定 ID 依据：先按类型/名称排序，再生成 mod1..modN。
    const moduleRows = [...(modulesByPage.get(o.page) ?? [])].sort((a, b) =>
      String(a.type ?? '').localeCompare(String(b.type ?? '')) || String(a.name ?? '').localeCompare(String(b.name ?? '')),
    );
    const modules = moduleRows.map((m, index) => {
      const atk = parseTriple(m.atk);
      const hp = parseTriple(m.hp);
      const def = parseTriple(m.def);
      const res = parseTriple(m.res);
      const aspd = parseTriple(m.atkspd);
      return {
        id: `mod${index + 1}`,
        name: cleanInline(m.name),
        type: cleanInline(m.type ?? ''),
        traitAdd: m.traitadd === 'yes',
        unlockLevel: numOrNull(m.lv) ?? 0,
        stages: [0, 1, 2].map((stage) => ({ atk: atk[stage] ?? 0, hp: hp[stage] ?? 0, def: def[stage] ?? 0, res: res[stage] ?? 0, aspd: aspd[stage] ?? 0 })),
      };
    }).filter((m) => m.name);

    const skills = extractSkills(templates, commentFree, o.id);
    operators.push({
      id: o.id,
      page: o.page,
      name: o.page,
      stars: Math.min(6, Math.max(1, (numOrNull(o.rarity) ?? 0) + 1)),
      profession: o.profession ?? '',
      subProfession: o.sub ?? '',
      position: o.position ?? '',
      order: numOrNull(o.idx) ?? 0,
      maxStats: {
        hp: numOrNull(o.hp) ?? 0,
        atk: numOrNull(o.atk) ?? 0,
        def: numOrNull(o.def) ?? 0,
        res: numOrNull(o.res) ?? 0,
        interval: numOrNull(o.atkSpeed) ?? 1,
        block: numOrNull(String(o.block ?? '').split('→').pop()) ?? 1,
      },
      trust: parseTrust(o.trust),
      potential,
      skills,
      modules,
      source: { revid: page?.revid ?? null, timestamp: page?.timestamp ?? null },
    });
  }

  operators.sort((a, b) => a.order - b.order);
  return operators;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function parseFlags(argv) {
  const args = Array.isArray(argv) ? argv : [];
  const flags = {
    cacheOnly: args.includes('--cache-only'),
    refresh: args.includes('--refresh'),
    incremental: args.includes('--incremental'),
  };
  if (flags.refresh && flags.incremental) throw new Error('--refresh 与 --incremental 不能同时使用');
  return flags;
}

export async function runSync(argv = process.argv.slice(2), options = {}) {
  const flags = parseFlags(argv);
  const root = options.root ?? ROOT;
  const cacheDir = options.cacheDir ?? path.join(root, '.cache', 'prts');
  const log = options.log ?? console.log;
  const outFile = path.join(root, 'src', 'runtime', 'data', 'prts-operators.js');
  const intrinsicsOutFile = path.join(root, 'src', 'tools', 'source', 'prts-intrinsics.js');
  const reportFile = path.join(root, 'reports', 'intrinsic-data-report.md');
  const evidenceFile = path.join(root, 'src', 'tools', 'intrinsic-evidence.json');

  log('1/4 同步 PRTS 原始缓存（Cargo / 干员页与元信息）…');
  const cache = await syncPrtsCache({
    cacheDir,
    refresh: flags.refresh,
    incremental: flags.incremental,
    apiUrl: options.apiUrl,
    fetchImpl: options.fetchImpl,
    sleep: options.sleep,
    log,
    now: options.now,
    retries: options.retries,
    minOperators: options.minOperators,
    minModules: options.minModules,
    pageBatchSize: options.pageBatchSize,
  });
  const { cargoOperators, cargoModules, pageCache, fetchedAt } = cache;
  log(`    干员 ${cargoOperators.length} / 模组 ${cargoModules.length} / 缓存页 ${Object.keys(pageCache.pages).length}`);
  if (flags.cacheOnly) {
    log(`缓存完成：${path.relative(root, cacheDir) || cacheDir}`);
    return cache;
  }

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  log('2/4 解析并写出面板 / 技能数据 …');
  const operators = buildDataset(cargoOperators, cargoModules, pageCache);
  const skillCount = operators.reduce((n, op) => n + op.skills.filter((s) => s.id !== 'normal').length, 0);
  const moduleCount = operators.reduce((n, op) => n + op.modules.length, 0);
  const snapshot = {
    source: 'PRTS Wiki API',
    sourceUrl: 'https://prts.wiki/',
    fetchedAt,
    operatorCount: operators.length,
    skillCount,
    moduleCount,
    notes: '干员和模组属性来自 PRTS Cargo API；潜能结合 Cargo 与干员页，技能各等级描述来自干员页。',
  };

  const js = [
    '// Auto-generated by src/tools/sync-prts-data.mjs — do not edit by hand.',
    `// Source: PRTS Wiki API (Cargo + page wikitext). Snapshot: ${snapshot.fetchedAt}.`,
    `export const PRTS_SNAPSHOT = ${JSON.stringify(snapshot, null, 2)};`,
    '',
    `export const PRTS_OPERATORS = ${JSON.stringify(operators)};`,
    '',
  ].join('\n');
  const safe = js.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  log('3/4 提取固有能力：特性 / 天赋 / 潜能 / 模组 / 技能 …');
  const [
    { buildIntrinsics, INTRINSIC_SCHEMA },
    { renderIntrinsicReport },
    { buildPassives, savePassives },
    { buildMechanics, saveMechanics },
  ] = await Promise.all([
    import('./parsers/intrinsic-extract.mjs'),
    import('./build-intrinsic-report.mjs'),
    import('./build-passives.mjs'),
    import('./build-mechanics.mjs'),
  ]);
  const evidence = await readJson(evidenceFile);
  const intrinsics = buildIntrinsics(operators, cargoModules, pageCache, evidence);
  const passives = buildPassives(intrinsics.operators, operators);
  const mechanics = buildMechanics(intrinsics.operators, operators);
  const anomalyCounts = Object.fromEntries(
    Object.entries(intrinsics.anomalies).map(([key, rows]) => [key, rows.length]),
  );
  const intrinsicSnapshot = {
    schema: INTRINSIC_SCHEMA,
    source: 'PRTS Wiki API',
    sourceUrl: snapshot.sourceUrl,
    fetchedAt: snapshot.fetchedAt,
    counts: intrinsics.stats,
    anomalyCounts,
  };
  const intrinsicJs = [
    '// Auto-generated by src/tools/sync-prts-data.mjs — do not edit by hand.',
    `// Source: PRTS page wikitext + Cargo char_mod. Snapshot: ${snapshot.fetchedAt}.`,
    `export const INTRINSICS_SNAPSHOT = ${JSON.stringify(intrinsicSnapshot, null, 2)};`,
    '',
    `export const PRTS_INTRINSICS = ${JSON.stringify(intrinsics.operators)};`,
    '',
  ].join('\n').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const report = renderIntrinsicReport({
    snapshot: { ...snapshot, schema: INTRINSIC_SCHEMA },
    stats: intrinsics.stats,
    anomalies: intrinsics.anomalies,
    operators: intrinsics.operators,
  });
  await writePrtsSnapshot(cacheDir, {
    schema: PRTS_CACHE_SCHEMA,
    fetchedAt,
    operatorCount: operators.length,
    skillCount,
    moduleCount,
    cachedPages: Object.keys(pageCache.pages).length,
  });
  await fs.mkdir(path.dirname(intrinsicsOutFile), { recursive: true });
  await fs.mkdir(path.dirname(reportFile), { recursive: true });
  log('4/4 写出固有能力与派生数据 …');
  await fs.writeFile(outFile, safe, 'utf8');
  await fs.writeFile(intrinsicsOutFile, intrinsicJs, 'utf8');
  await fs.writeFile(reportFile, report, 'utf8');
  if (process.env.ARK_DATA_PIPELINE_SKIP_DERIVED !== '1') {
    await savePassives(passives);
    await saveMechanics(mechanics);
  }

  log(`完成：${operators.length} 干员 / ${skillCount} 技能 / ${moduleCount} 模组`);
  log(`文件：${path.relative(root, outFile)} (${(Buffer.byteLength(safe) / 1024 / 1024).toFixed(2)} MB)`);
  log(`固有能力：${path.relative(root, intrinsicsOutFile)} (${(Buffer.byteLength(intrinsicJs) / 1024 / 1024).toFixed(2)} MB)`);
  log(`报告：${path.relative(root, reportFile)}`);
  const noSkill = operators.filter((op) => op.skills.every((s) => s.id === 'normal')).length;
  const noModule = operators.filter((op) => op.modules.length === 0).length;
  log(`无技能（仅普攻）${noSkill} 人；无模组 ${noModule} 人；缓存目录 ${path.relative(root, cacheDir)}`);
  return { ...cache, operators, snapshot };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runSync().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
