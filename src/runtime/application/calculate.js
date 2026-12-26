/**
 * 应用层入口：归一化 UI state，组装模块、检查覆盖范围，再交给纯函数引擎求值。
 */
import { normalizeState } from '../state/defaults.js';
import { collectModules } from './modules.js';
import { resolveCoverage } from '../mechanics/coverage.js';
import { resolveFixedReference } from '../mechanics/fixed-approval.js';
import { prepareExecution, resolveWaveLimits } from '../mechanics/execution-bindings.js';
import { createPlanEvaluator } from '../engine/calculator.js';
import { firstDroneScenarios, droneHitPlan } from '../engine/drones.js';
import { normalAttackReference, createAttackBreakdown } from './attack-breakdown.js';
import { buildResistanceCurve } from './resistance-curve.js';
import { classifySkill } from './skill-category.js';
import { skillOutputResolver } from './registries/skill-output.js';

const evaluatePlan = createPlanEvaluator(undefined, { resolveFixedReference, resolveWaveLimits });

const uniqueStrings = list => [...new Set((list || []).filter(item => typeof item === 'string' && item.length > 0))];

// 反击次数可以显式填 0。只求单次参考伤害，不向有限弹药模型传入无效轮数。
function noCounterattacks(plan, options) {
  const facts = { ...plan.facts };
  delete facts.castRounds;
  delete facts.singleCast;
  const result = evaluatePlan({ ...plan, facts, damageComponents: [] }, options);
  const { summary, executions: [primary] } = result;
  result.facts = plan.facts;
  Object.assign(primary, { kind: 'skill', name: '反击', expectedCount: 0, triggerCount: 0, total: 0 });
  Object.assign(summary, { singleCast: true, castRounds: 0, castDamage: 0, skillHits: 0, skillDamage: 0,
    primary: { label: '一次释放合计', value: 0 } });
  summary.steps?.push({ id: 'round-summary', stage: '汇总', title: '一次释放合计', tone: 'result',
    symbolic: '反击次数 × 单次伤害', expression: '0 次反击 = 0', value: 0, valueText: '0', unit: '一次释放' });
  return result;
}

/**
 * 计算已归一化的当前配置；adapter 由调用方按模式传入。
 * 不静默修复无效选择或手填值：覆盖率阶段会明确拒绝并返回原因。
 * 不可信的分享/存储载荷请先走 calculateFromRawState()。
 */
export function calculate(input, {
  adapter, trace = true, manual = false, withBreakdown = true, withCurve = false, withSkillOutput = true, curveLimits,
} = {}) {
  const plan = collectModules(input, { adapter });
  const coverage = resolveCoverage(input, { manual });
  const settings = input?.settings ?? {};
  const scenarios = plan.facts.dronePreview && !coverage.manual && !coverage.invalid
    ? firstDroneScenarios(plan, child => evaluatePlan(child, { settings, trace })) : null;
  const warnings = uniqueStrings([
    ...plan.warnings, ...coverage.missing,
    manual === true ? coverage.reason : coverage.manual && '技能参数已手动调整，不代表默认技能效果。',
  ]);
  if (['unsupported', 'zero', 'input'].includes(coverage.status)) {
    return {
      ok: false, coverage, errors: [coverage.reason], warnings, notes: plan.notes, ...(scenarios ? { scenarios } : {}),
      operatorName: plan.facts.operatorName, skillName: plan.facts.skillName,
      facts: plan.facts, modules: plan.modules, effects: plan.effects,
      summary: null, shared: null, executions: [], skillOutput: null,
    };
  }
  if (coverage.independentOnly) {
    plan.facts.independentOnly = true;
    plan.damageComponents = plan.damageComponents.filter(item => item.trigger.type === 'explicitCount');
  }
  prepareExecution(plan, input);
  const preview = plan.facts.dronePreview;
  const selected = preview?.blast && !preview.body ? droneHitPlan(plan, preview.initial / 100) : plan;
  const result = selected.facts.castRounds === 0 && selected.facts.counter
    ? noCounterattacks({ ...selected, warnings }, { settings, trace })
    : evaluatePlan({ ...selected, warnings }, { settings, trace });
  const output = { ...result, coverage, errors: [], skillOutput: null, ...(scenarios ? { scenarios } : {}) };
  if (withBreakdown) {
    const reference = normalAttackReference(input, output);
    if (reference) {
      const normal = calculate(reference.normalState, {
        adapter, trace: false, withBreakdown: false, withCurve: false, withSkillOutput: false,
      });
      const attackBreakdown = createAttackBreakdown(reference, output, normal);
      if (attackBreakdown) output.attackBreakdown = attackBreakdown;
    }
  }
  if (withSkillOutput && output.summary) {
    const type = classifySkill(input, output);
    if (type) {
      const recalculate = (nextState, options = {}) => calculate(nextState, {
        adapter, manual: options?.inheritManual === true ? manual : false,
        trace: false, withBreakdown: false, withCurve: false, withSkillOutput: false,
      });
      output.skillOutput = skillOutputResolver.resolve(type, {
        state: input, result: output, recalculate,
      });
    }
  }
  if (withCurve) {
    const curveNeedsSkillOutput = withSkillOutput
      && skillOutputResolver.curveNeedsSkillOutput(output.skillOutput?.type);
    const curve = buildResistanceCurve(input, output, {
      limits: curveLimits,
      evaluate: (sample) => calculate(sample, {
        adapter, manual, trace: false, withBreakdown: false, withCurve: false, withSkillOutput: curveNeedsSkillOutput,
      }),
    });
    if (curve) output.resistanceCurve = curve;
  }
  return output;
}

/** 应用入口：先安全归一化不可信输入，再走严格计算。 */
export function calculateFromRawState(input, options = {}) {
  return calculate(normalizeState(input), options);
}
