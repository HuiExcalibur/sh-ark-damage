/**
 * 应用层：把已归一化的状态适配成内置模块 → 统一效果 JSON。
 * 每个模块输出同一形状：
 *   { id, name, enabled, facts?, effects: Effect[], damageComponents?, warnings?: string[], notes?: string[] }
 *
 * 模块 id 固定为 operator / skill / offense / enemy。
 * 干员与技能是必选模块，只由本地 PRTS 选择生成；仅可选的 offense / enemy 可由
 * state.moduleOverrides[id] 的 URL 结果替换。
 */
import { BUFF_TYPES } from '../state/buff-types.js';
import {
  getOperatorById, getSkill, getSkillLevel, getModule, computeOperatorPanel,
} from '../data/prts-dataset.js';
import {
  DAMAGE_TYPES, SCOPES, normalizeEffectArray, normalizeDamageIncreaseGroup,
} from '../engine/effect-schema.js';
import { isReplaceableModule, overrideToModule } from '../engine/module-overrides.js';
import { num } from '../engine/format.js';
import { DEFAULT_WINDOW_SECONDS } from '../engine/timing.js';
import { blastProfile } from '../mechanics/passives.js';
import { skillRule, intervalLabel, primaryEffects } from '../mechanics/skills.js';
import { compiledSkillFields } from '../mechanics/skill-fields.js';
import { buildOperatorModule } from '../mechanics/operator.js';
import { skillTemplates } from '../mechanics/registries/skill.js';
import { activeSkillAssumptions, overloadWaveCounts } from '../mechanics/skill-assumptions.js';
import {
  fixedCloseAt, resolveWindowComposition, resolveSkillSegments, resolveBuildContributions,
} from '../mechanics/execution-bindings.js';

export { buildOperatorModule };
export { fixedCloseAt, resolveWindowComposition };

const finite = (value, fallback = 0) => num(value, fallback);
const nonzero = (value) => Math.abs(value) > 1e-12;
const nonone = (value) => Math.abs(value - 1) > 1e-12;
const MODULE_ORDER = ['operator', 'skill', 'offense', 'enemy'];

