import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { PRTS_OPERATORS, PRTS_SNAPSHOT } from '../runtime/data/prts-operators.js';
import { DATASET_VERSION } from '../runtime/data/versions.js';

// Hash panel and per-item contents independently of positional IDs and revision timestamps.
function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}

function index(items, identity) {
  const entries = items.map(({ id, ...item }) => [id, [identity(item), digest(item)]]);
  if (new Set(entries.map(([id]) => id)).size !== entries.length ||
      new Set(entries.map(([, [key]]) => key)).size !== entries.length) {
    throw new Error('重复 ID 或身份，不能安全映射。');
  }
  return Object.fromEntries(entries);
}

const rowsFor = operators => operators.map(({ id, name, skills, modules, source, order, ...panel }) => [id, {
  name,
  panel: digest(panel),
  skills: index(skills, (item) => item.name),
  modules: index(modules, (item) => `${item.type}:${item.name}`),
}]);
const rows = rowsFor(PRTS_OPERATORS);
if (rows.length !== new Set(rows.map(([id]) => id)).size) throw new Error('干员 ID 重复。');
const current = Object.fromEntries(rows);
const externalPath = process.argv[2];
const sourceLabel = externalPath
  ? `外部文件 ${basename(externalPath)}`
  : `当前固化数据包 ${DATASET_VERSION}（data/versions/${DATASET_VERSION}/operators.json）`;
const source = externalPath
  ? externalPath
  : new URL(`../../data/versions/${DATASET_VERSION}/operators.json`, import.meta.url);
const previous = JSON.parse(readFileSync(source, 'utf8'));
const sourceFetchedAt = previous.snapshot?.fetchedAt ?? '未知';
const baseline = Object.fromEntries(rowsFor(previous.operators));
const changes = [];
function compareItems(label, before, after) {
  const keyed = (items) => new Map(Object.entries(items).map(([id, [key, hash]]) => [key, { id, hash }]));
  const oldItems = keyed(before);
  const newItems = keyed(after);
  for (const key of new Set([...oldItems.keys(), ...newItems.keys()])) {
    const a = oldItems.get(key);
    const b = newItems.get(key);
    if (!a || !b) changes.push(`${label} ${key} ${a ? '删除' : '新增'}`);
    else {
      if (a.id !== b.id) changes.push(`${label} ${key} 重排 ${a.id} → ${b.id}`);
      if (a.hash !== b.hash) changes.push(`${label} ${key} 内容变化，需复核`);
    }
  }
}
for (const id of new Set([...Object.keys(baseline), ...Object.keys(current)])) {
  const a = baseline[id];
  const b = current[id];
  const label = `${id} ${(a ?? b).name}`;
  if (!a || !b) changes.push(`${label} 干员${a ? '删除' : '新增'}`);
  else {
    if (a.name !== b.name) changes.push(`${label} 更名 → ${b.name}`);
    if (a.panel !== b.panel) changes.push(`${label} 面板或资料变化，需复核`);
    compareItems(`${label} 技能`, a.skills, b.skills);
    compareItems(`${label} 模组`, a.modules, b.modules);
  }
}
console.log(`${sourceLabel}（快照 ${sourceFetchedAt}） → 编译表 PRTS_OPERATORS（快照 ${PRTS_SNAPSHOT.fetchedAt}） · ${rows.length} 干员 · ${changes.length} 项变化`);
for (const change of changes) console.log(change);
