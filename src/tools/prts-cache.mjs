/**
 * PRTS 原始缓存抓取、增量更新与安全替换（纯 Node，无第三方依赖）。
 *
 * 只维护三个原始缓存与元信息：
 *   - operators-cargo.json：干员 / 面板 Cargo 查询结果
 *   - modules-cargo.json：模组 Cargo 查询结果
 *   - pages-cache.json：干员页 wikitext、修订号与标题归一化 / 重定向映射
 *   - snapshot.json：抓取日期与数量元信息
 *
 * 抓取与校验都在同文件系统的暂存目录完成，完整校验通过后才替换缓存目录；
 * 缓存目录内其他文件会原样保留，失败时旧快照保持不变。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const PRTS_CACHE_SCHEMA = 'sh-ark-damage.prts-cache/v1';
export const PRTS_API_URL = 'https://prts.wiki/api.php';
export const PRTS_CACHE_FILES = Object.freeze({
  operators: 'operators-cargo.json',
  modules: 'modules-cargo.json',
  pages: 'pages-cache.json',
  snapshot: 'snapshot.json',
});

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) sh-ark-damage-research/1.0';
const PAGE_BATCH_SIZE = 20;
const CARGO_PAGE_SIZE = 500;
const CARGO_MAX_OFFSET = 5000;
const DEFAULT_RETRIES = 4;
const DEFAULT_MIN_OPERATORS = 1;
const DEFAULT_MIN_MODULES = 1;
const CACHE_REUSE_MIN_ROWS = 300;
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const OPERATOR_FIELDS = [
  'chara.charId=id', 'chara._pageName=page', 'chara.rarity=rarity', 'chara.profession=profession',
  'chara.subProfession=sub', 'chara.position=position', 'chara.charIndex=idx',
  'chara_data.atk=atk', 'chara_data.hp=hp', 'chara_data.def=def', 'chara_data.res=res',
  'chara_data.atkSpeed=atkSpeed', 'chara_data.trust=trust', 'chara_data.potential=potential',
  'chara_data.reDeploy=reDeploy', 'chara_data.cost=cost', 'chara_data.block=block',
].join(',');

const MODULE_FIELDS = [
  'char_mod._pageName=page', 'char_mod.name=name', 'char_mod.type=type', 'char_mod.hp=hp', 'char_mod.atk=atk',
  'char_mod.def=def', 'char_mod.res=res', 'char_mod.time=time', 'char_mod.cost=cost', 'char_mod.block=block',
  'char_mod.atkspd=atkspd', 'char_mod.traitadd=traitadd', 'char_mod.lv=lv', 'char_mod.other=other',
  'char_mod.charModuleN=moduleN', 'char_mod.cond=cond',
  'char_mod.trait=trait', 'char_mod.talent2=talent2', 'char_mod.talent3=talent3',
].join(',');

const OPERATOR_ROW_FIELDS = [
  'id', 'page', 'rarity', 'profession', 'sub', 'position', 'idx', 'atk', 'hp', 'def', 'res',
  'atkSpeed', 'trust', 'potential', 'reDeploy', 'cost', 'block',
];

const MODULE_ROW_FIELDS = [
  'page', 'name', 'type', 'hp', 'atk', 'def', 'res', 'time', 'cost', 'block', 'atkspd',
  'traitadd', 'lv', 'other', 'moduleN', 'cond', 'trait', 'talent2', 'talent3',
];

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isDateString = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isMissingFlag = (value) => value === true || value === '' || value === 1;

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function readOptionalJson(file) {
  let text;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, value: null, error: null };
    throw error;
  }
  try {
    return { exists: true, value: JSON.parse(text), error: null };
  } catch (error) {
    return { exists: true, value: null, error };
  }
}

function normalizePageCache(value) {
  if (!isPlainObject(value) || !isPlainObject(value.pages)) return null;
  return {
    pages: { ...value.pages },
    normalized: isPlainObject(value.normalized) ? { ...value.normalized } : {},
    redirects: isPlainObject(value.redirects) ? { ...value.redirects } : {},
  };
}

function hasStringFields(row, fields) {
  return fields.every((key) => typeof row[key] === 'string');
}

function validOperatorRows(rows) {
  if (!Array.isArray(rows)) return false;
  const ids = new Set();
  const pages = new Set();
  for (const row of rows) {
    if (!isPlainObject(row) || !hasStringFields(row, OPERATOR_ROW_FIELDS)) return false;
    const id = row.id.trim();
    const page = row.page.trim();
    if (id === '' || page === '') return false;
    if (ids.has(id) || pages.has(page)) return false;
    ids.add(id);
    pages.add(page);
  }
  return true;
}

function validModuleRows(rows) {
  if (!Array.isArray(rows)) return false;
  return rows.every((row) =>
    isPlainObject(row) && hasStringFields(row, MODULE_ROW_FIELDS) && row.page.trim() !== '');
}

async function readCacheState(cacheDir) {
  const [operatorsFile, modulesFile, pagesFile, snapshotFile] = await Promise.all([
    readOptionalJson(path.join(cacheDir, PRTS_CACHE_FILES.operators)),
    readOptionalJson(path.join(cacheDir, PRTS_CACHE_FILES.modules)),
    readOptionalJson(path.join(cacheDir, PRTS_CACHE_FILES.pages)),
    readOptionalJson(path.join(cacheDir, PRTS_CACHE_FILES.snapshot)),
  ]);
  return {
    operators: Array.isArray(operatorsFile.value) ? operatorsFile.value : null,
    modules: Array.isArray(modulesFile.value) ? modulesFile.value : null,
    pageCache: normalizePageCache(pagesFile.value),
    snapshot: isPlainObject(snapshotFile.value) ? snapshotFile.value : null,
  };
}

/** 取缓存中的页面条目，避免把对象原型属性当成标题命中。 */
export function getCachedPage(pageCache, title) {
  return pageCache && isPlainObject(pageCache.pages) && Object.hasOwn(pageCache.pages, title)
    ? pageCache.pages[title]
    : undefined;
}

