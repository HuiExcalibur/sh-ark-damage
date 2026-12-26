import { SHARE_VERSION } from '../data/versions.js';
/**
 * 状态默认值、归一化与选择动作。
 * 数据来源：通过版本 loader 加载的静态 PRTS 数据包。
 * 这一层属于应用状态，依赖适配器与领域规则，不属于底层数据。
 * 状态是纯 JSON；URL hash 分享与 localStorage 都只保存“选择/手动覆盖”，不保存整份 PRTS 数据库。
 */
import { ADAPTERS, ADAPTER_LIST } from '../adapters/index.js';
import { BUFF_TYPES } from './buff-types.js';
import {
  DAMAGE_TYPES, SCOPES, clipText, normalizeDamageIncreaseGroup,
} from '../engine/effect-schema.js';
import { REPLACEABLE_MODULES, normalizeStoredOverride } from '../engine/module-overrides.js';
import {
  PRTS_OPERATORS, getOperatorById, getSkill, getSkillLevel, defaultSkillFor, maxPotentialOf, getModule,
} from '../data/prts-dataset.js';
import { resolveSkillFields,validSubjectAttack,validBasis } from '../mechanics/skills.js';
import { DEFAULT_OPERATOR_ID, skillInputSyncFields } from '../mechanics/rules/skill-editor.js';

let idCounter = 0;

export function newId(prefix = 'id') {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export const DEFAULT_SETTINGS = Object.freeze({ fps: 30 });
const defaultOperator = () => getOperatorById(DEFAULT_OPERATOR_ID) ?? PRTS_OPERATORS[0];
// Conditional inputs cover reviewed talents, module traits and skill stacks.
// They share one portable key/value map so older links and undo snapshots stay intact.
const CONDITION_INPUT_KEY = /^char_[A-Za-z0-9_]+:(?:talent:\d+|skill:[A-Za-z0-9_]+|module:[A-Za-z][A-Za-z0-9]*):[A-Za-z][A-Za-z0-9_]*$/;

function finite(value, fallback) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function bounded(value, fallback, min, max) {
  return Math.min(max, Math.max(min, finite(value, fallback)));
}

function bool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

const SKILL_NUMBERS = {
  selfAtkPct: [-100, 100_000, 0],
  selfAspd: [-1000, 10_000, 0],
  intervalAdd: [-600, 600, 0],
  attackScale: [0, 100_000, 1],
  flatDamage: [-1_000_000, 10_000_000, 0],
  hitsPerAttack: [1, 100, 1],
  selfDamageScale: [0, 100_000, 1],
  windowDuration: [0.01, 3600, 15],
};

/** 从冻结的运行时技能字段创建默认技能状态（选择干员/技能/等级时使用）。 */
export function createSkillState(operator, skill, levelData, state) {
  const { fields, primaryRule } = resolveSkillFields(operator, skill, levelData, state);
  return {
    ...(primaryRule?.subject ? {subjectAttack:0} : {}),
    ...(primaryRule?.basis ? {basisValue:null} : {}),
    id: skill.id,
    level: levelData.level,
    damageType: fields.damageType,
    selfAtkPct: fields.selfAtkPct,
    selfAspd: fields.selfAspd,
    intervalAdd: fields.intervalAdd,
    attackScale: fields.attackScale,
    flatDamage: fields.flatDamage,
    hitsPerAttack: fields.hitsPerAttack,
    selfDamageScale: fields.selfDamageScale,
    windowDuration: fields.windowDuration,
    measure: fields.measure,
    firstHit: fields.firstHit,
  };
}

function normalizeSkillState(raw, operator, skill, levelData) {
  const fallback = createSkillState(operator, skill, levelData);
  const source = raw && typeof raw === 'object' ? raw : {};
  const out = { ...fallback };
  if(Object.hasOwn(fallback,'subjectAttack') && validSubjectAttack(source.subjectAttack)) out.subjectAttack=source.subjectAttack;
  if(Object.hasOwn(fallback,'basisValue') && validBasis(source.basisValue)) out.basisValue=source.basisValue;
  for (const [key, [min, max, def]] of Object.entries(SKILL_NUMBERS)) {
    let value = bounded(source[key], fallback[key] ?? def, min, max);
    if (key === 'hitsPerAttack') value = Math.max(1, Math.floor(value));
    out[key] = value;
  }
  out.damageType = oneOf(source.damageType, DAMAGE_TYPES, fallback.damageType);
  out.measure = oneOf(source.measure, ['window', 'hit'], fallback.measure);
  out.firstHit = oneOf(source.firstHit, ['after', 'immediate'], fallback.firstHit);
  out.id = skill.id;
  out.level = levelData.level;
  return out;
}

function normalizeOperatorSelection(raw, operator) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const maxPotential = maxPotentialOf(operator);
  const potential = Math.min(maxPotential, Math.max(1, Math.trunc(finite(source.potential, 1))));
  const module = getModule(operator, source.moduleId);
  const moduleId = module ? module.id : 'none';
  const moduleStage = module ? Math.min(3, Math.max(1, Math.trunc(finite(source.moduleStage, 3)))) : 3;
  return { id: operator.id, potential, moduleId, moduleStage };
}

