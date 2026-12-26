/**
 * Freeze compiled runtime tables into data/versions/<datasetVersion>/.
 * The compiler/template scripts run before this step; runtime only reads the
 * resulting versioned JSON package and manifest.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  DATA_CONTRACT_VERSION, DATA_FILE_KEYS, DATA_SCHEMA_VERSION, RUNTIME_CONTRACT_CAPABILITY,
  SUPPORTED_CAPABILITIES, validateDataIndex, validateManifest,
} from '../runtime/data/data-package.js';
import { DATASET_VERSION, ENGINE_VERSION } from '../runtime/data/versions.js';
import { PRTS_OPERATORS, PRTS_SNAPSHOT } from '../runtime/data/prts-operators.js';
import { SKILL_FIELDS, SKILL_FIELDS_META } from '../runtime/data/skill-fields.generated.js';
import { SKILL_RULES, ZERO_RULES } from '../runtime/data/skill-rules.generated.js';
import {
  ATTACK_PROCS, DRONE_BLAST, DRONE_TALENTS, HP_RULES, PASSIVES, PASSIVES_V2,
  PENETRATION, PHYSICAL_BONUSES, TALENT_CATALOG, TALENT_RULES, TALENT_TEMPLATES,
} from '../runtime/data/passives.generated.js';
import { MODULE_RULES, MODULE_TEMPLATES } from '../runtime/data/mechanics.generated.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERSIONS_ROOT = path.join(ROOT, 'data', 'versions');
const FILE_NAMES = Object.freeze({
  operators: 'operators.json',
  skillFields: 'skill-fields.json',
  skillRules: 'skill-rules.json',
  passives: 'passives.json',
  mechanics: 'mechanics.json',
});
const serialize = value => `${JSON.stringify(value, null, 2)}\n`;
const serializeData = value => `${JSON.stringify(value)}\n`;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const toObject = map => Object.fromEntries(map);

function nextEngineMinor(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`引擎版本号格式无效：${version}`);
  return `${Number(match[1])}.${Number(match[2]) + 1}.0`;
}

function hasPayload(value, keys) {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(item => hasPayload(item, keys));
  for (const [key, item] of Object.entries(value)) {
    if (keys.has(key) && Array.isArray(item) && item.length) return true;
    if (hasPayload(item, keys)) return true;
  }
  return false;
}

const nonEmpty = value => Array.isArray(value)
  ? value.length > 0
  : Boolean(value && typeof value === 'object' && Object.keys(value).length);

export const DATA_VERSION_UPDATE_HINT = '请在 src/runtime/data/versions.js 调整 GAME_DATA_UPDATE_DATE 或 DATASET_REVISION（游戏数据更新日变更时重置修订号，同一批次有修正才增加修订号）；依次运行 npm run data:skill-fields 和 npm run data:package。';

/** Capabilities the package actually uses, including the marker old runtimes reject. */
export function requiredCapabilities(payloads) {
  const passives = payloads.passives;
  const used = new Set();
  if (nonEmpty(payloads.skillRules.skillRules) || nonEmpty(payloads.skillRules.zeroRules)) {
    used.add('skill-rules-v1');
  }
  if (['attackProcs', 'droneBlast', 'droneTalents', 'hpRules', 'passives', 'passivesV2',
    'penetration', 'physicalBonuses', 'talentRules', 'talentTemplates', 'talentCatalog']
    .some(key => nonEmpty(passives[key]))) {
    used.add('passives-v3');
  }
  if (nonEmpty(payloads.mechanics.moduleRules) || nonEmpty(payloads.mechanics.moduleTemplates)) {
    used.add('module-mechanics-v1');
  }
  if (hasPayload(payloads, new Set(['components', 'damageComponents']))) used.add('direct-damage-v1');
  const capabilities = SUPPORTED_CAPABILITIES.filter(item => used.has(item));
  if (DATA_CONTRACT_VERSION >= 2) capabilities.push(RUNTIME_CONTRACT_CAPABILITY);
  return capabilities;
}

export function buildDataVersionFiles() {
  const payloads = {
    operators: { snapshot: PRTS_SNAPSHOT, operators: PRTS_OPERATORS },
    skillFields: { fields: toObject(SKILL_FIELDS), meta: SKILL_FIELDS_META },
    skillRules: { skillRules: toObject(SKILL_RULES), zeroRules: toObject(ZERO_RULES) },
    passives: {
      attackProcs: toObject(ATTACK_PROCS),
      droneBlast: DRONE_BLAST,
      droneTalents: toObject(DRONE_TALENTS),
      hpRules: toObject(HP_RULES),
      passives: toObject(PASSIVES),
      passivesV2: [...PASSIVES_V2].sort(),
      penetration: toObject(PENETRATION),
      physicalBonuses: toObject(PHYSICAL_BONUSES),
      talentRules: toObject(TALENT_RULES),
      talentTemplates: toObject(TALENT_TEMPLATES),
      talentCatalog: toObject(TALENT_CATALOG),
    },
    mechanics: { moduleRules: toObject(MODULE_RULES), moduleTemplates: toObject(MODULE_TEMPLATES) },
  };
  const texts = Object.fromEntries(DATA_FILE_KEYS.map(key => [key, serializeData(payloads[key])]));
  const files = Object.fromEntries(DATA_FILE_KEYS.map(key => [key, {
    path: FILE_NAMES[key],
    bytes: Buffer.byteLength(texts[key]),
    sha256: sha256(texts[key]),
  }]));
  const manifest = {
    schemaVersion: 1,
    datasetVersion: DATASET_VERSION,
    dataSchemaVersion: DATA_SCHEMA_VERSION,
    runtimeContractVersion: DATA_CONTRACT_VERSION,
    engineVersion: ENGINE_VERSION,
    engineCompatibility: {
      minVersion: ENGINE_VERSION,
      maxVersionExclusive: nextEngineMinor(ENGINE_VERSION),
    },
    capabilities: requiredCapabilities(payloads),
    source: { snapshot: PRTS_SNAPSHOT },
    files,
  };
  validateManifest(manifest, { expectedVersion: DATASET_VERSION, engineVersion: ENGINE_VERSION });
  return { manifest, texts, manifestText: serialize(manifest) };
}

