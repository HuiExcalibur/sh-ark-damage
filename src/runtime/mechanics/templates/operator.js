import { computeOperatorPanel } from '../../data/prts-dataset.js';
import { resolveIntrinsics } from '../passives.js';
import { basisLabels, validSubjectAttack } from '../skills.js';
import { resolveBasisValue } from '../skill-inputs.js';

export const OPERATOR_TEMPLATE = 'operator.numeric-panel';

/** Human-readable panel provenance for facts and trace; never part of the numeric calculation. */
export function describeOperatorPanel(operator, selection = {}) {
  const panel = computeOperatorPanel(operator, selection);
  const parts = [
    `PRTS 面板：${operator.name} 最高阶段满级 ${panel.maxAtk}`,
    `信赖 100% +${panel.trustAtk}`,
    `潜能 ${panel.selectedPotential} +${panel.potentialAtk}`,
    panel.module ? `模组「${panel.module.name}」Lv.${panel.moduleStage} +${panel.moduleAtk}` : '无模组',
    `→ 基础攻击力 ${panel.baseAtk}`,
  ];
  if (panel.aspdBonus) parts.push(`攻击速度 +${panel.aspdBonus}`);
  const { effects: talents } = resolveIntrinsics(operator.id, panel);
  parts.push(talents.length ? `另计：${talents.map(e => e.source).join('、')}` : '未计天赋与模组特性/天赋强化');
  return parts.join('；');
}

/**
 * The single operator template. It only supplies numeric panel values and
 * facts; talents, modules and skills attach mechanics through their own
 * registries.
 */
export function registerOperator(builder) {
  builder.register(OPERATOR_TEMPLATE, {
    build({ operator, selection, skillRule: rule, state }) {
      if (rule?.basis) {
        const subject = basisLabels[rule.basis];
        const panel = computeOperatorPanel(operator, selection);
        const resolved = resolveBasisValue(operator, rule, selection, state.skill.basisValue, panel);
        const basis = {
          label: subject,
          value: resolved?.value ?? 0,
          bonus: rule.data.atk,
          scale: rule.data.scale,
        };
        return {
          id: 'operator', name: subject, enabled: true, effects: [], warnings: [], notes: [],
          facts: { operatorName: operator.name, operatorId: operator.id, subject, basis, baseAttack: 0, baseInterval: 1 },
        };
      }
      if (rule?.subject) {
        const subject = rule.subject;
        const baseAttack = validSubjectAttack(state.skill.subjectAttack) ? state.skill.subjectAttack : 0;
        return {
          id: 'operator', name: subject, enabled: true, effects: [], warnings: [], notes: [],
          facts: {
            operatorName: operator.name, operatorId: operator.id, subject, baseAttack, baseInterval: 1,
            panelNote: `${subject} · 独立输入攻击力 ${baseAttack}`,
          },
        };
      }
      const panel = computeOperatorPanel(operator, selection);
      const effects = [];
      if (panel.potentialAspd) {
        effects.push({
          type: 'aspd', mode: 'add', value: panel.potentialAspd,
          source: `干员 · 潜能 ${panel.selectedPotential}（攻击速度 +${panel.potentialAspd}）`,
        });
      }
      if (panel.moduleAspd) {
        effects.push({
          type: 'aspd', mode: 'add', value: panel.moduleAspd,
          source: `模组 · ${panel.module.name} Lv.${panel.moduleStage}（攻击速度 +${panel.moduleAspd}）`,
        });
      }
      return {
        id: 'operator', name: '干员', enabled: true,
        facts: {
          operatorName: operator.name,
          operatorId: operator.id,
          baseAttack: panel.baseAtk,
          baseInterval: panel.baseInterval,
          panelNote: describeOperatorPanel(operator, selection),
        },
        effects,
        warnings: [],
        notes: [],
        panel,
      };
    },
  });
}
