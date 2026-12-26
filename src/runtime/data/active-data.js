/**
 * Mutable runtime data containers. The version loader validates and stages one
 * complete snapshot before committing it; exported references stay stable for
 * existing readers, and a failed preparation leaves every active container untouched.
 */
export const PRTS_OPERATORS = [];
export const PRTS_SNAPSHOT = {};
export const SKILL_FIELDS = new Map();
export const SKILL_FIELDS_META = {};
export const SKILL_RULES = new Map();
export const ZERO_RULES = new Map();
export const ATTACK_PROCS = new Map();
export const DRONE_BLAST = {};
export const DRONE_TALENTS = new Map();
export const HP_RULES = new Map();
export const PASSIVES = new Map();
export const PASSIVES_V2 = new Set();
export const PENETRATION = new Map();
export const PHYSICAL_BONUSES = new Map();
export const TALENT_RULES = new Map();
export const TALENT_TEMPLATES = new Map();
export const TALENT_CATALOG = new Map();
export const MODULE_RULES = new Map();
export const MODULE_TEMPLATES = new Map();

let activeManifest = null;
let activeVersion = null;
let generation = 0;
const listeners = new Set();

function requireMap(value, name) {
  if (!(value instanceof Map)) throw new Error(`数据包缺少映射：${name}`);
  return new Map(value);
}

function requireSet(value, name) {
  if (!(value instanceof Set)) throw new Error(`数据包缺少集合：${name}`);
  return new Set(value);
}

function requireObject(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`数据包缺少对象：${name}`);
  return { ...value };
}

function replaceArray(target, source) {
  target.splice(0, target.length, ...source);
}

function replaceMap(target, source) {
  target.clear();
  for (const [key, value] of source) target.set(key, value);
}

function replaceSet(target, source) {
  target.clear();
  for (const value of source) target.add(value);
}

function replaceObject(target, source) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, source);
}

export function onDataPackageChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getActiveDatasetVersion() {
  return activeVersion;
}

export function getActiveManifest() {
  return activeManifest;
}

export function getDataGeneration() {
  return generation;
}

export function installDataPackage(data, manifest = data?.manifest) {
  if (!data || !manifest || typeof manifest.datasetVersion !== 'string' || !manifest.datasetVersion) {
    throw new Error('无法安装不完整的数据版本包');
  }
  if (!Array.isArray(data.operators) || data.operators.length === 0) throw new Error('数据包缺少干员列表');
  const passive = data.passives ?? {};
  const mechanics = data.mechanics ?? {};
  const snapshot = {
    operators: [...data.operators],
    snapshot: requireObject(data.snapshot, 'snapshot'),
    skillFields: requireMap(data.skillFields, 'skillFields'),
    skillFieldsMeta: requireObject(data.skillFieldsMeta, 'skillFieldsMeta'),
    skillRules: requireMap(data.skillRules, 'skillRules'),
    zeroRules: requireMap(data.zeroRules, 'zeroRules'),
    attackProcs: requireMap(passive.ATTACK_PROCS, 'passives.ATTACK_PROCS'),
    droneBlast: requireObject(passive.DRONE_BLAST, 'passives.DRONE_BLAST'),
    droneTalents: requireMap(passive.DRONE_TALENTS, 'passives.DRONE_TALENTS'),
    hpRules: requireMap(passive.HP_RULES, 'passives.HP_RULES'),
    passives: requireMap(passive.PASSIVES, 'passives.PASSIVES'),
    passivesV2: requireSet(passive.PASSIVES_V2, 'passives.PASSIVES_V2'),
    penetration: requireMap(passive.PENETRATION, 'passives.PENETRATION'),
    physicalBonuses: requireMap(passive.PHYSICAL_BONUSES, 'passives.PHYSICAL_BONUSES'),
    talentRules: requireMap(passive.TALENT_RULES, 'passives.TALENT_RULES'),
    talentTemplates: requireMap(passive.TALENT_TEMPLATES, 'passives.TALENT_TEMPLATES'),
    talentCatalog: requireMap(passive.TALENT_CATALOG, 'passives.TALENT_CATALOG'),
    moduleRules: requireMap(mechanics.MODULE_RULES, 'mechanics.MODULE_RULES'),
    moduleTemplates: requireMap(mechanics.MODULE_TEMPLATES, 'mechanics.MODULE_TEMPLATES'),
    manifest,
  };

  replaceArray(PRTS_OPERATORS, snapshot.operators);
  replaceObject(PRTS_SNAPSHOT, snapshot.snapshot);
  replaceMap(SKILL_FIELDS, snapshot.skillFields);
  replaceObject(SKILL_FIELDS_META, snapshot.skillFieldsMeta);
  replaceMap(SKILL_RULES, snapshot.skillRules);
  replaceMap(ZERO_RULES, snapshot.zeroRules);
  replaceMap(ATTACK_PROCS, snapshot.attackProcs);
  replaceObject(DRONE_BLAST, snapshot.droneBlast);
  replaceMap(DRONE_TALENTS, snapshot.droneTalents);
  replaceMap(HP_RULES, snapshot.hpRules);
  replaceMap(PASSIVES, snapshot.passives);
  replaceSet(PASSIVES_V2, snapshot.passivesV2);
  replaceMap(PENETRATION, snapshot.penetration);
  replaceMap(PHYSICAL_BONUSES, snapshot.physicalBonuses);
  replaceMap(TALENT_RULES, snapshot.talentRules);
  replaceMap(TALENT_TEMPLATES, snapshot.talentTemplates);
  replaceMap(TALENT_CATALOG, snapshot.talentCatalog);
  replaceMap(MODULE_RULES, snapshot.moduleRules);
  replaceMap(MODULE_TEMPLATES, snapshot.moduleTemplates);

  activeManifest = snapshot.manifest;
  activeVersion = snapshot.manifest.datasetVersion;
  generation += 1;
  for (const listener of [...listeners]) {
    try {
      listener({ manifest: activeManifest, generation });
    } catch (error) {
      console.error('数据包更新监听器失败：', error);
    }
  }
}
