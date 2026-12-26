import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PRTS_OPERATORS, SKILL_FIELDS, SKILL_RULES, ZERO_RULES, TALENT_RULES, TALENT_CATALOG, MODULE_RULES,
  getActiveDatasetVersion, getActiveManifest, getDataGeneration, installDataPackage, onDataPackageChange,
} from '../src/runtime/data/active-data.js';
import { DATA_BASE_URL, loadDataVersion } from '../src/runtime/data/version-loader.js';
import {
  DATA_CONTRACT_VERSION, RUNTIME_CONTRACT_CAPABILITY, dataContractVersion, validateManifest,
} from '../src/runtime/data/data-package.js';
import { createInitialState } from '../src/runtime/state/defaults.js';
import { decodeShare, encodeState } from '../src/runtime/application/share.js';
import { datasetVersionFromToken, requestedDataVersion } from '../src/runtime/ui/data-version.js';
import { buildDataVersion, buildDataVersionFiles } from '../src/tools/build-data-version.mjs';
import { loadDataPackageSync, readDataPackageSync, verifyDataVersionsSync } from '../src/tools/node-data.mjs';
import { DATASET_VERSION } from '../src/runtime/data/versions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATASET = DATASET_VERSION;
const packageDirectory = path.join(ROOT, 'data', 'versions', DATASET);
const fileFetch = async url => {
  const target = fileURLToPath(new URL(url));
  return new Response(readFileSync(target));
};
const hash = value => createHash('sha256').update(value).digest('hex');
const LEGACY_CAPABILITIES = ['skill-rules-v1', 'passives-v3', 'module-mechanics-v1', 'direct-damage-v1'];

