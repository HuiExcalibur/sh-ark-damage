import { skillAssumptionHits } from '../skill-assumptions.js';
import { SKILL_TEMPLATE } from '../../../public/skill-templates.js';
import { droneProfile, scatterScale, shockCount } from '../skill-profiles.js';
import { windowNotes, skillSpecialCase, ammoTalentRounds, reviewedShots } from '../special-cases.js';
import { skillOverride, resolveProgression } from '../skill-overrides.js';
import { primaryHints, periodicAmmo, shotScaleLabel } from '../rules/skill-template.js';
import { SKILL_HINT_REASONS } from '../skill-fields.js';

const { extraArtsDamage, intervalChange, multipleAttackScale, passiveDuration } = SKILL_HINT_REASONS;

const waveNotes = {
  领主: '按近战命中计算',
  散射手: '按目标不在正前一排计算',
  投掷手: '按主击计算',
  链术师: '按首个目标计算',
  重射手: '特殊保底天赋按详情中列出的生效项计算',
  秘术师: '按无储存攻击能量计算',
};

/** The shared next-attack window overlay; templates that use it opt in. */
export function applyBasicHit(result, rule, operator) {
  if (!rule.basicHit) return;
  const hit = rule.basicHit;
  Object.assign(result.fields, {
    measure: 'window', windowDuration: hit.seconds, damageType: hit.damageType, attackScale: hit.scale,
    selfAtkPct: hit.atk, selfAspd: hit.aspd, hitsPerAttack: hit.hits, intervalAdd: 0,
  });
  const note = waveNotes[operator.subProfession];
  if (note) result.hints.push(note);
}

