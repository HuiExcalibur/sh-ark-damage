import { SKILL_TEMPLATE } from '../../../public/skill-templates.js';
import { talentInputOf } from '../../data/talent-input.js';
import { skillTalentMultiplier, wisdelComponents } from '../special-cases.js';
import { qiubaiDualStatus } from '../skill-assumptions.js';
import { conditionInputLayers, conditionInputOn, conditionInputOption } from '../condition-inputs.js';

/** Select the reviewed variant for the current module and potential. */
export function selectTalentVersion(rule, panel) {
  const key = `${panel.module?.type}:${panel.moduleStage}`;
  const variants = rule[key] ?? rule.base;
  return variants[rule.potential && panel.selectedPotential >= rule.potential ? 1 : 0];
}

const effects = list => list.filter(Boolean);

// skchr_pallas_3 attack@peak_performance.atk，与英雄的诞生同属 ba.strong，同类属性只取最高。
const PALLAS_BLESSING = [30, 30, 30, 35, 35, 35, 40, 45, 45, 50];

export function registerTalents(builder) {
  builder.register('talent.unmodeled', {
    label: '待建模天赋',
  });
  builder.register('talent.self-stat', {
    phase: 1,
    slot: 'stat',
    featureRank: 60,
    intrinsic({ rule, panel, context }) {
      if (rule.skillIds && !rule.skillIds.includes(context?.skillId ?? context?.skillRule?.id)) return {};
      const [attack, speed, intervalAdd = 0] = selectTalentVersion(rule, panel);
      const result = effects([
        attack ? { type: 'attack', mode: 'directPct', value: attack / 100, source: `${rule.name} · 攻击力 +${attack}%` } : null,
        speed ? { type: 'aspd', mode: 'add', value: speed, source: `${rule.name} · 攻速 +${speed}` } : null,
        intervalAdd ? { type: 'interval', mode: 'add', value: intervalAdd, source: `${rule.name} · 攻击间隔 ${intervalAdd > 0 ? '+' : ''}${intervalAdd} 秒` } : null,
      ]);
      return { effects: result, feature: result.length ? rule.shareFeature : null };
    },
  });
  builder.register('talent.self-hp-threshold', {
    phase: 2,
    slot: 'hp',
    featureRank: 70,
    intrinsic({ rule, panel, context, operatorId }) {
      if (rule.moduleType && rule.moduleType !== panel.module?.type) return {};
      let [limit, attack, speed] = selectTalentVersion(rule, panel);
      let name = rule.name;
      let hpPercent = context?.hpPercent ?? 100;
      if (operatorId === 'char_485_pallas' && ['sk2', 'sk3'].includes(context?.skillId)) {
        const key = `${operatorId}:skill:${context.skillId}`;
        const inputs = context.talentInputs ?? {};
        if (context.talentInputs) hpPercent = conditionInputLayers({ max: 100 }, null, inputs[key + ':hpPercent']);
        const blessing = PALLAS_BLESSING[context.skillLevel - 1];
        if (context.skillId === 'sk3' && hpPercent > 80 && blessing > attack
          && conditionInputOn(null, inputs[key + ':selfBlessing'])) {
          name = '英勇的祝福 · 自身精力充沛';
          limit = 80;
          attack = blessing;
        }
      }
      if (!Number.isFinite(hpPercent) || hpPercent <= limit || hpPercent > 100) return {};
      const condition = hpPercent === 100 ? '按自身满生命计算' : `自身生命 ${hpPercent}%`;
      const source = `${condition}，${name}（高于 ${limit}%）`;
      const effect = attack
        ? { type: 'attack', mode: 'directPct', value: attack / 100, source: `${source}攻击力 +${attack}%` }
        : { type: 'aspd', mode: 'add', value: speed, source: `${source}攻速 +${speed}` };
      return { effects: [effect], feature: rule.shareFeature };
    },
  });
  builder.register('talent.stamina-stat', {
    phase: 1,
    slot: 'stat',
    featureRank: 60,
    intrinsic({ rule, panel, context }) {
      const selected = selectTalentVersion(rule, panel);
      const { stat, maxBonus, lossThreshold, atCapBonus = 0 } = selected ?? {};
      if (!['attack', 'aspd'].includes(stat) || !Number.isFinite(maxBonus) || maxBonus <= 0
        || !Number.isFinite(lossThreshold) || lossThreshold <= 0 || lossThreshold > 100
        || !Number.isFinite(atCapBonus) || atCapBonus < 0) {
        return { missing: [`「${rule.name}」的坚忍规则数据无效，未计入`] };
      }
      const input = talentInputOf(rule);
      if (!input) return { missing: [`「${rule.name}」缺少已损失生命输入，未计入`] };
      const raw = context?.talentInputs?.[input.key];
      if (raw === false) return { missing: [`「${input.label}」已关闭，未计入「${rule.name}」`] };
      if (raw != null && !Number.isFinite(raw)) {
        return { missing: [`「${input.label}」输入无效，未计入「${rule.name}」`] };
      }
      const lost = conditionInputLayers(input, null, raw);
      if (!(lost > 0)) return { missing: [`「${input.label}」为 0%，未计入「${rule.name}」`] };
      const atCap = lost >= lossThreshold;
      const ratio = atCap ? 1 : lost / lossThreshold;
      const bonus = maxBonus * ratio + (atCap ? atCapBonus : 0);
      if (!(bonus > 0)) return {};
      const shownBonus = Number(bonus.toFixed(4));
      const capText = lost > lossThreshold ? `（按 ${lossThreshold}% 封顶）` : '';
      const extraText = atCap && atCapBonus > 0 ? `（含满加成额外 +${atCapBonus}%）` : '';
      const source = stat === 'attack'
        ? `${rule.name} · 已损失生命 ${lost}%${capText}：攻击力 +${shownBonus}%${extraText}`
        : `${rule.name} · 已损失生命 ${lost}%${capText}：攻击速度 +${shownBonus}`;
      const effect = stat === 'attack'
        ? { type: 'attack', mode: 'directPct', value: bonus / 100, source }
        : { type: 'aspd', mode: 'add', value: bonus, source };
      return { effects: [effect], feature: rule.shareFeature };
    },
  });
  builder.register('talent.physical-bonus', {
    phase: 4,
    featureRank: 20,
    intrinsic({ rule, panel }) {
      const bonus = selectTalentVersion(rule, panel);
      return {
        effects: [{ type: 'damageScale', mode: 'mult', value: 1 + bonus / 100, skillDamageType: 'physical', source: `${rule.name} · 物理伤害 +${bonus}%` }],
        feature: rule.shareFeature,
      };
    },
  });
  builder.register('talent.penetration', {
    phase: 5,
    featureRank: 10,
    intrinsic({ rule, panel }) {
      const amount = selectTalentVersion(rule, panel);
      return {
        effects: [{
          type: rule.type, mode: rule.mode, value: rule.mode === 'pct' ? amount / 100 : amount,
          source: `${rule.name} · 无视${rule.type === 'defPen' ? '防御' : '法抗'} ${amount}${rule.mode === 'pct' ? '%' : ''}`,
        }],
        feature: rule.shareFeature,
      };
    },
  });
  builder.register('talent.attack-proc', {
    skillTemplates: new Set([
      SKILL_TEMPLATE.procWindow, SKILL_TEMPLATE.volley, SKILL_TEMPLATE.nextHit,
      SKILL_TEMPLATE.interval, SKILL_TEMPLATE.stats, SKILL_TEMPLATE.progression,
      SKILL_TEMPLATE.drone, SKILL_TEMPLATE.droneVolley,
    ]),
    proc({ rule, panel, skillRule, context }) {
      const allowed = Array.isArray(rule.skillTemplates) ? new Set(rule.skillTemplates) : this.skillTemplates;
      if (!(skillRule.proc || allowed.has(skillRule.handler))) return null;
      const [base, scale] = selectTalentVersion(rule, panel);
      const guaranteed = rule.guaranteedInput
        && conditionInputOn(rule.guaranteedInput, context?.talentInputs?.[rule.guaranteedInput.key], context);
      const chance = guaranteed ? (rule.guaranteedInput.chance ?? 1)
        : skillRule.chance ?? Math.min(1, base * (skillRule.data.chanceMult ?? 1));
      return { name: rule.name, chance, scale, ...(rule.includeUnit ? { includeUnit: true } : {}) };
    },
  });
  builder.register('talent.conditional-penetration', {
    phase: 5,
    featureRank: 10,
    intrinsic({ rule, panel, context }) {
      const amount = selectTalentVersion(rule, panel);
      const input = talentInputOf(rule);
      if (input && !conditionInputOn(input, context?.talentInputs?.[input.key])) {
        return { missing: [`未勾选「${input?.label ?? '满足天赋条件'}」，未计入${rule.name}的无视防御 ${amount}%`] };
      }
      return {
        effects: [{
          type: 'defPen', mode: 'pct', value: amount / 100,
          source: `${rule.name} · 目标处于战栗时无视防御 ${amount}%`,
        }],
        feature: rule.shareFeature,
      };
    },
  });
  builder.register('talent.skill-attack-scale', {
    phase: 5,
    featureRank: 20,
    intrinsic({ rule, panel, context }) {
      if (!context?.skillRule?.id || context.skillRule.id === 'normal') return {};
      const scale = selectTalentVersion(rule, panel);
      return {
        effects: [{
          type: 'attackScale', mode: 'mult', value: scale, primaryOnly: true,
          source: `${rule.name} · 技能期间攻击力提升至 ${Number((scale * 100).toFixed(4))}%`,
        }],
        feature: rule.shareFeature,
      };
    },
  });
  builder.register('talent.conditional-effects', {
    featureRank: 20,
    intrinsic({ rule, panel, context, operatorId }) {
      if (rule.skillIds && !rule.skillIds.includes(context?.skillId ?? context?.skillRule?.id)) return {};
      if (rule.excludeModuleTypes?.includes(panel.module?.type)) return {};
      const selected = selectTalentVersion(rule, panel) ?? {};
      const input = talentInputOf(rule);
      const wenxue = operatorId === 'char_4082_qiubai' && rule.name === '入隙' &&
        context.skillId === 'sk3' && context.skillRule?.kind === 'steady';
      const omissions = [...(rule.omissions ?? []), ...(wenxue ? [] : selected.omissions ?? [])];
      const finish = (effects, missing = [], components = []) => ({
        phase: rule.phase ?? 5,
        effects,
        components,
        missing: [...omissions, ...missing],
        feature: rule.shareFeature,
      });
      if (operatorId === 'char_1035_wisdel' && rule.name === '好礼' && context.skillLevel && context.skillId) {
        const components = wisdelComponents(panel, context, selected.effects[0].value);
        return { ...finish(selected.effects, [], components), missing: [] };
      }
      if (!input) return finish(selected.effects ?? [], [], selected.components ?? []);
      if (input.type === 'select') {
        const choice = conditionInputOption(input, context?.talentInputs?.[input.key]);
        const option = selected.options?.[choice] ?? {};
        const effects = (option.effects ?? []).map((effect) => ({ ...effect }));
        const optionMissing = Array.isArray(option.missing) ? option.missing : option.missing ? [option.missing] : [];
        if (!effects.length && !option.components?.length) {
          return finish([], optionMissing.length ? optionMissing : [`未选择「${input.label}」的生效状态，未计入「${rule.name}」`], []);
        }
        return finish(effects, optionMissing, option.components ?? []);
      }
      if (input.type === 'number') {
        const raw = context?.talentInputs?.[input.key];
        const value = conditionInputLayers(input, selected, raw);
        if (!(value > 0)) return finish([], [`${input.label}为 0，未计入「${rule.name}」`]);
        const multiplier = skillTalentMultiplier(operatorId, rule.name, context?.skillRule);
        const effects = (selected.effects ?? []).map(effect => {
          if (!Number.isFinite(effect.value)) return { ...effect };
          const scaled = ['damageScale', 'attackScale'].includes(effect.type)
            ? 1 + effect.value * value * multiplier : effect.value * value * multiplier;
          return {
            ...effect, value: scaled,
            source: `${effect.source ?? rule.name}${input.unit ? `（${value}${input.unit}）` : ` ×${value}`}${multiplier === 1 ? '' : ` ×${multiplier}`}`,
          };
        });
        const components = (selected.components ?? []).map(component => ({
          ...component,
          base: { ...component.base, scale: component.base.scale * value * multiplier },
        }));
        const cap = selected.max ?? input.max;
        const atCap = cap == null || value >= cap;
        const maxEffects = atCap ? (selected.maxEffects ?? []).map(effect => ({ ...effect })) : [];
        const missing = selected.maxEffects?.length && !atCap
          ? [`未达到${input.label}上限，未计入「${rule.name}」的满层效果`]
          : [];
        return finish([...effects, ...maxEffects], missing, components);
      }
      if (!conditionInputOn(input, context?.talentInputs?.[input.key])) {
        const base = selected.inactiveEffects ?? [];
        return base.length
          ? finish(base.map(effect => ({ ...effect })), [`未开启「${input.label}」，${rule.inactiveNote ?? `按基础档计入「${rule.name}」`}`])
          : finish([], [`未勾选「${input.label}」，未计入「${rule.name}」`], []);
      }
      if (wenxue) {
        const dual = qiubaiDualStatus(panel.module, panel.moduleStage);
        const status = dual && conditionInputOn(dual.input, context.talentInputs?.[dual.input.key]) ? dual.scale : 1;
        const mastery = [1.5, 1.75, 2][context.skillLevel - 8] ?? 1;
        return finish([], [], selected.components.map(component => ({
          ...component, base: { ...component.base, scale: component.base.scale * mastery * status },
        })));
      }
      return finish((selected.effects ?? []).map(effect => ({ ...effect })), [], selected.components ?? []);
    },
  });
  builder.register('talent.drone-blast', {
    profile({ rule, panel }) {
      return { step: rule.step, guaranteed: rule.guaranteed, scale: selectTalentVersion(rule, panel) };
    },
  });
  builder.register('talent.arts-bonus', {
    phase: 7,
    featureRank: 50,
    intrinsic({ rule, panel }) {
      const selected = rule.potential && panel.selectedPotential >= rule.potential ? rule.enhanced : rule.attack;
      return {
        effects: [{
          type: 'damageScale', mode: 'mult', value: 1 + selected, skillDamageType: 'arts',
          source: `${rule.name} · 法术伤害 +${Math.round(rule.attack * 100)}/${Math.round(rule.enhanced * 100)}%`,
        }],
        feature: rule.shareFeature,
      };
    },
  });
  builder.register('talent.module-scaled-component', {
    featureRank: 60,
    intrinsic({ rule, panel }) {
      const scale = panel.module?.type === rule.moduleType
        ? rule.scales[panel.moduleStage] ?? rule.baseScale : rule.baseScale;
      return {
        components: [{
          id: rule.componentId, name: rule.componentName, kind: 'additional', damageType: rule.damageType,
          base: { ref: 'finalAtk', scale }, trigger: { type: 'onAttack' }, hits: 1,
        }],
        feature: rule.shareFeature,
      };
    },
  });
  // Reviewed hand-written talent rules: the rule supplies one pure function of
  // the panel, context and stored inputs. It only returns existing effects,
  // damage components (validated by direct-damage.js) and missing notes.
  builder.register('talent.reviewed', {
    featureRank: 60,
    intrinsic({ rule, panel, context, operatorId }) {
      const output = typeof rule.evaluate === 'function'
        ? rule.evaluate({ rule, panel, context, operatorId, inputs: context?.talentInputs ?? {} }) ?? {}
        : {};
      return {
        phase: output.phase ?? rule.phase ?? 5,
        effects: output.effects ?? [],
        components: output.components ?? [],
        missing: [...(rule.omissions ?? []), ...(output.missing ?? [])],
        ...(typeof output.note === 'string' ? { note: output.note } : {}),
        feature: rule.shareFeature ?? 'talents-v1',
      };
    },
  });
  // Companion rule that only publishes an input control; the reviewed builder
  // for the same talent reads the stored value.
  builder.register('talent.input-only', {
    intrinsic() {
      return {};
    },
  });
}
