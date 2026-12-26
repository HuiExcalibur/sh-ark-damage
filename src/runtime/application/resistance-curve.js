import { clamp } from '../engine/format.js';
import { displayMetric } from './display-metric.js';

export const DEFAULT_CURVE_LIMITS = Object.freeze({
  defense: 3000,
  resistance: 50,
  elementalResistance: 100,
});

export const CURVE_LIMIT_BOUNDS = Object.freeze({
  defense: Object.freeze([1, 100000]),
  resistance: Object.freeze([1, 100]),
  elementalResistance: Object.freeze([1, 100]),
});

const AXES = {
  physical: {
    axisKey: 'defense', maxKey: 'defense', hardMax: CURVE_LIMIT_BOUNDS.defense[1],
    typeLabel: '物理', title: '伤害 - 防御曲线', eyebrow: 'DEFENSE CURVE',
    axisLabel: '防御力', axisShort: '防御', maxLabel: '防御上限',
  },
  arts: {
    axisKey: 'resistance', maxKey: 'resistance', hardMax: CURVE_LIMIT_BOUNDS.resistance[1],
    typeLabel: '法术', title: '伤害 - 法抗曲线', eyebrow: 'RESISTANCE CURVE',
    axisLabel: '法术抗性', axisShort: '法抗', maxLabel: '法抗上限',
  },
  elemental: {
    axisKey: 'elementalResistance', maxKey: 'elementalResistance', hardMax: CURVE_LIMIT_BOUNDS.elementalResistance[1],
    typeLabel: '元素', title: '伤害 - 元素抗性曲线', eyebrow: 'ELEMENTAL CURVE',
    axisLabel: '元素伤害抗性', axisShort: '元素抗性', maxLabel: '元素抗性上限',
  },
};

export function resistanceMetric(summary, skillOutput) {
  return displayMetric(summary, skillOutput);
}

const REFERENCE_METRIC_LABEL = '所选次数伤害（仅参考）';
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;

function hasPositiveExplicitCount(result) {
  const rows = Array.isArray(result?.executions) ? result.executions : [];
  return rows.some(row => {
    if (row?.trigger !== 'explicitCount') return false;
    const count = Number.isFinite(row.triggerCount) ? row.triggerCount : row.expectedCount;
    return positive(count);
  });
}

function hasExplicitCountInput(state) {
  const inputs = state?.talentInputs;
  if (!inputs || typeof inputs !== 'object') return false;
  const scope = state?.operator?.id && state?.skill?.id
    ? `${state.operator.id}:skill:${state.skill.id}:` : null;
  return Object.entries(inputs).some(([key, value]) => {
    if (!key.endsWith(':explicitCount') || (scope && !key.startsWith(scope))) return false;
    return typeof value === 'number'
      ? Number.isFinite(value)
      : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value));
  });
}

/**
 * 缺完整主值时，仅恢复明确按所选次数结算的参考指标：
 * 情景合计 scenarioDamage，或弹药非整匣反击的所选次数合计 castDamage。
 */
function referenceMetric(state, result, expectedSource) {
  if (!result?.ok || !result.summary) return null;
  const { summary, skillOutput: output } = result;
  const facts = result.facts ?? {};
  if (facts.subject != null || facts.dronePreview != null || facts.drones != null
      || facts.primaryUnit === 'drone') return null;
  if (output?.type === 'ammo') {
    if (expectedSource === 'scenarioDamage' || facts.counter !== true
        || output.totalDamage != null || !hasExplicitCountInput(state)) return null;
    if (!positive(summary.castRounds) || !positive(summary.castDamage)) return null;
    return { label: REFERENCE_METRIC_LABEL, value: summary.castDamage, unit: '伤害', source: 'castDamage' };
  }
  if (expectedSource === 'castDamage') return null;
  if (!positive(summary.scenarioDamage) || !hasPositiveExplicitCount(result)) return null;
  return { label: REFERENCE_METRIC_LABEL, value: summary.scenarioDamage, unit: '伤害', source: 'scenarioDamage' };
}

function limitFor(limits, axis) {
  const raw = Number(limits?.[axis.maxKey]);
  return Number.isFinite(raw) && raw > 0 ? clamp(raw, 1, axis.hardMax) : DEFAULT_CURVE_LIMITS[axis.maxKey];
}

/**
 * 以当前配置为基准，只扫描与主伤害类型对应的那条敌方抗性轴。
 * 真实伤害不受防御/法抗影响，直接不生成曲线。
 */
export function buildResistanceCurve(state, result, { evaluate, limits = DEFAULT_CURVE_LIMITS } = {}) {
  if (typeof evaluate !== 'function' || !result?.ok || !result.summary) return null;
  const damageType = result.summary.damageType;
  const axis = AXES[damageType];
  if (!axis || !state?.enemy || state.enemy.enabled === false || state.moduleOverrides?.enemy) return null;

  let primaryMetric = resistanceMetric(result.summary, result.skillOutput);
  let referenceSource = null;
  if (!primaryMetric || !Number.isFinite(primaryMetric.value)) {
    const reference = referenceMetric(state, result);
    if (!reference || !Number.isFinite(reference.value)) return null;
    primaryMetric = reference;
    referenceSource = reference.source;
  }
  const metricFor = (sampled) => (referenceSource
    ? referenceMetric(state, sampled, referenceSource)
    : resistanceMetric(sampled?.summary, sampled?.skillOutput));
  const maxX = limitFor(limits, axis);
  const currentX = Math.max(0, Number(state.enemy[axis.axisKey]) || 0);
  const withAxis = (x, zeroAll = false) => {
    const next = { ...state, enemy: { ...state.enemy, enabled: true, [axis.axisKey]: x } };
    if (zeroAll) Object.assign(next.enemy, { defense: 0, resistance: 0, elementalResistance: 0 });
    return evaluate(next);
  };
  const baselineResult = withAxis(0, true);
  const baselineMetric = metricFor(baselineResult);
  if (!baselineMetric || !Number.isFinite(baselineMetric.value)) return null;

  const sampleCount = 40;
  const points = [];
  for (let index = 0; index <= sampleCount; index += 1) {
    const x = maxX * index / sampleCount;
    const sample = withAxis(x);
    const metric = metricFor(sample);
    if (!metric || !Number.isFinite(metric.value)) return null;
    points.push({ x, y: metric.value });
  }
  const ys = [...points.map(point => point.y), baselineMetric.value, primaryMetric.value];
  const maxY = Math.max(...ys.filter(Number.isFinite), 0);
  if (!(maxY > 0)) return null;

  return {
    damageType,
    ...axis,
    metricLabel: primaryMetric.label,
    maxX,
    maxAllowed: axis.hardMax,
    currentX,
    currentY: primaryMetric.value,
    currentInRange: currentX <= maxX,
    baselineY: baselineMetric.value,
    points,
    maxY,
    ...(referenceSource ? { isReference: true } : {}),
  };
}
