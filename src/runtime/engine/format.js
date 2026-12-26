/** 数字格式化：千分位 + 固定小数位；避免出现 -0.00。 */
export function fmt(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  let text = n.toFixed(digits);
  if (n < 0 && Number(text) === 0) text = text.slice(1);
  const [whole, fraction] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

export function fmtInt(value) {
  return fmt(value, 0);
}

/** 带符号的百分比（传入比例，例如 0.5 → +50%）。 */
export function pct(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${fmt(n * 100, digits)}%`;
}

export function num(value, fallback = 0) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function sumBy(list, pick) {
  return (list || []).reduce((total, item) => total + num(pick(item)), 0);
}
