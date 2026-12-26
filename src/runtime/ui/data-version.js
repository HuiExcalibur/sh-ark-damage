import { SHARE_VERSION } from '../data/versions.js';
export function datasetVersionFromToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const binary = atob(token.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return raw?.version === SHARE_VERSION && typeof raw.datasetVersion === 'string' ? raw.datasetVersion : null;
  } catch {
    return null;
  }
}

export function requestedDataVersion({ hash = '', search = '', stored = null } = {}) {
  if (typeof hash === 'string' && hash.startsWith('#cfg=')) {
    const fromHash = datasetVersionFromToken(hash.slice(5));
    if (fromHash) return fromHash;
  }
  try {
    const fromQuery = new URLSearchParams(search).get('data');
    if (fromQuery) return fromQuery;
  } catch {
    /* 无效查询串时使用其他来源 */
  }
  const fromStorage = datasetVersionFromToken(stored);
  return fromStorage ?? null;
}