/** 技能模块：选择技能/等级后的字段 → facts + 技能自身效果。 */
export function buildSkillModule(state) {
  const operator = getOperatorById(state?.operator?.id);
  const skill = operator ? getSkill(operator, state?.skill?.id) : null;
  if (!operator || !skill) {
    return {
      id: 'skill', name: '技能', enabled: true,
      facts: { skillName: '未找到所选技能', damageType: 'physical', hitsPerAttack: 1, measure: 'hit', windowDuration: 1, firstHit: 'after' },
      effects: [], warnings: ['未找到所选技能；请重新选择。'], notes: [],
    };
  }
  const s = state.skill;
  const levelData = getSkillLevel(skill, s.level) ?? skill.levels.at(-1);
  const rule = skillRule(operator, skill, levelData.level);
  const template = rule ? skillTemplates.require(rule.handler) : null;
  const timing = template?.timing?.({ rule }) ?? null;
  const damageType = DAMAGE_TYPES.includes(s.damageType) ? s.damageType : 'physical';
  const hitsPerAttack = Math.max(1, Math.min(100, Math.floor(finite(s.hitsPerAttack, 1))));
  const measure = s.measure === 'hit' ? 'hit' : 'window';
  const firstHit = s.firstHit === 'immediate' ? 'immediate' : 'after';
  const windowDuration = finite(s.windowDuration, DEFAULT_WINDOW_SECONDS);
  const effects = [];
  const source = `技能 · ${skill.name}`;
  const push = (type, mode, value, extra = {}) => effects.push({ type, mode, value, source, ...extra });

  if (nonzero(finite(s.selfAtkPct, 0))) push('attack', 'directPct', finite(s.selfAtkPct, 0) / 100,
    rule?.data?.segments?.some(segment => segment.attackPct != null) ? { primaryOnly: true } : {});
  if (nonzero(finite(s.selfAspd, 0))) push('aspd', 'add', finite(s.selfAspd, 0));
  if (nonzero(finite(s.intervalAdd, 0))) push('interval', 'add', finite(s.intervalAdd, 0));
  else if (timing) push('interval', timing[0], timing[1]);
  const mod = getModule(operator,state.operator.moduleId)?.type;
  const panel = rule ? computeOperatorPanel(operator, state.operator) : null;
  const fixedWindow = measure === 'window' && rule?.data?.composition?.type === 'fixed';
  if (rule) effects.push(...primaryEffects(rule, panel));
  const assumptions = activeSkillAssumptions(operator, skill, state);
  const components = assumptions.filter(item => item.component).flatMap(item => item.component(levelData.level));
  const isNormalAttack = skill.id === 'normal';
  const buildBindings = resolveBuildContributions({ operator, skill, rule, mod });
  components.push(...buildBindings.components);
  effects.push(...buildBindings.effects);
  const out = {};
  template?.module?.({
    rule, data: rule?.data, operator, skill, levelData, state, mod, panel, measure, hitsPerAttack,
    effects, push, out, assumptions,
  });
  if (out.droneScenarios) out.preview = { ...out.preview, blast: blastProfile(panel, operator.id) };
  const sequence = out.sequence === true;
  const shock = out.shock ?? null;
  const extraSegments = rule && measure === 'hit' && rule.data?.segments?.length
    ? resolveSkillSegments(operator, skill, panel, rule.data.segments) : null;
  const shockSegments = out.shockSegments ?? null;
  const ammo = out.ammo ?? null;
  if (ammo?.component) components.push(ammo.component);
  if (nonone(finite(s.attackScale, 1))) push('attackScale', 'mult', finite(s.attackScale, 1),
    sequence || ammo?.extra || shock || (extraSegments && !rule.segmentsInheritAttackScale) || fixedWindow
      ? { primaryOnly: true } : {});
  if (nonone(finite(s.selfDamageScale, 1))) push('damageScale', 'mult', finite(s.selfDamageScale, 1), { primaryOnly: true });
  if (nonzero(finite(s.flatDamage, 0))) push('attackAddition', 'add', finite(s.flatDamage, 0), { primaryOnly: true });
  for (const effect of assumptions.flatMap(rule => rule.effects ?? [])) {
    effects.push({ ...effect });
  }

  let skillSegments;
  if (sequence) skillSegments = rule.data.slice(1);
  if (extraSegments) skillSegments = out.segmentCount == null ? extraSegments : extraSegments.slice(0, out.segmentCount);
  if (shockSegments) skillSegments = shockSegments;
  if (ammo?.extra) skillSegments = [{ damageType: ammo.damageType, scale: ammo.extra }];
  const singleCast = Boolean(ammo || sequence || extraSegments || ((shock || out.singleCastOnHit) && measure === 'hit'));
  const desc = String(levelData?.desc ?? '');
  const { composition, closeAt } = resolveWindowComposition(rule, state, operator, skill, measure, windowDuration);
  const waveCounts = composition?.timing === 'waves' ? overloadWaveCounts(rule, state) : null;
  return {
    id: 'skill',
    name: '技能',
    damageComponents: components,
    enabled: true,
    ...(skillSegments ? { skillSegments } : {}),
    facts: {
      skillName: skill.name,
      ...(out.primaryName ? { primaryName: out.primaryName } : {}),
      ...(out.preview ? { dronePreview: out.preview } : {}),
      ...(out.primaryUnit ? { primaryUnit: out.primaryUnit } : {}),
      ...(out.drones ? { drones: out.drones } : {}),
      ...(out.aftershocks ? { aftershocks: out.aftershocks } : {}),
      ...(out.windowSkillSegments ? { windowSkillSegments: true } : {}),
      ...(((out.tickOnly || rule?.unit === 'tick') && measure === 'hit') ? { tickOnly: true } : {}),
      ...(out.progression ? { progression: out.progression } : {}),
      ...(ammo ? { singleCast:true,castRounds:ammo.rounds } : {}),
      ...(ammo?.proc ? { attackProc: ammo.proc } : {}),
      ...(ammo?.counter ? { counter: true } : {}),
      ...(singleCast ? { singleCast: true } : {}),
      isNormalAttack,
      skillId: skill.id,
      ...(composition ? { composition } : {}),
      ...(composition && closeAt != null ? { closeAt } : {}),
      ...(waveCounts ? { waveCounts } : {}),
      damageType,
      hitsPerAttack: ammo?.hits ?? hitsPerAttack,
      measure,
      windowDuration,
      firstHit,
      skillLevel: levelData.label,
      spCost: levelData.spCost ?? 0,
      initialSp: levelData.init ?? 0,
      spType: skill.spType ?? '',
      durationInfinite: compiledSkillFields(operator, skill, levelData).durationInfinite,
      skillDesc: desc.slice(0, 300),
    },
    effects,
    warnings: [],
    notes: timing ? [intervalLabel(timing, s.intervalAdd)] : [],
  };
}

