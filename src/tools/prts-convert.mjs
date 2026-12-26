/**
 * 本地 PRTS 事实转换入口。
 * 默认读取 .cache/prts 的干员、模组与页面三份缓存并输出摘要；
 * 只有传入 --out 时才写出事实快照，不写入正式数据包。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildFactsSnapshot,
  diffFactsSnapshots,
  renderFactsDiff,
} from './parsers/prts-facts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_CACHE_DIR = path.join(ROOT, '.cache', 'prts');
const CACHE_FILE_NAMES = ['operators-cargo.json', 'modules-cargo.json', 'pages-cache.json'];
const PROTECTED_DATA_DIR = path.join(ROOT, 'data', 'versions');

function comparablePath(value) {
  const resolved = path.resolve(value).replace(/[\\/]+/g, '/');
  const trimmed = resolved.length > 1 ? resolved.replace(/\/+$/g, '') : resolved;
  return trimmed.toLowerCase();
}

function isSameOrInside(candidate, base) {
  const candidateKey = comparablePath(candidate);
  const baseKey = comparablePath(base);
  if (candidateKey === baseKey) return true;
  if (baseKey === '/') return candidateKey.startsWith('/');
  return candidateKey.startsWith(`${baseKey}/`);
}

export function assertSafeOutPath(outPath, options = {}) {
  const cacheDir = options.cacheDir ?? DEFAULT_CACHE_DIR;
  const protectedFiles = CACHE_FILE_NAMES.map((name) => path.join(cacheDir, name));
  if (options.baselinePath) protectedFiles.push(options.baselinePath);
  for (const file of protectedFiles) {
    if (comparablePath(outPath) === comparablePath(file)) {
      throw new Error(`拒绝 --out 覆盖受保护文件：${outPath}`);
    }
    if (isSameOrInside(file, outPath)) {
      throw new Error(`拒绝 --out 指向受保护文件的父目录路径：${outPath}`);
    }
  }
  if (isSameOrInside(outPath, PROTECTED_DATA_DIR) || isSameOrInside(PROTECTED_DATA_DIR, outPath)) {
    throw new Error(`拒绝 --out 写入项目 data/versions 正式数据包路径：${outPath}`);
  }
}

async function readJson(file, label) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    throw new Error(`${label}读取失败：${file}（${error?.code ?? error?.message ?? '未知错误'}）`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label}不是有效 JSON：${file}`);
  }
}

export async function readCacheTables(cacheDir) {
  const [operators, modules, pages] = await Promise.all([
    readJson(path.join(cacheDir, 'operators-cargo.json'), '干员缓存'),
    readJson(path.join(cacheDir, 'modules-cargo.json'), '模组缓存'),
    readJson(path.join(cacheDir, 'pages-cache.json'), '页面缓存'),
  ]);
  return { operators, modules, pages };
}

export function parseCliArgs(argv = []) {
  const options = {
    cacheDir: null,
    out: null,
    baseline: null,
    jsonDiff: false,
    help: false,
  };
  const takeValue = (flag, index) => {
    const value = argv[index + 1];
    if (value === undefined || String(value).startsWith('--')) {
      throw new Error(`参数 ${flag} 缺少值`);
    }
    return String(value);
  };
  const setValue = (flag, value) => {
    if (flag === '--cache-dir') options.cacheDir = value;
    else if (flag === '--out') options.out = value;
    else if (flag === '--baseline') options.baseline = value;
    else if (flag === '--format') {
      if (value !== 'json') throw new Error(`不支持的输出格式：${value}`);
      options.jsonDiff = true;
    }
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = String(argv[index]);
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (['--json', '--json-diff', '--diff-json', '--machine', '--machine-readable'].includes(arg)) {
      options.jsonDiff = true;
      continue;
    }
    const equalAt = arg.indexOf('=');
    if (equalAt > 0) {
      const flag = arg.slice(0, equalAt);
      const value = arg.slice(equalAt + 1);
      if (['--cache-dir', '--out', '--baseline', '--format'].includes(flag)) {
        if (!value) throw new Error(`参数 ${flag} 缺少值`);
        setValue(flag, value);
        continue;
      }
      throw new Error(`未知参数：${arg}`);
    }
    if (['--cache-dir', '--out', '--baseline', '--format'].includes(arg)) {
      const value = takeValue(arg, index);
      setValue(arg, value);
      index += 1;
      continue;
    }
    throw new Error(`未知参数：${arg}`);
  }
  return options;
}

export function formatHelp() {
  return [
    '用法：node src/tools/prts-convert.mjs [选项]',
    '',
    '默认读取本地 .cache/prts 的三份缓存并输出事实摘要，不写入文件。',
    '  --cache-dir <目录>  指定缓存目录',
    '  --out <文件>        独占创建新的标准化事实快照 JSON；不覆盖已有文件，',
    '                      并拒绝写入输入的三份缓存、--baseline 文件、其父目录',
    '                      以及项目 data/versions 正式数据包内路径',
    '  --baseline <文件>   与旧事实快照比较，输出按干员和字段的可读差异清单',
    '  --json              与 --baseline 联用，输出机器可读差异 JSON',
    '  --format json       等同于 --json',
    '  --help              显示本说明',
  ].join('\n');
}

function previewRaw(value, limit = 160) {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}…（共 ${text.length} 字符）`;
}

export function formatSummary(snapshot, options = {}) {
  const counts = snapshot.counts;
  const anomalyCategories = Object.entries(snapshot.anomalyCounts)
    .map(([code, count]) => `${code}=${count}`)
    .join(' / ');
  const lines = [
    `PRTS 事实摘要：干员 ${counts.operators}（无技能 ${counts.operatorsWithoutSkills}）`
      + ` · 技能 ${counts.skills}（等级 ${counts.skillLevels}）`
      + ` · 天赋 ${counts.talents}（版本 ${counts.talentVariants}）`
      + ` · 模组 ${counts.modules}（等级 ${counts.moduleStages}）`
      + ` · 异常 ${counts.anomalies}`,
    `未解析模板 ${counts.unparsed}；异常分类：${anomalyCategories || '无'}`,
  ];
  if (options.outPath) lines.push(`已导出事实快照：${options.outPath}`);
  if (!snapshot.anomalies.length) {
    lines.push('关键异常：无');
    return lines.join('\n');
  }
  lines.push(`关键异常（${snapshot.anomalies.length}）：`);
  for (const anomaly of snapshot.anomalies) {
    const scope = [
      anomaly.operatorId,
      anomaly.skill,
      anomaly.level !== undefined && anomaly.level !== null ? `Lv.${anomaly.level}` : null,
      anomaly.module,
      anomaly.stage !== undefined && anomaly.stage !== null ? `Lv.${anomaly.stage}` : null,
      anomaly.talent !== undefined && anomaly.talent !== null ? `天赋${anomaly.talent}` : null,
      anomaly.variant !== undefined && anomaly.variant !== null ? `版本${anomaly.variant}` : null,
      anomaly.field,
    ].filter((item) => item !== null && item !== undefined && item !== '').join(' · ');
    const raw = anomaly.raw !== undefined ? `；原文：${previewRaw(anomaly.raw)}` : '';
    lines.push(`- [${anomaly.code}] ${scope}：${anomaly.message}${raw}`);
  }
  return lines.join('\n');
}

export async function executeConvert(options = {}) {
  const cacheDir = options.cacheDir
    ? path.resolve(process.cwd(), options.cacheDir)
    : DEFAULT_CACHE_DIR;
  const baselinePath = options.baseline
    ? path.resolve(process.cwd(), options.baseline)
    : null;
  const outPath = options.out
    ? path.resolve(process.cwd(), options.out)
    : null;
  if (outPath) assertSafeOutPath(outPath, { cacheDir, baselinePath });
  const cache = await readCacheTables(cacheDir);
  const snapshot = buildFactsSnapshot(cache);
  let diff = null;
  if (baselinePath) {
    const baseline = await readJson(baselinePath, '基线快照');
    diff = diffFactsSnapshots(baseline, snapshot);
  }
  if (outPath) {
    await mkdir(path.dirname(outPath), { recursive: true });
    try {
      await writeFile(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, {
        encoding: 'utf8',
        flag: 'wx',
      });
    } catch (error) {
      if (error?.code === 'EEXIST') {
        throw new Error(`拒绝覆盖已有输出文件：${outPath}`);
      }
      throw new Error(`写入事实快照失败：${outPath}（${error?.code ?? error?.message ?? '未知错误'}）`);
    }
  }
  return { snapshot, diff, outPath, cacheDir };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseCliArgs(argv);
  if (options.help) {
    process.stdout.write(`${formatHelp()}\n`);
    return;
  }
  if (options.jsonDiff && !options.baseline) {
    throw new Error('机器可读差异需要同时提供 --baseline');
  }
  const result = await executeConvert(options);
  if (options.jsonDiff) {
    process.stdout.write(`${JSON.stringify(result.diff, null, 2)}\n`);
    return;
  }
  const summary = formatSummary(result.snapshot, {
    outPath: options.out ? result.outPath : null,
  });
  process.stdout.write(`${summary}\n`);
  if (result.diff) {
    process.stdout.write(renderFactsDiff(result.diff));
  }
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    process.stderr.write(`${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
