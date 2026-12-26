import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  captureBaseline, checkBaseline, compareSampleSets, computeInputFingerprint,
  fingerprintSourceTree, parseCliArgs, validateSample,
} from '../src/tools/check-dispatch-results.mjs';

const tempDir = t => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'dispatch-results-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
};

const versions = {
  app: '0.0.0-test', engine: '1.2.3-test', data: 'test-data', node: process.version,
};

const baseOutput = () => ({
  status: 'ok',
  summary: { totalDamage: 100, dps: 50.5, hits: 3, label: '普通' },
  executions: [
    { id: 'primary', singleDamage: 60, total: 60, hits: 2 },
    { id: 'extra', singleDamage: 40, total: 40, hits: 1 },
  ],
  skillOutput: null,
  nested: { threshold: 0.5, tiers: [{ id: 'low', damage: 10 }, { id: 'high', damage: 20 }] },
});

const makeSample = (key, output = baseOutput(), {
  stars = 6, kind = 'skill', input = { enemy: { defense: 0, resistance: 0 }, skill: { id: 'sk3' } },
} = {}) => ({ key, stars, kind, input, output });

test('同输入复跑零差异，按段标识对齐不因顺序变化误报', () => {
  const expected = [makeSample('6/sk3/L10')];
  assert.equal(compareSampleSets(expected, structuredClone(expected)).ok, true);
  const reordered = structuredClone(expected);
  reordered[0].output.executions.reverse();
  reordered[0].output.nested.tiers.reverse();
  const report = compareSampleSets(expected, reordered);
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  assert.deepEqual(report.failures, []);
});

test('总伤相同但段值不同会报告样本键与段字段并返回失败', () => {
  const expected = makeSample('6/sk3/L10');
  const actual = structuredClone(expected);
  actual.output.executions[0].singleDamage = 55;
  actual.output.executions[0].total = 55;
  actual.output.executions[1].singleDamage = 45;
  actual.output.executions[1].total = 45;
  const report = compareSampleSets([expected], [actual]);
  assert.equal(report.ok, false);
  const fields = report.failures.map(failure => failure.field);
  assert.ok(fields.includes('output.executions[id=primary].singleDamage'));
  assert.ok(fields.includes('output.executions[id=primary].total'));
  assert.ok(fields.includes('output.executions[id=extra].singleDamage'));
  assert.ok(report.failures.every(failure => failure.key === '6/sk3/L10'));
});

test('样本缺失、多出与重复键均失败', () => {
  const a = makeSample('a');
  const b = makeSample('b');
  const c = makeSample('c');
  const report = compareSampleSets([a, b], [a, c, structuredClone(a)]);
  assert.equal(report.ok, false);
  assert.ok(report.failures.some(failure => failure.key === 'b' && failure.reason === 'missing'));
  assert.ok(report.failures.some(failure => failure.key === 'c' && failure.reason === 'extra'));
  assert.ok(report.failures.some(failure => failure.key === 'a' && failure.reason === 'duplicate-key'));
  const duplicateBaseline = compareSampleSets([a, structuredClone(a)], [a]);
  assert.equal(duplicateBaseline.ok, false);
  assert.ok(duplicateBaseline.failures.some(failure => failure.key === 'a' && failure.field === 'key'));
});

test('空值变零、离散字段和整数精确比较', () => {
  const expected = makeSample('a');
  expected.output.skillOutput = null;
  const nullToZero = structuredClone(expected);
  nullToZero.output.skillOutput = 0;
  const report = compareSampleSets([expected], [nullToZero]);
  assert.equal(report.ok, false);
  assert.ok(report.failures.some(failure => failure.key === 'a' && failure.field === 'output.skillOutput'));

  const discrete = structuredClone(expected);
  discrete.output.summary.hits = 4;
  discrete.output.status = 'zero';
  discrete.output.summary.label = '其它';
  const discreteReport = compareSampleSets([expected], [discrete]);
  assert.equal(discreteReport.ok, false);
  const fields = new Set(discreteReport.failures.map(failure => failure.field));
  assert.ok(fields.has('output.summary.hits'));
  assert.ok(fields.has('output.status'));
  assert.ok(fields.has('output.summary.label'));
  assert.ok(discreteReport.failures.find(failure => failure.field === 'output.summary.hits').reason === 'integer');

  const integerDrift = structuredClone(expected);
  integerDrift.output.summary.hits = 3.0000000001;
  const driftReport = compareSampleSets([expected], [integerDrift]);
  assert.equal(driftReport.ok, false);
  assert.ok(driftReport.failures.some(failure => failure.field === 'output.summary.hits' && failure.reason === 'integer'));
});

