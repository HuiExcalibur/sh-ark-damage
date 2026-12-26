/**
 * 可选模块替换：用符合协议的模块 JSON 替换某个模块当前的输出。
 *
 * 干员与技能是必选模块，只从 PRTS 选择结果生成，不开放替换。
 * 可选的增益 / 目标模块才允许替换：
 *   offense → 攻击力收益 & 倍率乘区模块的 effects
 *   enemy   → 敌方抗性 & 减伤/增伤模块的 effects
 * 界面不发起网络请求；本模块只做离线解析与校验。
 *
 * JSON 形状：
 *   { name?, description?, effects: Effect[], warnings?: string[], notes?: string[] }
 */
import { clipText, normalizeEffectArray } from './effect-schema.js';
import { validateDirectDamage } from './direct-damage.js';
import { MAX_MODULE_DIRECT_DAMAGE_COMPONENTS, MAX_SOURCE_URL_LENGTH } from './consts/limits.js';

export class ModuleOverrideError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ModuleOverrideError';
  }
}

// 可替换模块与校验权限/上限的唯一只读声明；公开元数据仅由此派生。
const MODULE_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: 'offense', label: '攻击力收益 & 倍率乘区',
    requiredHint: '提供 effects 数组；可另附 damageComponents 直接附伤数组。',
    maxDirectDamageComponents: MAX_MODULE_DIRECT_DAMAGE_COMPONENTS,
  }),
  Object.freeze({
    id: 'enemy', label: '敌方抗性 & 减伤 / 增伤',
    requiredHint: '顶层（或数组本身）为 effects 列表；用 defense.base、resistance.base、fragile 等效果描述目标。',
    maxDirectDamageComponents: 0,
  }),
]);

const MODULE_DEFINITIONS_BY_ID = new Map(MODULE_DEFINITIONS.map((item) => [item.id, item]));

function publicModuleMeta(definition) {
  return {
    id: definition.id,
    label: definition.label,
    requiredHint: definition.requiredHint,
  };
}

function moduleDefinition(moduleId) {
  return MODULE_DEFINITIONS_BY_ID.get(moduleId) ?? null;
}

export const REPLACEABLE_MODULES = MODULE_DEFINITIONS.map(publicModuleMeta);

export function isReplaceableModule(moduleId) {
  return moduleDefinition(moduleId) !== null;
}

export function replaceableModuleMeta(moduleId) {
  const definition = moduleDefinition(moduleId);
  return definition ? publicModuleMeta(definition) : null;
}

function uniqueMessages(list, limit = 12, maxLength = 220) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((item) => typeof item === 'string' && item.trim() !== '').map((item) => clipText(item, maxLength)))].slice(0, limit);
}

function normalizePayload(moduleId, raw) {
  if (!isReplaceableModule(moduleId)) {
    throw new ModuleOverrideError(`模块「${moduleId}」不可替换：干员与技能固定从 PRTS 选择，只有可选的攻击力收益 / 敌方模块支持外部替换。`);
  }
  const definition = moduleDefinition(moduleId);
  let source = raw;
  if (Array.isArray(source)) source = { effects: source };
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new ModuleOverrideError('模块替换 JSON 必须是对象，或直接是 effects 数组。');
  }
  if (source.effects !== undefined && !Array.isArray(source.effects)) {
    throw new ModuleOverrideError('effects 必须是数组。');
  }
  const effectsInput = source.effects ?? [];
  if (!Array.isArray(source.effects)) {
    throw new ModuleOverrideError(`${definition.label}模块替换 JSON 需要 effects 数组（也可直接返回 effects 数组）。`);
  }

  const { effects, skipped } = normalizeEffectArray(effectsInput);
  const components = validateDirectDamage(source.damageComponents ?? []);
  if (components.some(item => item.prob !== undefined)) {
    throw new ModuleOverrideError('外部附伤不支持独立触发概率。');
  }
  if (components.some(item => item.trigger.type === 'explicitCount')) {
    throw new ModuleOverrideError('外部附伤不支持独立触发次数。');
  }
  if (components.some(item => item.base.ref === 'defAfterReduce')) {
    throw new ModuleOverrideError('外部附伤只支持固定值或最终攻击力基数。');
  }
  if (components.length > definition.maxDirectDamageComponents) {
    throw new ModuleOverrideError(`只有增益模块可提供直接附伤，最多 ${MAX_MODULE_DIRECT_DAMAGE_COMPONENTS} 条。`);
  }

  return {
    name: clipText(source.name ?? source.title ?? `外部替换 · ${definition.label}`, 64) || `外部替换 · ${definition.label}`,
    description: clipText(source.description ?? '', 240),
    facts: {},
    effects,
    ...(components.length ? { damageComponents: components } : {}),
    warnings: [...uniqueMessages(source.warnings), ...skipped.slice(0, 8)],
    notes: uniqueMessages(source.notes),
  };
}

/**
 * 解析程序传入的模块替换 JSON，返回可直接存入 state.moduleOverrides[moduleId] 的对象。
 */
export function parseModuleReplacement(moduleId, input, { sourceUrl = null } = {}) {
  let raw = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch (error) {
      throw new ModuleOverrideError(`JSON 解析失败：${error.message}`);
    }
  }
  let payload;
  try {
    payload = normalizePayload(moduleId, raw);
  } catch (error) {
    if (error instanceof ModuleOverrideError) throw error;
    throw new ModuleOverrideError(error?.message ?? String(error));
  }
  return {
    ...payload,
    sourceUrl: sourceUrl ? clipText(sourceUrl, MAX_SOURCE_URL_LENGTH) : null,
    loadedAt: new Date().toISOString(),
  };
}

/** 状态归一化用：只接受已经规范过的 stored 结构，返回 null 表示忽略。 */
export function normalizeStoredOverride(moduleId, stored) {
  if (!isReplaceableModule(moduleId) || !stored || typeof stored !== 'object') return null;
  try {
    const payload = normalizePayload(moduleId, stored);
    return {
      ...payload,
      sourceUrl: typeof stored.sourceUrl === 'string' ? clipText(stored.sourceUrl, MAX_SOURCE_URL_LENGTH) : null,
      loadedAt: typeof stored.loadedAt === 'string' ? clipText(stored.loadedAt, 40) : '',
    };
  } catch {
    return null;
  }
}

/** 把已加载的 override 变回 plan 里的 module 对象（替换原模块的同 id 输出）。 */
export function overrideToModule(moduleId, override) {
  validateDirectDamage(override.damageComponents ?? []);
  const definition = moduleDefinition(moduleId);
  return {
    id: moduleId,
    name: override.name ?? `外部替换 · ${definition?.label ?? moduleId}`,
    enabled: true,
    // 执行类型、组合与批准信息只能来自可信模块，忽略外部传入的任何 facts。
    facts: {},
    effects: override.effects ?? [],
    ...(override.damageComponents ? { damageComponents: override.damageComponents.map((c,i) => ({ ...c, id: `external-${i}` })) } : {}),
    warnings: override.warnings ?? [],
    notes: override.notes ?? [],
    sourceUrl: override.sourceUrl ?? null,
    replaced: true,
  };
}
