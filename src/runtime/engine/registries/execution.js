/** 顶层执行路径的不可变绑定注册表。 */

import { EXECUTION_TYPE } from '../consts/execution.js';
import { withDirectDamage, settleIndependentDamage } from '../direct-damage.js';
import { settleFixedParts } from '../fixed-parts.js';
import { settleOverload } from '../overload.js';
import { settleProgression } from '../progression.js';

/** 五条顶层路径的不可变绑定；独立构造实例时使用，生产入口不接受外部覆盖。 */
export const EXECUTION_BINDINGS = Object.freeze([
  Object.freeze([EXECUTION_TYPE.INDEPENDENT, (plan, settle) => settleIndependentDamage(plan, settle)]),
  Object.freeze([EXECUTION_TYPE.FIXED, (plan, settle, context) => settleFixedParts(plan, settle, context.resolveFixedReference)]),
  Object.freeze([EXECUTION_TYPE.OVERLOAD, (plan, settle, context) => settleOverload(plan, settle, context.resolveWaveLimits)]),
  Object.freeze([EXECUTION_TYPE.PROGRESSION, (plan, settle) => settleProgression(plan, settle)]),
  Object.freeze([EXECUTION_TYPE.DIRECT, (plan, settle) => withDirectDamage(settle(plan), plan, settle)]),
]);
