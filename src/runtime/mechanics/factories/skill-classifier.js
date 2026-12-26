/**
 * 技能分类器工厂：校验静态声明并按策略绑定处理器。
 * 返回的实例只读，不暴露可变的内部索引。
 */
import { SKILL_CATEGORY, SKILL_CATEGORY_STRATEGY } from '../consts/skill-category.js';

const CATEGORIES = new Set(Object.values(SKILL_CATEGORY));
const STRATEGIES = new Set(Object.values(SKILL_CATEGORY_STRATEGY));

function passivePermanent(context) {
  return Boolean(context.passive)
    && !context.finiteDuration
    && !context.singleReleaseKind
    && !context.primaryBody
    && !context.deploymentStrike
    && !context.tickDamage;
}

function defaultCategory(context) {
  if (context.tickDamage || context.stopAttackDuration
    || context.finiteDuration || context.measure === 'window') {
    return SKILL_CATEGORY.DURATION;
  }
  return SKILL_CATEGORY.SINGLE;
}

function genericCategory(context, skipInfinite = false) {
  if (!skipInfinite && context.durationInfinite) return SKILL_CATEGORY.PERMANENT;
  if (passivePermanent(context)) return SKILL_CATEGORY.PERMANENT;
  if (context.deploymentStrike) return SKILL_CATEGORY.SINGLE;
  return defaultCategory(context);
}

/** 策略枚举到声明执行器的绑定表。 */
const STRATEGY_BINDERS = Object.freeze({
  [SKILL_CATEGORY_STRATEGY.FIXED]: (category) => () => category,
  [SKILL_CATEGORY_STRATEGY.SECOND_ACTIVATION]: (category) => (context) => (
    context.durationInfinite && context.secondActivationEnabled
      ? category
      : genericCategory(context, true)
  ),
  [SKILL_CATEGORY_STRATEGY.SWITCH_FORM]: (category) => (context) => (
    context.durationInfinite ? SKILL_CATEGORY.PERMANENT : category
  ),
  [SKILL_CATEGORY_STRATEGY.ACTION_DURATION]: (category) => (context) => (
    (context.durationInfinite || passivePermanent(context))
      ? SKILL_CATEGORY.PERMANENT
      : category
  ),
});

export function createSkillClassifier(entries) {
  if (!Array.isArray(entries)) {
    throw new TypeError('技能分类声明必须为数组');
  }

  const byKey = new Map();
  const normalized = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new TypeError('技能分类条目必须为对象');
    }
    const { key, strategy, category } = entry;
    if (typeof key !== 'string' || key.length === 0) {
      throw new TypeError(`技能分类 key 无效：${String(key)}`);
    }
    if (byKey.has(key)) {
      throw new Error(`技能分类 key 重复：${key}`);
    }
    if (!STRATEGIES.has(strategy)) {
      throw new Error(`技能分类未知策略：${String(strategy)}`);
    }
    if (!CATEGORIES.has(category)) {
      throw new Error(`技能分类非法分类：${String(category)}`);
    }
    const frozen = Object.freeze({ key, strategy, category });
    const run = STRATEGY_BINDERS[strategy](category);
    byKey.set(key, Object.freeze({ entry: frozen, run }));
    normalized.push(frozen);
  }

  const frozenEntries = Object.freeze(normalized);
  const classify = (context) => {
    const current = context && typeof context === 'object' ? context : {};
    const matched = byKey.get(current.key);
    return matched ? matched.run(current) : genericCategory(current);
  };

  return Object.freeze({
    classify,
    has(key) {
      return byKey.has(key);
    },
    get(key) {
      return byKey.get(key)?.entry ?? null;
    },
    entries() {
      return frozenEntries;
    },
    get size() {
      return byKey.size;
    },
  });
}
