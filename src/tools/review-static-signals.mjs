// Research shortlist only. Never feed these rows directly into the calculator.
import { PRTS_INTRINSICS } from './source/prts-intrinsics.js';
import { PRTS_BY_ID } from '../runtime/data/prts-dataset.js';
import { loadDataPackageSync } from './node-data.mjs';

loadDataPackageSync();
const tags = new Set(['attack.modifier', 'aspd.modifier', 'hp.modifier', 'defense.modifier']);
const clause = /^(?:攻击力|攻击速度|生命值|生命上限|防御力)\+\d+(?:\.\d+)?%?$/;
const rows = [];
let signals = 0, positive = 0;
for (const op of PRTS_INTRINSICS) {
  const { name, source } = PRTS_BY_ID.get(op.id);
  function check(item, origin) {
    if (!item) return;
    const found = item.signals.filter(x => x.kind === 'statModifier' && ['attack', 'attackSpeed'].includes(x.stat));
    signals += found.length;
    const matches = found.filter(x => x.value > 0 && x.unit === (x.stat === 'attack' ? 'percent' : 'flat'));
    positive += matches.length;
    if (!matches.length || !item.tags.every(tag => tags.has(tag))) return;
    const text = item.text.replace(/\s|（\+\d+(?:\.\d+)?%?）/g, '').replace(/。$/, '');
    if (!text.split(/[，；、]/).every(s => clause.test(s))) return;
    rows.push({ name, id: op.id, revision: source.revid, origin, requirements: item.requirements, text: item.text, matches });
  }
  check(op.trait, 'trait');
  for (const t of op.talents) for (const [i, v] of t.variants.entries()) {
    check(v, `talent:${t.id}:${i}`);
    check(v.enhanced, `talent:${t.id}:${i}:enhanced`);
  }
  for (const m of op.modules) {
    check(m.trait, `module:${m.type}:trait`);
    for (const [i, t] of m.talents.entries()) {
      check(t, `module:${m.type}:${i}`);
      check(t.potential, `module:${m.type}:${i}:potential`);
    }
  }
}
const candidates = rows.flatMap(r => r.matches);
console.log(JSON.stringify({ signals, positive, records: rows.length, candidates: candidates.length,
  attack: candidates.filter(x => x.stat === 'attack').length, operators: [...new Set(rows.map(r => r.name))],
  rows: process.argv.includes('--details') ? rows : undefined }, null, 2));
