import { createHash } from 'node:crypto';
import {
  closeSync, openSync, readFileSync, readSync, readdirSync, statSync, unlinkSync, writeSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { APP_VERSION, DATASET_VERSION, ENGINE_VERSION } from '../runtime/data/versions.js';
import { loadDataPackageSync } from './node-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FORMAT = 'dispatch-results-jsonl';
const SCHEMA_VERSION = 1;
const SOURCE_ENTRIES = ['src'];
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const SEGMENT_ID = /^[A-Za-z0-9_.:-]+$/;
export const FLOAT_TOLERANCE = 1e-9;
export const DEFAULT_MAX_FAILURES = 1000;

const isPlainObject = value => value !== null && typeof value === 'object'
  && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));

function childPath(base, key) {
  const name = String(key);
  const suffix = IDENTIFIER.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`;
  return base ? `${base}${suffix}` : (IDENTIFIER.test(name) ? name : `[${JSON.stringify(name)}]`);
}

function segmentPath(base, field, id) {
  const text = String(id);
  return `${base}[${field}=${SEGMENT_ID.test(text) ? text : JSON.stringify(text)}]`;
}

function validationError(field, reason, message) {
  const error = new Error(message);
  error.field = field;
  error.reason = reason;
  return error;
}

function displayValue(value) {
  return typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;
}

export function validateSerializable(value, field = '', stack = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw validationError(field || '(value)', 'non-finite', `${field || '(value)'} 为意外非有限值 ${String(value)}`);
    }
    return;
  }
  if (typeof value !== 'object') {
    throw validationError(field || '(value)', 'not-serializable', `${field || '(value)'} 不可序列化（${typeof value}）`);
  }
  if (stack.has(value)) throw validationError(field || '(value)', 'cycle', `${field || '(value)'} 含循环引用`);
  if (Array.isArray(value)) {
    stack.add(value);
    for (let index = 0; index < value.length; index++) {
      if (!(index in value)) {
        throw validationError(`${field}[${index}]`, 'not-serializable', `${field}[${index}] 为稀疏数组空位`);
      }
      validateSerializable(value[index], `${field}[${index}]`, stack);
    }
    stack.delete(value);
    return;
  }
  if (!isPlainObject(value)) {
    throw validationError(field || '(value)', 'not-serializable', `${field || '(value)'} 不是普通 JSON 对象`);
  }
  stack.add(value);
  for (const key of Object.keys(value)) validateSerializable(value[key], childPath(field, key), stack);
  stack.delete(value);
}

export function validateSample(sample) {
  if (!isPlainObject(sample)) throw validationError('(sample)', 'invalid-sample', '样本必须是普通对象');
  if (typeof sample.key !== 'string' || sample.key.length === 0) {
    throw validationError('key', 'invalid-sample', '样本 key 必须是非空字符串');
  }
  if (!Number.isInteger(sample.stars) || sample.stars <= 0) {
    throw validationError('stars', 'invalid-sample', '样本 stars 必须是正整数');
  }
  if (typeof sample.kind !== 'string' || sample.kind.length === 0) {
    throw validationError('kind', 'invalid-sample', '样本 kind 必须是非空字符串');
  }
  if (!Object.hasOwn(sample, 'input')) throw validationError('input', 'missing-field', '样本缺少 input');
  if (!Object.hasOwn(sample, 'output')) throw validationError('output', 'missing-field', '样本缺少 output');
  validateSerializable(sample, '');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

const sha256 = text => createHash('sha256').update(text).digest('hex');

export function sampleInputHash(sample) {
  return sha256(canonicalJson({
    key: sample.key, stars: sample.stars, kind: sample.kind, input: sample.input,
  }));
}

export function combineInputHashes(hashes) {
  return sha256(hashes.slice().sort().join('\n'));
}

export function computeInputFingerprint(samples) {
  return combineInputHashes(samples.map(sampleInputHash));
}

function createStarStats() {
  return { sampleCount: 0, kinds: {}, stars: {} };
}

function recordStats(stats, sample) {
  stats.sampleCount += 1;
  stats.kinds[sample.kind] = (stats.kinds[sample.kind] ?? 0) + 1;
  const star = String(sample.stars);
  stats.stars[star] ??= { total: 0, kinds: {} };
  stats.stars[star].total += 1;
  stats.stars[star].kinds[sample.kind] = (stats.stars[star].kinds[sample.kind] ?? 0) + 1;
}

function sortedRecord(record) {
  return Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]));
}

function sortedStars(stars) {
  return Object.fromEntries(Object.keys(stars).sort((a, b) => Number(a) - Number(b)).map(key => [
    key, { total: stars[key].total, kinds: sortedRecord(stars[key].kinds) },
  ]));
}

function makeCollector(maxFailures = DEFAULT_MAX_FAILURES) {
  const failures = [];
  let omitted = 0;
  return {
    failures,
    get omitted() { return omitted; },
    add(item) {
      if (failures.length < maxFailures) failures.push(item);
      else omitted += 1;
    },
  };
}

function addFailure(ctx, key, field, reason, {
  expected, actual, message,
} = {}) {
  const item = { key, field, reason };
  if (expected !== undefined) item.expected = displayValue(expected);
  if (actual !== undefined) item.actual = displayValue(actual);
  if (message !== undefined) item.message = message;
  ctx.add(item);
}

function numbersEqual(expected, actual) {
  if (!Number.isFinite(expected) || !Number.isFinite(actual)) return false;
  if (Number.isInteger(expected)) return expected === actual;
  if (expected === actual) return true;
  const diff = Math.abs(expected - actual);
  return diff <= FLOAT_TOLERANCE
    || diff <= FLOAT_TOLERANCE * Math.max(Math.abs(expected), Math.abs(actual));
}

function alignableIdField(expected, actual) {
  if (expected.length === 0 || actual.length === 0) return null;
  for (const field of ['id', 'segmentId']) {
    const valid = array => {
      const ids = new Set();
      for (const item of array) {
        if (!isPlainObject(item)) return false;
        const id = item[field];
        if (!((typeof id === 'string' && id.length > 0) || (typeof id === 'number' && Number.isFinite(id)))) return false;
        if (ids.has(id)) return false;
        ids.add(id);
      }
      return true;
    };
    if (valid(expected) && valid(actual)) return field;
  }
  return null;
}

function compareArrays(expected, actual, field, key, ctx) {
  const idField = alignableIdField(expected, actual);
  if (idField) {
    const actualById = new Map(actual.map(item => [item[idField], item]));
    const seen = new Set();
    for (const expectedItem of expected) {
      const id = expectedItem[idField];
      const itemPath = segmentPath(field, idField, id);
      if (!actualById.has(id)) {
        addFailure(ctx, key, itemPath, 'segment-missing', { expected: 'present', actual: 'missing' });
      } else {
        seen.add(id);
        compareValue(expectedItem, actualById.get(id), itemPath, key, ctx);
      }
    }
    for (const actualItem of actual) {
      const id = actualItem[idField];
      if (!seen.has(id)) {
        addFailure(ctx, key, segmentPath(field, idField, id), 'segment-extra', { expected: 'missing', actual: 'present' });
      }
    }
    return;
  }
  const length = Math.max(expected.length, actual.length);
  for (let index = 0; index < length; index++) {
    const itemPath = `${field}[${index}]`;
    if (index >= actual.length) {
      addFailure(ctx, key, itemPath, 'array-missing', { expected: 'present', actual: 'missing' });
    } else if (index >= expected.length) {
      addFailure(ctx, key, itemPath, 'array-extra', { expected: 'missing', actual: 'present' });
    } else {
      compareValue(expected[index], actual[index], itemPath, key, ctx);
    }
  }
}

function compareObjects(expected, actual, field, key, ctx) {
  for (const name of Object.keys(expected)) {
    const itemPath = childPath(field, name);
    if (!Object.hasOwn(actual, name)) {
      addFailure(ctx, key, itemPath, 'missing-key', { expected: expected[name], actual: '<missing>' });
    } else {
      compareValue(expected[name], actual[name], itemPath, key, ctx);
    }
  }
  for (const name of Object.keys(actual)) {
    if (!Object.hasOwn(expected, name)) {
      addFailure(ctx, key, childPath(field, name), 'extra-key', { expected: '<missing>', actual: actual[name] });
    }
  }
}

function compareValue(expected, actual, field, key, ctx) {
  const expectedNonFinite = typeof expected === 'number' && !Number.isFinite(expected);
  const actualNonFinite = typeof actual === 'number' && !Number.isFinite(actual);
  if (expectedNonFinite || actualNonFinite) {
    addFailure(ctx, key, field, 'non-finite', { expected, actual });
    return;
  }
  if (expected === actual) return;
  if (expected === null || actual === null) {
    addFailure(ctx, key, field, 'null', { expected, actual });
    return;
  }
  if (typeof expected !== typeof actual) {
    addFailure(ctx, key, field, 'type', { expected, actual });
    return;
  }
  if (typeof expected === 'number') {
    if (!numbersEqual(expected, actual)) {
      addFailure(ctx, key, field, Number.isInteger(expected) ? 'integer' : 'tolerance', { expected, actual });
    }
    return;
  }
  if (typeof expected !== 'object') {
    addFailure(ctx, key, field, 'value', { expected, actual });
    return;
  }
  if (Array.isArray(expected) !== Array.isArray(actual)) {
    addFailure(ctx, key, field, 'type', { expected, actual });
    return;
  }
  if (Array.isArray(expected)) compareArrays(expected, actual, field, key, ctx);
  else if (!isPlainObject(expected) || !isPlainObject(actual)) {
    addFailure(ctx, key, field, 'type', { expected, actual });
  } else compareObjects(expected, actual, field, key, ctx);
}

function compareSamplesInto(ctx, key, expected, actual) {
  const fields = Object.keys(expected).filter(field => field !== 'key');
  for (const field of fields) {
    if (!Object.hasOwn(actual, field)) {
      addFailure(ctx, key, field, 'missing-key', { expected: expected[field], actual: '<missing>' });
    } else {
      compareValue(expected[field], actual[field], field, key, ctx);
    }
  }
  for (const field of Object.keys(actual)) {
    if (field !== 'key' && !Object.hasOwn(expected, field)) {
      addFailure(ctx, key, field, 'extra-key', { expected: '<missing>', actual: actual[field] });
    }
  }
}

export function compareSample(expected, actual, key = expected?.key ?? actual?.key ?? '(unknown)', options = {}) {
  const ctx = makeCollector(options.maxFailures);
  compareSamplesInto(ctx, key, expected, actual);
  return { failures: ctx.failures, omitted: ctx.omitted };
}

function validateInto(ctx, sample, fallbackKey) {
  try {
    validateSample(sample);
    return null;
  } catch (error) {
    addFailure(ctx, typeof sample?.key === 'string' && sample.key ? sample.key : fallbackKey,
      error.field ?? '(sample)', error.reason ?? 'invalid-sample', { message: error.message });
    return error;
  }
}

export function compareSampleSets(expectedSamples, actualSamples, options = {}) {
  const ctx = makeCollector(options.maxFailures);
  const expectedMap = new Map();
  const actualMap = new Map();
  const load = (samples, map, label) => {
    let index = 0;
    for (const sample of samples) {
      index += 1;
      if (validateInto(ctx, sample, `(${label} line ${index})`)) continue;
      if (map.has(sample.key)) {
        addFailure(ctx, sample.key, 'key', 'duplicate-key', { expected: 'unique', actual: `duplicate in ${label}` });
        continue;
      }
      map.set(sample.key, sample);
    }
  };
  load(expectedSamples, expectedMap, 'baseline');
  load(actualSamples, actualMap, 'actual');
  for (const [key, expected] of expectedMap) {
    if (!actualMap.has(key)) {
      addFailure(ctx, key, '(sample)', 'missing', { expected: 'present', actual: 'missing' });
    } else compareSamplesInto(ctx, key, expected, actualMap.get(key));
  }
  for (const key of actualMap.keys()) {
    if (!expectedMap.has(key)) addFailure(ctx, key, '(sample)', 'extra', { expected: 'missing', actual: 'present' });
  }
  const stats = createStarStats();
  for (const sample of actualMap.values()) recordStats(stats, sample);
  return {
    ok: ctx.failures.length === 0,
    failures: ctx.failures,
    omitted: ctx.omitted,
    sampleCount: actualMap.size,
    stars: sortedStars(stats.stars),
  };
}

function collectFiles(directory, files) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) collectFiles(full, files);
    else if (entry.isFile()) files.push(full);
  }
}

function sourceTreeInfo(root = ROOT, entries = SOURCE_ENTRIES) {
  const files = [];
  for (const entry of entries) {
    const target = path.join(root, entry);
    let stats;
    try { stats = statSync(target); } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (stats.isDirectory()) collectFiles(target, files);
    else if (stats.isFile()) files.push(target);
  }
  const normalized = files.map(full => ({
    full, relative: path.relative(root, full).replace(/\\/g, '/'),
  })).sort((left, right) => left.relative.localeCompare(right.relative));
  const hash = createHash('sha256');
  for (const { full, relative } of normalized) {
    hash.update(relative);
    hash.update('\0');
    hash.update(readFileSync(full));
    hash.update('\0');
  }
  return { fingerprint: hash.digest('hex'), fileCount: normalized.length };
}

export function fingerprintSourceTree(root = ROOT, entries = SOURCE_ENTRIES) {
  return sourceTreeInfo(root, entries).fingerprint;
}

function writeAll(fd, text) {
  const buffer = Buffer.from(text, 'utf8');
  let offset = 0;
  while (offset < buffer.length) offset += writeSync(fd, buffer, offset, buffer.length - offset);
}

function readLineAt(fd, offset, length) {
  const buffer = Buffer.allocUnsafe(length);
  let total = 0;
  while (total < length) {
    const count = readSync(fd, buffer, total, length - total, offset + total);
    if (count === 0) throw new Error('基线文件意外结束');
    total += count;
  }
  return buffer.toString('utf8');
}

function* readLinesWithOffsets(file) {
  const fd = openSync(file, 'r');
  try {
    const chunk = Buffer.allocUnsafe(64 * 1024);
    let leftover = Buffer.alloc(0);
    let position = 0;
    let lineNo = 0;
    while (true) {
      const count = readSync(fd, chunk, 0, chunk.length, position);
      if (count === 0) break;
      const base = position - leftover.length;
      const buffer = leftover.length
        ? Buffer.concat([leftover, chunk.subarray(0, count)]) : chunk.subarray(0, count);
      position += count;
      let start = 0;
      for (let index = 0; index < buffer.length; index++) {
        if (buffer[index] !== 0x0a) continue;
        let end = index;
        if (end > start && buffer[end - 1] === 0x0d) end -= 1;
        lineNo += 1;
        yield {
          lineNo, offset: base + start, length: end - start, buffer: Buffer.from(buffer.subarray(start, end)),
        };
        start = index + 1;
      }
      leftover = Buffer.from(buffer.subarray(start));
    }
    if (leftover.length > 0) {
      let end = leftover.length;
      if (leftover[end - 1] === 0x0d) end -= 1;
      lineNo += 1;
      yield {
        lineNo, offset: position - leftover.length, length: end, buffer: leftover.subarray(0, end),
      };
    }
  } finally {
    closeSync(fd);
  }
}

async function loadDefaultSamples() {
  const loaded = loadDataPackageSync();
  const { dispatchSamples } = await import('./dispatch-samples.mjs');
  return {
    samples: dispatchSamples(),
    versions: {
      app: APP_VERSION, engine: ENGINE_VERSION, data: loaded.version, node: process.version,
    },
  };
}

const defaultVersions = () => ({
  app: APP_VERSION, engine: ENGINE_VERSION, data: DATASET_VERSION, node: process.version,
});

export async function captureBaseline(file, options = {}) {
  const {
    samples: providedSamples = null,
    versions: providedVersions = null,
    sourceFingerprint: providedSource = null,
  } = options;
  let fd;
  try {
    fd = openSync(file, 'wx');
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`拒绝覆盖已有基线: ${file}`);
    throw error;
  }
  let closed = false;
  const abort = () => {
    try { if (!closed) closeSync(fd); } catch { /* 清理时忽略 */ }
    try { unlinkSync(file); } catch { /* 清理时忽略 */ }
  };
  try {
    let samples = providedSamples;
    let versions = providedVersions;
    if (!samples) {
      const loaded = await loadDefaultSamples();
      samples = loaded.samples;
      versions ??= loaded.versions;
    }
    versions ??= defaultVersions();
    const source = providedSource === null
      ? sourceTreeInfo() : { fingerprint: providedSource, fileCount: null };
    const commands = {
      capture: `node src/tools/check-dispatch-results.mjs --capture ${JSON.stringify(file)}`,
      recheck: `node src/tools/check-dispatch-results.mjs --check ${JSON.stringify(file)}`,
    };
    const header = {
      type: 'header', format: FORMAT, schemaVersion: SCHEMA_VERSION,
      createdAt: new Date().toISOString(), versions,
      sourceFingerprint: source.fingerprint, sourceFileCount: source.fileCount, commands,
    };
    writeAll(fd, `${JSON.stringify(header)}\n`);
    const keys = new Set();
    const hashes = [];
    const stats = createStarStats();
    for (const sample of samples) {
      const key = typeof sample?.key === 'string' && sample.key ? sample.key : '(unknown)';
      try {
        validateSample(sample);
      } catch (error) {
        error.message = `样本 ${key} 校验失败：${error.message}`;
        throw error;
      }
      if (keys.has(sample.key)) throw new Error(`重复样本 key: ${sample.key}`);
      keys.add(sample.key);
      hashes.push(sampleInputHash(sample));
      recordStats(stats, sample);
      let line;
      try {
        line = JSON.stringify({ type: 'sample', sample });
      } catch (error) {
        throw validationError('(sample)', 'not-serializable', `样本 ${key} 序列化失败：${error.message}`);
      }
      writeAll(fd, `${line}\n`);
    }
    const inputFingerprint = combineInputHashes(hashes);
    const summary = {
      type: 'summary',
      inputFingerprint,
      sampleCount: stats.sampleCount,
      kinds: sortedRecord(stats.kinds),
      stars: sortedStars(stats.stars),
    };
    writeAll(fd, `${JSON.stringify(summary)}\n`);
    closeSync(fd);
    closed = true;
    return {
      file, format: FORMAT, versions, sourceFingerprint: source.fingerprint,
      inputFingerprint, sampleCount: stats.sampleCount, stars: summary.stars,
      kinds: summary.kinds,
    };
  } catch (error) {
    abort();
    throw error;
  }
}

export async function checkBaseline(file, options = {}) {
  const {
    samples: providedSamples = null,
    versions: providedVersions = null,
    sourceFingerprint: providedSource = null,
    maxFailures = DEFAULT_MAX_FAILURES,
  } = options;
  try { closeSync(openSync(file, 'r')); } catch (error) {
    throw new Error(`无法读取基线 ${file}: ${error.message}`);
  }
  const ctx = makeCollector(maxFailures);
  const warnings = [];
  let header = null;
  let summary = null;
  const index = new Map();
  const baselineStats = createStarStats();
  for (const line of readLinesWithOffsets(file)) {
    let record;
    try {
      record = JSON.parse(line.buffer.toString('utf8'));
    } catch {
      addFailure(ctx, '(file)', `line ${line.lineNo}`, 'invalid-json', { expected: 'JSON', actual: 'invalid' });
      continue;
    }
    if (!isPlainObject(record) || typeof record.type !== 'string') {
      addFailure(ctx, '(file)', `line ${line.lineNo}`, 'invalid-record', { expected: 'record', actual: typeof record });
      continue;
    }
    if (record.type === 'header') {
      if (header) {
        addFailure(ctx, '(file)', 'header', 'duplicate-key', { expected: 'unique', actual: 'duplicate' });
        continue;
      }
      header = record;
      if (header.format !== FORMAT || header.schemaVersion !== SCHEMA_VERSION) {
        addFailure(ctx, '(file)', 'format', 'unsupported-format', {
          expected: `${FORMAT}@${SCHEMA_VERSION}`, actual: `${header.format}@${header.schemaVersion}`,
        });
      }
      if (!isPlainObject(header.versions)) {
        addFailure(ctx, '(file)', 'versions', 'missing-field', { expected: 'object', actual: 'missing' });
      }
      continue;
    }
    if (record.type === 'summary') {
      if (summary) {
        addFailure(ctx, '(file)', 'summary', 'duplicate-key', { expected: 'unique', actual: 'duplicate' });
        continue;
      }
      summary = record;
      continue;
    }
    if (record.type !== 'sample') {
      addFailure(ctx, '(file)', `line ${line.lineNo}`, 'unknown-record', { expected: 'sample', actual: record.type });
      continue;
    }
    const sample = record.sample;
    if (validateInto(ctx, sample, `(line ${line.lineNo})`)) continue;
    if (index.has(sample.key)) {
      addFailure(ctx, sample.key, 'key', 'duplicate-key', { expected: 'unique', actual: 'duplicate in baseline' });
      continue;
    }
    index.set(sample.key, { offset: line.offset, length: line.length });
    recordStats(baselineStats, sample);
  }
  if (!header) {
    addFailure(ctx, '(file)', 'header', 'missing', { expected: 'present', actual: 'missing' });
  } else if (header.sourceFingerprint === undefined) {
    addFailure(ctx, '(file)', 'sourceFingerprint', 'missing-field', { expected: 'present', actual: 'missing' });
  }
  if (!summary) {
    addFailure(ctx, '(file)', 'summary', 'missing', { expected: 'present', actual: 'missing' });
  } else {
    compareValue(summary.sampleCount, baselineStats.sampleCount, 'summary.sampleCount', '(global)', ctx);
    compareValue(summary.kinds, sortedRecord(baselineStats.kinds), 'summary.kinds', '(global)', ctx);
    compareValue(summary.stars, sortedStars(baselineStats.stars), 'summary.stars', '(global)', ctx);
  }
  let actualSamples = providedSamples;
  let actualVersions = providedVersions;
  if (!actualSamples) {
    const loaded = await loadDefaultSamples();
    actualSamples = loaded.samples;
    actualVersions ??= loaded.versions;
  }
  if (!actualVersions) {
    actualVersions = providedSamples !== null
      ? { ...defaultVersions(), data: header?.versions?.data ?? DATASET_VERSION }
      : defaultVersions();
  }
  const storedVersions = header && isPlainObject(header.versions) ? header.versions : null;
  if (storedVersions) {
    if (storedVersions.data !== actualVersions.data) {
      addFailure(ctx, '(global)', 'versions.data', 'version-mismatch', {
        expected: storedVersions.data, actual: actualVersions.data,
      });
    }
    for (const field of ['app', 'engine', 'node']) {
      if (storedVersions[field] !== actualVersions[field]) {
        if (field === 'node' || field === 'app' || field === 'engine') {
          warnings.push({
            field: `versions.${field}`, before: storedVersions[field], after: actualVersions[field],
            message: '运行环境或应用版本与捕获时不同，仅提示',
          });
        }
      }
    }
  }
  const source = providedSource === null
    ? sourceTreeInfo() : { fingerprint: providedSource, fileCount: null };
  if (header && header.sourceFingerprint !== undefined && header.sourceFingerprint !== source.fingerprint) {
    warnings.push({
      field: 'sourceFingerprint', before: header.sourceFingerprint, after: source.fingerprint,
      message: '相关工作树源码（含未跟踪）已变化；仅提示，不阻止 R1/R2 复查',
    });
  }
  const seen = new Set();
  const actualKeys = new Set();
  const hashes = [];
  const actualStats = createStarStats();
  let baselineFd = null;
  if (index.size > 0) baselineFd = openSync(file, 'r');
  let lineNo = 0;
  try {
    for (const sample of actualSamples) {
      lineNo += 1;
      const key = typeof sample?.key === 'string' && sample.key ? sample.key : `(actual line ${lineNo})`;
      if (validateInto(ctx, sample, key)) continue;
      if (actualKeys.has(sample.key)) {
        addFailure(ctx, sample.key, 'key', 'duplicate-key', { expected: 'unique', actual: 'duplicate in actual' });
        continue;
      }
      actualKeys.add(sample.key);
      recordStats(actualStats, sample);
      hashes.push(sampleInputHash(sample));
      const entry = index.get(sample.key);
      if (!entry) {
        addFailure(ctx, sample.key, '(sample)', 'extra', { expected: 'missing', actual: 'present' });
        continue;
      }
      seen.add(sample.key);
      let expected;
      try {
        expected = JSON.parse(readLineAt(baselineFd, entry.offset, entry.length)).sample;
      } catch (error) {
        addFailure(ctx, sample.key, '(sample)', 'invalid-baseline-line', { message: error.message });
        continue;
      }
      compareSamplesInto(ctx, sample.key, expected, sample);
    }
  } finally {
    if (baselineFd !== null) closeSync(baselineFd);
  }
  for (const key of index.keys()) {
    if (!seen.has(key)) {
      addFailure(ctx, key, '(sample)', 'missing', { expected: 'present', actual: 'missing' });
    }
  }
  const actualInputFingerprint = combineInputHashes(hashes);
  if (summary) {
    if (summary.inputFingerprint !== actualInputFingerprint) {
      addFailure(ctx, '(input)', 'inputFingerprint', 'fingerprint-mismatch', {
        expected: summary.inputFingerprint, actual: actualInputFingerprint,
      });
    }
  }
  return {
    ok: ctx.failures.length === 0,
    file,
    failures: ctx.failures,
    omitted: ctx.omitted,
    warnings,
    versions: { baseline: storedVersions, current: actualVersions },
    sourceFingerprint: { baseline: header?.sourceFingerprint ?? null, current: source.fingerprint },
    inputFingerprint: { baseline: summary?.inputFingerprint ?? null, current: actualInputFingerprint },
    sampleCount: { baseline: index.size, current: actualKeys.size },
    stars: {
      baseline: sortedStars(baselineStats.stars), current: sortedStars(actualStats.stars),
    },
  };
}

export function parseCliArgs(argv) {
  if (!Array.isArray(argv) || argv.length !== 2) {
    throw new Error('用法: node src/tools/check-dispatch-results.mjs --capture <file> | --check <file>');
  }
  const [action, file] = argv;
  if (action !== '--capture' && action !== '--check') {
    throw new Error(`未知参数: ${action}（仅支持 --capture <file> 或 --check <file>）`);
  }
  if (typeof file !== 'string' || file.length === 0) throw new Error('缺少基线文件路径');
  return { action, file };
}

export async function main(argv = process.argv.slice(2)) {
  const { action, file } = parseCliArgs(argv);
  if (action === '--capture') {
    const report = await captureBaseline(file);
    console.log(JSON.stringify({ action, ok: true, ...report }, null, 2));
    return 0;
  }
  const report = await checkBaseline(file);
  console.log(JSON.stringify({ action, ...report }, null, 2));
  return report.ok ? 0 : 1;
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (invokedPath === import.meta.url) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error?.stack ?? String(error));
    process.exitCode = 1;
  }
}
