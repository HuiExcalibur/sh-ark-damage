import { normalizeState } from '../state/defaults.js';
import { APP_VERSION, DATASET_VERSION, ENGINE_VERSION, SHARE_VERSION } from '../data/versions.js';
import { ADAPTER_LIST } from '../adapters/index.js';
import { isDamageComponentType } from '../state/buff-types.js';
import { resolveIntrinsics, attackProc } from '../mechanics/passives.js';
import { computeOperatorPanel, getOperatorById, getSkill } from '../data/prts-dataset.js';
import { skillRule } from '../mechanics/skills.js';
import { ZERO_RULES, getActiveDatasetVersion } from '../data/active-data.js';
import { SKILL_FEATURE, specificSkillShareFeature, progressionShareFeature } from '../mechanics/share-features.js';
import { progressionRule } from '../mechanics/rules/skill-progression.js';
import { SKILL_ASSUMPTION_FEATURE, activeSkillAssumptions } from '../mechanics/skill-assumptions.js';
import { resolveWindowComposition } from './modules.js';
import { clipText, DAMAGE_TYPES } from '../engine/effect-schema.js';
import { REPLACEABLE_MODULES } from '../engine/module-overrides.js';

const activeDatasetVersion = () => getActiveDatasetVersion() ?? DATASET_VERSION;

export const DAMAGE_SEMANTICS_FEATURE = 'damage-semantics-v2';
export const FULL_BENEFIT_FEATURE = 'full-benefit-defaults-v1';

function changedSkill(state) {
  const op = getOperatorById(state.operator.id);
  const rule = skillRule(op, getSkill(op, state.skill.id), state.skill.level);
  return rule?.kind === 'stats' ? null : rule;
}
function hasIntervalOverride(state) {
  return Object.values(state.moduleOverrides ?? {}).some(m => m?.effects?.some(e => e.type === 'interval' && e.mode !== 'add'));
}
function intrinsicFeatures(state) {
  const { operator } = state;
  const op=getOperatorById(operator.id);
  const panel=computeOperatorPanel(op,operator);
  const selectedSkill = getSkill(op,state.skill.id);
  const selectedRule = skillRule(op,selectedSkill,state.skill.level);
  const flags = [
    FULL_BENEFIT_FEATURE,
    ...resolveIntrinsics(operator.id,panel,{
      talentInputs:state.talentInputs??{}, skillRule:selectedRule, operator:op, skillId:state.skill.id, skillLevel:state.skill.level,
    }).features,
  ];
  if (activeSkillAssumptions(op, selectedSkill, state).length) flags.push(SKILL_ASSUMPTION_FEATURE);
  if(skillRule(op,getSkill(op,state.skill.id),state.skill.level)?.profile && changedSkill(state)?.kind!=='primary') flags.push('primary-profile-v1');
  if(attackProc(op,getSkill(op,state.skill.id),state.skill.level,panel,{ talentInputs:state.talentInputs??{}, operator:op, skillId:state.skill.id, skillLevel:state.skill.level })) flags.push('attack-proc-v1');
  if (ZERO_RULES.get(`${operator.id}:${state.skill.id}`)?.kind==='blessing') flags.push('blessing-v1');
  if (ZERO_RULES.get(`${operator.id}:${state.skill.id}`)?.kind==='nextHeal') flags.push('next-heal-v1');
  const changed = changedSkill(state);
  const feature = specificSkillShareFeature(changed);
  const progressionFeature = progressionShareFeature(
    selectedRule, state.skill.measure, progressionRule(op.id, selectedSkill.id));
  if (progressionFeature) flags.push(progressionFeature);
  if(changed?.kind==='droneScenarios') flags.push('drone-single-v1');
  if (changed?.data?.composition?.type === 'overload' && state.skill.measure === 'window') flags.push('overload-v1');
  if (changed?.data?.composition?.type === 'fixed' && state.skill.measure === 'window') {
    const { composition } = resolveWindowComposition(changed, state, op, selectedSkill,
      state.skill.measure, state.skill.windowDuration);
    if (composition) flags.push('fixed-parts-v1');
  }
  if (feature) flags.push(feature);
  return flags;
}
function modeFeatures(state) {
  const flags = new Set(ADAPTER_LIST.flatMap(a => a.requiredFeatures?.(state.modeState?.[a.id]) ?? []));
  if (state.offense?.effects?.some(row => isDamageComponentType(row.type)) || state.moduleOverrides?.offense?.damageComponents?.length) flags.add('direct-damage');
  return [...flags];
}

