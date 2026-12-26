import { SKILL_RULES } from '../data/active-data.js';
import { SKILL_TEMPLATE } from '../../public/skill-templates.js';
import { compiledSkillFields, compatSkillHints } from './skill-fields.js';
import { SKILL_SPECIAL_RULES } from './special-cases.js';
import { applyBasicHit } from './templates/skills.js';
import { skillTemplates } from './registries/skill.js';
import { droneProfile, scatterScale, shockCount } from './skill-profiles.js';
import { skillFieldHints } from './rules/skill-editor.js';

export { droneProfile, scatterScale, shockCount };

export function skillRule(operator, skill, level) {
  if (skill?.normal?.kind === 'damage' && Number(level) === 1) {
    return { id: 'normal', kind: 'stats', handler: SKILL_TEMPLATE.stats, data: {}, proc: true };
  }
  const special = SKILL_SPECIAL_RULES.get(`${operator?.id}:${skill?.id}`);
  const specialRule = special?.rule({ operator, skill, level });
  if (specialRule) return specialRule;
  const rule = SKILL_RULES.get(`${operator?.id}:${skill?.id}`);
  if (!rule || rule.name !== skill.name || rule.revision !== operator.source?.revid) return null;
  const data = rule.levels[level - 1];
  return data == null ? null : { kind: rule.kind, id: skill.id, name: rule.name, handler: rule.handler, template: rule.template, data, basicHit:rule.basicHits?.[level-1],chance:rule.chance?.[level-1],profiles:rule.profiles,unit:rule.unit,note:rule.note,profile:rule.profile,subject:rule.subject,basis:rule.basis,proc:rule.proc,segmentsInheritAttackScale:rule.segmentsInheritAttackScale };
}

export const basisLabels={distance:'实际移动距离（格）',defense:'开技前防御力',heal:'实际治疗量'};
export const validBasis=value=>Number.isFinite(value) && value>=0 && value<=10_000_000;

export const validSubjectAttack=value=>Number.isFinite(value) && value>0 && value<=10_000_000;

export function primaryEffects(rule,panel) {
  const effects=[];
  if(rule.data.defPctReduce) effects.push({type:'defense',mode:'pctReduce',value:rule.data.defPctReduce,source:`标记目标防御力 -${Math.round(rule.data.defPctReduce*100)}%`});
  if(rule.data.resPen) effects.push({type:'resPen',mode:'flat',value:rule.data.resPen,primaryOnly:true,source:`技能无视法抗 ${rule.data.resPen}`});
  if(rule.data.defPctPen) effects.push({type:'defPen',mode:'pct',value:rule.data.defPctPen,primaryOnly:true,source:`技能无视防御 ${Math.round(rule.data.defPctPen*100)}%`});
  if(rule.data.resFactor) effects.push({type:'resistance',mode:'pctReduce',value:1-rule.data.resFactor,independent:true,source:`主目标命中前法抗 ×${rule.data.resFactor}`});
  if(rule.data.defPen) effects.push({type:'defPen',mode:'flat',value:rule.data.defPen,primaryOnly:true,source:`技能固定穿防 ${rule.data.defPen}`});
  const p=rule.profile;
  if(!p) return effects;
  const mod=panel.module?.type;
  if(p.kind==='hunter'||p.kind==='scatter') {
    const percent=p.values[mod??'none'];
    effects.push({type:'attackScale',mode:'mult',value:percent/100,primaryOnly:true,source:`${p.kind==='hunter'?'猎手':'全范围散射'}特性 ×${percent}%`});
  } else {
    const key=mod && panel.moduleStage>1 ? mod.at(-1)+panel.moduleStage : 'none';
    const percent=p.values[key][panel.selectedPotential>=p.potential?1:0];
    effects.push(p.kind==='sleep'
      ? {type:'attackScale',mode:'mult',value:percent/100,primaryOnly:true,source:`沉睡单跳基础倍率 ${percent}%`}
      : {type:'attack',mode:'directPct',value:percent/100,source:`技能状态天赋攻击力 +${percent}%`});
  }
  return effects;
}

function resolveBaseSkillFields(operator, skill, level, state) {
  const result = compiledSkillFields(operator, skill, level);
  if (skill?.normal) return result;
  const rule = skillRule(operator, skill, level?.level);
  const template = rule?.handler ? skillTemplates.require(rule.handler) : null;
  result.hints = compatSkillHints(result.hints, template?.omitHints);
  if (!rule) return result;
  const { kind, handler, data } = rule;
  if (!template) throw new Error(`技能规则缺少模板绑定：${operator.id}:${skill.id}`);
  template.apply({ operator, skill, level, rule, data, fields: result.fields, result, state });
  if (template.terminal) {
    result.ruleKind = kind;
    result.template = handler;
    const ui = { ...(template.ui ?? {}) };
    if (data?.composition) {
      delete ui.lockWindow;
      delete ui.onlyChosenSegment;
    }
    result.ui = ui;
    return result;
  }
  if (data.omission) result.hints.push(data.omission);
  applyBasicHit(result, rule, operator);
  if (rule.profile) result.primaryRule = rule;
  template.afterBasicHit?.({ operator, skill, result });
  result.ruleKind = kind;
  result.template = handler;
  result.ui ??= template.ui ?? {};
  return result;
}

export function resolveSkillFields(operator, skill, level, state) {
  const result = resolveBaseSkillFields(operator, skill, level, state);
  const fieldHints = skillFieldHints(operator?.id, skill?.id);
  if (fieldHints) result.ui = { ...(result.ui ?? {}), fieldHints };
  return result;
}

export function intervalLabel([mode, value], override = 0) {
  if (Number(override)) return `已用手填 ${override} 秒替代技能间隔乘区`;
  return mode === 'directPct' ? `基础间隔${value > 0 ? '增加' : '缩短'} ${Number((Math.abs(value)*100).toFixed(4))}%`
    : `攻击间隔最终乘以 ${value}`;
}