async function exists(target) {
  try { await stat(target); return true; } catch { return false; }
}

async function readIfExists(target) {
  try { return await readFile(target, 'utf8'); } catch { return null; }
}

async function checkLocalTarget(root, version, directory) {
  const index = validateDataIndex(JSON.parse(await readFile(path.join(directory, '..', 'index.json'), 'utf8')));
  if (index.defaultVersion !== version) throw new Error('本地覆盖仅限当前默认版本');
  const relative = `data/versions/${version}`;
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  if (await realpath(directory) !== path.join(await realpath(root), relative)
    || git('rev-parse', '--show-prefix') || git('ls-files', '--', relative)
    || git('log', '--all', '-1', '--format=%H', '--', relative)) {
    throw new Error('本地覆盖仅限 Git 仓库内未跟踪且未提交的开发包');
  }
  const expected = new Set([...Object.values(FILE_NAMES), 'manifest.json']);
  const files = await readdir(directory, { withFileTypes: true });
  if (files.some(file => !file.isFile() || !expected.has(file.name))) throw new Error('开发包中存在非生成文件，停止覆盖');
}

export async function buildDataVersion({ root = ROOT, local = false } = {}) {
  const { manifest, texts, manifestText } = buildDataVersionFiles();
  const version = manifest.datasetVersion;
  const versionsRoot = path.join(root, 'data', 'versions');
  const directory = path.join(versionsRoot, version);
  if (local) await checkLocalTarget(root, version, directory);
  await mkdir(versionsRoot, { recursive: true });

  if (!local && await exists(directory)) {
    for (const [key, filename] of Object.entries(FILE_NAMES)) {
      const actual = await readIfExists(path.join(directory, filename));
      if (actual !== texts[key]) {
        throw new Error(`数据版本 ${version} 已存在且内容不同；${DATA_VERSION_UPDATE_HINT}`);
      }
    }
    const actualManifest = await readIfExists(path.join(directory, 'manifest.json'));
    if (actualManifest !== manifestText) {
      throw new Error(`数据版本 ${version} 的 manifest 已存在且内容不同；${DATA_VERSION_UPDATE_HINT}`);
    }
  } else {
    const temporary = await mkdtemp(path.join(versionsRoot, `.${version}.tmp-`));
    for (const [key, filename] of Object.entries(FILE_NAMES)) {
      await writeFile(path.join(temporary, filename), texts[key], 'utf8');
    }
    await writeFile(path.join(temporary, 'manifest.json'), manifestText, 'utf8');
    const backup = temporary + '.old';
    if (local) await rename(directory, backup);
    try {
      await rename(temporary, directory);
    } catch (error) {
      if (local) await rename(backup, directory);
      throw error;
    }
    if (local) await rm(backup, { recursive: true });
  }

  const indexPath = path.join(versionsRoot, 'index.json');
  const existingIndexText = await readIfExists(indexPath);
  let index;
  if (existingIndexText) {
    const existing = JSON.parse(existingIndexText);
    validateDataIndex(existing);
    index = {
      ...existing,
      defaultVersion: existing.versions.includes(version) ? existing.defaultVersion : version,
      versions: existing.versions.includes(version)
        ? existing.versions
        : [...existing.versions, version].sort(),
    };
  } else {
    index = { schemaVersion: 1, defaultVersion: version, versions: [version] };
  }
  validateDataIndex(index);
  const indexText = serialize(index);
  if (existingIndexText !== indexText) await writeFile(indexPath, indexText, 'utf8');
  return { version, manifest, directory, index };
}

export async function checkDataVersionFiles() {
  const { manifest, texts, manifestText } = buildDataVersionFiles();
  const version = manifest.datasetVersion;
  const directory = path.join(VERSIONS_ROOT, version);
  const actualManifest = await readIfExists(path.join(directory, 'manifest.json'));
  if (actualManifest !== manifestText) {
    throw new Error(`数据版本 ${version} 的 manifest 与当前编译表不一致`);
  }
  for (const [key, filename] of Object.entries(FILE_NAMES)) {
    const actual = await readIfExists(path.join(directory, filename));
    if (actual !== texts[key]) throw new Error(`数据版本 ${version}/${filename} 与当前编译表不一致`);
  }
  const indexText = await readIfExists(path.join(VERSIONS_ROOT, 'index.json'));
  if (!indexText) throw new Error('缺少 data/versions/index.json');
  const index = validateDataIndex(JSON.parse(indexText));
  if (index.defaultVersion !== version || !index.versions.includes(version)) {
    throw new Error(`数据版本索引与当前 DATASET_VERSION ${version} 不一致`);
  }
  return { version, manifest };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = process.argv.includes('--check') ? await checkDataVersionFiles() : await buildDataVersion({ local: process.argv.includes('--local') });
  const bytes = Object.values(result.manifest.files).reduce((sum, file) => sum + file.bytes, 0);
  console.log(process.argv.includes('--check')
    ? `数据版本 ${result.version} 与当前编译表一致（${Object.keys(FILE_NAMES).length} 个文件，${bytes} 字节）`
    : `数据版本 ${result.version} 已固化：${Object.keys(FILE_NAMES).length} 个文件，${bytes} 字节（data/versions/${result.version}/）`);
}
