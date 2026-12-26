import { CONTRIBUTION_TYPE } from '../consts/contribution.js';

/**
 * 永续稳定 DPS 的专属贡献静态声明：每技能仅一条，分别读取结算行的
 * 每轮合计或每秒单跳；文案与缺值提示随声明冻结，不在此模块执行逻辑。
 */
export const SKILL_OUTPUT_CONTRIBUTIONS = Object.freeze([
  Object.freeze({
    key: 'char_2012_typhon:sk2',
    type: CONTRIBUTION_TYPE.ROUND_TOTAL,
    rowId: 'typhon2-extra-arrow',
    displayName: '额外箭矢',
    missingValue: '提丰 S2 额外箭矢缺少伤害，稳定 DPS 待补。',
    activeNote: '按二开无限形态，单目标每轮主击与额外箭矢分别计入；重如沼泥首击增伤不计入稳定 DPS。首开 20 秒未计入。',
    inactiveNote: '按二开无限形态仅计一支主击箭；重如沼泥首击增伤不计入稳定 DPS。首开 20 秒未计入。',
  }),
  Object.freeze({
    key: 'char_293_thorns:sk3',
    type: CONTRIBUTION_TYPE.PER_SECOND,
    rowId: 'thorns-neurotoxin',
    missingValue: '棘刺 S3 神经腐蚀缺少单跳伤害，稳定 DPS 待补。',
    activeNote: '神经腐蚀按每秒 1 跳计入稳定 DPS。',
    inactiveNote: '神经腐蚀未计入，稳定 DPS 不含毒伤。',
  }),
  Object.freeze({
    key: 'char_4246_dminon:sk2',
    type: CONTRIBUTION_TYPE.PER_SECOND,
    rowId: 'dminon-collapse',
    missingValue: '国度 S2 实质坍缩缺少单跳伤害，稳定 DPS 待补。',
    activeNote: '实质坍缩按每秒 1 跳计入稳定 DPS；此身为界离场单次伤害不计入。',
    inactiveNote: '实质坍缩未计入稳定 DPS；此身为界离场单次伤害不计入。',
  }),
  Object.freeze({
    key: 'char_1046_sbell2:sk2',
    type: CONTRIBUTION_TYPE.PER_SECOND,
    rowId: 'sbell2-sk2-snow',
    missingValue: '圣聆初雪 S2 积雪持续法术伤害缺少单跳伤害，稳定 DPS 待补。',
    activeNote: '积雪持续法术伤害按每秒 1 跳计入稳定 DPS；无垠的雪景经过地块单次伤害不计入。',
    inactiveNote: '积雪持续法术伤害未计入稳定 DPS；无垠的雪景经过地块单次伤害不计入。',
  }),
]);

/** 永续参考状态声明：仅当条件输入命中时，按替换值重算参考输入。 */
export const SKILL_OUTPUT_REFERENCES = Object.freeze([
  Object.freeze({
    key: 'char_2012_typhon:sk2',
    inputKey: 'char_2012_typhon:talent:2:alwaysActive',
    when: true,
    value: false,
    description: '提丰 S2 关闭首击增伤条件的参考状态：将第二天赋 alwaysActive 由 true 改为 false 后重算稳定 DPS。',
  }),
]);

/** 技能等级时长缺失时，按技能描述提取持续秒数的既有匹配模式。 */
export const DURATION_TEXT_PATTERNS = Object.freeze({
  'char_472_pasngr:sk3': Object.freeze(/持续\s*(\d+(?:\.\d+)?)\s*秒的雷暴区域/),
  'char_1040_blaze2:sk1': Object.freeze(/持续\s*(\d+(?:\.\d+)?)\s*秒/),
  'char_1502_crosly:sk2': Object.freeze(/部署后\s*(\d+(?:\.\d+)?)\s*秒内停止攻击/),
});

/**
 * 单次释放口径声明：仅以下已确认技能在既有 primary、measure=hit
 * 且已有有限 roundDamage 时视为一次释放，不改动 summary/executions。
 * unit 省略按 impact；声明 rowId 时仅当 executions 恰为 primary 与该来源
 * 一条 explicitCount 附伤行且 expectedCount 不超过 max 时采用有限
 * scenarioDamage，未触发时回退 roundDamage；allowZero 允许该附伤行跳数为 0
 * 而仅计 primary；separateRowId 指向独立明细行，保留明细但不并入本次
 * 合计；其他情景仍待补。pending 备注由 singleReleasePendingNote 按键
 * 单独查询，不沿用本表已算声明。
 * 键为 `${operatorId}:${skillId}`，备注随声明冻结，application 仅按键查询。
 */
