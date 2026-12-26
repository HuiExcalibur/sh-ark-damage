/** 技能输出解析器工厂：校验显式注册项并建立私有类型映射。 */
import { SKILL_CATEGORY } from '../../mechanics/consts/skill-category.js';

const KNOWN_TYPES = new Set(Object.values(SKILL_CATEGORY));
const numberOrNull = value => (typeof value === 'number' && Number.isFinite(value) ? value : null);

function isIterable(value) {
  return value != null && typeof value !== 'string' && typeof value[Symbol.iterator] === 'function';
}

function requireType(type) {
  if (typeof type !== 'string' || !KNOWN_TYPES.has(type)) {
    throw new TypeError(`未知技能输出类型：${String(type)}`);
  }
  return type;
}

function normalizeDefinition(type, definition) {
  if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
    throw new TypeError(`技能输出类型 ${type} 的定义必须是对象`);
  }
  const { meta } = definition;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    throw new TypeError(`技能输出类型 ${type} 缺少元数据`);
  }
  if (typeof meta.label !== 'string' || meta.label.trim() === '') {
    throw new TypeError(`技能输出类型 ${type} 的 label 必须是非空字符串`);
  }
  if (typeof meta.dpsLabel !== 'string' || meta.dpsLabel.trim() === '') {
    throw new TypeError(`技能输出类型 ${type} 的 dpsLabel 必须是非空字符串`);
  }
  if (typeof definition.metrics !== 'function') {
    throw new TypeError(`技能输出类型 ${type} 的求值必须是函数`);
  }
  if (definition.recalculate != null && typeof definition.recalculate !== 'function') {
    throw new TypeError(`技能输出类型 ${type} 的重算策略必须是函数`);
  }
  if (definition.applicable != null && typeof definition.applicable !== 'function') {
    throw new TypeError(`技能输出类型 ${type} 的适用性判定必须是函数`);
  }
  if (definition.curveNeedsSkillOutput !== undefined
      && typeof definition.curveNeedsSkillOutput !== 'boolean') {
    throw new TypeError(`技能输出类型 ${type} 的曲线依赖标记必须是布尔值`);
  }
  return Object.freeze({
    meta: Object.freeze({ label: meta.label, dpsLabel: meta.dpsLabel }),
    metrics: definition.metrics,
    applicable: definition.applicable ?? null,
    recalculate: definition.recalculate ?? null,
    curveNeedsSkillOutput: definition.curveNeedsSkillOutput === true,
  });
}

function buildSkillOutput(type, meta, metrics, applicable) {
  const values = metrics && typeof metrics === 'object' ? metrics : {};
  const trigger = values.triggerDamage && typeof values.triggerDamage === 'object'
    && !Array.isArray(values.triggerDamage) ? values.triggerDamage : null;
  const triggerValue = trigger ? numberOrNull(trigger.value) : null;
  const triggerCount = trigger ? numberOrNull(trigger.count) : null;
  const triggerDamage = trigger
    && typeof trigger.label === 'string' && trigger.label.trim() !== ''
    && typeof trigger.unit === 'string' && trigger.unit.trim() !== ''
    && triggerValue !== null && triggerCount !== null
    ? { label: trigger.label, value: triggerValue, count: triggerCount, unit: trigger.unit }
    : null;
  return {
    type,
    label: meta.label,
    totalDamage: numberOrNull(values.totalDamage),
    dps: numberOrNull(values.dps),
    dpsLabel: applicable ? meta.dpsLabel : null,
    seconds: numberOrNull(values.seconds),
    normalRounds: numberOrNull(values.normalRounds),
    normalDamage: numberOrNull(values.normalDamage),
    note: typeof values.note === 'string' ? values.note : '',
    inputs: Array.isArray(values.inputs) ? values.inputs : [],
    ...(triggerDamage ? { triggerDamage } : {}),
  };
}

/**
 * 由 [类型, 定义] 可迭代项创建独立技能输出解析器。
 * 校验类型、重复项、元数据及可调用项，之后只提供私有查询与解析。
 */
export function createSkillOutputResolver(entries) {
  if (!isIterable(entries)) {
    throw new TypeError('技能输出注册项必须是可迭代的 [类型, 定义] 列表');
  }
  const registry = new Map();
  for (const entry of entries) {
    if (!isIterable(entry)) {
      throw new TypeError('技能输出注册项必须是 [类型, 定义]');
    }
    const pair = [...entry];
    if (pair.length !== 2) {
      throw new TypeError('技能输出注册项必须是 [类型, 定义]');
    }
    const type = requireType(pair[0]);
    if (registry.has(type)) {
      throw new TypeError(`技能输出类型重复注册：${type}`);
    }
    registry.set(type, normalizeDefinition(type, pair[1]));
  }

  const resolve = (type, context = {}) => {
    if (type == null) return null;
    const definition = registry.get(requireType(type));
    if (!definition) throw new TypeError(`未知技能输出类型：${String(type)}`);
    const { state, result, recalculate } = context && typeof context === 'object' ? context : {};
    const applicable = definition.applicable ? Boolean(definition.applicable(state, result)) : true;
    let metricsResult = result;
    let normal = null;
    if (definition.recalculate) {
      const next = definition.recalculate({
        state,
        result,
        applicable,
        recalculate(...args) {
          if (typeof recalculate !== 'function') {
            throw new TypeError('缺少技能输出重算回调');
          }
          return recalculate(...args);
        },
      });
      if (next && typeof next === 'object') {
        if (Object.hasOwn(next, 'result')) metricsResult = next.result;
        if (Object.hasOwn(next, 'normal')) normal = next.normal ?? null;
      }
    }
    const metrics = definition.metrics(state, metricsResult, normal);
    return buildSkillOutput(type, definition.meta, metrics, applicable);
  };

  const curveNeedsSkillOutput = type => registry.get(type)?.curveNeedsSkillOutput === true;

  return Object.freeze({
    resolve,
    has: type => registry.has(type),
    get: type => registry.get(type) ?? null,
    curveNeedsSkillOutput,
  });
}
