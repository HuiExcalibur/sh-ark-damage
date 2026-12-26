/**
 * 覆盖判定的冻结业务声明；不参与伤害计算。
 * 技能键为 `${operatorId}:${skillId}`。
 */

/** 纯静态旧文案：当前数据包不再沿用这些泛化 hint。 */
export const LEGACY_COVERAGE_HINTS = Object.freeze({
  'char_136_hsguma:sk2': Object.freeze(['仅算一次敌方攻击触发的反伤，不计普通攻击。']),
  'char_1044_hsgma2:sk1': Object.freeze(['按受击结算，不计本体主动攻击。']),
  'char_4145_ulpia:sk3': Object.freeze(['按先获得技能加攻后船锚命中一个目标计算，不计击杀叠层、队友加成或后续普攻。']),
  'char_4179_monstr:sk3': Object.freeze(['按成功移动至重构体位置后对一名阻挡目标的本体真实伤害计算，不含天赋加成和治疗。']),
  'char_4146_nymph:sk2': Object.freeze(['假定主目标0.33秒后仍在溅射范围内，直击与溅射各一段；不计凋亡损伤或失魂的元素伤害，窥心钥按满层计入攻击力。']),
  'char_4247_oxi:sk1': Object.freeze(['仅算目标地块内一名地面敌人，不计恐惧、天赋与其他目标。']),
});

/** 按技能/模组键的旧 missing 文案兼容声明。 */
export const COVERAGE_MISSING_RULES = Object.freeze({
  'char_1014_nearl2:sk3': Object.freeze({
    ruleKind: 'steady',
    removeIntrinsic: Object.freeze(['未假设阻挡状态或免死触发，不计相关模组特性']),
  }),
  'char_4146_nymph:sk2': Object.freeze({
    currentPackageOnly: true,
    remove: Object.freeze(['仅按有效跳数汇总，不推算凋亡损伤积累、爆发时长或二技能的伤害倍率提升。']),
  }),
});

/** 概率攻击触发时的模组缺失项修正，按模组业务键注册。 */
export const COVERAGE_MODULE_MISSING_RULES = Object.freeze({
  'CHG-Y': Object.freeze({
    requiresProc: true,
    add: Object.freeze(['不假设目标生命低于 40%，不计低血量特性']),
  }),
  'FGT-Y': Object.freeze({
    requiresProc: true,
    remove: Object.freeze(['未计入干员天赋及其强化']),
  }),
});

/** 按组件业务键注册的 hint 文案修正纯函数。 */
export const COVERAGE_HINT_RULES = Object.freeze({
  'aftdelta-burning': hint => hint.replace(/与条件(?:元素附伤|模组效果)/g, ''),
});

/** 普通攻击覆盖文案声明，按 `${operatorId}:${skillId}` 注册。 */
export const COVERAGE_NORMAL_RULES = Object.freeze({
  'char_1035_wisdel:normal': Object.freeze({
    appendReason: '每次余震按 15% 概率结算残影爆炸。',
  }),
});

/** 组件特例的覆盖文案纯函数，按组件业务键注册。 */
export const COVERAGE_COMPONENT_RULES = Object.freeze({
  'wisdel-bomb': Object.freeze({
    measure: 'hit',
    reason: ({ skillId, component, ammo }) => {
      const skillUnits = {
        sk1: '下次攻击',
        sk2: '过载前一次攻击',
        sk3: `一次释放 ${ammo?.rounds} 发，每轮消耗 1 发，不提前停止`,
      };
      const unit = skillUnits[skillId] ?? '';
      return `${unit}：主击与 ${component.hits} 次余震分别扣防，每次余震按 ${component.prob * 100}% 概率结算残影爆炸。魂灵之影不计入本体。`;
    },
  }),
});
