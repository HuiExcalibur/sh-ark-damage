import { TALENT_CATALOG, TALENT_RULES, getActiveDatasetVersion } from '../data/active-data.js';
import { DATASET_VERSION } from '../data/versions.js';
import { resolveTrait } from './resolve.js';
import { skillRule } from './skills.js';
import {
  SPECIAL_INTRINSIC_NOTES, SPECIAL_MODULE_RULES, SPECIAL_TALENT_RULES,
} from './special-cases.js';
import { moduleTemplates } from './registries/module.js';
import { talentTemplates } from './registries/talent.js';
import { selectTalentVersion } from './templates/talents.js';
import { talentInputOf } from '../data/talent-input.js';
import { conditionInputLayers, conditionInputOn, conditionInputOption } from './condition-inputs.js';

const isCurrentPackage = () => (getActiveDatasetVersion() ?? DATASET_VERSION) === DATASET_VERSION;

export const hasPassives = id => talentRulesFor(id)
  .some(rule => rule.template === 'talent.self-stat' && String(rule.shareFeature).startsWith('passives-'));

export function talentRulesFor(operatorId) {
  return [
    ...(TALENT_RULES.get(operatorId) ?? []),
    ...(SPECIAL_TALENT_RULES.get(operatorId) ?? []),
  ];
}

function evaluateTalentRule(rule, panel, context, operatorId) {
  const template = talentTemplates.require(rule.template);
  const result = {
    rule, template, intrinsic: false, phase: null, slot: null,
    effects: [], components: [], missing: [], notes: [], feature: null,
  };
  if (typeof template.intrinsic === 'function') {
    const output = template.intrinsic({ rule, panel, context, operatorId }) ?? {};
    result.intrinsic = true;
    result.phase = template.phase ?? output.phase ?? null;
    result.slot = template.slot ?? null;
    result.effects = output.effects ?? [];
    result.components = output.components ?? [];
    result.missing = output.missing ?? [];
    if (typeof output.note === 'string') result.notes.push(output.note);
    result.feature = output.feature ?? null;
    return result;
  }
  if (rule.shareFeature) result.feature = rule.shareFeature;
  if (typeof template.proc === 'function') {
    const proc = context.skillRule
      ? template.proc({ rule, panel, skillRule: context.skillRule, operator: context.operator, context }) : null;
    if (proc) {
      result.notes.push(`概率主击期望：${Number((proc.chance * 100).toFixed(4))}% 概率 ×${proc.scale} 攻击力倍率`);
      const guarantee = rule.guaranteedInput;
      if (guarantee && !conditionInputOn(guarantee, context?.talentInputs?.[guarantee.key], context)) {
        result.missing.push(guarantee.missing ?? `未勾选「${guarantee.label}」，按原文概率取期望`);
      }
    } else {
      result.missing.push('当前技能类型按原技能主击倍率计算。');
    }
  } else if (typeof template.profile === 'function') {
    const profile = template.profile({ rule, panel });
    if (profile) {
      result.notes.push(`浮游单元自爆：每层 ${Number((profile.step * 100).toFixed(4))}% 概率，第 ${profile.guaranteed} 次保底，倍率 ×${profile.scale}`);
    }
  }
  return result;
}

function evaluateTalentEntries(operatorId, panel, context) {
  return talentRulesFor(operatorId)
    .filter(rule => typeof rule.applies !== 'function' || rule.applies(panel, context))
    .map(rule => evaluateTalentRule(rule, panel, context, operatorId));
}

function collectTalentEntries(operatorId, panel, context) {
  const buckets = new Map();
  const slots = { stat: [], hp: null };
  const components = [];
  const features = [];
  const missing = [];
  const evaluations = evaluateTalentEntries(operatorId, panel, context);
  for (const evaluation of evaluations) {
    const {
      rule: entry, template, intrinsic, phase, slot,
      effects: evaluatedEffects, components: evaluatedComponents, missing: evaluatedMissing, feature,
    } = evaluation;
    if (evaluatedMissing.length) missing.push(...evaluatedMissing);
    if (!intrinsic) {
      if (feature) features.push({ rank: template.featureRank ?? 100, order: features.length, feature });
      continue;
    }
    if (phase) buckets.set(phase, [...(buckets.get(phase) ?? []), ...evaluatedEffects]);
    if (slot === 'stat') slots.stat.push(...evaluatedEffects);
    if (slot === 'hp') slots.hp = evaluatedEffects[0] ?? null;
    if (evaluatedComponents.length) components.push(...evaluatedComponents);
    if (feature) features.push({ rank: template.featureRank ?? 100, order: features.length, feature });
  }
  const entries = evaluations.map(evaluation => evaluation.rule);
  return { buckets, slots, components, features, missing, entries };
}

