/** 求值器工厂：装配执行器注册表、校验参数并绑定共享求值流程。 */

import { createDispatcher } from '../dispatch.js';
import { EXECUTION_BINDINGS } from '../registries/execution.js';

export function makePlanEvaluatorFactory(evaluatePlanWithDispatch) {
  /**
   * 用给定绑定创建独立求值器；供测试隔离构造，不影响生产绑定。
   * @param {Iterable<[string, (plan: object, settle: Function, context: object) => object]>} [entries]
   */
  return function createPlanEvaluator(entries = EXECUTION_BINDINGS, { resolveFixedReference, resolveWaveLimits } = {}) {
    if (resolveFixedReference !== undefined && typeof resolveFixedReference !== 'function') {
      throw new TypeError('固定分段准入解析器必须为函数');
    }
    if (resolveWaveLimits !== undefined && typeof resolveWaveLimits !== 'function') {
      throw new TypeError('波次上限解析器必须为函数');
    }
    const dispatch = createDispatcher(entries);
    return (plan, options) => evaluatePlanWithDispatch(plan, options, dispatch, resolveFixedReference, resolveWaveLimits);
  };
}