test('有限浮点按 abs 或 rel 1e-9 比较，越界失败', () => {
  const expected = makeSample('a');
  expected.output.nested.threshold = 0.5;
  expected.output.summary.dps = 1e12 + 0.5;
  const within = structuredClone(expected);
  within.output.nested.threshold = 0.5 + 5e-10;
  within.output.summary.dps += 500;
  assert.equal(compareSampleSets([expected], [within]).ok, true);
  const beyondAbs = structuredClone(expected);
  beyondAbs.output.nested.threshold = 0.5 + 2e-9;
  const absReport = compareSampleSets([expected], [beyondAbs]);
  assert.equal(absReport.ok, false);
  assert.ok(absReport.failures.some(failure => failure.field === 'output.nested.threshold' && failure.reason === 'tolerance'));
  const beyondRel = structuredClone(expected);
  beyondRel.output.summary.dps += 2000;
  const relReport = compareSampleSets([expected], [beyondRel]);
  assert.equal(relReport.ok, false);
  assert.ok(relReport.failures.some(failure => failure.field === 'output.summary.dps' && failure.reason === 'tolerance'));
});

test('非有限值在序列化前和比较时均失败', async t => {
  const nonFinite = makeSample('a');
  nonFinite.output.summary.dps = Infinity;
  assert.throws(() => validateSample(nonFinite), error => error.reason === 'non-finite'
    && error.field === 'output.summary.dps');
  const report = compareSampleSets([makeSample('a')], [nonFinite]);
  assert.equal(report.ok, false);
  assert.ok(report.failures.some(failure => failure.key === 'a'
    && failure.field === 'output.summary.dps' && failure.reason === 'non-finite'));
  const dir = tempDir(t);
  const file = path.join(dir, 'bad.jsonl');
  const good = makeSample('good');
  const bad = makeSample('bad');
  bad.output.summary.dps = NaN;
  await assert.rejects(
    captureBaseline(file, { samples: [good, bad], versions, sourceFingerprint: 'source' }),
    /非有限/,
  );
  assert.equal(existsSync(file), false);
});

test('capture/check 记录版本、指纹、逐星级统计且 wx 不覆盖', async t => {
  const dir = tempDir(t);
  const file = path.join(dir, 'baseline.jsonl');
  const samples = [
    makeSample('6/sk3/L10', baseOutput(), { stars: 6, kind: 'skill' }),
    makeSample('6/normal/L1', baseOutput(), { stars: 6, kind: 'normal' }),
    makeSample('5/sk1/L7', baseOutput(), { stars: 5, kind: 'skill' }),
  ];
  const captured = await captureBaseline(file, { samples, versions, sourceFingerprint: 'source-a' });
  assert.equal(captured.sampleCount, 3);
  assert.equal(captured.inputFingerprint.length, 64);
  const lines = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(lines[0].type, 'header');
  assert.deepEqual(lines[0].versions, versions);
  assert.equal(lines[0].sourceFingerprint, 'source-a');
  assert.ok(lines[0].commands.capture.includes('--capture'));
  const summary = lines.at(-1);
  assert.equal(summary.type, 'summary');
  assert.equal(summary.sampleCount, 3);
  assert.equal(summary.inputFingerprint, captured.inputFingerprint);
  assert.deepEqual(summary.kinds, { normal: 1, skill: 2 });
  assert.deepEqual(summary.stars, {
    5: { total: 1, kinds: { skill: 1 } },
    6: { total: 2, kinds: { normal: 1, skill: 1 } },
  });
  assert.equal(computeInputFingerprint(samples), captured.inputFingerprint);
  assert.equal(computeInputFingerprint([...samples].reverse()), captured.inputFingerprint);

  const before = readFileSync(file, 'utf8');
  await assert.rejects(
    captureBaseline(file, { samples, versions, sourceFingerprint: 'source-a' }),
    /拒绝覆盖/,
  );
  assert.equal(readFileSync(file, 'utf8'), before);

  const passed = await checkBaseline(file, { samples: [...samples].reverse(), versions, sourceFingerprint: 'source-a' });
  assert.equal(passed.ok, true, JSON.stringify(passed.failures));
  assert.deepEqual(passed.failures, []);
  assert.deepEqual(passed.warnings, []);
  assert.deepEqual(passed.stars.baseline, summary.stars);
});

