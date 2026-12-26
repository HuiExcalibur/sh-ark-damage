import { conditionInputLayers } from './condition-inputs.js';

export const num = (key, label, hint, max, unit) => ({
  type: 'number', key, label, hint, min: 0, max, step: 1, unit,
});
export const layerNumber = (key, label, hint, max, unit = '层') => num(key, label, hint, max, unit);
export const periodic = ({ id, name, base, ticks, damageType = 'arts', absolute = false }) => ({
  id, name, kind: 'additional', damageType, base,
  ...(absolute
    ? { trigger: { type: 'explicitCount', count: ticks } }
    : { trigger: { type: 'onAttack' }, hits: ticks }),
});
export const layerCount = (input, raw, max) => conditionInputLayers(input, { max }, raw);
export const tickCount = (input, raw, max) => conditionInputLayers(input, { max }, raw);
// 独立触发次数：沿用 AST-X 的 :explicitCount 约定，默认 1 次，高级配置可调。
export const countInput = (key, label, hint, max = 1_000_000) => ({ ...num(key, label, hint, max, '次'), default: 1 });