/** 依次应用标题归一化与重定向，带循环与层数保护。 */
export function resolvePageTitle(title, pageCache) {
  const normalized = isPlainObject(pageCache?.normalized) ? pageCache.normalized : {};
  const redirects = isPlainObject(pageCache?.redirects) ? pageCache.redirects : {};
  let current = String(title ?? '');
  const seen = new Set();
  for (let depth = 0; depth <= 16; depth += 1) {
    if (seen.has(current)) throw new Error(`PRTS 页面标题重定向循环：${title}`);
    seen.add(current);
    const normalizedNext = Object.hasOwn(normalized, current) ? normalized[current] : undefined;
    const redirectNext = Object.hasOwn(redirects, current) ? redirects[current] : undefined;
    const next = normalizedNext ?? redirectNext;
    if (typeof next !== 'string' || next === '' || next === current) return current;
    current = next;
  }
  throw new Error(`PRTS 页面标题重定向层级过多：${title}`);
}

function mappingEntries(raw) {
  if (Array.isArray(raw)) {
    return raw
      .filter((item) => isPlainObject(item) && typeof item.from === 'string' && typeof item.to === 'string')
      .map((item) => ({ from: item.from, to: item.to }));
  }
  if (isPlainObject(raw)) {
    return Object.entries(raw)
      .filter(([from, to]) => typeof from === 'string' && typeof to === 'string')
      .map(([from, to]) => ({ from, to }));
  }
  return [];
}

function pagesOfQuery(query) {
  const raw = query?.pages;
  if (Array.isArray(raw)) return raw;
  if (isPlainObject(raw)) {
    return Object.entries(raw).map(([key, page]) => ({
      ...(isPlainObject(page) ? page : {}),
      title: isPlainObject(page) && typeof page.title === 'string' ? page.title : key,
    }));
  }
  return [];
}

function oldPathSources(title, pageCache) {
  const sources = [];
  let current = String(title ?? '');
  const seen = new Set();
  for (let depth = 0; depth < 16; depth += 1) {
    if (seen.has(current)) break;
    seen.add(current);
    const normalizedNext = Object.hasOwn(pageCache.normalized, current) ? pageCache.normalized[current] : undefined;
    const redirectNext = Object.hasOwn(pageCache.redirects, current) ? pageCache.redirects[current] : undefined;
    const next = normalizedNext ?? redirectNext;
    if (typeof next !== 'string' || next === '' || next === current) break;
    sources.push(current);
    current = next;
  }
  return sources;
}

