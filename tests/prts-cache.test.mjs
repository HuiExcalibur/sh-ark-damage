import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  PRTS_CACHE_FILES,
  PRTS_CACHE_SCHEMA,
  replaceCacheDirectory,
  resolvePageTitle,
  syncPrtsCache,
  validatePrtsCacheDir,
} from '../src/tools/prts-cache.mjs';
import { runSync } from '../src/tools/sync-prts-data.mjs';

function tempDir(t, prefix = 'prts-cache-') {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

function operatorRow(id, page, idx = 1) {
  return {
    id,
    page,
    rarity: '5',
    profession: '近卫',
    sub: '无畏者',
    position: '近战位',
    idx: String(idx),
    atk: '100',
    hp: '1000',
    def: '100',
    res: '0',
    atkSpeed: '1.2s',
    trust: '0,0,0',
    potential: '`',
    reDeploy: '70s',
    cost: '10',
    block: '2',
  };
}

function moduleRow(page, type = 'TEST-X') {
  return {
    page,
    name: '测试模组',
    type,
    hp: '0;0;0',
    atk: '1;2;3',
    def: '0;0;0',
    res: '0;0;0',
    time: '0;0;0',
    cost: '0;0;0',
    block: '0;0;0',
    atkspd: '0;0;0',
    traitadd: 'no',
    lv: '50',
    other: ';;;;',
    moduleN: '1',
    cond: '',
    trait: '测试特性',
    talent2: '测试天赋二',
    talent3: '测试天赋三',
  };
}

function createPrtsMock(initialFixture) {
  let fixture = initialFixture;
  const calls = [];
  let onCall = null;
  const fetchImpl = async (url, init = {}) => {
    const body = init.body instanceof URLSearchParams ? init.body : new URLSearchParams(init.body);
    const params = Object.fromEntries(body.entries());
    calls.push(params);
    if (onCall) {
      const outcome = onCall(params, calls.length);
      if (outcome instanceof Error) throw outcome;
      if (outcome !== undefined) return jsonResponse(outcome);
    }
    if (params.action === 'cargoquery') {
      const allRows = params.tables === 'chara,chara_data' ? fixture.operators : fixture.modules;
      const limit = Number(params.limit ?? 500);
      const offset = Number(params.offset ?? 0);
      const rows = allRows.slice(offset, offset + limit);
      return jsonResponse({ cargoquery: rows.map((row) => ({ title: row })) });
    }
    if (params.action !== 'query') throw new Error(`意外的请求动作：${params.action}`);
    const titles = String(params.titles ?? '').split('|').filter(Boolean);
    const withContent = String(params.rvprop ?? '').includes('content');
    const normalizedMap = fixture.normalized ?? {};
    const redirectsMap = fixture.redirects ?? {};
    const pageDefs = fixture.pages ?? {};
    const normalized = [];
    const redirects = [];
    const finals = [];
    for (const title of titles) {
      let current = title;
      const seen = new Set();
      for (let depth = 0; depth < 16; depth += 1) {
        if (seen.has(current)) throw new Error(`标题映射循环：${title}`);
        seen.add(current);
        if (Object.hasOwn(normalizedMap, current)) {
          const to = normalizedMap[current];
          normalized.push({ from: current, to });
          current = to;
          continue;
        }
        if (Object.hasOwn(redirectsMap, current)) {
          const to = redirectsMap[current];
          redirects.push({ from: current, to });
          current = to;
          continue;
        }
        break;
      }
      finals.push(current);
    }
    const pages = new Map();
    for (const title of finals) {
      if (pages.has(title)) continue;
      const def = pageDefs[title];
      if (!def) {
        pages.set(title, { title, missing: true });
        continue;
      }
      if (def.missing) {
        pages.set(title, { title, missing: true });
        continue;
      }
      if (def.invalid) {
        pages.set(title, { title, invalid: true });
        continue;
      }
      const revision = {
        revid: def.revid,
        timestamp: def.timestamp ?? '2030-01-01T00:00:00Z',
      };
      if (withContent) revision.slots = { main: { content: def.content ?? '' } };
      pages.set(title, { title, revisions: [revision] });
    }
    return jsonResponse({
      query: {
        ...(normalized.length ? { normalized } : {}),
        ...(redirects.length ? { redirects } : {}),
        pages: [...pages.values()],
      },
    });
  };
  return {
    calls,
    fetchImpl,
    setFixture(next) {
      fixture = next;
    },
    setOnCall(handler) {
      onCall = handler;
    },
  };
}

function readCacheJson(cacheDir, key) {
  return JSON.parse(readFileSync(path.join(cacheDir, PRTS_CACHE_FILES[key]), 'utf8'));
}

const noSleep = async () => {};

async function seedCache(cacheDir, fixture) {
  const api = createPrtsMock(fixture);
  await syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    sleep: noSleep,
    log: () => {},
    now: () => new Date('2030-01-01T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  });
}

function readCacheFiles(cacheDir) {
  return Object.fromEntries(Object.values(PRTS_CACHE_FILES).map((name) =>
    [name, readFileSync(path.join(cacheDir, name), 'utf8')]));
}

function assertCacheUnchanged(cacheDir, expected) {
  for (const [name, content] of Object.entries(expected)) {
    assert.equal(readFileSync(path.join(cacheDir, name), 'utf8'), content);
  }
}

test('--cache-only --refresh 收集三个原始缓存与元信息，保留其他缓存文件且不写正式源文件', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  mkdirSync(path.join(cacheDir, 'extra'), { recursive: true });
  writeFileSync(path.join(cacheDir, 'keep.txt'), 'keep-me', 'utf8');
  writeFileSync(path.join(cacheDir, 'extra', 'note.txt'), 'note-me', 'utf8');
  const api = createPrtsMock({
    operators: [operatorRow('char_1', 'Alpha', 1), operatorRow('char_2', 'Beta_Alias', 2)],
    modules: [moduleRow('Alpha'), moduleRow('Beta_Alias')],
    redirects: { Beta_Alias: 'Beta' },
    pages: {
      Alpha: { revid: 10, content: 'Alpha text' },
      Beta: { revid: 20, content: 'Beta text' },
    },
  });
  const result = await runSync(['--cache-only', '--refresh'], {
    root,
    cacheDir,
    fetchImpl: api.fetchImpl,
    sleep: async () => {},
    log: () => {},
    now: () => new Date('2030-01-02T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  });
  assert.equal(result.fetchedAt, '2030-01-02');
  const operators = readCacheJson(cacheDir, 'operators');
  const modules = readCacheJson(cacheDir, 'modules');
  const pages = readCacheJson(cacheDir, 'pages');
  const snapshot = readCacheJson(cacheDir, 'snapshot');
  assert.equal(operators.length, 2);
  assert.equal(modules.length, 2);
  assert.equal(pages.pages.Alpha.wikitext, 'Alpha text');
  assert.equal(pages.pages.Beta.wikitext, 'Beta text');
  assert.equal(pages.pages.Beta.revid, 20);
  assert.equal(pages.redirects.Beta_Alias, 'Beta');
  assert.deepEqual(snapshot, {
    schema: PRTS_CACHE_SCHEMA,
    fetchedAt: '2030-01-02',
    operatorCount: 2,
    moduleCount: 2,
    cachedPages: 2,
  });
  assert.equal(readFileSync(path.join(cacheDir, 'keep.txt'), 'utf8'), 'keep-me');
  assert.equal(readFileSync(path.join(cacheDir, 'extra', 'note.txt'), 'utf8'), 'note-me');
  assert.equal(existsSync(path.join(root, 'src', 'runtime', 'data', 'prts-operators.js')), false);
  assert.equal(existsSync(path.join(root, 'src', 'tools', 'source', 'prts-intrinsics.js')), false);
  assert.equal(existsSync(path.join(root, 'reports', 'intrinsic-data-report.md')), false);
  const pageCalls = api.calls.filter((call) => call.action === 'query');
  assert.equal(pageCalls.length, 1);
  assert.ok(pageCalls[0].rvprop.includes('content'));
  assert.deepEqual(pageCalls[0].titles.split('|').sort(), ['Alpha', 'Beta_Alias']);
});

test('--incremental 刷新 Cargo，并按页面 revid 只下载新增与变更页全文', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(path.join(cacheDir, 'keep.txt'), 'keep', 'utf8');
  const api = createPrtsMock({
    operators: [operatorRow('char_1', 'Alpha', 1), operatorRow('char_2', 'Beta_Alias', 2)],
    modules: [moduleRow('Alpha'), moduleRow('Beta_Alias')],
    redirects: { Beta_Alias: 'Beta' },
    pages: {
      Alpha: { revid: 10, content: 'Alpha v1' },
      Beta: { revid: 20, content: 'Beta v1' },
    },
  });
  const first = await syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    sleep: async () => {},
    log: () => {},
    now: () => new Date('2030-01-01T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  });
  assert.equal(first.pagesFetched, 2);
  api.calls.length = 0;
  api.setFixture({
    operators: [
      operatorRow('char_1', 'Alpha', 1),
      operatorRow('char_2', 'Beta_Alias', 2),
      operatorRow('char_3', 'Gamma', 3),
    ],
    modules: [moduleRow('Alpha'), moduleRow('Beta_Alias'), moduleRow('Gamma')],
    redirects: { Beta_Alias: 'Beta' },
    pages: {
      Alpha: { revid: 10, content: 'Alpha v1' },
      Beta: { revid: 21, content: 'Beta v2' },
      Gamma: { revid: 30, content: 'Gamma v1' },
    },
  });
  const second = await syncPrtsCache({
    cacheDir,
    incremental: true,
    fetchImpl: api.fetchImpl,
    sleep: async () => {},
    log: () => {},
    now: () => new Date('2030-01-03T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  });
  assert.equal(second.fetchedAt, '2030-01-03');
  assert.equal(api.calls.filter((call) => call.action === 'cargoquery').length, 2);
  const queryCalls = api.calls.filter((call) => call.action === 'query');
  const metaCalls = queryCalls.filter((call) => !String(call.rvprop).includes('content'));
  const contentCalls = queryCalls.filter((call) => String(call.rvprop).includes('content'));
  assert.equal(metaCalls.length, 1);
  assert.ok(metaCalls[0].rvprop.includes('ids'));
  assert.equal(contentCalls.length, 1);
  assert.deepEqual(contentCalls[0].titles.split('|').sort(), ['Beta', 'Gamma']);
  const operators = readCacheJson(cacheDir, 'operators');
  const modules = readCacheJson(cacheDir, 'modules');
  const pages = readCacheJson(cacheDir, 'pages');
  const snapshot = readCacheJson(cacheDir, 'snapshot');
  assert.equal(operators.length, 3);
  assert.equal(modules.length, 3);
  assert.equal(pages.pages.Alpha.wikitext, 'Alpha v1');
  assert.equal(pages.pages.Alpha.revid, 10);
  assert.equal(pages.pages.Beta.wikitext, 'Beta v2');
  assert.equal(pages.pages.Beta.revid, 21);
  assert.equal(pages.pages.Gamma.wikitext, 'Gamma v1');
  assert.equal(pages.pages.Gamma.revid, 30);
  assert.equal(pages.redirects.Beta_Alias, 'Beta');
  assert.equal(snapshot.operatorCount, 3);
  assert.equal(snapshot.moduleCount, 3);
  assert.equal(snapshot.cachedPages, 3);
  assert.equal(readFileSync(path.join(cacheDir, 'keep.txt'), 'utf8'), 'keep');
});

test('增量遇到重定向目标缺失时失败并保留旧快照', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  const api = createPrtsMock({
    operators: [operatorRow('char_1', 'Alpha', 1), operatorRow('char_2', 'Beta_Alias', 2)],
    modules: [moduleRow('Alpha'), moduleRow('Beta_Alias')],
    redirects: { Beta_Alias: 'Beta' },
    pages: {
      Alpha: { revid: 10, content: 'Alpha v1' },
      Beta: { revid: 20, content: 'Beta v1' },
    },
  });
  await syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    sleep: async () => {},
    log: () => {},
    now: () => new Date('2030-01-01T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  });
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(path.join(cacheDir, 'keep.txt'), 'keep', 'utf8');
  const oldOperators = readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.operators), 'utf8');
  const oldModules = readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.modules), 'utf8');
  const oldPages = readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.pages), 'utf8');
  const oldSnapshot = readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.snapshot), 'utf8');
  api.setFixture({
    operators: [operatorRow('char_1', 'Alpha', 1), operatorRow('char_2', 'Beta_Alias', 2)],
    modules: [moduleRow('Alpha'), moduleRow('Beta_Alias')],
    redirects: { Beta_Alias: 'MissingTarget' },
    pages: {
      Alpha: { revid: 10, content: 'Alpha v1' },
    },
  });
  await assert.rejects(syncPrtsCache({
    cacheDir,
    incremental: true,
    fetchImpl: api.fetchImpl,
    sleep: async () => {},
    log: () => {},
    now: () => new Date('2030-01-03T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  }), /缺失/);
  assert.equal(readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.operators), 'utf8'), oldOperators);
  assert.equal(readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.modules), 'utf8'), oldModules);
  assert.equal(readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.pages), 'utf8'), oldPages);
  assert.equal(readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.snapshot), 'utf8'), oldSnapshot);
  assert.equal(readFileSync(path.join(cacheDir, 'keep.txt'), 'utf8'), 'keep');
  assert.deepEqual(readdirSync(path.dirname(cacheDir)), ['prts']);
});