const invalid = (error = '配置不完整或损坏，请检查原始链接。') => ({ state: null, notice: '', error });
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const LEGACY_CRIT_NOTICE = '已忽略通用暴击扩展（暴击率/暴击伤害）效果。';
const LEGACY_CRIT_TYPES = new Set(['critRate', 'critDamage']);
const clippedText = (value, max) => typeof value === 'string' && clipText(value, max) === value;

function isLegacyCritRow(row) {
  return record(row)
    && LEGACY_CRIT_TYPES.has(row.type)
    && typeof row.enabled === 'boolean'
    && Boolean(row.id) && clippedText(row.id, 80)
    && Boolean(row.label) && clippedText(row.label, 80)
    && typeof row.value === 'number' && Number.isFinite(row.value)
    && Math.abs(row.value) <= 1_000_000;
}

function isLegacyCritEffect(effect) {
  if (!record(effect) || !LEGACY_CRIT_TYPES.has(effect.type) || effect.mode !== 'add') return false;
  if (typeof effect.value !== 'number' || !Number.isFinite(effect.value)) return false;
  if (typeof effect.source !== 'string' || effect.source.trim() === '' || clipText(effect.source, 100) !== effect.source) return false;
  if (effect.id != null && !clippedText(effect.id, 80)) return false;
  if (effect.skillDamageType != null && !DAMAGE_TYPES.includes(effect.skillDamageType)) return false;
  return ['independent', 'primaryOnly'].every(key => effect[key] == null || typeof effect[key] === 'boolean');
}

function stripLegacyCrit(raw) {
  let cleaned = raw;
  let ignored = false;
  const { offense, moduleOverrides } = raw;
  if (record(offense) && Array.isArray(offense.effects)
    && offense.effects.length <= 60 && offense.effects.some(isLegacyCritRow)) {
    cleaned = {
      ...cleaned,
      offense: { ...offense, effects: offense.effects.filter(row => !isLegacyCritRow(row)) },
    };
    ignored = true;
  }
  if (record(moduleOverrides)) {
    let overrides = null;
    for (const meta of REPLACEABLE_MODULES) {
      const override = moduleOverrides[meta.id];
      if (!record(override) || !Array.isArray(override.effects)
        || override.effects.length > 200 || !override.effects.some(isLegacyCritEffect)) continue;
      overrides ??= { ...moduleOverrides };
      overrides[meta.id] = {
        ...override,
        effects: override.effects.filter(effect => !isLegacyCritEffect(effect)),
      };
    }
    if (overrides) {
      cleaned = { ...cleaned, moduleOverrides: overrides };
      ignored = true;
    }
  }
  return { raw: cleaned, ignored };
}

function requiredFeatures(state) {
  const features = [DAMAGE_SEMANTICS_FEATURE, ...(state.manualModel === true ? ['manualModel'] : []), ...modeFeatures(state),
      ...intrinsicFeatures(state), ...(changedSkill(state) || hasIntervalOverride(state) ? [SKILL_FEATURE] : [])];
  if (hasSkillOutputInputs(state)) features.push('skill-output-v1');
  return features;
}
function hasSkillOutputInputs(state) {
  const inputs = state.talentInputs;
  if (!record(inputs)) return false;
  const prefix = `${state.operator?.id}:skill:${state.skill?.id}:`;
  return ['cycleSeconds', 'normalRounds', 'ammoSeconds', 'durationSeconds']
    .some(field => Object.prototype.hasOwnProperty.call(inputs, prefix + field));
}

