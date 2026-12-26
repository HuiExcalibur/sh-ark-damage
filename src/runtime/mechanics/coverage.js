import { getOperatorById, getSkill, getModule, computeOperatorPanel } from '../data/prts-dataset.js';
import { resolveIntrinsics, attackProc } from './passives.js';
import {
  resolveSkillFields, intervalLabel, primaryEffects, validSubjectAttack, validBasis, basisLabels,
  skillRule,
} from './skills.js';
import { ZERO_RULES, getActiveDatasetVersion } from '../data/active-data.js';
import { DATASET_VERSION } from '../data/versions.js';
import { compiledSkillFields, SKILL_FIELDS_MISSING } from './skill-fields.js';
import { SKILL_COVERAGE_DATA } from './special-cases.js';
import { skillTemplates } from './registries/skill.js';
import { resolveBasisValue } from './skill-inputs.js';
import { activeSkillAssumptions, skillAssumptionMissing } from './skill-assumptions.js';
import {
  applyCoverageHintRules, coverageComponentReason, coverageNormalReason,
  normalizeCoverageHints, resolveCoverageMissing,
} from './coverage-overrides.js';

const labels = {
  verified: '已验证', partial: '部分伤害估算', estimate: '自动估算',
  unsupported: '面板参考', zero: '直接伤害 0',
};