function statTalentEffects(operatorId, panel, context = {}) {
  return collectTalentEntries(operatorId, panel, context).slots.stat;
}

export function passiveEffects(operatorId, panel, context = {}) {
  return statTalentEffects(operatorId, panel, context);
}

function hpTalent(operatorId, panel, hpPercent = 100) {
  const output = collectTalentEntries(operatorId, panel, { hpPercent });
  return output.slots.hp;
}

export function hpEffect(operatorId, panel, hpPercent = 100) {
  const trait = resolveTrait(operatorId, panel, { hpPercent });
  return trait.feature === 'self-hp-v1' ? trait.effect : hpTalent(operatorId, panel, hpPercent);
}

export function attackProc(operator, skill, level, panel, context = {}) {
  if (operator.id === 'char_4037_demetr' && skill?.id === 'sk3') {
    const selectedSkill = skillRule(operator, skill, level);
    if (selectedSkill?.kind === 'steady') {
      const index = Math.max(0, Math.min(9, Math.trunc(Number(level) || 10) - 1));
      return {
        name: '清算 · 概率高倍率分支',
        chance: [0.3, 0.3, 0.3, 0.35, 0.35, 0.35, 0.4, 0.45, 0.45, 0.5][index],
        scale: [1.3, 1.3, 1.3, 1.4, 1.4, 1.4, 1.5, 1.6, 1.7, 1.85][index],
      };
    }
  }
  const entry = talentRulesFor(operator.id).find(rule => rule.template === 'talent.attack-proc');
  if (!entry) return null;
  const selectedSkill = skillRule(operator, skill, level);
  if (!selectedSkill) return null;
  const template = talentTemplates.require(entry.template);
  const proc = template.proc({ rule: entry, panel, skillRule: selectedSkill, operator, context });
  if (proc && isCurrentPackage() && operator.id === 'char_4231_clemnt' && skill?.id === 'sk3') {
    return { ...proc, includeComponentId: 'clemnt-bombard-physical' };
  }
  return proc;
}

export function blastProfile(panel, operatorId) {
  const entry = operatorId
    ? talentRulesFor(operatorId).find(rule => rule.template === 'talent.drone-blast')
    : [...TALENT_RULES.values()].flat().find(rule => rule.template === 'talent.drone-blast');
  if (!entry) return null;
  return talentTemplates.require(entry.template).profile({ rule: entry, panel });
}

function matchedSpecialModules(operatorId, panel, context) {
  return SPECIAL_MODULE_RULES.filter(rule =>
    rule.operatorId === operatorId && rule.moduleType === panel.module?.type && (!rule.applies || rule.applies(panel, context)));
}

export function describeModuleAssumptions(operatorId, panel, context = {}) {
  return matchedSpecialModules(operatorId, panel, context)
    .filter(rule => rule.template === 'module.conditional-effect' && rule.input)
    .map(({ input, name }) => {
      const raw = context.talentInputs?.[input.key];
      if (input.type === 'number') return { ...input, name, value: conditionInputLayers(input, null, raw) };
      return { key: input.key, type: 'checkbox', label: input.label, hint: input.hint ?? '',
        name, checked: conditionInputOn(input, raw, context) };
    });
}

function activeNote(note, operatorId, panel, hasPenetration, hasPhysical) {
  if (note.any) return note.any.some(entry =>
    (!entry.operatorId || entry.operatorId === operatorId)
    && (!entry.moduleType || panel.module?.type === entry.moduleType)
    && (entry.operatorId || entry.moduleType));
  if (note.operatorId && note.operatorId !== operatorId) return false;
  if (note.operatorIds && !note.operatorIds.includes(operatorId)) return false;
  if (note.moduleType && panel.module?.type !== note.moduleType) return false;
  if (note.moduleTypes && !note.moduleTypes.includes(panel.module?.type)) return false;
  if (note.minStage !== undefined && !(panel.moduleStage >= note.minStage)) return false;
  if (note.stage !== undefined && panel.moduleStage !== note.stage) return false;
  if (note.requiresPenetration && !hasPenetration) return false;
  if (note.requiresPhysical && !hasPhysical) return false;
  return true;
}