function normalizeEffectRows(rawRows) {
  if (!Array.isArray(rawRows)) return [];
  const out = [];
  for (const row of rawRows.slice(0, 60)) {
    if (!row || typeof row !== 'object' || !BUFF_TYPES[row.type]) continue;
    const def = BUFF_TYPES[row.type];
    const normalized = {
      id: typeof row.id === 'string' && row.id ? clipText(row.id, 80) : newId('fx'),
      enabled: row.enabled !== false,
      label: clipText(row.label || def.label, 80) || def.label,
      type: row.type,
      value: bounded(row.value, def.defaultValue, -1_000_000, 1_000_000),
    };
    if (def.grouped && Object.hasOwn(row, 'groupKey')) {
      normalized.groupKey = normalizeDamageIncreaseGroup(row.groupKey);
    }
    out.push(normalized);
  }
  return out;
}

function normalizeFragileRows(rawRows) {
  if (!Array.isArray(rawRows)) return [];
  const out = [];
  for (const row of rawRows.slice(0, 60)) {
    if (!row || typeof row !== 'object') continue;
    out.push({
      id: typeof row.id === 'string' && row.id ? clipText(row.id, 80) : newId('fragile'),
      enabled: row.enabled !== false,
      label: clipText(row.label || '脆弱', 60) || '脆弱',
      scope: oneOf(row.scope, SCOPES, 'all'),
      value: bounded(row.value, 0, -1000, 1_000_000),
    });
  }
  return out;
}

function normalizeEnemy(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: source.enabled !== false,
    defense: bounded(source.defense, 0, 0, 10_000_000),
    resistance: bounded(source.resistance, 0, 0, 100),
    elementalResistance: bounded(source.elementalResistance, 0, 0, 100),
    elementDirectResistance: bounded(source.elementDirectResistance, 0, 0, 100),
    defFlatReduce: bounded(source.defFlatReduce, 0, 0, 10_000_000),
    defPctReduce: bounded(source.defPctReduce, 0, 0, 100),
    resFlatReduce: bounded(source.resFlatReduce, 0, 0, 100),
    resPctReduce: bounded(source.resPctReduce, 0, 0, 100),
    defFlatPen: bounded(source.defFlatPen, 0, 0, 10_000_000),
    defPctPen: bounded(source.defPctPen, 0, 0, 100),
    resFlatPen: bounded(source.resFlatPen, 0, 0, 100),
    resPctPen: bounded(source.resPctPen, 0, 0, 100),
    damageReduction: bounded(source.damageReduction, 0, 0, 100),
    fragile: normalizeFragileRows(source.fragile),
  };
}

function normalizeModeState(raw) {
  const out = {};
  const source = raw && typeof raw === 'object' ? raw : {};
  for (const adapter of ADAPTER_LIST) {
    const incoming = source[adapter.id] && typeof source[adapter.id] === 'object' ? source[adapter.id] : {};
    const defaults = { ...adapter.defaultState, ...adapter.fieldDefaults?.(incoming) };
    const state = {};
    for (const [key, def] of Object.entries(defaults)) {
      const value = incoming[key];
      if (typeof def === 'number') state[key] = finite(value, def);
      else if (typeof def === 'boolean') state[key] = bool(value, def);
      else if (typeof def === 'string') state[key] = typeof value === 'string' ? clipText(value, 60) : def;
      else state[key] = def;
    }
    out[adapter.id] = { ...state, ...adapter.normalizeExtras?.(incoming) };
  }
  return out;
}

