import { ENGINE_VERSION } from './versions.js';
import { normalizeTalentRule } from './talent-input.js';

export const DATA_SCHEMA_VERSION = 1;
export const DATA_CONTRACT_VERSION = 2;
export const RUNTIME_CONTRACT_CAPABILITY = 'runtime-contract-v2';
export const SUPPORTED_DATA_CONTRACTS = Object.freeze([1, DATA_CONTRACT_VERSION]);
export const SUPPORTED_CAPABILITIES = Object.freeze([
  'skill-rules-v1', 'passives-v3', 'module-mechanics-v1', 'direct-damage-v1',
  RUNTIME_CONTRACT_CAPABILITY,
]);
export const DATA_FILE_KEYS = Object.freeze([
  'operators', 'skillFields', 'skillRules', 'passives', 'mechanics',
]);

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const safePath = /^[A-Za-z0-9._/-]+$/;
const sha256Pattern = /^[0-9a-f]{64}$/;

function parts(version) {
  const match = typeof version === 'string' ? versionPattern.exec(version) : null;
  if (!match) return null;
  return match.slice(1).map(Number);
}

export function compareVersions(left, right) {
  const a = parts(left), b = parts(right);
  if (!a || !b) throw new Error(`版本号格式无效：${left} / ${right}`);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

export function validateVersionId(version) {
  if (typeof version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(version)) {
    throw new Error(`数据版本号无效：${String(version)}`);
  }
  return version;
}

export function validateDataIndex(index) {
  if (!index || typeof index !== 'object' || Array.isArray(index) || index.schemaVersion !== 1) {
    throw new Error('数据版本索引格式无效');
  }
  if (!Array.isArray(index.versions) || index.versions.length === 0) throw new Error('数据版本索引没有可用版本');
  const seen = new Set();
  for (const version of index.versions) {
    validateVersionId(version);
    if (seen.has(version)) throw new Error(`数据版本索引重复：${version}`);
    seen.add(version);
  }
  validateVersionId(index.defaultVersion);
  if (!seen.has(index.defaultVersion)) throw new Error('默认数据版本不在索引列表中');
  return index;
}

export function engineIsCompatible(manifest, engineVersion = ENGINE_VERSION) {
  const range = manifest.engineCompatibility;
  const min = range?.minVersion, max = range?.maxVersionExclusive;
  if (!parts(min) || !parts(max) || compareVersions(min, max) >= 0) throw new Error('数据版本引擎兼容范围无效');
  return compareVersions(engineVersion, min) >= 0 && compareVersions(engineVersion, max) < 0;
}

export function dataContractVersion(manifest) {
  return Object.hasOwn(manifest ?? {}, 'runtimeContractVersion') ? manifest.runtimeContractVersion : 1;
}

export function validateManifest(manifest, {
  expectedVersion = null, engineVersion = ENGINE_VERSION, checkEngine = true,
  supportedContracts = SUPPORTED_DATA_CONTRACTS, supportedCapabilities = SUPPORTED_CAPABILITIES,
} = {}) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || manifest.schemaVersion !== 1) {
    throw new Error('数据版本 manifest 格式无效');
  }
  if (manifest.dataSchemaVersion !== DATA_SCHEMA_VERSION) {
    throw new Error(`不支持的数据 schema 版本：${String(manifest.dataSchemaVersion)}`);
  }
  validateVersionId(manifest.datasetVersion);
  if (expectedVersion && manifest.datasetVersion !== expectedVersion) {
    throw new Error(`数据版本目录与 manifest 不一致：${expectedVersion} / ${manifest.datasetVersion}`);
  }
  if (!parts(manifest.engineVersion) || !parts(engineVersion)) throw new Error('引擎版本号格式无效');
  if (!manifest.engineCompatibility || typeof manifest.engineCompatibility !== 'object' ||
      !parts(manifest.engineCompatibility.minVersion) || !parts(manifest.engineCompatibility.maxVersionExclusive)) {
    throw new Error('数据版本缺少有效的引擎兼容范围');
  }
  if (!Array.isArray(manifest.capabilities)) throw new Error('数据版本缺少能力列表');
  if (manifest.capabilities.some(item => typeof item !== 'string')) throw new Error('数据版本能力列表包含无效项');
  if (new Set(manifest.capabilities).size !== manifest.capabilities.length) throw new Error('数据版本能力列表包含重复项');
  const contract = dataContractVersion(manifest);
  if (!Number.isSafeInteger(contract) || contract < 1) throw new Error('数据包运行时契约版本无效');
  if (!supportedContracts.includes(contract)) {
    throw new Error(`数据包需要运行时契约 v${contract}，当前仅支持 ${supportedContracts.map(item => `v${item}`).join('、')}`);
  }
  if (contract >= 2 && !manifest.capabilities.includes(RUNTIME_CONTRACT_CAPABILITY)) {
    throw new Error(`数据包运行时契约 v${contract} 缺少 ${RUNTIME_CONTRACT_CAPABILITY} 能力声明`);
  }
  const unsupported = manifest.capabilities.filter(item => !supportedCapabilities.includes(item));
  if (unsupported.length) throw new Error(`运行时不支持数据包能力：${unsupported.join('、')}`);
  if (checkEngine && !engineIsCompatible(manifest, engineVersion)) {
    throw new Error(`数据版本 ${manifest.datasetVersion} 不兼容当前引擎 ${engineVersion}（需要 ${manifest.engineCompatibility.minVersion} ≤ 引擎 < ${manifest.engineCompatibility.maxVersionExclusive}）`);
  }
  if (!manifest.files || typeof manifest.files !== 'object') throw new Error('数据版本缺少文件清单');
  for (const key of DATA_FILE_KEYS) {
    const entry = manifest.files[key];
    if (!entry || typeof entry !== 'object') throw new Error(`数据版本缺少文件：${key}`);
    if (typeof entry.path !== 'string' || !safePath.test(entry.path) || entry.path.startsWith('/') ||
        entry.path.split('/').includes('..')) throw new Error(`数据文件路径无效：${String(entry.path)}`);
    if (!Number.isSafeInteger(entry.bytes) || entry.bytes <= 0) throw new Error(`数据文件大小无效：${key}`);
    if (typeof entry.sha256 !== 'string' || !sha256Pattern.test(entry.sha256)) throw new Error(`数据文件 hash 无效：${key}`);
    if (entry.encoding !== undefined && entry.encoding !== 'gzip') throw new Error(`不支持的数据文件编码：${key}/${String(entry.encoding)}`);
  }
  return manifest;
}