function writeFixturePackages(root, versions) {
  for (const version of versions) {
    const target = path.join(root, version);
    cpSync(packageDirectory, target, { recursive: true });
    const manifestPath = path.join(target, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.datasetVersion = version;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }
  writeFileSync(path.join(root, 'index.json'), JSON.stringify({
    schemaVersion: 1, defaultVersion: versions[0], versions,
  }, null, 2) + '\n', 'utf8');
}

test('普通打包拒绝覆盖，本地模式只更新未纳入 Git 的当前默认包', async t => {
  mkdirSync(path.join(ROOT, '.tmp'), { recursive: true });
  const root = mkdtempSync(path.join(ROOT, '.tmp', 'local-package-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root });
  git('init', '-q');
  const versions = path.join(root, 'data', 'versions');
  const target = path.join(versions, DATASET, 'skill-rules.json');
  const options = { root, local: true };
  writeFixturePackages(versions, ['2026-12-22.1', DATASET]);
  writeFileSync(target, 'old');
  await assert.rejects(buildDataVersion(options), /默认版本/);
  writeFixturePackages(versions, [DATASET, '2026-12-22.1']);
  writeFileSync(target, 'old');
  await assert.rejects(buildDataVersion({ root }), /已存在且内容不同/);
  assert.equal(readFileSync(target, 'utf8'), 'old');
  await buildDataVersion(options);
  assert.equal(readFileSync(target, 'utf8'), buildDataVersionFiles().texts.skillRules);
  git('add', '--', 'data/versions/' + DATASET + '/manifest.json');
  writeFileSync(target, 'protected');
  await assert.rejects(buildDataVersion(options), /Git/);
  assert.equal(readFileSync(target, 'utf8'), 'protected');
});

test('静态数据版本包与生成器输出一致，默认包通过 schema、大小和 SHA-256 校验', () => {
  const verified = verifyDataVersionsSync();
  assert.ok(verified.entries.some(entry => entry.version === DATASET && entry.compatible));
  assert.equal(verified.index.defaultVersion, DATASET);
  assert.deepEqual(verified.index.versions, [DATASET]);
  const built = buildDataVersionFiles();
  assert.deepEqual(JSON.parse(readFileSync(path.join(packageDirectory, 'manifest.json'), 'utf8')), built.manifest);
  for (const { path: filename, bytes, sha256 } of Object.values(built.manifest.files)) {
    const content = readFileSync(path.join(packageDirectory, filename));
    assert.equal(content.byteLength, bytes);
    assert.equal(hash(content), sha256);
  }
  assert.equal(PRTS_OPERATORS.length, 443);
  assert.equal(SKILL_FIELDS.size, 995);
  assert.equal(SKILL_RULES.size, 804);
  assert.equal(ZERO_RULES.size, 174);
  assert.equal(TALENT_RULES.size, 199);
  assert.equal(TALENT_CATALOG.size, 443);
  assert.equal(MODULE_RULES.size, 7);
});

test('manifest 声明实际能力与运行时契约，旧运行时不能加载需要新契约的数据包', () => {
  const { manifest } = buildDataVersionFiles();
  assert.equal(manifest.runtimeContractVersion, DATA_CONTRACT_VERSION);
  assert.ok(manifest.capabilities.includes(RUNTIME_CONTRACT_CAPABILITY));
  assert.ok(manifest.capabilities.includes('skill-rules-v1'));
  assert.ok(manifest.capabilities.includes('passives-v3'));
  assert.ok(manifest.capabilities.includes('module-mechanics-v1'));
  assert.ok(manifest.capabilities.includes('direct-damage-v1'));
  assert.throws(() => validateManifest(manifest, { supportedCapabilities: LEGACY_CAPABILITIES }),
    /运行时不支持数据包能力/);
  assert.throws(() => validateManifest({
    ...manifest,
    capabilities: manifest.capabilities.filter(item => item !== RUNTIME_CONTRACT_CAPABILITY),
  }), /缺少 runtime-contract-v2 能力声明/);
  assert.throws(() => validateManifest({ ...manifest, capabilities: [...manifest.capabilities, 'future-v1'] }),
    /运行时不支持数据包能力/);
  assert.throws(() => validateManifest({ ...manifest, runtimeContractVersion: 3 }, { supportedContracts: [1, 2] }),
    /运行时契约 v3/);

  const legacy = JSON.parse(readFileSync(path.join(packageDirectory, 'manifest.json'), 'utf8'));
  delete legacy.runtimeContractVersion;
  legacy.capabilities = legacy.capabilities.filter(item => item !== RUNTIME_CONTRACT_CAPABILITY);
  assert.deepEqual(legacy.capabilities, LEGACY_CAPABILITIES);
  assert.equal(dataContractVersion(legacy), 1);
  assert.equal(validateManifest(legacy, {
    supportedCapabilities: LEGACY_CAPABILITIES, supportedContracts: [1], engineVersion: legacy.engineVersion,
  }).datasetVersion, DATASET);
});

test('异步 loader 按指定版本加载并验证成功后替换活跃数据', async t => {
  t.after(() => loadDataPackageSync());
  const result = await loadDataVersion(DATASET, { baseUrl: DATA_BASE_URL, fetchImpl: fileFetch });
  assert.equal(result.version, DATASET);
  assert.equal(getActiveDatasetVersion(), DATASET);
  assert.equal(getActiveManifest().datasetVersion, DATASET);
  assert.equal(PRTS_OPERATORS.length, 443);
});

test('指定的数据版本不存在、文件被篡改或引擎不兼容时明确拒绝且不替换当前版本', async () => {
  const before = getActiveDatasetVersion();
  await assert.rejects(loadDataVersion('2099-01-01', { baseUrl: DATA_BASE_URL, fetchImpl: fileFetch }),
    /找不到数据版本 2099-01-01/);
  assert.equal(getActiveDatasetVersion(), before);

  const rulesPath = path.join(packageDirectory, 'skill-rules.json');
  const changed = Buffer.from(readFileSync(rulesPath));
  changed[0] ^= 1;
  await assert.rejects(loadDataVersion(DATASET, {
    baseUrl: DATA_BASE_URL,
    fetchImpl: async url => new URL(url).pathname.endsWith('/skill-rules.json')
      ? new Response(changed) : fileFetch(url),
  }), /SHA-256 不符/);
  assert.equal(getActiveDatasetVersion(), before);

  const manifest = JSON.parse(readFileSync(path.join(packageDirectory, 'manifest.json'), 'utf8'));
  manifest.engineCompatibility = { minVersion: '9.0.0', maxVersionExclusive: '9.1.0' };
  await assert.rejects(loadDataVersion(DATASET, {
    baseUrl: DATA_BASE_URL,
    fetchImpl: async url => new URL(url).pathname.endsWith('/manifest.json')
      ? new Response(JSON.stringify(manifest)) : fileFetch(url),
  }), /不兼容当前引擎/);
  assert.equal(getActiveDatasetVersion(), before);
});

test('回退模式：缺失版本改载索引默认版本并报告来源；严格模式继续拒绝', async t => {
  t.after(() => loadDataPackageSync());
  await assert.rejects(
    loadDataVersion('2026-12-18.2', { baseUrl: DATA_BASE_URL, fetchImpl: fileFetch }),
    /找不到数据版本 2026-12-18\.2/,
  );
  const missing = await loadDataVersion('2026-12-18.2', {
    baseUrl: DATA_BASE_URL, fetchImpl: fileFetch, fallbackToDefault: true,
  });
  assert.equal(missing.version, DATASET);
  assert.equal(missing.requestedVersion, '2026-12-18.2');
  assert.equal(missing.fallback, true);
  assert.equal(missing.fallbackFrom, '2026-12-18.2');
  assert.equal(getActiveDatasetVersion(), DATASET);

  const invalid = await loadDataVersion('../2026-12-18.2', {
    baseUrl: DATA_BASE_URL, fetchImpl: fileFetch, fallbackToDefault: true,
  });
  assert.equal(invalid.version, DATASET);
  assert.equal(invalid.fallback, true);
  assert.equal(invalid.fallbackFrom, '../2026-12-18.2');

  const present = await loadDataVersion(DATASET, {
    baseUrl: DATA_BASE_URL, fetchImpl: fileFetch, fallbackToDefault: true,
  });
  assert.equal(present.version, DATASET);
  assert.equal(present.fallback, false);
  assert.equal(present.fallbackFrom, null);
});

test('数据包先完整校验再提交，失败安装不留下半更新状态，监听器异常不阻断其他监听器', () => {
  const version = getActiveDatasetVersion();
  const generation = getDataGeneration();
  const manifest = getActiveManifest();
  const firstOperator = PRTS_OPERATORS[0];
  const skillRuleCount = SKILL_RULES.size;
  const talentRules = TALENT_RULES.get('char_4116_blkkgt');
  const validPassives = {
    ATTACK_PROCS: new Map(), DRONE_BLAST: {}, DRONE_TALENTS: new Map(), HP_RULES: new Map(),
    PASSIVES: new Map(), PASSIVES_V2: new Set(), PENETRATION: new Map(), PHYSICAL_BONUSES: new Map(),
    TALENT_RULES: new Map(), TALENT_TEMPLATES: new Map(), TALENT_CATALOG: new Map(),
  };
  const broken = {
    operators: [{ id: 'broken' }], snapshot: {}, skillFields: new Map(), skillFieldsMeta: {},
    skillRules: new Map(), zeroRules: new Map(), passives: validPassives,
    mechanics: { MODULE_RULES: new Map(), MODULE_TEMPLATES: null },
  };
  assert.throws(() => installDataPackage(broken, { datasetVersion: 'broken' }),
    /mechanics\.MODULE_TEMPLATES/);
  assert.equal(getActiveDatasetVersion(), version);
  assert.equal(getDataGeneration(), generation);
  assert.equal(getActiveManifest(), manifest);
  assert.equal(PRTS_OPERATORS[0], firstOperator);
  assert.equal(SKILL_RULES.size, skillRuleCount);
  assert.equal(TALENT_RULES.get('char_4116_blkkgt'), talentRules);

  let firstCalls = 0;
  let secondCalls = 0;
  const offFirst = onDataPackageChange(() => {
    firstCalls += 1;
    throw new Error('监听器失败');
  });
  const offSecond = onDataPackageChange(() => { secondCalls += 1; });
  const originalError = console.error;
  console.error = () => {};
  try {
    const { data, manifest: sameManifest } = readDataPackageSync();
    installDataPackage(data, sameManifest);
  } finally {
    console.error = originalError;
    offFirst();
    offSecond();
  }
  assert.equal(firstCalls, 1);
  assert.equal(secondCalls, 1);
  assert.equal(getDataGeneration(), generation + 1);
});

test('并发加载时最新请求胜出，较早请求完成后也不能覆盖已安装版本', async t => {
  mkdirSync(path.join(ROOT, '.tmp'), { recursive: true });
  const temp = mkdtempSync(path.join(ROOT, '.tmp', 'data-version-race-'));
  t.after(() => {
    loadDataPackageSync();
    rmSync(temp, { recursive: true, force: true });
  });
  writeFixturePackages(temp, ['fixture-a', 'fixture-b']);
  const baseUrl = pathToFileURL(`${temp}${path.sep}`);
  const delayedFetch = version => async url => {
    if (new URL(url).pathname.includes(`/${version}/`)) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    return fileFetch(url);
  };
  const first = loadDataVersion('fixture-a', { baseUrl, fetchImpl: delayedFetch('fixture-a') });
  const firstRejected = assert.rejects(first, error => error.code === 'STALE_DATA_LOAD');
  const second = loadDataVersion('fixture-b', { baseUrl, fetchImpl: delayedFetch('fixture-b') });
  assert.equal((await second).version, 'fixture-b');
  await firstRejected;
  assert.equal(getActiveDatasetVersion(), 'fixture-b');
});

test('多版本目录可显式切换，分享链接携带并还原指定的数据版本', async t => {
  mkdirSync(path.join(ROOT, '.tmp'), { recursive: true });
  const temp = mkdtempSync(path.join(ROOT, '.tmp', 'data-version-'));
  t.after(() => {
    loadDataPackageSync();
    rmSync(temp, { recursive: true, force: true });
  });
  const versions = ['fixture-a', 'fixture-b'];
  for (const version of versions) {
    const target = path.join(temp, version);
    cpSync(packageDirectory, target, { recursive: true });
    const manifestPath = path.join(target, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.datasetVersion = version;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }
  writeFileSync(path.join(temp, 'index.json'), JSON.stringify({
    schemaVersion: 1, defaultVersion: 'fixture-a', versions,
  }, null, 2) + '\n', 'utf8');
  const baseUrl = pathToFileURL(`${temp}${path.sep}`);

  await loadDataVersion('fixture-a', { baseUrl, fetchImpl: fileFetch });
  assert.equal(getActiveDatasetVersion(), 'fixture-a');
  const state = createInitialState();
  const token = encodeState(state);
  assert.equal(datasetVersionFromToken(token), 'fixture-a');
  assert.equal(requestedDataVersion({ hash: `#cfg=${token}`, search: '?data=fixture-b', stored: null }), 'fixture-a');
  assert.equal(requestedDataVersion({ hash: '', search: '?data=fixture-b', stored: token }), 'fixture-b');
  assert.equal(requestedDataVersion({ hash: '', search: '', stored: token }), 'fixture-a');
  const replay = decodeShare(token);
  assert.equal(replay.error, '');
  assert.equal(replay.notice, '');
  assert.deepEqual(replay.state, state);

  await loadDataVersion('fixture-b', { baseUrl, fetchImpl: fileFetch });
  assert.equal(getActiveDatasetVersion(), 'fixture-b');
  const moved = decodeShare(token);
  assert.equal(moved.state, null);
});