test('抓取中断或失败不污染旧快照并清理暂存目录', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  const api = createPrtsMock({
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha')],
    pages: {
      Alpha: { revid: 10, content: 'Alpha v1' },
    },
  });
  await syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    sleep: async () => {},
    log: () => {},
    now: () => new Date('2030-01-01T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  });
  writeFileSync(path.join(cacheDir, 'keep.txt'), 'keep', 'utf8');
  const oldPages = readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.pages), 'utf8');
  const oldSnapshot = readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.snapshot), 'utf8');
  api.setFixture({
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha')],
    pages: {
      Alpha: { revid: 11, content: 'Alpha v2' },
    },
  });
  api.setOnCall((params) => {
    if (params.action === 'query') return new Error('网络中断');
    return undefined;
  });
  await assert.rejects(syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    sleep: async () => {},
    log: () => {},
    now: () => new Date('2030-01-03T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  }), /网络中断/);
  assert.equal(readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.pages), 'utf8'), oldPages);
  assert.equal(readFileSync(path.join(cacheDir, PRTS_CACHE_FILES.snapshot), 'utf8'), oldSnapshot);
  assert.equal(readFileSync(path.join(cacheDir, 'keep.txt'), 'utf8'), 'keep');
  assert.deepEqual(readdirSync(path.dirname(cacheDir)), ['prts']);
});