export const SKILL_OUTPUT_SINGLE_RELEASE_RULES = Object.freeze({
  'char_332_archet:sk2': Object.freeze({
    note: '仅按当前等级空弦主目标段数计一次释放，不乘弹射或充能；非实测。',
  }),
  'char_2023_ling:sk2': Object.freeze({
    note: '仅计令自身一次命中，不含召唤物；非实测。',
  }),
  'char_245_cello:sk1': Object.freeze({
    note: '仅计塑心对未爆发目标的一次法术伤害，不计凋亡损伤积累；非实测。',
  }),
  'char_4026_vulpis:sk2': Object.freeze({
    note: '仅计忍冬对当前目标的一次命中及按现有追凶条件计的附伤，不含额外目标，不推算首次伤害时点；非实测。',
  }),
  'char_1045_svash2:sk2': Object.freeze({
    note: '仅计凛御银灰自身本次命中，不计队友独立释放；非实测。',
  }),
  'char_113_cqbw:sk1': Object.freeze({
    note: '仅计 W 一枚榴弹对当前目标的一次命中，按命中前选定的目标晕眩条件，不推断本击先晕再伤；非实测。',
  }),
  'char_113_cqbw:sk3': Object.freeze({
    note: '仅计 W 对一个目标的一枚炸弹命中，不叠加其他目标；按命中前选定的目标晕眩条件，不推断本击先晕再伤；非实测。',
  }),
  'char_206_gnosis:sk2': Object.freeze({
    note: '仅计灵知对同一目标的一次命中，沿用既有目标温度与脆弱条件，不推断本击先冻结；非实测。',
  }),
  'char_4116_blkkgt:sk2': Object.freeze({
    note: '仅计锏对同一目标的一次释放，按现有阻挡开关计 2 或 3 段，不乘充能；非实测。',
  }),
  'char_4152_morphs:sk1': Object.freeze({
    note: '仅计莫菲丝对一名目标的一次命中，按现有零层或五层条件，不含卡尔顿受击；非实测。',
  }),
  'char_2024_chyue:sk1': Object.freeze({
    note: '仅按选定充能档计重岳对当前目标的一次技能释放；非实测。',
  }),
  'char_2024_chyue:sk3': Object.freeze({
    note: '仅按变身开关计重岳对当前目标的一次技能释放，不叠加普攻；非实测。',
  }),
  'char_322_lmlee:sk2': Object.freeze({
    note: '仅计按标记累计次数 0 至本等级上限增幅的一次爆炸，不叠加标记期间普攻；非实测。',
  }),
  'char_4117_ray:sk1': Object.freeze({
    unit: 'shot',
    note: '仅计这一发额外特殊子弹的一次释放伤害，不含装填、补弹与充能回转；非实测。',
  }),
  'char_2024_chyue:sk2': Object.freeze({
    rowId: 'chyue2-floated',
    max: 1,
    note: '仅计同一目标首击及开启浮空条件时的落地段（至多一段）；未触发仅计首击；不推算充能、其他目标与浮空持续；非实测。',
  }),
  'char_1043_leizi2:sk1': Object.freeze({
    rowId: 'leizi2-duty',
    max: 1,
    note: '仅按既有蓄力条件计一个方向主击与按开技落雷至多一次；未触发仅计主击；不推算多次开技或其他未知来源附伤；非实测。',
  }),
  'char_1046_sbell2:sk1': Object.freeze({
    rowId: 'sbell2-snow',
    note: '仅计一次初始范围法伤主击与按所选次数的积雪经过伤害；填 0 不计，关闭经过伤害时仅计主击；不推算寒冷、位移、冻结与其他目标；非实测。',
  }),
  'char_1044_hsgma2:sk2': Object.freeze({
    unit: 'body',
    rowId: 'hsgma2-sk2-shield',
    max: 30,
    allowZero: true,
    separateRowId: 'astx-counter',
    note: '仅计本体对同一阻挡目标的投盾法术三连击与按手选有效跳数（0–30，0 跳只计三连击）一次汇总的飞盾接触法伤；AST-X 受击反伤保留独立明细、不并入本次；投盾三连不推作普攻标签；非实测。',
  }),
  'char_4247_oxi:sk1': Object.freeze({
    rowId: 'oxi-flame-footprint',
    max: 13,
    note: '仅计目标地块内一名地面敌人的一次法术主击与手选本次关联的有效足迹跳数（0–13；潜能5前最多10跳，潜能5起13跳）一次汇总的法伤；足迹非自动触发，0 跳只计主击；不计恐惧、灼燃损伤积累、足迹重叠与其他目标；非实测。',
  }),
  'char_4146_nymph:sk2': Object.freeze({
    rowId: 'nymph-lingering',
    max: 21,
    note: '假定同一目标 0.33 秒后仍在溅射范围内，直击与溅射两段命中计一次释放；按爆发开关与有效跳数（至多 21 跳）只计一次失魂，不按两段重复计，不计凋亡损伤积累；非实测。',
  }),
});

export function skillOutputSingleReleaseRule(operatorId, skillId) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string') return null;
  const key = `${operatorId}:${skillId}`;
  return Object.hasOwn(SKILL_OUTPUT_SINGLE_RELEASE_RULES, key)
    ? SKILL_OUTPUT_SINGLE_RELEASE_RULES[key] : null;
}

/** 单次释放本次伤害待补的独立说明：仅列不并入已算声明的具体附伤缺口。 */
const SINGLE_RELEASE_PENDING_NOTES = Object.freeze({
  'char_400_weedy:sk3': '温蒂 S3 仅列本体液氮炮命中；位移真实伤害缺实际位移及结算段数，不含蓄水炮；本次伤害待补。',
  'char_245_cello:sk1': '塑心 S1 含 RIT-Y 精神逆构凋亡爆发附伤时，独立附伤无法与单次主击合计；本次伤害待补。',
  'char_1043_leizi2:sk1': '司霆惊蛰 S1 追责开技落雷多次触发时，独立附伤无法与单次主击合计；本次伤害待补。',
});

export function singleReleasePendingNote(operatorId, skillId) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string') return null;
  const key = `${operatorId}:${skillId}`;
  return Object.hasOwn(SINGLE_RELEASE_PENDING_NOTES, key)
    ? SINGLE_RELEASE_PENDING_NOTES[key] : null;
}