function mapFrom(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`数据文件缺少映射对象：${name}`);
  return new Map(Object.entries(value));
}

function talentRuleMap(value, name) {
  const rules = mapFrom(value, name);
  for (const [operatorId, entries] of rules) {
    if (Array.isArray(entries)) rules.set(operatorId, entries.map(normalizeTalentRule));
  }
  return rules;
}

function plainObject(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`数据文件缺少对象：${name}`);
  return value;
}

export function decodeDataFiles(files) {
  const operators = files.operators;
  if (!operators || !Array.isArray(operators.operators) || operators.operators.length === 0) {
    throw new Error('数据文件 operators.json 无效');
  }
  plainObject(operators.snapshot, 'operators.snapshot');
  const fields = files.skillFields;
  plainObject(fields, 'skillFields');
  const rules = files.skillRules;
  plainObject(rules?.skillRules, 'skillRules.skillRules');
  plainObject(rules?.zeroRules, 'skillRules.zeroRules');
  const passive = files.passives;
  plainObject(passive, 'passives');
  const mechanics = files.mechanics;
  plainObject(mechanics?.moduleRules, 'mechanics.moduleRules');
  plainObject(mechanics?.moduleTemplates, 'mechanics.moduleTemplates');
  if (!Array.isArray(passive.passivesV2)) throw new Error('passives.passivesV2 必须为数组');
  return {
    operators: operators.operators,
    snapshot: operators.snapshot,
    skillFields: mapFrom(fields.fields, 'skillFields.fields'),
    skillFieldsMeta: plainObject(fields.meta, 'skillFields.meta'),
    skillRules: mapFrom(rules.skillRules, 'skillRules.skillRules'),
    zeroRules: mapFrom(rules.zeroRules, 'skillRules.zeroRules'),
    passives: {
      ATTACK_PROCS: mapFrom(passive.attackProcs, 'passives.attackProcs'),
      DRONE_BLAST: plainObject(passive.droneBlast, 'passives.droneBlast'),
      DRONE_TALENTS: mapFrom(passive.droneTalents, 'passives.droneTalents'),
      HP_RULES: mapFrom(passive.hpRules, 'passives.hpRules'),
      PASSIVES: mapFrom(passive.passives, 'passives.passives'),
      PASSIVES_V2: new Set(passive.passivesV2),
      PENETRATION: mapFrom(passive.penetration, 'passives.penetration'),
      PHYSICAL_BONUSES: mapFrom(passive.physicalBonuses, 'passives.physicalBonuses'),
      TALENT_RULES: talentRuleMap(passive.talentRules, 'passives.talentRules'),
      TALENT_TEMPLATES: mapFrom(passive.talentTemplates, 'passives.talentTemplates'),
      TALENT_CATALOG: mapFrom(passive.talentCatalog ?? {}, 'passives.talentCatalog'),
    },
    mechanics: {
      MODULE_RULES: mapFrom(mechanics.moduleRules, 'mechanics.moduleRules'),
      MODULE_TEMPLATES: mapFrom(mechanics.moduleTemplates, 'mechanics.moduleTemplates'),
    },
  };
}