/** 基于当前选择与快照的保守判定，不将公式自测等同于游戏实测。 */
export function resolveCoverage(state, { manual: simulation = false } = {}) {
  const operator = getOperatorById(state?.operator?.id);
  const skill = getSkill(operator, state?.skill?.id);
  const level = skill?.levels.find((item) => item.level === Number(state.skill.level));
  const invalid = (reason) => ({
    status: 'unsupported', label: '请检查选择', manual: false, reason, missing: [reason], invalid: true,
  });
  if (!level) return invalid('干员、技能或等级无效，请重新选择。');
  const moduleId = state.operator.moduleId;
  const hasModule = moduleId && moduleId !== 'none';
  if (hasModule && !getModule(operator, moduleId)) return invalid('当前干员的模组无效，请重新选择。');
  const resolved = resolveSkillFields(operator, skill, level, state);
  const {
    fields, hints: rawHints, primaryOnly, primaryRule, interval, unit, ammo, periodic,
    segments, traitAttack, droneRule, template,
  } = resolved;
  const { signals, missingFields } = compiledSkillFields(operator, skill, level);
  if (missingFields) return { status: 'unsupported', label: '缺少技能字段', manual: false, reason: SKILL_FIELDS_MISSING, missing: [SKILL_FIELDS_MISSING] };
  const key = `${operator.id}:${skill.id}`;
  const currentPackage = getActiveDatasetVersion() === DATASET_VERSION;
  const hints = normalizeCoverageHints(key, rawHints, currentPackage);
  const composition = primaryRule?.data?.composition;
  const manual = Object.entries(fields).some(([key, expected]) => {
    if (composition && ['measure', 'windowDuration', 'firstHit'].includes(key)) return false;
    const actual = state.skill[key];
    return typeof expected === 'number' ? Number(actual) !== expected : actual !== expected;
  });
  if (primaryRule?.basis) {
    const label = basisLabels[primaryRule.basis];
    const basis = resolveBasisValue(operator, primaryRule, state.operator, state.skill.basisValue);
    if (!basis) return { status: 'input', label: '待填计算基数', manual: false, reason: `请填写${label}（0 至 10000000）。`, missing: hints };
    if (manual) return { status: 'unsupported', label: '请恢复默认参数', manual: true, reason: '此技能仅按指定基数、原文倍率和伤害类型计算，请重新选择技能等级。', missing: hints };
    const mode = basis.source === 'operator-panel' ? '（按当前干员面板自动计算）' : '';
    return { status: 'partial', label: '条件估算', manual: false, reason: `${label}：${basis.value}${mode}，按该基数、原文倍率和伤害类型计算。`, missing: hints };
  }
  if (primaryRule?.subject) {
    const subject = primaryRule.subject, value = state.skill.subjectAttack;
    const missing = [...hints, '按所填独立面板攻击力与所选技能伤害段计算，结果仅含该独立面板自身伤害。'];
    if (!validSubjectAttack(value)) return { status: 'input', label: '待填独立面板', manual: false, reason: `请填写${subject}未计本技能加成的攻击力（大于 0，最多 10000000）。`, missing };
    if (state.skill.measure !== 'hit' || (unit === 'tick' && Number(state.skill.hitsPerAttack) !== 1)) return { status: 'unsupported', label: '仅支持单次计算', manual: true, reason: `${subject}不能按干员攻速推算窗口或总跳数。`, missing };
    return { status: 'partial', label: '独立面板估算', manual: manual || simulation, reason: `${subject}攻击力 ${value}，按所选伤害段计算。`, missing };
  }
  const panel = computeOperatorPanel(operator, state.operator);
  const selectedRule = skillRule(operator, skill, level.level);
  const intrinsic = resolveIntrinsics(operator.id, panel, {
    talentInputs: state.talentInputs ?? {}, skillRule: selectedRule, operator, skillId: skill.id, skillLevel: level.level, windowDuration: state.skill.windowDuration,
  });
  const proc = attackProc(operator, skill, level.level, panel, {
    talentInputs: state.talentInputs ?? {}, operator, skillId: skill.id, skillLevel: level.level,
  });
  const assumptions = activeSkillAssumptions(operator, skill, state);
  const extra = [
    ...(primaryRule ? primaryEffects(primaryRule, panel) : []),
    ...assumptions.flatMap(rule => rule.effects ?? []),
  ];
  const sources = [...intrinsic.effects, ...extra].map(e => e.source)
    .concat(intrinsic.damageComponents.filter(item => item.base.ref === 'defAfterReduce').map(item => item.name))
    .concat(proc && `${proc.name} · 主击期望（${Number((proc.chance * 100).toFixed(4))}% 概率 ×${proc.scale}）`)
    .filter(Boolean).join('、');
  const resolvedMissing = resolveCoverageMissing({
    key, ruleKind: selectedRule?.kind, currentPackage, moduleType: panel.module?.type, proc,
  }, intrinsic.missing, skillAssumptionMissing(operator, skill, state));
  const timing = interval ? intervalLabel(interval, state.skill.intervalAdd) + '。' : '';
  const report = (status, reason, extraMissing = []) => {
    const activeHints = applyCoverageHintRules(hints, intrinsic.damageComponents);
    const omissions = [...new Set([...resolvedMissing, ...extraMissing, ...activeHints])];
    if (simulation === true) {
      return {
        status: 'estimate', label: '手动假设', manual: true,
        missing: [...new Set([reason, ...omissions])],
        reason: `${timing}${sources ? sources + '。' : ''}按当前手填参数做手动假设演算，技能行为按手填参数处理，非实战结果。`,
      };
    }
    return { status, label: labels[status], missing: omissions, manual, reason: timing + reason };
  };
  const block = (reason) => report('unsupported', reason, [reason]);
  if (!signals.hasText) return block('缺少技能描述，无法判断攻击行为。');
  const branch = operator.subProfession;
  if (skill.normal) {
    if (skill.normal.kind !== 'damage') return { status: 'zero', label: labels.zero, reason: level.desc, manual: false, missing: [] };
    if (state.skill.measure !== 'hit') return block('普通攻击按一次计算，技能窗口请选择对应技能。');
    return report('partial', coverageNormalReason(operator.id, skill.id, level.desc));
  }
  const componentReason = coverageComponentReason({
    skillId: skill.id, measure: state.skill.measure, components: intrinsic.damageComponents, ammo,
  });
  if (componentReason !== null) return report('partial', componentReason);

  if (skill.id === 'normal') {
    const special = SKILL_COVERAGE_DATA.normal.get(operator.id);
    if (special) return report(special.status, special.reason, special.missing ?? []);
  }
  const templateContext = {
    state, operator, skill, level, manual, simulation, panel, intrinsic: { ...intrinsic, missing: resolvedMissing }, proc, extra, sources, assumptions,
    signals, fields, hints, primaryOnly, primaryRule, interval, unit, ammo, periodic,
    segments, traitAttack, droneRule, template, key, branch, hasModule, mod: panel.module?.type,
    report, block,
  };
  if (template) {
    const handler = skillTemplates.require(template);
    if (typeof handler.coverage === 'function') {
      return handler.coverage(templateContext);
    }
  }
  const zero = ZERO_RULES.get(key);
  if (zero) {
    if (zero.revision !== operator.source.revid || zero.name !== skill.name || zero.levels !== skill.levels.length) return block('零伤依据变更，须重新核对。');
    const handler = skillTemplates.require(zero.handler);
    return handler.coverage({ ...templateContext, zero });
  }
  if (branch === '护佑者') return block('技能期间普通攻击改为治疗，另有伤害须按治疗或浮泡触发条件独立结算。');
  if (primaryOnly && !manual) {
    const missing = [...hints, sources ? '分支特性待逐项核验' : '天赋与分支特性按详情中列出的生效项计算'];
    if (hasModule && !sources) missing.push('模组面板已计入，特性与天赋强化按详情中列出的生效项计算');
    return report('partial', `${sources ? `已计入${sources}。` : ''}技能按单个目标物理主击计算。`, missing);
  }
  if (signals.stopAttack) {
    return block('技能包含停攻，可能另有触发伤害或分阶段行为，不能按普攻或零伤害推算。');
  }
  if (signals.damageTypes.length > 1) return block('包含多种伤害类型，主伤与附伤需分别结算。');
  if (!interval && signals.suspiciousInterval &&
      !state.skill.intervalAdd && state.skill.measure === 'window' && !signals.ammoText) {
    return block('间隔倍率或生效阶段未核准，不按默认攻击间隔推算整段伤害。');
  }
  if (signals.complexReason) return block(signals.complexReason);
  if (operator.profession === '医疗') {
    if (branch !== '咒愈师') return block('医疗技能的治疗、护盾或独立伤害不可直接按普通攻击结算。');
    if (fields.damageType !== 'arts') return block('咒愈师涉及法术攻击与治疗，当前提取未能正确区分。');
  }
  if (SKILL_COVERAGE_DATA.unsupportedBranches.has(branch)) return block(SKILL_COVERAGE_DATA.unsupportedBranches.get(branch));
  if (signals.healingRatio) return block('治疗倍率不能直接当作伤害倍率。');
  if (signals.attackScaleMissing && fields.attackScale === 1) {
    return block('攻击倍率未可靠提取，不能按默认倍率结算。');
  }
  if (signals.compoundStatsMissing && !fields.selfAtkPct && fields.attackScale === 1) {
    return block('复合属性或倍率尚未分离，不能直接按基础攻击力结算。');
  }
  if (sources) {
    const timing = state.skill.measure === 'window' ? '；轮数按所选首击时机估算' : '';
    return report('partial', `已计入${sources}${timing}。`);
  }
  const missing = ['干员天赋按详情中列出的生效项计算'];
  if (hasModule) missing.push('模组面板已计入，特性与天赋强化按详情中列出的生效项计算');
  missing.push('分支特性与条件效果待逐项核验');
  return report('estimate', '按技能描述提取的单个目标参数推算，机制明细待逐项核对。', missing);
}
