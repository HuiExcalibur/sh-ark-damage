/**
 * 阶段三技能攻击参考与待补说明的静态声明；仅保存声明与查找，不参与计算。
 * 键为 `${operatorId}:${skillId}`，application 仅按键查询。
 */
const SKILL_ATTACK_REFERENCES = Object.freeze({
  'char_136_hsguma:sk2': Object.freeze({
    kind: 'active',
    note: '受击反伤单列一次，不推算受击频率。',
  }),
  'char_1044_hsgma2:sk1': Object.freeze({
    kind: 'active',
    note: '受击反伤按所选次数另列，不推算受击频率。',
  }),
  'char_4145_ulpia:sk3': Object.freeze({
    kind: 'anchor',
    note: '填写扣除移动与停攻后的有效攻击时间。船锚倍率仅用于一次锚击，后续普攻按普通倍率。',
  }),
  'char_4179_monstr:sk3': Object.freeze({
    kind: 'moving',
    note: '填写扣除移动与停攻后的有效攻击时间。战术协同沿用既有状态，每轮按原技能真伤计。',
  }),
  'char_4230_mcnist:sk2': Object.freeze({
    kind: 'conditional',
    triggerDamage: Object.freeze({
      label: '破盾总伤',
      unit: '次',
      rowIds: Object.freeze(['mcnist-barrier-break']),
    }),
    perSecondRowIds: Object.freeze(['mcnist-combat-ii']),
    note: '技能有弹药，按永续展示稳定 DPS；破盾独立单列，不计入稳定 DPS；开启战斗精通Ⅱ且有有效跳数时按阻挡目标每秒 1 跳计入单跳伤害（不乘跳数）；仅计本体，不计召唤物。',
  }),
  'char_4231_clemnt:sk3': Object.freeze({
    kind: 'conditional',
    triggerDamage: Object.freeze({
      label: '轰炸总伤',
      unit: '跳',
      rowIds: Object.freeze(['clemnt-bombard-physical', 'clemnt-bombard-elemental']),
      rowLabels: Object.freeze(['物理', '元素']),
    }),
    note: '技能期间按永续展示稳定 DPS，轰炸另计。10 发全中 30 跳。生死定夺分别作用于主击与轰炸每跳物理，各按未触发/触发先扣防判保底后取期望；元素不受益。触发伤害不混入稳定 DPS。',
  }),
});

const PER_SECOND_ROW_IDS = new Set(
  Object.values(SKILL_ATTACK_REFERENCES)
    .flatMap(reference => (Array.isArray(reference?.perSecondRowIds) ? reference.perSecondRowIds : []))
    .filter(id => typeof id === 'string' && id !== ''),
);

/** 模块 KPI 静态声明：按声明顺序优先匹配；independentOnlyFirst 回退到首条执行行。 */
export const MODULE_KPI_DECLARATIONS = Object.freeze([
  Object.freeze({
    rowId: 'astx-counter',
    label: '模组受击反伤',
    unit: '次',
    role: 'counter',
  }),
  Object.freeze({
    rowId: 'rity-apoptosis',
    label: '凋亡爆发模组附伤',
    unit: '跳',
    role: 'tick',
    independentOnlyFirst: true,
  }),
]);

const PENDING_SKILL_NOTES = Object.freeze({
  'char_4117_ray:sk2': '缺装填周期，仅保留单发参考。',
  'char_1042_phatm2:sk2': '退场伤害按所选有效跳数单列，缺少诱导和再部署周期，无法换算稳定 DPS。',
  'char_426_billro:sk3': '21 秒内逐秒加攻与逐击增伤时点未核实，仅保留满攻参考。',
  'char_377_gdglow:sk3': '本体停攻，浮游单元独立伤害仅作参考，不计入本体。',
  'char_1039_thorn2:sk2': '炼金单元归属待核，移动覆盖不推算，单跳不外推。',
  'char_1039_thorn2:sk3': '炼金单元归属待核，逐秒增幅不推算，单跳不外推。',
});

export function skillAttackReference(operatorId, skillId) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string') return null;
  const key = `${operatorId}:${skillId}`;
  return Object.hasOwn(SKILL_ATTACK_REFERENCES, key) ? SKILL_ATTACK_REFERENCES[key] : null;
}

export function isPerSecondRow(id) {
  return typeof id === 'string' && PER_SECOND_ROW_IDS.has(id);
}

export function pendingSkillNote(operatorId, skillId) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string') return null;
  const key = `${operatorId}:${skillId}`;
  return Object.hasOwn(PENDING_SKILL_NOTES, key) ? PENDING_SKILL_NOTES[key] : null;
}
