import { getOperatorById, getSkill } from '../data/prts-dataset.js';
import { resolveIntrinsics, attackProc } from './passives.js';
import { skillRule } from './skills.js';
import { reviewedShots } from './special-cases.js';
import { operatorTemplates, OPERATOR_TEMPLATE, describeOperatorPanel } from './registries/operator.js';

export { OPERATOR_TEMPLATE, describeOperatorPanel };

/** Compose the numeric provider with registered talent/module contributions. */
export function buildOperatorModule(state) {
  const operator = getOperatorById(state?.operator?.id);
  if (!operator) {
    return {
      id: 'operator', name: '干员', enabled: true,
      facts: { operatorName: '未找到所选干员', baseAttack: 0, baseInterval: 1 },
      effects: [], warnings: ['未找到所选干员；请重新选择或检查分享链接。'], notes: [],
    };
  }
  const skill = getSkill(operator, state.skill?.id);
  const rule = skillRule(operator, skill, state.skill?.level);
  const template = operatorTemplates.require(OPERATOR_TEMPLATE);
  const built = template.build({ operator, selection: state.operator, skillRule: rule, state });
  if (rule?.basis || rule?.subject) return built;

  const { panel } = built;
  const { effects: talents, missing, damageComponents: intrinsicComponents } = resolveIntrinsics(
    operator.id, panel, { talentInputs: state.talentInputs ?? {}, skillRule: rule, operator, skillId: state.skill?.id, skillLevel: state.skill?.level, windowDuration: state.skill?.windowDuration },
  );
  let proc = attackProc(operator, skill, state.skill?.level, panel, {
    talentInputs: state.talentInputs ?? {}, operator, skillId: skill?.id, skillLevel: state.skill?.level,
  });
  if (proc && panel.module?.type === 'CHG-Y') missing.push('不假设目标生命低于 40%，不计低血量特性');
  if (operator.id === 'char_2012_typhon' && skill?.id === 'sk3') {
    const shot = reviewedShots(operator, skill, state.skill.level, state);
    // 固定命中占比只用于按两种结算结果加权，不能先平均攻击倍率再扣防。
    const index = talents.findIndex(effect => effect.type === 'attackScale' && effect.source.startsWith('重如沼泥'));
    if (index >= 0) {
      const [first] = talents.splice(index, 1);
      proc = { name: `重如沼泥 · 整匣前 ${shot.first} 箭（固定占比）`, scale: first.value,
        chance: shot.first / (shot.rounds * shot.hits) };
    }
  }
  const effects = [...built.effects, ...talents];
  const notes = [...talents.map(e => e.source), ...missing];
  const profile = rule?.profile;
  if (panel.module && !talents.length && !proc && !profile) {
    const moduleDetail = `模组「${panel.module.name}」Lv.${panel.moduleStage} 已计入面板攻击 +${panel.moduleAtk}${panel.moduleAspd ? `、攻速 +${panel.moduleAspd}` : ''}`;
    const enhanceHint = operator.stars === 4 || operator.stars === 5
      ? '特性追加与天赋强化以实际生效项为准，手动补充时请避免重复填写。'
      : '特性追加与天赋强化未自动折算，可在“攻击力收益”里手动补充。';
    notes.push(`${moduleDetail}；${enhanceHint}`);
  }
  const talentSteps = panel.steps.filter((step) => !step.type && String(step.label ?? '').match(/天赋/));
  if (talentSteps.length && !talents.length && !proc && !profile?.potential) {
    const talentHint = operator.stars === 4 || operator.stars === 5
      ? '是否已计入以实际生效项为准，请按 PRTS 页面描述核对，手动补充时避免重复填写。'
      : '未自动折算；请按 PRTS 页面描述手动补效果。';
    notes.push(`所选潜能包含天赋效果增强（${talentSteps.map((step) => step.label).join('、')}），${talentHint}`);
  }
  return {
    id: 'operator',
    name: '干员',
    enabled: true,
    facts: {
      ...built.facts,
      ...(proc ? { attackProc: proc } : {}),
    },
    effects,
    ...(intrinsicComponents?.length ? { damageComponents: intrinsicComponents } : {}),
    warnings: [],
    notes,
  };
}