function updateMappingsFromQuery(query, requestedTitles, pageCache) {
  const nextNormalized = new Map();
  for (const item of mappingEntries(query?.normalized)) {
    if (item.from !== item.to) nextNormalized.set(item.from, item.to);
  }
  const nextRedirects = new Map();
  for (const item of mappingEntries(query?.redirects)) {
    if (item.from !== item.to) nextRedirects.set(item.from, item.to);
  }
  const oldSources = new Set();
  for (const title of requestedTitles) {
    for (const source of oldPathSources(title, pageCache)) oldSources.add(source);
  }
  for (const source of oldSources) {
    if (!nextNormalized.has(source) && !nextRedirects.has(source)) {
      delete pageCache.normalized[source];
      delete pageCache.redirects[source];
    }
  }
  for (const [source, to] of nextNormalized) {
    pageCache.normalized[source] = to;
    if (!nextRedirects.has(source)) delete pageCache.redirects[source];
  }
  for (const [source, to] of nextRedirects) {
    pageCache.redirects[source] = to;
    if (!nextNormalized.has(source)) delete pageCache.normalized[source];
  }
}

function processQueryResponse(query, requestedTitles, pageCache) {
  updateMappingsFromQuery(query, requestedTitles, pageCache);
  const pageByTitle = new Map();
  for (const page of pagesOfQuery(query)) {
    if (!isPlainObject(page) || typeof page.title !== 'string' || page.title === '') {
      throw new Error('PRTS 页面查询返回了无效条目');
    }
    if (pageByTitle.has(page.title)) {
      throw new Error(`PRTS 页面查询返回了重复标题：${page.title}`);
    }
    pageByTitle.set(page.title, page);
  }
  for (const requested of requestedTitles) {
    const resolved = resolvePageTitle(requested, pageCache);
    if (!pageByTitle.has(resolved)) {
      throw new Error(`PRTS 页面查询未返回标题：${requested}`);
    }
  }
  return pageByTitle;
}

function makeMissingEntry(title) {
  return { title, missing: true, revid: null, timestamp: null, wikitext: '' };
}

function isMissingPage(page) {
  return isMissingFlag(page?.missing) || isMissingFlag(page?.invalid);
}

function makePageMeta(page) {
  const missing = isMissingPage(page);
  const revision = Array.isArray(page.revisions) ? page.revisions[0] : null;
  return {
    title: page.title,
    missing,
    revid: missing ? null : revision?.revid ?? null,
    timestamp: missing ? null : revision?.timestamp ?? null,
  };
}

function makePageEntry(page) {
  const missing = isMissingPage(page);
  const revision = Array.isArray(page.revisions) ? page.revisions[0] : null;
  const slotContent = revision?.slots?.main?.content;
  const directContent = revision?.content;
  const wikitext = missing
    ? ''
    : typeof slotContent === 'string'
      ? slotContent
      : typeof directContent === 'string'
        ? directContent
        : '';
  return {
    title: page.title,
    missing,
    revid: missing ? null : revision?.revid ?? null,
    timestamp: missing ? null : revision?.timestamp ?? null,
    wikitext,
  };
}

const USER_AGENT_HEADERS = { 'User-Agent': USER_AGENT };