export function buildOffenseModule(state) {
  const offense = state?.offense ?? {};
  const effects = [];
  const damageComponents = [];
  const warnings = [];
  const ids = new Set();
  const rows = Array.isArray(offense.effects) ? offense.effects : [];
  for (const [index, row] of rows.entries()) {
    if (!row || row.enabled === false) continue;
    const def = BUFF_TYPES[row.type];
    if (!Object.hasOwn(BUFF_TYPES, row.type)) continue;
    const value = finite(row.value, def.defaultValue);
    const source = String(row.label || def.label).trim().slice(0, 100) || def.label;
    if (def.toComponent) {
      if (value <= 0) {
        if (value < 0) warnings.push(`「${source}」的附伤不能为负数，已忽略。`);
        continue;
      }
      const prefix = `manual-${row.id || `row-${index + 1}`}`;
      let id = prefix;
      for (let suffix = 2; ids.has(id); suffix++) id = `${prefix}-${suffix}`;
      ids.add(id);
      damageComponents.push(def.toComponent(value, { id, name: source }));
      continue;
    }
    const effect = def.toEffect(value);
    if (!effect) continue;
    effects.push({
      ...effect,
      source,
      ...(row.id ? { id: row.id } : {}),
      ...(def.grouped ? { groupKey: normalizeDamageIncreaseGroup(row.groupKey) } : {}),
    });
  }
  return {
    id: 'offense',
    name: '外部增益与附加伤害',
    enabled: offense.enabled !== false,
    effects,
    damageComponents,
    warnings,
    notes: [],
  };
}

export function buildEnemyModule(state) {
  const enemy = state?.enemy ?? {};
  const effects = [];
  const push = (type, mode, value, source, extra = {}) => effects.push({ type, mode, value, source, ...extra });
  const toFraction = (percentValue) => finite(percentValue, 0) / 100;

  push('defense', 'base', Math.max(0, finite(enemy.defense, 0)), '敌方面板 · 防御力');
  push('resistance', 'base', Math.max(0, finite(enemy.resistance, 0)), '敌方面板 · 法术抗性');
  push('elementResistance', 'base', Math.max(0, finite(enemy.elementalResistance, 0)), '敌方面板 · 元素伤害抗性（EpDamageResistance）');
  push('elementDirectResistance', 'base', Math.max(0, finite(enemy.elementDirectResistance, 0)), '敌方面板 · 元素抗性（EpResistance）');

  const defFlatReduce = Math.max(0, finite(enemy.defFlatReduce, 0));
  if (nonzero(defFlatReduce)) push('defense', 'flatReduce', defFlatReduce, '敌方模块 · 防御力固定削减');
  const defPctReduce = finite(enemy.defPctReduce, 0);
  if (nonzero(defPctReduce)) push('defense', 'pctReduce', toFraction(defPctReduce), '敌方模块 · 防御力百分比削减');
  const resFlatReduce = Math.max(0, finite(enemy.resFlatReduce, 0));
  if (nonzero(resFlatReduce)) push('resistance', 'flatReduce', resFlatReduce, '敌方模块 · 法术抗性固定削减');
  const resPctReduce = finite(enemy.resPctReduce, 0);
  if (nonzero(resPctReduce)) push('resistance', 'pctReduce', toFraction(resPctReduce), '敌方模块 · 法术抗性百分比削减');

  const defFlatPen = Math.max(0, finite(enemy.defFlatPen, 0));
  if (nonzero(defFlatPen)) push('defPen', 'flat', defFlatPen, '敌方模块 · 无视防御（固定）');
  const defPctPen = finite(enemy.defPctPen, 0);
  if (nonzero(defPctPen)) push('defPen', 'pct', toFraction(defPctPen), '敌方模块 · 无视防御（百分比）');
  const resFlatPen = Math.max(0, finite(enemy.resFlatPen, 0));
  if (nonzero(resFlatPen)) push('resPen', 'flat', resFlatPen, '敌方模块 · 无视法抗（固定）');
  const resPctPen = finite(enemy.resPctPen, 0);
  if (nonzero(resPctPen)) push('resPen', 'pct', toFraction(resPctPen), '敌方模块 · 无视法抗（百分比）');

  const damageReduction = finite(enemy.damageReduction, 0);
  if (nonzero(damageReduction)) push('damageReduction', 'final', toFraction(damageReduction), '敌方模块 · 最终减伤');

  for (const row of Array.isArray(enemy.fragile) ? enemy.fragile : []) {
    if (!row || row.enabled === false) continue;
    const value = finite(row.value, 0);
    if (!nonzero(value)) continue;
    const key = String(row.label || '脆弱').slice(0, 60).trim() || '脆弱';
    const scope = SCOPES.includes(row.scope) ? row.scope : 'all';
    push('fragile', 'namedMax', toFraction(value), `脆弱 · ${key}`, { effectKey: key, scope, ...(row.id ? { id: row.id } : {}) });
  }

  return {
    id: 'enemy',
    name: '敌方抗性 & 减伤 / 增伤',
    enabled: enemy.enabled !== false,
    effects,
    warnings: [],
    notes: [],
  };
}