function normalizeTalentInputs(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!CONDITION_INPUT_KEY.test(key)) continue;
    if (value === true || value === false) out[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = Math.max(-1_000_000, Math.min(1_000_000, value));
    else if (typeof value === 'string' && value.length <= 80) out[key] = value;
  }
  return out;
}

function normalizeOverrides(raw) {
  const out = {};
  const source = raw && typeof raw === 'object' ? raw : {};
  for (const meta of REPLACEABLE_MODULES) {
    out[meta.id] = normalizeStoredOverride(meta.id, source[meta.id]);
  }
  return out;
}

export function createInitialState() {
  const operator = defaultOperator();
  if (!operator) throw new Error('尚未加载数据版本，无法创建初始状态');
  const skill = defaultSkillFor(operator);
  const level = skill.levels.at(-1);
  const modeState = {};
  for (const adapter of ADAPTER_LIST) modeState[adapter.id] = { ...(adapter.defaultState ?? {}) };
  return {
    version: SHARE_VERSION,
    mode: 'standard',
    operator: { id: operator.id, potential: 1, moduleId: 'none', moduleStage: 3 },
    skill: createSkillState(operator, skill, level),
    offense: { enabled: true, effects: [] },
    enemy: {
      enabled: true,
      defense: 0,
      resistance: 0,
      elementalResistance: 0,
      elementDirectResistance: 0,
      defFlatReduce: 0,
      defPctReduce: 0,
      resFlatReduce: 0,
      resPctReduce: 0,
      defFlatPen: 0,
      defPctPen: 0,
      resFlatPen: 0,
      resPctPen: 0,
      damageReduction: 0,
      fragile: [],
    },
    modeState,
    settings: { ...DEFAULT_SETTINGS },
    moduleOverrides: normalizeOverrides({}),
  };
}

/** 把不可信 JSON 夹成安全、字段齐全的状态。v1 旧状态不迁移，回退到初始演示状态。 */
export function normalizeState(raw) {
  const base = createInitialState();
  if (!raw || typeof raw !== 'object' || raw.version !== SHARE_VERSION) return base;

  const operator = getOperatorById(raw.operator?.id) ?? defaultOperator();
  if (!operator) throw new Error('尚未加载数据版本，无法归一化状态');
  const operatorSelection = normalizeOperatorSelection(raw.operator, operator);
  const skill = getSkill(operator, raw.skill?.id) ?? defaultSkillFor(operator);
  const levelData = getSkillLevel(skill, raw.skill?.level) ?? skill.levels.at(-1);

  const mode = Object.prototype.hasOwnProperty.call(ADAPTERS, raw.mode) ? raw.mode : 'standard';
  const adapter = ADAPTERS[mode];
  const fps = finite(raw.settings?.fps, adapter.defaultFps ?? 30);

  const normalized = {
    version: SHARE_VERSION,
    mode,
    operator: operatorSelection,
    skill: normalizeSkillState(raw.skill, operator, skill, levelData),
    offense: {
      enabled: raw.offense?.enabled !== false,
      effects: normalizeEffectRows(raw.offense?.effects),
    },
    enemy: normalizeEnemy(raw.enemy),
    modeState: normalizeModeState(raw.modeState),
    settings: { fps: Math.min(240, Math.max(1, Math.round(fps) || 30)) },
    moduleOverrides: normalizeOverrides(raw.moduleOverrides),
  };
  const talentInputs = normalizeTalentInputs(raw.talentInputs);
  if (Object.keys(talentInputs).length) normalized.talentInputs = talentInputs;
  return normalized;
}

export function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

// ---------------------------------------------------------------------------
// 选择变化（UI 调用；集中在这里便于单元测试）
// ---------------------------------------------------------------------------

