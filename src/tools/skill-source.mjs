import { createHash } from 'node:crypto';
import { ok } from 'node:assert/strict';

export const fingerprint = r => createHash('sha256').update(JSON.stringify([r.id,r.name,r.revision,r.note,r.range,
  r.levels.map(l => [l.level, l.source])])).digest('hex');

export function parameter(raw) {
  const s = raw.startsWith('(') && raw.endsWith(')') ? raw.slice(1,-1) : raw;
  ok(/^[+-]?\d+(?:\.\d+)?%?$/.test(s), `算法参数无法解析：${raw}`);
  const percent = s.endsWith('%');
  const value = Number(s.replace('%','')) / (percent ? 100 : 1);
  ok(Number.isFinite(value));
  return { value, percent };
}