export function resolveIntrinsics(operatorId, panel, context = {}) {
  const trait = resolveTrait(operatorId, panel, context);
  const collected = collectTalentEntries(operatorId, panel, { hpPercent: 100, ...context });
  const { buckets, slots, components, features, entries } = collected;
  const clearMissing = [];
  const specialMissing = [];

  for (const rule of matchedSpecialModules(operatorId, panel, context)) {
    const template = moduleTemplates.require(rule.template);
    const output = template.intrinsic({ rule, panel, context, operatorId }) ?? {};
    const phase = output.phase;
    if (phase) buckets.set(phase, [...(buckets.get(phase) ?? []), ...(output.effects ?? [])]);
    if (output.components?.length) components.push(...output.components);
    if (output.feature) features.push({ rank: template.featureRank ?? 100, order: features.length, feature: output.feature });
    if (output.clearMissing) clearMissing.push(output.clearMissing);
    if (output.missing?.length) specialMissing.push(...output.missing);
  }

  if (trait.effect) buckets.set(3, [...(buckets.get(3) ?? []), trait.effect]);
  if (components.length) features.push({ rank: 40, order: features.length, feature: 'module-extra-arts-v1' });
  if (trait.feature) features.push({ rank: 80, order: features.length, feature: trait.feature });
  const orderedEffects = [...buckets.entries()].sort(([a], [b]) => a - b).flatMap(([, list]) => list);
  const extraComponents = components;

  const hasPenetration = entries.some(entry => entry.template === 'talent.penetration');
  const hasPhysical = entries.some(entry => entry.template === 'talent.physical-bonus');
  let missing = [...trait.missing, ...collected.missing, ...specialMissing];
  for (const note of SPECIAL_INTRINSIC_NOTES) {
    if (activeNote(note, operatorId, panel, hasPenetration, hasPhysical)) missing.push(note.note);
  }
  if (clearMissing.length) missing = missing.filter(note => !clearMissing.includes(note));
  if (trait.effect && !slots.hp && !slots.stat.length) missing.push(
    operatorId === 'char_137_brownb' ? '竞技专注按所选层数计入攻击力加成'
      : operatorId === 'char_415_flint' ? '身轻无痕按所选阻挡条件计入增伤'
        : '未计入干员天赋及其强化');

  const orderedFeatures = [];
  for (const row of [...features].sort((a, b) => a.rank - b.rank || a.order - b.order)) {
    if (!orderedFeatures.includes(row.feature)) orderedFeatures.push(row.feature);
  }
  return {
    effects: orderedEffects,
    missing,
    damageComponents: extraComponents,
    features: orderedFeatures,
  };
}

function moduleTypeKey(type) {
  const normalized = String(type ?? '').replaceAll('ɑ', 'α');
  return normalized === 'ISW-A' ? 'ISW-α' : normalized;
}

export function selectCatalogVariant(block, panel) {
  const potential = panel?.selectedPotential ?? 1;
  const rank = variant => (variant.elite ?? 0) * 1000 + (variant.level ?? 0);
  const potentialRank = variant => variant.potentialMin ?? 1;
  const eligible = block.variants.filter(variant => (variant.potentialMin ?? 1) <= potential);
  const baseVariants = eligible.filter(variant => !variant.moduleType && !variant.moduleStage);
  let chosen = baseVariants.sort((a, b) => rank(b) - rank(a) || potentialRank(b) - potentialRank(a))[0] ?? null;
  const mod = panel?.module;
  const stage = panel?.moduleStage ?? 0;
  if (mod && stage >= 2) {
    const key = moduleTypeKey(mod.type);
    const matches = eligible.filter(variant => variant.moduleType && (variant.moduleStage ?? 0) <= stage &&
      (moduleTypeKey(variant.moduleType) === key || key.endsWith(`-${moduleTypeKey(variant.moduleType)}`)));
    if (matches.length) {
      chosen = matches.sort((a, b) => (b.moduleStage ?? 0) - (a.moduleStage ?? 0)
        || rank(b) - rank(a) || potentialRank(b) - potentialRank(a))[0];
    }
  }
  if (!chosen) {
    return {
      name: block.baseName || block.variants[0]?.name || '',
      text: '未装备对应模组，该模组专属天赋不生效。',
      requirements: '需对应模组',
      elite: 0, level: 0, moduleType: null, moduleStage: null, enhanced: false, inactive: true,
    };
  }
  const enhanced = Boolean(chosen.enhancedText) && (chosen.enhancedPotential == null || potential >= chosen.enhancedPotential);
  return {
    name: chosen.name,
    text: enhanced ? chosen.enhancedText : chosen.text,
    requirements: chosen.requirements,
    elite: chosen.elite,
    level: chosen.level,
    moduleType: chosen.moduleType,
    moduleStage: chosen.moduleStage,
    enhanced,
  };
}