test('check 报告逐样本字段差异、缺行与输入指纹变化', async t => {
  const dir = tempDir(t);
  const file = path.join(dir, 'baseline.jsonl');
  const samples = [
    makeSample('6/sk3/L10'),
    makeSample('6/normal/L1', baseOutput(), { kind: 'normal' }),
  ];
  await captureBaseline(file, { samples, versions, sourceFingerprint: 'source-a' });

  const changed = structuredClone(samples);
  changed[0].output.executions[0].singleDamage += 5;
  const changedReport = await checkBaseline(file, { samples: changed, versions, sourceFingerprint: 'source-a' });
  assert.equal(changedReport.ok, false);
  assert.ok(changedReport.failures.some(failure => failure.key === '6/sk3/L10'
    && failure.field === 'output.executions[id=primary].singleDamage'));

  const missing = await checkBaseline(file, { samples: samples.slice(1), versions, sourceFingerprint: 'source-a' });
  assert.equal(missing.ok, false);
  assert.ok(missing.failures.some(failure => failure.key === '6/sk3/L10' && failure.reason === 'missing'));

  const inputChanged = structuredClone(samples);
  inputChanged[0].input.enemy.defense = 500;
  const inputReport = await checkBaseline(file, { samples: inputChanged, versions, sourceFingerprint: 'source-a' });
  assert.equal(inputReport.ok, false);
  assert.ok(inputReport.failures.some(failure => failure.key === '6/sk3/L10'
    && failure.field === 'input.enemy.defense'));
  assert.ok(inputReport.failures.some(failure => failure.field === 'inputFingerprint'));
});

test('源码变化仅提示不阻止复查，数据版本不符失败', async t => {
  const dir = tempDir(t);
  const file = path.join(dir, 'baseline.jsonl');
  const samples = [makeSample('a')];
  await captureBaseline(file, { samples, versions, sourceFingerprint: 'source-a' });

  const sourceChanged = await checkBaseline(file, { samples, versions, sourceFingerprint: 'source-b' });
  assert.equal(sourceChanged.ok, true, JSON.stringify(sourceChanged.failures));
  assert.ok(sourceChanged.warnings.some(warning => warning.field === 'sourceFingerprint'));

  const dataChanged = await checkBaseline(file, {
    samples, versions: { ...versions, data: 'other-data' }, sourceFingerprint: 'source-a',
  });
  assert.equal(dataChanged.ok, false);
  assert.ok(dataChanged.failures.some(failure => failure.field === 'versions.data'));
});

test('相关工作树源码指纹包含未跟踪文件与内容变化', t => {
  const root = tempDir(t);
  const runtime = path.join(root, 'src', 'runtime');
  mkdirSync(runtime, { recursive: true });
  writeFileSync(path.join(runtime, 'a.js'), 'export const a = 1;\n');
  const initial = fingerprintSourceTree(root);
  writeFileSync(path.join(runtime, 'untracked.mjs'), 'export const untracked = true;\n');
  const withUntracked = fingerprintSourceTree(root);
  assert.notEqual(withUntracked, initial);
  writeFileSync(path.join(runtime, 'a.js'), 'export const a = 2;\n');
  assert.notEqual(fingerprintSourceTree(root), withUntracked);
});

test('CLI 参数只接受 --capture/--check 与文件路径', () => {
  assert.deepEqual(parseCliArgs(['--capture', 'a.jsonl']), { action: '--capture', file: 'a.jsonl' });
  assert.deepEqual(parseCliArgs(['--check', 'a.jsonl']), { action: '--check', file: 'a.jsonl' });
  assert.throws(() => parseCliArgs(['--capture']));
  assert.throws(() => parseCliArgs(['--other', 'a.jsonl']));
  assert.throws(() => parseCliArgs(['--capture', '']));
  assert.throws(() => parseCliArgs(['--capture', 'a', 'b']));
});