function createRequester({ apiUrl, fetchImpl, sleep, retries }) {
  return async function postApi(params, tries = retries) {
    const body = new URLSearchParams(params);
    let lastError;
    for (let attempt = 1; attempt <= tries; attempt += 1) {
      try {
        const res = await fetchImpl(apiUrl, {
          method: 'POST',
          headers: { ...USER_AGENT_HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          signal: AbortSignal.timeout(30_000),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`PRTS API 返回 HTTP ${res.status}：${text.slice(0, 120)}`);
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          throw new Error(`PRTS 返回了非 JSON 内容（HTTP ${res.status}）：${text.slice(0, 120)}`);
        }
        if (json.error) throw new Error(json.error.info ?? JSON.stringify(json.error));
        return json;
      } catch (error) {
        lastError = error;
        if (attempt < tries) await sleep(1200 * attempt);
      }
    }
    throw lastError;
  };
}

async function cargoAll(requester, {
  tables,
  joinOn,
  where,
  fields,
  orderBy,
  pageSize = CARGO_PAGE_SIZE,
  maxOffset = CARGO_MAX_OFFSET,
}) {
  const all = [];
  for (let offset = 0; offset < maxOffset; offset += pageSize) {
    const json = await requester({
      action: 'cargoquery',
      format: 'json',
      tables,
      ...(joinOn ? { join_on: joinOn } : {}),
      ...(where ? { where } : {}),
      fields,
      ...(orderBy ? { order_by: orderBy, order_by_direction: 'asc' } : {}),
      limit: String(pageSize),
      offset: String(offset),
    });
    if (!isPlainObject(json) || !Array.isArray(json.cargoquery)) {
      throw new Error('PRTS Cargo 查询响应缺少有效的 cargoquery 字段');
    }
    const rawRows = json.cargoquery;
    const rows = rawRows.map((row) => {
      if (!isPlainObject(row) || !isPlainObject(row.title)) {
        throw new Error('PRTS Cargo 查询返回了无效行');
      }
      return row.title;
    });
    if (rows.length > pageSize) throw new Error('PRTS Cargo 查询返回行数超过分页大小');
    all.push(...rows);
    if (rows.length < pageSize) return all;
    if (offset + pageSize >= maxOffset) {
      throw new Error(`PRTS Cargo 查询达到分页上限 ${maxOffset} 行，拒绝静默截断`);
    }
  }
  return all;
}

async function fetchCargoOperators(requester, paging) {
  return cargoAll(requester, {
    tables: 'chara,chara_data',
    joinOn: 'chara._pageName=chara_data._pageName',
    where: 'chara.charIndex>0',
    fields: OPERATOR_FIELDS,
    orderBy: 'chara.charIndex',
    ...paging,
  });
}

async function fetchCargoModules(requester, paging) {
  return cargoAll(requester, {
    tables: 'char_mod',
    joinOn: null,
    where: null,
    fields: MODULE_FIELDS,
    orderBy: null,
    ...paging,
  });
}

async function determineFetchedAt({ cacheDir, refresh, didFetch, snapshot, now }) {
  if (!refresh && !didFetch && isPlainObject(snapshot) && isDateString(snapshot.fetchedAt)) {
    return snapshot.fetchedAt;
  }
  if (!refresh && !didFetch) {
    let latest = 0;
    for (const name of [PRTS_CACHE_FILES.operators, PRTS_CACHE_FILES.modules, PRTS_CACHE_FILES.pages]) {
      try {
        latest = Math.max(latest, (await fs.stat(path.join(cacheDir, name))).mtimeMs);
      } catch {
        /* 某个缓存刚生成或缺失时使用其他缓存时间 */
      }
    }
    if (latest > 0) return new Date(latest).toISOString().slice(0, 10);
  }
  const value = typeof now === 'function' ? now() : new Date();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('当前时间无效');
  return date.toISOString().slice(0, 10);
}

/**
 * 校验缓存目录内三个原始缓存与元信息是否完整、页面是否覆盖全部干员。
 * 只读取目录，不写文件。
 */
export async function validatePrtsCacheDir({
  cacheDir,
  minOperators = DEFAULT_MIN_OPERATORS,
  minModules = DEFAULT_MIN_MODULES,
} = {}) {
  const state = await readCacheState(cacheDir);
  const errors = [];
  const { operators, modules, pageCache, snapshot } = state;
  const operatorsValid = validOperatorRows(operators);
  const modulesValid = validModuleRows(modules);
  if (!operatorsValid) {
    errors.push(`${PRTS_CACHE_FILES.operators} 不是有效的干员数组（字段完整、身份非空且无重复 id / 页面）`);
  } else if (operators.length < minOperators) {
    errors.push(`${PRTS_CACHE_FILES.operators} 条数不足：${operators.length}`);
  }
  if (!modulesValid) {
    errors.push(`${PRTS_CACHE_FILES.modules} 不是有效的模组数组（字段完整且页面非空）`);
  } else if (modules.length < minModules) {
    errors.push(`${PRTS_CACHE_FILES.modules} 条数不足：${modules.length}`);
  }
  if (!pageCache) {
    errors.push(`${PRTS_CACHE_FILES.pages} 不是有效的页面缓存`);
  }
  if (!snapshot) {
    errors.push(`${PRTS_CACHE_FILES.snapshot} 不是有效的元信息对象`);
  } else {
    if (snapshot.schema !== PRTS_CACHE_SCHEMA) errors.push(`${PRTS_CACHE_FILES.snapshot} schema 不匹配`);
    if (!isDateString(snapshot.fetchedAt)) errors.push(`${PRTS_CACHE_FILES.snapshot} fetchedAt 无效`);
    if (!Number.isInteger(snapshot.operatorCount) || snapshot.operatorCount < 0) {
      errors.push(`${PRTS_CACHE_FILES.snapshot} operatorCount 无效`);
    } else if (Array.isArray(operators) && snapshot.operatorCount !== operators.length) {
      errors.push(`${PRTS_CACHE_FILES.snapshot} operatorCount 与干员数组不一致`);
    }
    if (!Number.isInteger(snapshot.moduleCount) || snapshot.moduleCount < 0) {
      errors.push(`${PRTS_CACHE_FILES.snapshot} moduleCount 无效`);
    } else if (Array.isArray(modules) && snapshot.moduleCount !== modules.length) {
      errors.push(`${PRTS_CACHE_FILES.snapshot} moduleCount 与模组数组不一致`);
    }
    if (!Number.isInteger(snapshot.cachedPages) || snapshot.cachedPages < 0) {
      errors.push(`${PRTS_CACHE_FILES.snapshot} cachedPages 无效`);
    } else if (pageCache && snapshot.cachedPages !== Object.keys(pageCache.pages).length) {
      errors.push(`${PRTS_CACHE_FILES.snapshot} cachedPages 与页面缓存不一致`);
    }
  }
  if (pageCache) {
    for (const [key, page] of Object.entries(pageCache.pages)) {
      if (!isPlainObject(page)) {
        errors.push(`页面缓存条目无效：${key}`);
        break;
      }
      if (typeof page.title !== 'string' || page.title !== key) {
        errors.push(`页面缓存条目标题与键不一致：${key}`);
        break;
      }
      if (page.missing === true) {
        if (typeof page.wikitext !== 'string') {
          errors.push(`页面缓存缺失条目无效：${key}`);
          break;
        }
      } else if (typeof page.wikitext !== 'string' || page.wikitext.length === 0
        || page.revid === null || page.revid === undefined) {
        errors.push(`页面缓存内容条目不完整：${key}`);
        break;
      }
    }
  }
  if (operatorsValid && pageCache) {
    const missing = [];
    const rawPages = new Set();
    const resolvedToRaw = new Map();
    const canonicalPages = new Set();
    for (const row of operators) {
      const rawPage = row.page.trim();
      rawPages.add(rawPage);
      let title;
      try {
        title = resolvePageTitle(row.page, pageCache);
      } catch (error) {
        missing.push(`${row.page}（${error.message}）`);
        continue;
      }
      if (resolvedToRaw.has(title) && resolvedToRaw.get(title) !== rawPage) {
        errors.push(`干员页面存在重复身份：${resolvedToRaw.get(title)} 与 ${row.page} 均指向 ${title}`);
      } else {
        resolvedToRaw.set(title, rawPage);
      }
      canonicalPages.add(title);
      const page = getCachedPage(pageCache, title);
      if (!page || page.missing === true || typeof page.wikitext !== 'string' || page.wikitext.length === 0
        || page.revid === null || page.revid === undefined) {
        missing.push(row.page === title ? title : `${row.page}→${title}`);
      }
    }
    if (missing.length) {
      errors.push(`有 ${missing.length} 个干员页缺失：${missing.slice(0, 8).join('、')}`);
    }
    if (modulesValid) {
      const unmatched = [];
      const seenUnmatched = new Set();
      for (const row of modules) {
        const rawPage = row.page.trim();
        let matched = rawPages.has(rawPage);
        if (!matched) {
          try {
            matched = canonicalPages.has(resolvePageTitle(row.page, pageCache));
          } catch {
            matched = false;
          }
        }
        if (!matched && !seenUnmatched.has(row.page)) {
          seenUnmatched.add(row.page);
          unmatched.push(row.page);
        }
      }
      if (unmatched.length) {
        errors.push(`有 ${unmatched.length} 个模组未匹配到干员：${unmatched.slice(0, 8).join('、')}`);
      }
    }
  }
  if (errors.length) throw new Error(`PRTS 缓存校验失败：${errors.join('；')}`);
  return {
    cargoOperators: operators,
    cargoModules: modules,
    pageCache,
    snapshot,
    fetchedAt: snapshot.fetchedAt,
  };
}

/**
 * 用暂存目录替换缓存目录；替换失败时恢复旧目录。
 * 用于在完整校验后安全提交新快照。
 */
export async function replaceCacheDirectory({
  cacheDir,
  stagingDir,
  renameImpl = fs.rename,
  removeImpl = fs.rm,
  randomId = () => randomUUID(),
}) {
  const parent = path.dirname(cacheDir);
  const base = path.basename(cacheDir);
  const backupDir = path.join(parent, `.${base}.backup-${randomId()}`);
  let oldMoved = false;
  let newInstalled = false;
  try {
    if (await pathExists(cacheDir)) {
      await renameImpl(cacheDir, backupDir);
      oldMoved = true;
    }
    await renameImpl(stagingDir, cacheDir);
    newInstalled = true;
  } catch (error) {
    if (oldMoved && !newInstalled) {
      try {
        await renameImpl(backupDir, cacheDir);
        oldMoved = false;
      } catch (restoreError) {
        error.restoreError = restoreError;
      }
    }
    throw error;
  }
  if (oldMoved) {
    try {
      await removeImpl(backupDir, { recursive: true, force: true });
    } catch {
      /* 旧快照备份清理失败不影响新快照，保留备份文件 */
    }
  }
}

/** 原子替换 snapshot.json，保留缓存目录内其他文件。 */
export async function writePrtsSnapshot(cacheDir, meta) {
  await fs.mkdir(cacheDir, { recursive: true });
  const target = path.join(cacheDir, PRTS_CACHE_FILES.snapshot);
  const temp = path.join(cacheDir, `.snapshot-${process.pid}-${randomUUID()}.tmp`);
  await fs.writeFile(temp, JSON.stringify(meta, null, 2) + '\n', 'utf8');
  try {
    await fs.rename(temp, target);
  } catch (error) {
    try {
      await fs.rm(temp, { force: true });
    } catch {
      /* 临时文件清理失败不改变原异常 */
    }
    throw error;
  }
}

/**
 * 抓取或复用 PRTS 原始缓存。
 *
 * 默认仅在缓存缺失或页面缺失时联网；--refresh 全量重抓；
 * --incremental 总是刷新 Cargo，并用页面 revid 只下载新增 / 变更页全文。
 */
export async function syncPrtsCache(options = {}) {
  const {
    cacheDir,
    refresh = false,
    incremental = false,
    apiUrl = PRTS_API_URL,
    fetchImpl = globalThis.fetch,
    log = console.log,
    sleep = defaultSleep,
    now = () => new Date(),
    retries = DEFAULT_RETRIES,
    minOperators = DEFAULT_MIN_OPERATORS,
    minModules = DEFAULT_MIN_MODULES,
    pageBatchSize = PAGE_BATCH_SIZE,
    cargoPageSize = CARGO_PAGE_SIZE,
    cargoMaxOffset = CARGO_MAX_OFFSET,
  } = options;
  if (!cacheDir) throw new Error('缺少缓存目录');
  if (refresh && incremental) throw new Error('--refresh 与 --incremental 不能同时使用');
  if (typeof fetchImpl !== 'function') throw new Error('缺少可用的 fetch 实现');
  if (!Number.isInteger(cargoPageSize) || cargoPageSize <= 0) throw new Error('cargoPageSize 无效');
  if (!Number.isInteger(cargoMaxOffset) || cargoMaxOffset <= 0) throw new Error('cargoMaxOffset 无效');

  const oldState = await readCacheState(cacheDir);
  const operatorsReusable = !refresh && !incremental
    && validOperatorRows(oldState.operators) && oldState.operators.length >= minOperators
    && (oldState.operators.length >= CACHE_REUSE_MIN_ROWS
      || oldState.snapshot?.operatorCount === oldState.operators.length);
  const modulesReusable = !refresh && !incremental
    && validModuleRows(oldState.modules) && oldState.modules.length >= minModules
    && (oldState.modules.length >= CACHE_REUSE_MIN_ROWS
      || oldState.snapshot?.moduleCount === oldState.modules.length);

  // 完全复用且校验通过时不改写目录，保留包括其他元信息在内的原文件。
  if (!refresh && !incremental && operatorsReusable && modulesReusable && oldState.pageCache) {
    let pagesComplete = true;
    for (const row of oldState.operators) {
      let title;
      try {
        title = resolvePageTitle(row.page, oldState.pageCache);
      } catch {
        pagesComplete = false;
        break;
      }
      const page = getCachedPage(oldState.pageCache, title);
      if (!page || page.missing === true || typeof page.wikitext !== 'string' || page.wikitext.length === 0
        || page.revid === null || page.revid === undefined) {
        pagesComplete = false;
        break;
      }
    }
    if (pagesComplete) {
      try {
        const validated = await validatePrtsCacheDir({ cacheDir, minOperators, minModules });
        return {
          cacheDir,
          cargoOperators: validated.cargoOperators,
          cargoModules: validated.cargoModules,
          pageCache: validated.pageCache,
          snapshot: validated.snapshot,
          fetchedAt: validated.snapshot.fetchedAt,
          operatorsFetched: false,
          modulesFetched: false,
          pagesFetched: 0,
          pagesChecked: 0,
          incremental: false,
          refresh: false,
        };
      } catch {
        /* 元信息需要修复时继续走暂存替换流程 */
      }
    }
  }

  const cacheParent = path.dirname(cacheDir);
  const cacheName = path.basename(cacheDir);
  await fs.mkdir(cacheParent, { recursive: true });
  const stagingDir = await fs.mkdtemp(path.join(cacheParent, `.${cacheName}.staging-`));
  let committed = false;
  try {
    if (await pathExists(cacheDir)) {
      const entries = await fs.readdir(cacheDir, { withFileTypes: true });
      for (const entry of entries) {
        await fs.cp(
          path.join(cacheDir, entry.name),
          path.join(stagingDir, entry.name),
          { recursive: true },
        );
      }
    }

    const requester = createRequester({ apiUrl, fetchImpl, sleep, retries });
    let didFetch = false;
    let cargoOperators = operatorsReusable ? oldState.operators : null;
    let cargoModules = modulesReusable ? oldState.modules : null;
    if (!cargoOperators) {
      log('  读取 PRTS Cargo 干员表（chara + chara_data）…');
      cargoOperators = await fetchCargoOperators(requester, {
        pageSize: cargoPageSize,
        maxOffset: cargoMaxOffset,
      });
      didFetch = true;
    }
    if (!cargoModules) {
      log('  读取 PRTS Cargo 模组表（char_mod）…');
      cargoModules = await fetchCargoModules(requester, {
        pageSize: cargoPageSize,
        maxOffset: cargoMaxOffset,
      });
      didFetch = true;
    }
    if (!validOperatorRows(cargoOperators)) {
      throw new Error('PRTS 干员表无效：字段不完整、身份为空或存在重复 id / 页面');
    }
    if (cargoOperators.length < minOperators) {
      throw new Error(`PRTS 干员表条数不足：${cargoOperators.length}`);
    }
    if (!validModuleRows(cargoModules)) {
      throw new Error('PRTS 模组表无效：字段不完整或页面为空');
    }
    if (cargoModules.length < minModules) {
      throw new Error(`PRTS 模组表条数不足：${cargoModules.length}`);
    }

    const pageCache = refresh
      ? { pages: {}, normalized: {}, redirects: {} }
      : oldState.pageCache
        ? {
          pages: { ...oldState.pageCache.pages },
          normalized: { ...oldState.pageCache.normalized },
          redirects: { ...oldState.pageCache.redirects },
        }
        : { pages: {}, normalized: {}, redirects: {} };

    const desiredTitles = [];
    const seenTitles = new Set();
    for (const row of cargoOperators) {
      const title = row.page;
      if (!seenTitles.has(title)) {
        seenTitles.add(title);
        desiredTitles.push(title);
      }
    }
    if (desiredTitles.length === 0) throw new Error('PRTS 干员列表为空');

    let pagesFetched = 0;
    let pagesChecked = 0;
    const fetchPages = async (titles, rvprop, label, onPages) => {
      for (let start = 0; start < titles.length; start += pageBatchSize) {
        const batch = titles.slice(start, start + pageBatchSize);
        const json = await requester({
          action: 'query',
          format: 'json',
          formatversion: '2',
          prop: 'revisions',
          rvprop,
          rvslots: 'main',
          titles: batch.join('|'),
          redirects: '1',
        });
        didFetch = true;
        if (!isPlainObject(json.query)) throw new Error('PRTS 页面查询返回格式异常');
        const pageByTitle = processQueryResponse(json.query, batch, pageCache);
        await onPages(pageByTitle);
        log(`  ${label} ${Math.min(start + pageBatchSize, titles.length)} / ${titles.length}`);
        await sleep(250);
      }
    };

    if (incremental) {
      const remoteMeta = new Map();
      pagesChecked = desiredTitles.length;
      await fetchPages(desiredTitles, 'ids|timestamp', 'checked pages', (pageByTitle) => {
        for (const page of pageByTitle.values()) {
          const meta = makePageMeta(page);
          remoteMeta.set(meta.title, meta);
          if (meta.missing) pageCache.pages[meta.title] = makeMissingEntry(meta.title);
        }
      });
      const finalTitles = [];
      const seenFinal = new Set();
      for (const title of desiredTitles) {
        const resolved = resolvePageTitle(title, pageCache);
        if (!remoteMeta.has(resolved)) {
          throw new Error(`PRTS 页面元信息缺失：${title}${resolved === title ? '' : ` → ${resolved}`}`);
        }
        if (!seenFinal.has(resolved)) {
          seenFinal.add(resolved);
          finalTitles.push(resolved);
        }
      }
      const needContent = [];
      for (const title of finalTitles) {
        const meta = remoteMeta.get(title);
        if (meta.missing) {
          pageCache.pages[title] = makeMissingEntry(title);
          continue;
        }
        if (meta.revid === null || meta.revid === undefined) {
          throw new Error(`PRTS 页面缺少修订号：${title}`);
        }
        const cached = getCachedPage(pageCache, title);
        const reusable = isPlainObject(cached)
          && cached.missing !== true
          && typeof cached.wikitext === 'string'
          && cached.wikitext.length > 0
          && cached.revid !== null
          && cached.revid !== undefined
          && String(cached.revid) === String(meta.revid);
        if (!reusable) needContent.push(title);
      }
      pagesFetched = needContent.length;
      await fetchPages(needContent, 'content|ids|timestamp', 'fetched pages', (pageByTitle) => {
        for (const page of pageByTitle.values()) pageCache.pages[page.title] = makePageEntry(page);
      });
    } else {
      let titlesToFetch;
      if (refresh) {
        titlesToFetch = desiredTitles;
      } else {
        titlesToFetch = desiredTitles.filter((title) => {
          let resolved;
          try {
            resolved = resolvePageTitle(title, pageCache);
          } catch {
            return true;
          }
          const page = getCachedPage(pageCache, resolved);
          return !page || page.missing === true || typeof page.wikitext !== 'string' || page.wikitext.length === 0
            || page.revid === null || page.revid === undefined;
        });
      }
      pagesFetched = titlesToFetch.length;
      await fetchPages(titlesToFetch, 'content|ids|timestamp', 'fetched pages', (pageByTitle) => {
        for (const page of pageByTitle.values()) pageCache.pages[page.title] = makePageEntry(page);
      });
    }

    const fetchedAt = await determineFetchedAt({
      cacheDir,
      refresh,
      didFetch,
      snapshot: oldState.snapshot,
      now,
    });
    const rawSnapshot = {
      schema: PRTS_CACHE_SCHEMA,
      fetchedAt,
      operatorCount: cargoOperators.length,
      moduleCount: cargoModules.length,
      cachedPages: Object.keys(pageCache.pages).length,
    };
    if (!didFetch && isPlainObject(oldState.snapshot) && oldState.snapshot.schema === PRTS_CACHE_SCHEMA) {
      for (const [key, value] of Object.entries(oldState.snapshot)) {
        if (!(key in rawSnapshot)) rawSnapshot[key] = value;
      }
    }

    await fs.writeFile(
      path.join(stagingDir, PRTS_CACHE_FILES.operators),
      JSON.stringify(cargoOperators),
      'utf8',
    );
    await fs.writeFile(
      path.join(stagingDir, PRTS_CACHE_FILES.modules),
      JSON.stringify(cargoModules),
      'utf8',
    );
    await fs.writeFile(
      path.join(stagingDir, PRTS_CACHE_FILES.pages),
      JSON.stringify(pageCache),
      'utf8',
    );
    await fs.writeFile(
      path.join(stagingDir, PRTS_CACHE_FILES.snapshot),
      JSON.stringify(rawSnapshot, null, 2) + '\n',
      'utf8',
    );

    const validated = await validatePrtsCacheDir({ cacheDir: stagingDir, minOperators, minModules });
    await replaceCacheDirectory({ cacheDir, stagingDir });
    committed = true;
    return {
      cacheDir,
      cargoOperators: validated.cargoOperators,
      cargoModules: validated.cargoModules,
      pageCache: validated.pageCache,
      snapshot: validated.snapshot,
      fetchedAt: validated.snapshot.fetchedAt,
      operatorsFetched: !operatorsReusable,
      modulesFetched: !modulesReusable,
      pagesFetched,
      pagesChecked,
      incremental,
      refresh,
    };
  } catch (error) {
    if (!committed) {
      try {
        await fs.rm(stagingDir, { recursive: true, force: true });
      } catch {
        /* 暂存目录清理失败不覆盖原始错误 */
      }
    }
    throw error;
  }
}