test('提交替换失败时恢复旧缓存目录，成功后移除备份', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, 'prts');
  const stagingDir = path.join(root, 'staging');
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(stagingDir, { recursive: true });
  writeFileSync(path.join(cacheDir, 'a.txt'), 'old', 'utf8');
  writeFileSync(path.join(stagingDir, 'a.txt'), 'new', 'utf8');
  await assert.rejects(replaceCacheDirectory({
    cacheDir,
    stagingDir,
    randomId: () => 'test',
    renameImpl: async (from, to) => {
      if (from === stagingDir) throw new Error('替换失败');
      return fs.rename(from, to);
    },
  }), /替换失败/);
  assert.equal(readFileSync(path.join(cacheDir, 'a.txt'), 'utf8'), 'old');
  assert.equal(existsSync(stagingDir), true);
  assert.deepEqual(readdirSync(root).sort(), ['prts', 'staging']);
  await replaceCacheDirectory({ cacheDir, stagingDir, randomId: () => 'ok' });
  assert.equal(readFileSync(path.join(cacheDir, 'a.txt'), 'utf8'), 'new');
  assert.deepEqual(readdirSync(root), ['prts']);
});

test('缓存完整时默认模式不联网并保留元信息与其他文件', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  const api = createPrtsMock({
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha')],
    pages: {
      Alpha: { revid: 10, content: 'Alpha v1' },
    },
  });
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(path.join(cacheDir, 'keep.txt'), 'keep', 'utf8');
  await syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    sleep: async () => {},
    log: () => {},
    now: () => new Date('2030-01-01T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  });
  const snapshotPath = path.join(cacheDir, PRTS_CACHE_FILES.snapshot);
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  snapshot.skillCount = 7;
  writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  api.calls.length = 0;
  const result = await runSync(['--cache-only'], {
    root,
    cacheDir,
    fetchImpl: async () => {
      throw new Error('不应联网');
    },
    sleep: async () => {},
    log: () => {},
    now: () => new Date('2030-01-09T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  });
  assert.equal(api.calls.length, 0);
  assert.equal(result.fetchedAt, '2030-01-01');
  assert.equal(readCacheJson(cacheDir, 'snapshot').skillCount, 7);
  assert.equal(readFileSync(path.join(cacheDir, 'keep.txt'), 'utf8'), 'keep');
});

test('标题解析支持归一化与重定向链并拒绝循环', () => {
  const cache = {
    pages: {},
    normalized: { A: 'A b' },
    redirects: { 'A b': 'C' },
  };
  assert.equal(resolvePageTitle('A', cache), 'C');
  assert.throws(() => resolvePageTitle('X', {
    pages: {},
    normalized: { X: 'Y' },
    redirects: { Y: 'X' },
  }), /重定向循环/);
});

test('缓存校验检查 snapshot moduleCount 的类型与数量', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  await seedCache(cacheDir, {
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha')],
    pages: { Alpha: { revid: 10, content: 'Alpha v1' } },
  });
  const snapshotPath = path.join(cacheDir, PRTS_CACHE_FILES.snapshot);
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  for (const bad of ['1', 2, -1, 1.5]) {
    writeFileSync(snapshotPath, JSON.stringify({ ...snapshot, moduleCount: bad }, null, 2) + '\n', 'utf8');
    await assert.rejects(
      validatePrtsCacheDir({ cacheDir, minOperators: 1, minModules: 1 }),
      /moduleCount/,
    );
  }
});

test('Cargo 后续页缺少 cargoquery 时失败并保留旧缓存', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  await seedCache(cacheDir, {
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha')],
    pages: { Alpha: { revid: 10, content: 'Alpha v1' } },
  });
  const before = readCacheFiles(cacheDir);
  const api = createPrtsMock({
    operators: [
      operatorRow('char_1', 'Alpha', 1),
      operatorRow('char_2', 'Beta', 2),
      operatorRow('char_3', 'Gamma', 3),
    ],
    modules: [moduleRow('Alpha'), moduleRow('Beta'), moduleRow('Gamma')],
    pages: {
      Alpha: { revid: 10, content: 'Alpha v1' },
      Beta: { revid: 20, content: 'Beta v1' },
      Gamma: { revid: 30, content: 'Gamma v1' },
    },
  });
  api.setOnCall((params) => {
    if (params.action === 'cargoquery' && params.tables === 'chara,chara_data' && params.offset === '2') {
      return {};
    }
    return undefined;
  });
  await assert.rejects(syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    cargoPageSize: 2,
    sleep: noSleep,
    log: () => {},
    now: () => new Date('2030-01-03T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  }), /cargoquery/);
  assertCacheUnchanged(cacheDir, before);
  assert.deepEqual(readdirSync(path.dirname(cacheDir)), ['prts']);
});

test('Cargo 重复 id 时失败并保留旧缓存', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  await seedCache(cacheDir, {
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha')],
    pages: { Alpha: { revid: 10, content: 'Alpha v1' } },
  });
  const before = readCacheFiles(cacheDir);
  const api = createPrtsMock({
    operators: [operatorRow('char_1', 'Alpha', 1), operatorRow('char_1', 'Beta', 2)],
    modules: [moduleRow('Alpha'), moduleRow('Beta')],
    pages: {
      Alpha: { revid: 10, content: 'Alpha v1' },
      Beta: { revid: 20, content: 'Beta v1' },
    },
  });
  await assert.rejects(syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    sleep: noSleep,
    log: () => {},
    now: () => new Date('2030-01-03T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  }), /干员表无效/);
  assertCacheUnchanged(cacheDir, before);
  assert.deepEqual(readdirSync(path.dirname(cacheDir)), ['prts']);
});

test('重定向后同一页出现重复干员身份时失败并保留旧缓存', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  await seedCache(cacheDir, {
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha')],
    pages: { Alpha: { revid: 10, content: 'Alpha v1' } },
  });
  const before = readCacheFiles(cacheDir);
  const api = createPrtsMock({
    operators: [operatorRow('char_1', 'Alpha', 1), operatorRow('char_2', 'Alpha_Alias', 2)],
    modules: [moduleRow('Alpha_Alias')],
    redirects: { Alpha_Alias: 'Alpha' },
    pages: { Alpha: { revid: 10, content: 'Alpha v1' } },
  });
  await assert.rejects(syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    sleep: noSleep,
    log: () => {},
    now: () => new Date('2030-01-03T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  }), /重复身份/);
  assertCacheUnchanged(cacheDir, before);
  assert.deepEqual(readdirSync(path.dirname(cacheDir)), ['prts']);
});

test('孤立模组未匹配干员时失败并保留旧缓存', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  await seedCache(cacheDir, {
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha')],
    pages: { Alpha: { revid: 10, content: 'Alpha v1' } },
  });
  const before = readCacheFiles(cacheDir);
  const api = createPrtsMock({
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha'), moduleRow('Ghost')],
    pages: { Alpha: { revid: 10, content: 'Alpha v1' } },
  });
  await assert.rejects(syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    sleep: noSleep,
    log: () => {},
    now: () => new Date('2030-01-03T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  }), /模组未匹配到干员/);
  assertCacheUnchanged(cacheDir, before);
  assert.deepEqual(readdirSync(path.dirname(cacheDir)), ['prts']);
});

test('Cargo 抓取达到分页上限时不静默截断并保留旧缓存', async (t) => {
  const root = tempDir(t);
  const cacheDir = path.join(root, '.cache', 'prts');
  await seedCache(cacheDir, {
    operators: [operatorRow('char_1', 'Alpha', 1)],
    modules: [moduleRow('Alpha')],
    pages: { Alpha: { revid: 10, content: 'Alpha v1' } },
  });
  const before = readCacheFiles(cacheDir);
  const names = ['A1', 'A2', 'A3', 'A4', 'A5'];
  const api = createPrtsMock({
    operators: names.map((name, index) => operatorRow(`char_${index + 1}`, name, index + 1)),
    modules: names.map((name) => moduleRow(name)),
    pages: Object.fromEntries(names.map((name, index) => [name, {
      revid: 10 + index,
      content: `${name} v1`,
    }])),
  });
  await assert.rejects(syncPrtsCache({
    cacheDir,
    refresh: true,
    fetchImpl: api.fetchImpl,
    cargoPageSize: 2,
    cargoMaxOffset: 4,
    sleep: noSleep,
    log: () => {},
    now: () => new Date('2030-01-03T00:00:00Z'),
    retries: 1,
    minOperators: 1,
    minModules: 1,
  }), /分页上限/);
  assertCacheUnchanged(cacheDir, before);
  assert.deepEqual(readdirSync(path.dirname(cacheDir)), ['prts']);
});