export function buildAdapterModule(state, adapter) {
  if (!adapter) return null;
  const modeState = state?.modeState?.[adapter.id] ?? adapter.defaultState ?? {};
  const evaluation =
    typeof adapter.evaluate === 'function'
      ? adapter.evaluate({ input: state, modeState, settings: state?.settings ?? {} }) || {}
      : {};
  const { effects, skipped } = normalizeEffectArray(evaluation.effects ?? []);
  const warnings = Array.isArray(evaluation.warnings) ? evaluation.warnings.slice(0, 12) : [];
  const notes = Array.isArray(evaluation.notes) ? evaluation.notes.slice(0, 12) : [];
  return {
    module: {
      id: `adapter:${adapter.id}`,
      name: `模式 · ${adapter.name}`,
      enabled: evaluation.enabled !== false,
      effects,
      damageComponents: Array.isArray(evaluation.damageComponents) ? evaluation.damageComponents : [],
      warnings: [...warnings, ...skipped],
      notes,
      facts: {},
    },
    hooks: evaluation.hooks ?? {},
  };
}

function unique(list) {
  return [...new Set(list.filter(Boolean))];
}

/**
 * 汇总：operator / skill / offense / enemy 四个模块（仅可选的 offense / enemy 可被 URL 结果替换）+ 模式适配器。
 * 返回的 facts 是所有启用模块 facts 的合并（技能之前的版本只读 operator 的 facts —— 已修正）。
 */
export function collectModules(state, { adapter } = {}) {
  const builders = {
    operator: buildOperatorModule,
    skill: buildSkillModule,
    offense: buildOffenseModule,
    enemy: buildEnemyModule,
  };
  const modules = [];
  for (const moduleId of MODULE_ORDER) {
    if(moduleId==='offense' && modules[0].facts.subject) {
      modules.push({id:'offense',name:'外部增益',enabled:false,effects:[],notes:[],warnings:[],facts:{}});
      continue;
    }
    const override = state?.moduleOverrides?.[moduleId];
    if (isReplaceableModule(moduleId) && override) modules.push(overrideToModule(moduleId, override));
    else modules.push(builders[moduleId](state));
  }

  let hooks = {};
  if (adapter) {
    const built = buildAdapterModule(state, adapter);
    if (built) {
      modules.push(built.module);
      if (built.module.enabled) hooks = built.hooks || {};
    }
  }

  const active = modules.filter((mod) => mod.enabled !== false);
  const effects = active.flatMap((mod) => mod.effects ?? []);
  const damageComponents = active.flatMap((mod) => mod.damageComponents ?? []).filter(item => item && item.enabled !== false);
  const facts = Object.assign({}, ...active.map((mod) => (mod.facts && typeof mod.facts === 'object' ? mod.facts : {})));
  const warnings = unique(active.flatMap((mod) => mod.warnings ?? []));
  const notes = unique(active.flatMap((mod) => mod.notes ?? []));
  const skillSegments = active.find(mod => mod.id === 'skill')?.skillSegments;
  return { modules, effects, damageComponents, skillSegments, facts, warnings, notes, hooks };
}
