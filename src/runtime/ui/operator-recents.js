const RECENTS_KEY = 'sh-ark-damage:recent-operators:v1';
const RECENTS_LIMIT = 5;

function readRaw() {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string' && id) : [];
  } catch {
    return [];
  }
}

export function readRecentOperators(limit = RECENTS_LIMIT) {
  return [...new Set(readRaw())].slice(0, limit);
}

export function rememberOperator(id, limit = RECENTS_LIMIT) {
  if (typeof id !== 'string' || !id) return readRecentOperators(limit);
  const next = [id, ...readRecentOperators(limit + 1).filter((item) => item !== id)].slice(0, limit);
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    /* localStorage 不可用：本次会话仍可通过搜索选择干员 */
  }
  return next;
}
