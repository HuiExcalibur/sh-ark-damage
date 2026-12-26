/**
 * 顶层执行路径的类型归一与私有不可变派发注册表。
 * 注册表只包含随应用初始化的可信实现，不暴露写接口或共享可变集合。
 */

import { EXECUTION_TYPE } from './consts/execution.js';

const PROTOTYPE_NAMES = new Set([
  ...Object.getOwnPropertyNames(Object.prototype),
  'prototype',
]);

const BUILTIN_SPECIAL_TYPES = new Set([
  EXECUTION_TYPE.INDEPENDENT,
  EXECUTION_TYPE.FIXED,
  EXECUTION_TYPE.OVERLOAD,
  EXECUTION_TYPE.PROGRESSION,
]);

function requireExecutionType(type) {
  if (typeof type !== 'string' || type.trim() === '' || type !== type.trim()) {
    throw new TypeError('执行类型必须是非空字符串');
  }
  if (PROTOTYPE_NAMES.has(type)) {
    throw new TypeError(`无效执行类型：${type}`);
  }
  return type;
}

function legacyExecutionType(facts) {
  const { composition } = facts;
  if (composition !== undefined) {
    if (!composition || typeof composition !== 'object' || Array.isArray(composition)) {
      throw new TypeError('组合接口无效：composition 必须是对象');
    }
    if (composition.type !== EXECUTION_TYPE.FIXED && composition.type !== EXECUTION_TYPE.OVERLOAD) {
      throw new TypeError(`组合类型无效：composition.type=${String(composition.type)}`);
    }
  }
  if (facts.independentOnly) {
    if (facts.progression) {
      throw new TypeError('无主击结算仅支持一个固定基数的独立次数伤害段');
    }
    return EXECUTION_TYPE.INDEPENDENT;
  }
  if (composition !== undefined) {
    if (composition.type === EXECUTION_TYPE.FIXED) {
      if (facts.progression) throw new TypeError('固定分段不支持命中推进');
      return EXECUTION_TYPE.FIXED;
    }
    if (facts.progression) throw new TypeError('过载组合不支持命中推进');
    return EXECUTION_TYPE.OVERLOAD;
  }
  if (facts.progression) return EXECUTION_TYPE.PROGRESSION;
  return EXECUTION_TYPE.DIRECT;
}

/**
 * 将 facts 归一为单个内部执行类型。
 * 无特殊标记且未显式指定时默认 direct；显式类型只能与旧标记一致或声明新测试类型。
 */
export function resolveExecutionType(facts) {
  const source = facts && typeof facts === 'object' ? facts : {};
  const legacy = legacyExecutionType(source);
  const explicit = source.executionType;
  if (explicit === undefined) return legacy;

  requireExecutionType(explicit);
  if (legacy === EXECUTION_TYPE.DIRECT && BUILTIN_SPECIAL_TYPES.has(explicit)) {
    throw new TypeError(`执行类型 ${explicit} 缺少对应的旧标记，不能强制内置特殊路径`);
  }
  if (legacy !== EXECUTION_TYPE.DIRECT && legacy !== explicit) {
    throw new TypeError(`执行类型 ${explicit} 与旧标记冲突（${legacy}）`);
  }
  return explicit;
}

/**
 * 由 [type, handler] 可迭代项创建独立派发器。
 * 初始化时校验类型、重复项与可调用性，之后只提供查询。
 */
export function createDispatcher(entries) {
  if (entries == null || typeof entries === 'string' || typeof entries[Symbol.iterator] !== 'function') {
    throw new TypeError('执行器注册项必须是可迭代的 [类型, 实现函数] 列表');
  }
  const registry = new Map();
  for (const entry of entries) {
    if (entry == null || typeof entry === 'string' || typeof entry[Symbol.iterator] !== 'function') {
      throw new TypeError('执行器注册项必须是 [类型, 实现函数]');
    }
    const pair = [...entry];
    if (pair.length !== 2) {
      throw new TypeError('执行器注册项必须是 [类型, 实现函数]');
    }
    const [type, handler] = pair;
    requireExecutionType(type);
    if (typeof handler !== 'function') {
      throw new TypeError(`执行类型 ${type} 的实现必须是函数`);
    }
    if (registry.has(type)) {
      throw new TypeError(`执行类型重复注册：${type}`);
    }
    registry.set(type, handler);
  }

  return Object.freeze(function dispatch(plan, settle, context) {
    const type = resolveExecutionType(plan?.facts);
    const handler = registry.get(type);
    if (!handler) throw new TypeError(`未知执行类型：${type}`);
    return handler(plan, settle, context);
  });
}
