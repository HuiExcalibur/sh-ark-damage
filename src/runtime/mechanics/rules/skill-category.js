/**
 * 技能输出类别的静态声明：冻结条目列表，条目不含函数。
 * 初始化校验由 createSkillClassifier 负责。
 */
import { SKILL_CATEGORY, SKILL_CATEGORY_STRATEGY } from '../consts/skill-category.js';

const { SINGLE, PERMANENT, DURATION, AMMO } = SKILL_CATEGORY;
const { FIXED, SECOND_ACTIVATION, SWITCH_FORM, ACTION_DURATION } = SKILL_CATEGORY_STRATEGY;

export const SKILL_CATEGORY_RULES = Object.freeze([
  // 固定分类：弹药候选。
  Object.freeze({ key: 'char_456_ash:sk2', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1013_chen2:sk1', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1013_chen2:sk2', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1013_chen2:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4039_horn:sk2', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1032_excu2:sk1', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1032_excu2:sk2', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1032_excu2:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_2012_typhon:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1034_jesca2:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4123_ela:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1035_wisdel:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1040_blaze2:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4194_rmixer:sk2', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4194_rmixer:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4193_lemuen:sk1', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4193_lemuen:sk2', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4193_lemuen:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1041_angel2:sk1', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1041_angel2:sk2', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1041_angel2:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_2027_wang:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4226_veen:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4229_aphris:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_4230_mcnist:sk1', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1015_aglna2:sk3', strategy: FIXED, category: AMMO }),
  Object.freeze({ key: 'char_1052_kalts2:sk2', strategy: FIXED, category: AMMO }),
  // 固定分类：实际有弹药，仅按永续方式展示。
  Object.freeze({ key: 'char_4230_mcnist:sk2', strategy: FIXED, category: PERMANENT }),
  Object.freeze({ key: 'char_4231_clemnt:sk3', strategy: FIXED, category: PERMANENT }),
  // 固定分类：部署技能按单次释放。
  Object.freeze({ key: 'char_1029_yato2:sk2', strategy: FIXED, category: SINGLE }),
  Object.freeze({ key: 'char_1029_yato2:sk3', strategy: FIXED, category: SINGLE }),
  // 固定分类：专属持续技能映射。
  Object.freeze({ key: 'char_350_surtr:sk3', strategy: FIXED, category: DURATION }),
  // 二开永续：仅在无限时长且条件开启时适用，关闭时继续后续规则。
  Object.freeze({ key: 'char_293_thorns:sk3', strategy: SECOND_ACTIVATION, category: PERMANENT }),
  Object.freeze({ key: 'char_1051_headb2:sk2', strategy: SECOND_ACTIVATION, category: PERMANENT }),
  Object.freeze({ key: 'char_4246_dminon:sk2', strategy: SECOND_ACTIVATION, category: PERMANENT }),
  // 切形态技能按永续处理。
  Object.freeze({ key: 'char_172_svrash:sk2', strategy: SWITCH_FORM, category: PERMANENT }),
  Object.freeze({ key: 'char_264_f12yin:sk2', strategy: SWITCH_FORM, category: PERMANENT }),
  Object.freeze({ key: 'char_4080_lin:sk1', strategy: SWITCH_FORM, category: PERMANENT }),
  Object.freeze({ key: 'char_4088_hodrer:sk2', strategy: SWITCH_FORM, category: PERMANENT }),
  Object.freeze({ key: 'char_4138_narant:sk1', strategy: SWITCH_FORM, category: PERMANENT }),
  Object.freeze({ key: 'char_1038_whitw2:sk1', strategy: SWITCH_FORM, category: PERMANENT }),
  Object.freeze({ key: 'char_4182_oblvns:sk2', strategy: SWITCH_FORM, category: PERMANENT }),
  // 动作时长例外：在被动规则之后按单次释放处理。
  Object.freeze({ key: 'char_1048_orchd2:sk2', strategy: ACTION_DURATION, category: SINGLE }),
]);