export function describeTalents(operatorId, panel, context = {}) {
  const blocks = TALENT_CATALOG.get(operatorId) ?? [];
  const talentInputs = context.talentInputs ?? {};
  const clemntBombard = isCurrentPackage() && operatorId === 'char_4231_clemnt'
    && (context.skillId ?? context.skillRule?.id) === 'sk3';
  const evaluations = evaluateTalentEntries(operatorId, panel, { ...context, talentInputs });
  return blocks.map(block => {
    const variant = selectCatalogVariant(block, panel);
    const baseName = block.baseName || block.variants[0]?.name || variant.name;
    const names = new Set(block.variants.map(item => item.name));
    const matched = variant.inactive ? [] : evaluations.filter(({ rule }) =>
      names.has(rule.name) || rule.name === baseName);
    const effects = [];
    const components = [];
    const missing = [];
    const notes = [];
    const inputs = [];
    for (const evaluation of matched) {
      const { rule, effects: evaluatedEffects, components: evaluatedComponents,
        missing: evaluatedMissing, notes: evaluatedNotes } = evaluation;
      const skillId = context.skillId ?? context.skillRule?.id;
      const meta = rule.skillIds && !rule.skillIds.includes(skillId) ? null : talentInputOf(rule);
      if (meta) {
        let input;
        if (meta.type === 'number') {
          const selected = rule.template === 'talent.conditional-effects' ? selectTalentVersion(rule, panel) : null;
          const metaMax = typeof meta.max === 'function' ? meta.max(panel, context) : meta.max;
          const max = selected?.max ?? metaMax ?? 99;
          const raw = talentInputs[meta.key];
          const value = conditionInputLayers(meta, { max }, raw);
          input = { key: meta.key, type: 'number', label: meta.label, hint: meta.hint ?? '',
            min: meta.min ?? 0, max, step: meta.step ?? 1, unit: meta.unit ?? '层', value };
        } else if (meta.type === 'select') {
          input = { key: meta.key, type: 'select', label: meta.label, hint: meta.hint ?? '',
            options: (meta.options ?? []).map(({ value, label }) => ({ value, label })),
            value: conditionInputOption(meta, talentInputs[meta.key]) };
        } else {
          const hint = clemntBombard && meta.key === 'char_4231_clemnt:talent:1:defenseLowered'
            ? '开启按目标防御力低于初始值时 50% 概率计入；关闭按基础 25% 概率。主击和轰炸每跳物理均按所选天赋取期望，元素伤害按原始数值结算。'
            : meta.hint ?? '';
          input = { key: meta.key, type: 'checkbox', label: meta.label, hint,
            checked: conditionInputOn(meta, talentInputs[meta.key]) };
        }
        if (!inputs.some(item => item.key === input.key)) inputs.push(input);
      }
      effects.push(...evaluatedEffects);
      components.push(...evaluatedComponents);
      missing.push(...evaluatedMissing);
      notes.push(...evaluatedNotes);
    }
    const included = !variant.inactive && (effects.length > 0 || components.length > 0 || notes.length > 0);
    let status = 'unmodeled';
    if (variant.inactive) status = 'conditional';
    else if (matched.length) {
      if (included) status = missing.length ? 'partial' : 'modeled';
      else status = 'conditional';
    }
    const omissions = [...new Set(missing)];
    if (variant.inactive) omissions.push('当前未装备对应模组，该模组专属天赋不生效。');
    else if (!matched.length) omissions.push('这项天赋仅供查阅。');
    else if (status === 'conditional' && !omissions.length) omissions.push('当前所选条件或技能类型下，这项天赋尚未产生可计入效果。');
    return {
      id: block.id,
      order: block.order,
      label: block.label,
      name: variant.name,
      baseName,
      text: variant.text,
      requirements: variant.requirements,
      effects,
      components,
      notes: [...new Set(notes)],
      missing: omissions,
      inputs,
      included,
      status,
    };
  });
}