export function encodeState(state) {
  const payload = {
    ...normalizeState(state),
    version: SHARE_VERSION,
    appVersion: APP_VERSION,
    datasetVersion: activeDatasetVersion(),
    engineVersion: ENGINE_VERSION,
    requiredFeatures: requiredFeatures(state),
    ...(state.manualModel === true ? { manualModel: true } : {}),
  };
  for (const override of Object.values(payload.moduleOverrides)) {
    if (override) delete override.sourceUrl;
  }
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Reject missing or silently clamped calculation fields, but tolerate extra presentation metadata.
function matchesFields(input, normalized) {
  if (!record(input)) return false;
  return Object.entries(normalized).every(([key, value]) => Array.isArray(value)
    ? Array.isArray(input[key]) && input[key].length === value.length &&
      value.every((row, i) => matchesFields(input[key][i], row))
    : value === input[key]);
}

function validConfig(raw, state) {
  if (raw.mode !== state.mode || !record(raw.modeState) || !record(raw.moduleOverrides)) return false;
  const keys = ['operator', 'skill', 'offense', 'enemy', 'settings'];
  if (state.talentInputs) keys.push('talentInputs');
  else if (raw.talentInputs !== undefined && !(record(raw.talentInputs) && Object.keys(raw.talentInputs).length === 0)) return false;
  for (const key of keys) {
    if (!matchesFields(raw[key], state[key])) return false;
  }
  const mode = state.modeState[state.mode];
  if (!matchesFields(raw.modeState[state.mode], mode)) return false;
  for (const adapter of ADAPTER_LIST) {
    const incoming = raw.modeState[adapter.id];
    if (incoming && adapter.validState && !adapter.validState(incoming)) return false;
    if (adapter.requiredFeatures?.(incoming).length && !matchesFields(incoming, state.modeState[adapter.id])) return false;
  }
  for (const [key, override] of Object.entries(state.moduleOverrides)) {
    const original = raw.moduleOverrides[key];
    if (original === null) continue;
    if (!override || !matchesFields(original, { effects: override.effects })) return false;
    override.sourceUrl = null;
  }
  return true;
}

export function readStoredState(raw) {
  try {
    if (!record(raw) || raw.version !== SHARE_VERSION) return invalid('不支持的配置版本，请重新选择。');
    if (raw.datasetVersion !== activeDatasetVersion() || raw.engineVersion !== ENGINE_VERSION) {
      return invalid('数据或引擎版本不匹配，请使用当前版本重新生成配置。');
    }
    const { raw: source, ignored } = stripLegacyCrit(raw);
    const state = normalizeState(source);
    if (!validConfig(source, state)) return invalid();
    if (source.manualModel === true) state.manualModel = true;
    if (JSON.stringify(source.requiredFeatures) !== JSON.stringify(requiredFeatures(state))) return invalid();
    return { state, notice: ignored ? LEGACY_CRIT_NOTICE : '', error: '' };
  } catch {
    return invalid();
  }
}

export function decodeShare(token) {
  try {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]+$/.test(token)) return invalid();
    const binary = atob(token.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return readStoredState(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  } catch {
    return invalid();
  }
}

export function decodeState(token) {
  return decodeShare(token).state;
}

export function readShare(hash = globalThis.location?.hash ?? '') {
  return hash.startsWith('#cfg=') ? decodeShare(hash.slice(5)) : null;
}

export function readHashState() {
  return readShare()?.state ?? null;
}

export function writeHashState(state) {
  if (typeof globalThis.history?.replaceState !== 'function' || !globalThis.location) return;
  const url = `${globalThis.location.pathname}${globalThis.location.search}#cfg=${encodeState(state)}`;
  try {
    globalThis.history.replaceState(null, '', url);
  } catch {
    /* file:// 或受限环境：忽略 hash 同步 */
  }
}