export function registerSkills(builder) {
  builder.register(SKILL_TEMPLATE.zero, {
    label: '已审核零直接伤害',
  });
  builder.register(SKILL_TEMPLATE.steady, {
    label: '固定状态攻击窗口',
    shareFeature: 'steady-v1',
    timing({ rule }) { return rule.data.interval; },
    module({ operator, skill, rule, assumptions, push, measure, out, levelData, state }) {
      if (measure === 'window') {
        const progression = resolveProgression(operator.id, skill.id, levelData.level);
        if (progression) out.progression = progression;
      }
      skillOverride(operator.id, skill.id, 'steady')?.module?.({ rule, levelData, state, out, push, assumptions });
    },
    terminal: true,
    apply({ operator, skill, fields, rule, data, level, result, state }) {
      const fixedDuration = data.composition?.type === 'fixed' && Number.isFinite(data.composition.duration)
        ? data.composition.duration : null;
      Object.assign(fields, {
        measure: 'window', windowDuration: fixedDuration ?? data.seconds ?? data.observation ?? level.duration,
        damageType: data.damageType, selfAtkPct: data.atk, selfAspd: data.aspd,
        intervalAdd: data.intervalAdd, attackScale: data.scale, hitsPerAttack: data.hits,
      });
      skillOverride(operator.id, skill.id, 'steady')?.apply?.({ fields, state, level, data });
      if (data.interval) result.interval = data.interval;
      const hints = windowNotes.has(operator.id + ':' + skill.id) ? [] : [rule.note];
      if (data.observation) hints.push(`默认按 ${data.observation} 秒观察窗口计算，可修改；总伤按该观察窗口汇总。`);
      result.hints = hints;
      result.primaryRule = rule;
    },
  });
  builder.register(SKILL_TEMPLATE.primary, {
    label: '独立主击',
    shareFeature: 'primary-v1',
    terminal: true,
    ui: { onlyChosenSegment: true, lockWindow: 'manual' },
    module({ operator, skill, rule, measure, out, levelData, state, push, assumptions }) {
      if (measure !== 'hit') return;
      skillOverride(operator.id, skill.id, 'primary')?.module?.({ rule, levelData, state, out, push, assumptions });
      const shot = reviewedShots(operator, skill, levelData.level, state);
      if (shot?.interval && !Number(state.skill.intervalAdd)) push('interval', 'directPct', shot.interval);
      if (shot?.scale) push('attackScale', 'mult', shot.scale / rule.data.scale, {
        primaryOnly: true, source: `${skill.name} · ${shotScaleLabel(operator.id, skill.id)}（倍率提升至 ×${shot.scale}）`,
      });
      if (shot) {
        out.ammo = shot;
        if (rule.unit === 'impact') out.primaryUnit = rule.unit;
      }
      else out.primaryUnit = rule.unit;
    },
    apply({ operator, skill, fields, rule, data, result, level, state }) {
      const composition = data.composition;
      // 固定分段以原单击字段为参考基准，各段由组合参数覆盖；过载沿用首段字段。
      const normal = composition?.type === 'fixed' ? null : composition?.parts?.[0];
      Object.assign(fields, {
        measure: composition ? 'window' : 'hit', damageType: data.damageType,
        selfAtkPct: normal?.atk ?? data.atk,
        attackScale: normal?.scale ?? data.scale, hitsPerAttack: normal?.hits ?? data.hits,
        ...(composition && Number.isFinite(composition.duration) ? { windowDuration: composition.duration } : {}),
      });
      fields.hitsPerAttack = skillAssumptionHits(`${operator.id}:${skill.id}`, state, normal?.hits ?? data.hits);
      skillOverride(operator.id, skill.id, 'primary')?.apply?.({ fields, state, level, data });
      result.primaryRule = rule;
      result.unit = rule.unit;
      const shot = reviewedShots(operator, skill, level.level, state);
      if (shot) result.ammo = shot;
      result.hints = primaryHints(operator.id, skill.id, data, rule.note, shot);
    },
  });
  builder.register(SKILL_TEMPLATE.drone, {
    label: '浮游单元窗口',
    shareFeature: 'drone-v1',
    module({ rule, mod, hitsPerAttack, out }) {
      if (hitsPerAttack === 1) out.drones = droneProfile(rule, mod);
    },
    apply({ fields, data, rule, result }) {
      Object.assign(fields, { measure: 'window', damageType: 'arts', selfAtkPct: data.atk, selfAspd: data.aspd, hitsPerAttack: 1, attackScale: 1 });
      result.droneRule = rule;
    },
  });
  builder.register(SKILL_TEMPLATE.droneScenarios, {
    label: '浮游单元单目标情景',
    shareFeature: 'drone-preview-v1',
    ui: { onlyChosenSegment: true, lockWindow: 'always' },
    module({ rule, data, mod, out }) {
      out.preview = { ...droneProfile(rule, mod), body: data.body };
      out.droneScenarios = true;
      out.primaryUnit = 'body';
    },
    apply({ fields, data, rule, result, level }) {
      const bodyWindow = data.body && level.duration > 0;
      if (bodyWindow) result.ui = {};
      Object.assign(fields, { selfAtkPct: data.atk, damageType: 'arts', measure: bodyWindow ? 'window' : 'hit', hitsPerAttack: 1, attackScale: 1 });
      result.hints = [];
      result.droneRule = rule;
    },
  });
  builder.register(SKILL_TEMPLATE.droneVolley, {
    label: '浮游单元强化单次攻击',
    shareFeature: 'drone-preview-v1',
    module({ rule, mod, out }) {
      out.preview = { ...droneProfile(rule, mod), scale: rule.data.scale };
    },
    apply({ fields, data }) {
      Object.assign(fields, { measure: 'hit', damageType: 'arts', hitsPerAttack: data.hits, attackScale: data.scale });
    },
  });
  builder.register(SKILL_TEMPLATE.procWindow, {
    label: '概率天赋状态窗口',
    apply({ fields, data }) {
      Object.assign(fields, { selfAtkPct: data.atk, selfAspd: data.aspd, hitsPerAttack: data.hits, attackScale: 1, measure: 'window' });
    },
  });
  builder.register(SKILL_TEMPLATE.solo, {
    label: '单目标条件强化',
    shareFeature: 'trait-strike-v1',
    apply({ fields, data }) {
      Object.assign(fields, { damageType: 'arts', selfAtkPct: data.atk, attackScale: data.scale });
    },
  });
  builder.register(SKILL_TEMPLATE.scatter, {
    label: '散射手特性窗口',
    shareFeature: 'trait-strike-v1',
    module({ rule, mod, push }) {
      if (rule.data.baseScale) push('attackScale', 'mult', scatterScale(rule.data, mod), { primaryOnly: true, source: '送葬人 · 全范围应用特性' });
    },
    apply({ fields, data, result }) {
      Object.assign(fields, {
        damageType: 'physical', selfAtkPct: data.atk, hitsPerAttack: data.hits,
        intervalAdd: data.intervalAdd ?? 0, attackScale: 1,
      });
      result.traitAttack = data;
    },
  });
  builder.register(SKILL_TEMPLATE.shock, {
    label: '投掷手余震',
    shareFeature: 'trait-strike-v1',
    ui: { singleCast: true },
    omitHints: [extraArtsDamage, intervalChange],
    timing({ rule }) {
      return rule.data.interval;
    },
    module({ rule, mod, measure, out }) {
      if (measure === 'hit' || !rule.data.arts) out.shock = rule.data;
      if (out.shock) {
        out.shockSegments = [
          { name: '余震', damageType: 'physical', scale: 0.5, hits: shockCount(out.shock, mod) },
          ...(out.shock.arts ? [{ name: '技能追加法伤', damageType: 'arts', scale: out.shock.arts }] : []),
        ];
        out.aftershocks = out.shockSegments[0].hits;
        out.primaryName = '主爆炸';
        if (out.aftershocks) out.windowSkillSegments = true;
      }
    },
    apply({ fields, data, result }) {
      Object.assign(fields, {
        damageType: 'physical', attackScale: 1, hitsPerAttack: 1,
        selfAtkPct: data.atk ?? 0, measure: data.arts ? 'hit' : 'window',
      });
      result.traitAttack = data;
      result.primaryOnly = false;
      result.interval = data.interval;
    },
  });
  builder.register(SKILL_TEMPLATE.nextHit, {
    label: '下次攻击单次强化',
    shareFeature: 'next-hit-v1',
    ui: { singleCast: true },
    omitHints: [multipleAttackScale],
    module({ out }) {
      out.singleCastOnHit = true;
    },
    apply({ fields, data }) {
      Object.assign(fields, { measure: 'hit', damageType: data.damageType, hitsPerAttack: data.hits, attackScale: data.scale });
    },
  });
  builder.register(SKILL_TEMPLATE.fixedWindow, {
    label: '固定属性窗口',
    shareFeature: 'fixed-window-v1',
    apply({ fields, data }) {
      Object.assign(fields, {
        damageType: data.damageType, selfAtkPct: data.atk, selfAspd: data.aspd,
        attackScale: 1, hitsPerAttack: 1, measure: 'window',
      });
    },
  });
  builder.register(SKILL_TEMPLATE.healingStrike, {
    label: '治疗型攻击主击',
    shareFeature: 'fixed-window-v1',
    apply({ fields, data }) {
      Object.assign(fields, { damageType: data.damageType, attackScale: data.scale, hitsPerAttack: 1, measure: 'hit' });
    },
  });
  builder.register(SKILL_TEMPLATE.progression, {
    label: '逐轮推进窗口',
    shareFeature: 'progression-v1',
    module({ rule, measure, out }) {
      if (measure === 'window') out.progression = rule.data;
    },
    apply({ fields, data }) {
      if (data.type === 'hits') fields.hitsPerAttack = data.initial;
    },
  });
  builder.register(SKILL_TEMPLATE.burst, {
    label: '独立释放伤害',
    shareFeature: 'burst-v1',
    ui: { singleCast: true },
    omitHints: [passiveDuration],
    module({ out }) {
      out.singleCastOnHit = true;
    },
    apply({ fields, data }) {
      Object.assign(fields, { measure: 'hit', hitsPerAttack: data.hits, attackScale: data.scale, damageType: data.damageType });
    },
  });
  builder.register(SKILL_TEMPLATE.ammo, {
    label: '有限弹药窗口',
    shareFeature: 'ammo-v1',
    ui: { singleCast: true },
    omitHints: [multipleAttackScale, intervalChange],
    timing({ rule }) {
      return rule.data.interval;
    },
    module({ rule, measure, out, operator, skill, panel, state, assumptions }) {
      if (measure !== 'hit') return;
      const data = { ...rule.data };
      const assumedRounds = assumptions?.find(item => Number.isFinite(item.rounds) && item.rounds > 0)?.rounds;
      if (assumedRounds) data.rounds = assumedRounds;
      const adjustment = ammoTalentRounds(operator.id, skill.id, panel, state?.talentInputs ?? {});
      if (adjustment) {
        data.baseRounds = data.rounds;
        data.rounds = data.rounds * adjustment.multiplier;
        data.expectedRounds = data.rounds;
      }
      out.ammo = data;
    },
    apply({ fields, data, result }) {
      Object.assign(fields, {
        measure: 'hit', hitsPerAttack: data.hits, attackScale: data.scale,
        damageType: data.damageType, selfAtkPct: data.atk,
      });
      result.ammo = data;
      result.interval = data.interval;
    },
  });
  builder.register(SKILL_TEMPLATE.periodic, {
    label: '周期单跳',
    shareFeature: 'periodic-v1',
    ui: { tick: true },
    module({ operator, measure, data, out }) {
      if (measure !== 'hit') return;
      out.tickOnly = true;
      const ammo = periodicAmmo(operator.id, data);
      if (ammo) out.ammo = ammo;
    },
    apply({ operator, fields, data, result }) {
      const ammo = periodicAmmo(operator.id, data);
      if (ammo) result.ammo = ammo;
      Object.assign(fields, { measure: 'hit', damageType: data.damageType, attackScale: data.scale, selfAtkPct: data.atk, hitsPerAttack: 1 });
      result.periodic = data;
    },
  });
  builder.register(SKILL_TEMPLATE.sequence, {
    label: '独立多段序列',
    ui: { singleCast: true, firstGroupNote: true, mixedTypes: true },
    omitHints: [multipleAttackScale],
    module({ measure, out }) {
      if (measure === 'hit') out.sequence = true;
    },
    apply({ fields, data, result }) {
      Object.assign(fields, {
        measure: 'hit', hitsPerAttack: data[0].hits ?? 1,
        damageType: data[0].damageType, attackScale: data[0].scale,
      });
      result.segments = data;
    },
  });
  builder.register(SKILL_TEMPLATE.follow, {
    label: '下次攻击与后续持续伤害',
    shareFeature: 'periodic-v1',
    ui: { singleCast: true },
    omitHints: [extraArtsDamage, multipleAttackScale],
    module({ measure, out }) {
      if (measure === 'hit') out.sequence = true;
    },
    apply({ fields, data, result }) {
      result.primaryOnly = false;
      Object.assign(fields, {
        measure: 'hit', hitsPerAttack: data[0].hits ?? 1,
        damageType: data[0].damageType, attackScale: data[0].scale,
      });
      result.segments = data;
    },
  });
  builder.register(SKILL_TEMPLATE.strike, {
    label: '单次强化倍率',
    apply({ fields, data }) {
      fields.attackScale = data;
    },
  });
  builder.register(SKILL_TEMPLATE.volley, {
    label: '同倍率连击',
    apply({ fields, data }) {
      [fields.hitsPerAttack, fields.attackScale] = data;
    },
  });
  builder.register(SKILL_TEMPLATE.normalDouble, {
    label: '普通攻击双段',
    apply({ fields, data }) {
      [fields.hitsPerAttack, fields.attackScale] = data;
    },
  });
  builder.register(SKILL_TEMPLATE.barrage, {
    label: '有限连续斩击',
    ui: { singleCast: true },
    module({ out }) {
      out.singleCastOnHit = true;
    },
    apply({ fields, data }) {
      [fields.hitsPerAttack, fields.attackScale] = data;
    },
  });
  builder.register(SKILL_TEMPLATE.stats, {
    label: '纯属性窗口',
    module() {},
    apply() {},
  });
  builder.register(SKILL_TEMPLATE.interval, {
    label: '攻击间隔变化',
    omitHints: [intervalChange],
    timing({ rule }) {
      return rule.data;
    },
    afterBasicHit({ operator, skill, result }) {
      const special = skillSpecialCase(`${operator.id}:${skill.id}`);
      if (special?.intervalHints) result.hints.push(...special.intervalHints);
    },
    apply({ data, result }) {
      result.interval = data;
    },
  });
}
