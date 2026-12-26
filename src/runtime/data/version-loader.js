import { decodeDataFiles, validateDataIndex, validateManifest, validateVersionId } from './data-package.js';
import { installDataPackage } from './active-data.js';

export const DATA_BASE_URL = new URL('../../../data/versions/', import.meta.url);

let latestRequest = 0;

export class StaleDataLoadError extends Error {
  constructor(version) {
    super(`数据版本 ${version} 的加载已被更新的请求取代`);
    this.name = 'StaleDataLoadError';
    this.code = 'STALE_DATA_LOAD';
  }
}

async function fetchJson(url, fetchImpl) {
  const response = await fetchImpl(url);
  if (!response?.ok) {
    const status = response?.status ? `（HTTP ${response.status}）` : '';
    throw new Error(`无法读取数据文件：${url.pathname ?? url}${status}`);
  }
  return response.json();
}

async function sha256Hex(buffer) {
  if (!globalThis.crypto?.subtle) throw new Error('当前环境不支持 SHA-256 校验');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function decodeDataPayload(buffer, label) {
  const bytes = new Uint8Array(buffer);
  // Some static hosts transparently decode .gz responses. Only inflate bytes
  // that still carry the gzip magic header, so both deployment styles work.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return buffer;
  if (typeof globalThis.DecompressionStream !== 'function') {
    throw new Error(`当前环境不支持 gzip 解压：${label}`);
  }
  try {
    const stream = new Blob([buffer]).stream().pipeThrough(new globalThis.DecompressionStream('gzip'));
    return await new Response(stream).arrayBuffer();
  } catch {
    throw new Error(`数据文件 gzip 解压失败：${label}`);
  }
}

/**
 * Load one immutable data package from data/versions/<version>/.
 * Strict mode rejects a missing or unusable requested version.
 * `fallbackToDefault` lets the UI boot with the index's default version and
 * reports what it replaced instead of blocking the whole page.
 */
export async function loadDataVersion(requestedVersion = null, {
  baseUrl = DATA_BASE_URL, fetchImpl = globalThis.fetch, fallbackToDefault = false,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持数据版本加载');
  const requestId = ++latestRequest;
  const ensureCurrent = version => {
    if (requestId !== latestRequest) throw new StaleDataLoadError(version);
  };
  const root = new URL(baseUrl);
  const index = validateDataIndex(await fetchJson(new URL('index.json', root), fetchImpl));
  const hasRequested = requestedVersion !== null && requestedVersion !== undefined;
  const requestedAvailable = hasRequested && typeof requestedVersion === 'string' && index.versions.includes(requestedVersion);
  if (hasRequested && !requestedAvailable && !fallbackToDefault) {
    validateVersionId(requestedVersion);
    throw new Error(`找不到数据版本 ${requestedVersion}。当前可用版本：${index.versions.join('、')}。默认站点只发布当前数据包，不会自动改用其他版本重算；本仓库仅保留当前数据版本。`);
  }
  async function loadVersion(version) {
    ensureCurrent(version);
    const dir = new URL(`${version}/`, root);
    const manifest = validateManifest(await fetchJson(new URL('manifest.json', dir), fetchImpl), { expectedVersion: version });
    ensureCurrent(version);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const files = {};
    for (const [key, entry] of Object.entries(manifest.files)) {
      const transportPath = entry.encoding === 'gzip' ? `${entry.path}.gz` : entry.path;
      const response = await fetchImpl(new URL(transportPath, dir));
      if (!response?.ok) throw new Error(`无法读取数据版本 ${version} 的 ${transportPath}`);
      let buffer = await response.arrayBuffer();
      if (entry.encoding === 'gzip') buffer = await decodeDataPayload(buffer, `${version}/${transportPath}`);
      if (buffer.byteLength !== entry.bytes) {
        throw new Error(`数据文件大小不符：${version}/${entry.path}`);
      }
      if (await sha256Hex(buffer) !== entry.sha256) {
        throw new Error(`数据文件 SHA-256 不符：${version}/${entry.path}`);
      }
      try {
        files[key] = JSON.parse(decoder.decode(new Uint8Array(buffer)));
      } catch {
        throw new Error(`数据文件不是有效 JSON：${version}/${entry.path}`);
      }
    }
    ensureCurrent(version);
    const data = decodeDataFiles(files);
    ensureCurrent(version);
    installDataPackage(data, manifest);
    return manifest;
  }
  let version = requestedAvailable ? requestedVersion : index.defaultVersion;
  let fallbackFrom = hasRequested && !requestedAvailable ? requestedVersion : null;
  let fallbackReason = null;
  let manifest;
  try {
    manifest = await loadVersion(version);
  } catch (error) {
    if (!fallbackToDefault || !hasRequested || version === index.defaultVersion || error instanceof StaleDataLoadError) throw error;
    ensureCurrent(version);
    fallbackFrom = version;
    fallbackReason = error instanceof Error ? error.message : String(error);
    version = index.defaultVersion;
    manifest = await loadVersion(version);
  }
  return {
    version, manifest, index,
    requestedVersion: hasRequested ? requestedVersion : null,
    fallback: fallbackFrom !== null,
    fallbackFrom,
    ...(fallbackReason ? { fallbackReason } : {}),
  };
}
