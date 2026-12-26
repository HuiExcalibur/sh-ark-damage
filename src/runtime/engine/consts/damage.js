/** 伤害类型与保底口径的纯常量声明。 */

export const DAMAGE_TYPE = Object.freeze({
  PHYSICAL: 'physical',
  ARTS: 'arts',
  TRUE: 'true',
  ELEMENTAL: 'elemental',
});

export const DAMAGE_TYPES = Object.freeze(Object.values(DAMAGE_TYPE));

export const SCOPES = Object.freeze(['all', ...DAMAGE_TYPES]);

export const MIN_DAMAGE_RATE = 0.05;
export const MINIMUM_DAMAGE_EPSILON = 1e-9;
