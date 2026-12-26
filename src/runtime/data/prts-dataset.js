import { PRTS_OPERATORS, PRTS_SNAPSHOT, onDataPackageChange } from './active-data.js';
import { normalSkill } from './normal-attack.js';

export { PRTS_OPERATORS, PRTS_SNAPSHOT };

export const PRTS_BY_ID = new Map();
export const PRTS_BY_PAGE = new Map();

function rebuildIndexes() {
  PRTS_BY_ID.clear();
  PRTS_BY_PAGE.clear();
  for (const operator of PRTS_OPERATORS) {
    PRTS_BY_ID.set(operator.id, operator);
    PRTS_BY_PAGE.set(operator.page, operator);
  }
}

rebuildIndexes();
onDataPackageChange(rebuildIndexes);

export function getOperatorById(id) {
  return PRTS_BY_ID.get(id) ?? null;
}

export function getOperatorByPage(page) {
  return PRTS_BY_PAGE.get(page) ?? null;
}

export function getSkill(operator, skillId) {
  return operator?.skills?.find((skill) => skill.id === skillId) ?? (skillId === 'normal' ? normalSkill(operator) : null);
}

export function selectableSkills(operator) {
  const normal = getSkill(operator, 'normal');
  return normal?.normal ? [normal, ...operator.skills] : operator.skills;
}

export function getModule(operator, moduleId) {
  if (!moduleId || moduleId === 'none') return null;
  return operator?.modules?.find((module) => module.id === moduleId) ?? null;
}

export function getSkillLevel(skill, level) {
  if (!skill) return null;
  return skill.levels.find((item) => item.level === Number(level)) ?? skill.levels.at(-1) ?? null;
}

/** 默认选该干员页面的最后一个技能（通常为第 3 技能 / 最招牌技能）；无技能时返回「普通攻击」。 */
export function defaultSkillFor(operator) {
  return operator?.skills?.at(-1) ?? null;
}

export function prtsPageUrl(operator) {
  return operator?.page ? `https://prts.wiki/w/${encodeURIComponent(operator.page)}` : 'https://prts.wiki/';
}

export function maxPotentialOf(operator) {
  return Math.min(6, 1 + (operator?.potential?.length ?? 0));
}

/**
 * 干员面板合成：PRTS 最高阶段满级面板 + 信赖 100% + 已选潜能步数 + 模组当前等级。
 * 只把能进入伤害计算的数值（攻击、攻速）接入；生命/防御等记录在 breakdown 里供展示。
 */
export function computeOperatorPanel(operator, selection = {}) {
  if (!operator) {
    return {
      baseAtk: 0, baseInterval: 1, aspdBonus: 0, maxAtk: 0, trustAtk: 0,
      potentialAtk: 0, potentialAspd: 0, moduleAtk: 0, moduleAspd: 0,
      maxDef: 0, trustDef: 0, potentialDef: 0, moduleDef: 0, baseDefense: 0,
      selectedPotential: 1, steps: [], module: null, moduleStage: 1, moduleStats: null,
    };
  }
  const maxPotential = maxPotentialOf(operator);
  const selectedPotential = Math.min(maxPotential, Math.max(1, Math.trunc(Number(selection.potential) || 1)));
  const steps = operator.potential.slice(0, selectedPotential - 1);
  const sumType = (type) => steps.reduce((total, step) => {
    const value = Number(step.value);
    return step.type === type && Number.isFinite(value) ? total + value : total;
  }, 0);
  const potentialAtk = sumType('atk');
  const potentialAspd = sumType('interval'); // PRTS 潜能类型 interval = 攻击速度 +N
  const potentialDef = sumType('def');
  const module = getModule(operator, selection.moduleId);
  const moduleStage = module ? Math.min(3, Math.max(1, Math.trunc(Number(selection.moduleStage) || 3))) : 1;
  const moduleStats = module ? module.stages[moduleStage - 1] ?? module.stages.at(-1) ?? { atk: 0, hp: 0, def: 0, res: 0, aspd: 0 } : null;
  const trustAtk = Number(operator.trust?.atk) || 0;
  const trustDef = Number(operator.trust?.def) || 0;
  const maxAtk = Number(operator.maxStats?.atk) || 0;
  const maxDef = Number(operator.maxStats?.def) || 0;
  const moduleAtk = moduleStats?.atk ?? 0;
  const moduleAspd = moduleStats?.aspd ?? 0;
  const moduleDef = moduleStats?.def ?? 0;
  return {
    selectedPotential,
    steps,
    module,
    moduleStage,
    moduleStats,
    maxAtk,
    trustAtk,
    trustDef,
    maxDef,
    potentialAtk,
    potentialAspd,
    potentialDef,
    moduleAtk,
    moduleAspd,
    moduleDef,
    baseAtk: maxAtk + trustAtk + potentialAtk + moduleAtk,
    baseDefense: maxDef + trustDef + potentialDef + moduleDef,
    baseInterval: Number(operator.maxStats?.interval) || 1,
    aspdBonus: potentialAspd + moduleAspd,
  };
}
