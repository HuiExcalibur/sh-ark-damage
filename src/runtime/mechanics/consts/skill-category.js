/** 技能输出类别；取值与旧分类返回值保持一致。 */
export const SKILL_CATEGORY = Object.freeze({
  SINGLE: 'single',
  PERMANENT: 'permanent',
  DURATION: 'duration',
  AMMO: 'ammo',
});

/** 技能分类声明使用的策略枚举。 */
export const SKILL_CATEGORY_STRATEGY = Object.freeze({
  FIXED: 'fixed',
  SECOND_ACTIVATION: 'secondActivation',
  SWITCH_FORM: 'switchForm',
  ACTION_DURATION: 'actionDuration',
});
