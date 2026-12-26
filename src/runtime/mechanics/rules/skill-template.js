/**
 * 技能模板 hints 专属静态声明与纯查询；只保存声明与查找，不参与计算。
 * 键为 `${operatorId}:${skillId}`；固定提示 > 强制空 > shot 覆盖 > 普通空/条件例外 > 默认。
 */

const FIXED_HINTS = Object.freeze({
  'char_1044_hsgma2:sk1': Object.freeze(['按受击结算，不计本体主动攻击。']),
  'char_1044_hsgma2:sk3': Object.freeze(['按主动关闭前的二连击计算，不计其他目标和关闭后的四连击。']),
});

const FORCED_EMPTY_KEYS = new Set([
  'char_4230_mcnist:sk2',
  'char_4231_clemnt:sk3',
  'char_2027_wang:sk3',
  'char_4226_veen:sk3',
  'char_1032_excu2:sk3',
]);

const EMPTY_KEYS = new Set([
  'char_1023_ghost2:sk3',
  'char_479_sleach:sk3',
  'char_4193_lemuen:sk2',
]);

const SHOT_SCALE_LABELS = Object.freeze({
  'char_4193_lemuen:sk3': '轰炸中心',
  'char_4193_lemuen:sk2': '瞄准至上限',
});

// 周期单跳整匣弹药声明：仅声明干员从持续时长取跳数。
const PERIODIC_AMMO_OPERATORS = Object.freeze({
  'char_197_poca': true,
});

/** 查询 primary 的 hints，始终返回新数组。 */
export function primaryHints(operatorId, skillId, data, ruleNote, shot) {
  const key = `${operatorId}:${skillId}`;
  if (Object.hasOwn(FIXED_HINTS, key)) return [...FIXED_HINTS[key]];
  if (FORCED_EMPTY_KEYS.has(key)) return [];
  if (shot) return shot.missing ? [shot.missing] : [];
  if (EMPTY_KEYS.has(key)) return [];
  if (key === 'char_017_huang:sk3' && data?.segments) return [];
  if (operatorId === 'char_1035_wisdel') {
    return skillId === 'sk2' && !data?.composition ? ['未计过载后的随机连发'] : [];
  }
  return [ruleNote];
}

/** 倍率调整来源标签：lemuen sk3 轰炸中心、sk2 瞄准至上限，其余倍率调整。 */
export function shotScaleLabel(operatorId, skillId) {
  const key = `${operatorId}:${skillId}`;
  return Object.hasOwn(SHOT_SCALE_LABELS, key) ? SHOT_SCALE_LABELS[key] : '倍率调整';
}

/** 周期单跳整匣弹药查询：仅 poca 按持续时长返回跳数，其余返回 null。 */
export function periodicAmmo(operatorId, data) {
  if (typeof operatorId !== 'string' || !Object.hasOwn(PERIODIC_AMMO_OPERATORS, operatorId)) return null;
  return { rounds: data.duration };
}