export function setOperatorSelection(state, operatorId) {
  const operator = getOperatorById(operatorId);
  if (!operator) return state;
  const skill = defaultSkillFor(operator);
  return {
    ...state,
    operator: { id: operator.id, potential: 1, moduleId: 'none', moduleStage: 3 },
    skill: createSkillState(operator, skill, skill.levels.at(-1), state),
  };
}

export function setSkillSelection(state, skillId) {
  const operator = getOperatorById(state.operator?.id);
  if (!operator) return state;
  const skill = getSkill(operator, skillId);
  if (!skill) return state;
  const levelData = state.skill?.id === 'normal' ? skill.levels.at(-1) : getSkillLevel(skill, state.skill?.level) ?? skill.levels.at(-1);
  return { ...state, skill: createSkillState(operator, skill, levelData, state) };
}

export function setSkillLevelSelection(state, level) {
  const operator = getOperatorById(state.operator?.id);
  const skill = operator ? getSkill(operator, state.skill?.id) : null;
  if (!operator || !skill) return state;
  const levelData = getSkillLevel(skill, level);
  if (!levelData) return state;
  const next=createSkillState(operator,skill,levelData,state);
  if(Object.hasOwn(next,'subjectAttack')) next.subjectAttack=state.skill.subjectAttack??0;
  if(Object.hasOwn(next,'basisValue')) next.basisValue=state.skill.basisValue??null;
  return { ...state, skill: next };
}

export function setPotentialSelection(state, potential) {
  const operator = getOperatorById(state.operator?.id);
  if (!operator) return state;
  const next = Math.min(maxPotentialOf(operator), Math.max(1, Math.trunc(finite(potential, 1))));
  return { ...state, operator: { ...state.operator, potential: next } };
}

export function setModuleSelection(state, moduleId) {
  const operator = getOperatorById(state.operator?.id);
  if (!operator) return state;
  if (moduleId === 'none') return { ...state, operator: { ...state.operator, moduleId: 'none', moduleStage: 3 } };
  const module = getModule(operator, moduleId);
  if (!module) return state;
  return { ...state, operator: { ...state.operator, moduleId: module.id, moduleStage: 3 } };
}

export function setModuleStageSelection(state, stage) {
  const next = Math.min(3, Math.max(1, Math.trunc(finite(stage, 3))));
  const operator = getOperatorById(state.operator?.id);
  if (!operator || !getModule(operator, state.operator?.moduleId)) return state;
  return { ...state, operator: { ...state.operator, moduleStage: next } };
}

export function setTalentInput(state, key, value) {
  if (typeof key !== 'string' || !CONDITION_INPUT_KEY.test(key)) return state;
  const inputs = { ...(state.talentInputs ?? {}) };
  if (value === true || value === false) inputs[key] = value;
  else if (typeof value === 'number' && Number.isFinite(value)) {
    inputs[key] = Math.max(-1_000_000, Math.min(1_000_000, value));
  } else if (typeof value === 'string' && value.length <= 80) inputs[key] = value;
  else delete inputs[key];
  const next = { ...state };
  if (Object.keys(inputs).length) next.talentInputs = inputs;
  else delete next.talentInputs;
  const syncFields = skillInputSyncFields(state.operator.id, state.skill.id, key);
  if (syncFields) {
    const synced = setSkillLevelSelection(next, state.skill.level).skill;
    const patch = {};
    for (const field of syncFields) patch[field] = synced[field];
    next.skill = { ...state.skill, ...patch };
  }
  return next;
}

/**
 * 切换玩法模式。高级配置可沿用该模式之前填过的参数；快速计算只取模式默认值，
 * 同时把逻辑帧率恢复为该模式的默认值。
 */
export function setModeSelection(state, modeId, { resetModeState = false } = {}) {
  const adapter = ADAPTERS[modeId];
  if (!adapter) return state;
  const defaults = adapter.defaultState ?? {};
  const nextModeState = resetModeState
    ? { ...defaults }
    : { ...defaults, ...(state.modeState?.[modeId] ?? {}) };
  return {
    ...state,
    mode: modeId,
    modeState: { ...(state.modeState ?? {}), [modeId]: nextModeState },
    settings: { ...(state.settings ?? {}), fps: adapter.defaultFps ?? 30 },
  };
}
