import { conditionInputLayers, conditionInputOn, conditionInputOption } from './condition-inputs.js';
import { SKILL_RULES, TALENT_RULES } from '../data/active-data.js';
import { getModule } from '../data/prts-dataset.js';
import { levelValue, number, percent, isCurrentPackage } from './assumption-helpers.js';
import {
  OXI_S3_REPEAT_PER_WAVE, OXI_S3_BURNING_BURST, oxiS3WaveControls, overloadWaveCounts,
} from './oxi-wave-assumptions.js';
import {
  executorMagazine, blazeMagazine, ashMagazine, typhonArrows, RMIXER_COUNTER, thornsCounter, NIAN_COUNTER,
} from './magazine-counter-inputs.js';
import { effectiveTickEntry, effectiveTickShot } from './effective-tick-assumptions.js';
import {
  ORCHD2_S1_BASE, ORCHD2_S1_CHARGE, ORCHD2_S1_RAPID, ORCHD2_S2_ARROWS, SAGA_S3_LOW_HP, BLKKGT_S2_BLOCKED,
  HORN_OVERLOAD, HUANG_CUTS, huangCutCount, ireneBombInput, ireneBombCount,
  YATO2_S3_COUNT, CROSLY_S3_COUNT, CETSYR_S2_COUNT, MARCIL_S3_EXTRA, NECRAS_S1_COUNT,
  RAY_S3_COUNT, MARCIL_S1_COUNT, HSGMA2_S1_COUNT, PHENXI_S2_ENDPOINT, PHENXI_S2_CINDERS,
} from './explicit-count-inputs.js';
import {
  normalTrait, reedAssumptions, texasAssumptions, steadyWindowAssumptions,
} from './window-assumptions.js';
import { extraSkillHitAssumptions, extraShotAssumptions } from './extra-hit-assumptions.js';

export { OXI_S3_REPEAT_PER_WAVE, OXI_S3_BURNING_BURST, overloadWaveCounts };
export {
  executorMagazine, blazeMagazine, ashMagazine, typhonArrows, RMIXER_COUNTER, thornsCounter, NIAN_COUNTER,
};
export { effectiveTickShot };
export {
  ORCHD2_S1_BASE, ORCHD2_S1_CHARGE, ORCHD2_S1_RAPID, ORCHD2_S2_ARROWS, SAGA_S3_LOW_HP, BLKKGT_S2_BLOCKED,
  HORN_OVERLOAD, HUANG_CUTS, huangCutCount, ireneBombInput, ireneBombCount,
  YATO2_S3_COUNT, CROSLY_S3_COUNT, CETSYR_S2_COUNT, MARCIL_S3_EXTRA, NECRAS_S1_COUNT,
  RAY_S3_COUNT, MARCIL_S1_COUNT, HSGMA2_S1_COUNT, PHENXI_S2_ENDPOINT, PHENXI_S2_CINDERS,
};

const EXCU_ATK = [0.03, 0.03, 0.03, 0.04, 0.04, 0.04, 0.05, 0.05, 0.05, 0.06];
const VEEN = [
  [0.06, 5, 7], [0.07, 5, 7], [0.07, 6, 7], [0.09, 6, 8], [0.09, 6, 8],
  [0.09, 7, 8], [0.11, 7, 9], [0.13, 7, 9], [0.13, 8, 9], [0.15, 8, 9],
];
const QIUBAI = [
  [0.2, 8, 4], [0.23, 9, 4], [0.27, 10, 4], [0.3, 10, 5], [0.33, 11, 5],
  [0.37, 12, 5], [0.4, 13, 6], [0.45, 13, 6], [0.5, 13, 7], [0.55, 13, 8],
];
export function qiubaiProgression(level) {
  const [, step, max] = levelValue(level, QIUBAI);
  return { type: 'aspd', step, limit: step * max };
}

export function qiubaiDualStatus(module, stage) {
  if (module?.type !== 'LOR-X' || stage < 2) return null;
  const scale = stage === 3 ? 1.2 : 1.1;
  return { scale, input: { key: 'char_4082_qiubai:skill:sk3:both', label: '目标同时处于停顿和束缚',
    hint: `入隙伤害另乘 ${scale}，关闭按仅满足一种状态计算。全程按所选状态估算。` } };
}
const OX_I_ATK = [0.3, 0.32, 0.35, 0.37, 0.4, 0.43, 0.47, 0.5, 0.55, 0.6];
// 至高之术：首次与第二次起分别使用各自档位的攻击力与攻击速度数值。
const THORNS_S3_FIRST = [[26, 12], [28, 12], [30, 12], [33, 14], [35, 14], [37, 14], [40, 16], [45, 19], [50, 22], [60, 25]];
const THORNS_S3_SECOND = [[52, 24], [56, 24], [60, 24], [66, 28], [70, 28], [74, 28], [80, 32], [90, 38], [100, 44], [120, 50]];

const ghostScale = level => levelValue(level, [0.4, 0.4, 0.4, 0.5, 0.5, 0.5, 0.6, 0.7, 0.7, 0.7]);

const EYJA_SPEED = [30,32,35,38,40,42,45,50,55,60];
const IFRIT_REDUCTION = [7,7,7,7,7,7,10,13,16,20];

const SHU_SEED_ATK = [0.1,0.1,0.1,0.15,0.15,0.15,0.2,0.2,0.25,0.25];
const SHU_SEED_ASPD = [10,10,10,15,15,15,20,20,25,25];
const LESSNG_BLOCKED_SCALE = [1.4,1.45,1.5,1.6,1.65,1.7,1.8,1.9,2,2.2];

const CHYUE_S1_MAX_CHARGED = {
  key: 'char_2024_chyue:skill:sk1:maxCharged',
  label: "满充能（消耗 3 层，造成 3 段）",
  hint: "开启按技能达到最大充能时消耗全部 3 层并造成 3 段物理伤害，每段分别扣防；关闭按未满充能 1 段。不推算充能获取、回转与其他目标。",
};
const CHYUE_S2_FLOATED = {
  key: 'char_2024_chyue:skill:sk2:floatedTarget',
  label: "目标被首段浮空（追加落地段）",
  hint: "开启按目标被首段浮空，追加当前等级对应倍率的物理落地段并单独扣防；关闭仅算首段。第一天赋按天赋页开关计入；不推算充能、其他目标与浮空持续。",
};
const CHYUE_S2_DOWN = [3.5, 3.7, 3.9, 4.1, 4.3, 4.5, 4.8, 5.3, 5.8, 6.5];
const CHYUE_S3_TRANSFORMED = {
  key: 'char_2024_chyue:skill:sk3:transformed',
  label: "累计使用 5 次后已变身（技能额外一次伤害）",
  hint: "开启按累计使用 5 次后变身，技能额外造成 1 次伤害（共 2 段，每段分别扣防）；关闭按变身前 1 段。强化普攻二连击另列；不推算累计次数、回转与其他目标。",
};
const VVANA_S1_CHARGED = {
  key: 'char_4098_vvana:skill:sk1:charged',
  label: "蓄力强化（连续攻击三次）",
  hint: "开启按蓄力后连续攻击 3 次，每段分别扣抗；关闭按未蓄力 2 次。计入燃烛施明法伤加成；选用 AFT-Δ 并满足灼燃爆发条件时计入逐击元素附伤；不计精英或领袖翻倍与技能储存次数。",
};
export const SAKIKO_S2_ORGAN = {
  key: 'char_4182_oblvns:skill:sk2:organ',
  label: '风琴音色(关为钢琴)',
  default: false,
  hint: '开启按风琴音色：攻击速度按技能等级提升，音符造成法术伤害且不计钢琴加攻；关闭按初始钢琴音色：攻击力按技能等级提升，物理伤害且不计风琴攻速。Fever 期间不可手动切换，二连击由 Fever 开关控制。',
};
export const SAKIKO_S2_FEVER = {
  key: 'char_4182_oblvns:skill:sk2:fever',
  label: 'Fever',
  hint: '默认按 Fever 期间当前音色二连击（每轮 2 段）计入；关闭按单段。不推算 Fever 积累、持续或不可手动切换状态。',
};
export const SAKIKO_S2_ASPD = [60, 65, 70, 80, 90, 100, 110, 120, 130, 140];
export const SAKIKO_S3_SCALES = [1.4, 1.45, 1.5, 1.55, 1.6, 1.7, 1.8, 1.9, 2.05, 2.2];
export const SAKIKO_S3_PIANO_HITS = {
  type: 'number', key: 'char_4182_oblvns:skill:sk3:pianoHits',
  label: '每轮钢琴物理音符实际命中数', min: 0, max: 2, default: 2, step: 1, unit: '个',
  hint: '每次攻击演奏 2 个钢琴音符，各按当前等级倍率（专三 220%）造成物理伤害；按同一目标实际命中数填写 0–2，默认满 2 个，分别扣防。',
};
export const SAKIKO_S3_ORGAN_HITS = {
  type: 'number', key: 'char_4182_oblvns:skill:sk3:organHits',
  label: '每轮风琴法术音符实际命中数', min: 0, max: 2, default: 2, step: 1, unit: '个',
  hint: '每次攻击演奏 2 个风琴音符，各按当前等级倍率（专三 220%）造成法术伤害；按同一目标实际命中数填写 0–2，默认满 2 个，分别扣抗。',
};
export function sakikoS2Aspd(level) {
  return SAKIKO_S2_ASPD[Math.max(0, Math.min(SAKIKO_S2_ASPD.length - 1, Math.trunc(level) - 1))];
}
const ZUOLE_S1_EXTRA = {
  type: 'number',
  key: 'char_4121_zuole:skill:sk1:extraAttacks',
  label: "低血额外攻击次数",
  min: 0, max: 2, step: 1, unit: '次',
  hint: "自身生命低于 80% 时额外攻击 1 次、低于 50% 时额外攻击 2 次；按实际档位填 0–2，默认满 2 次（合计 3 段，每段分别扣防）。不乘充能，也不改变天赋攻速输入。",
};

const ORCHD2_S1_RAPID_SCALE = [1.2,1.2,1.2,1.4,1.4,1.4,1.6,1.8,1.8,2];
function orchd2TalentFactor(state) {
  const inputs = state?.talentInputs ?? {};
  if (!conditionInputOn(null, inputs['char_1048_orchd2:talent:1:firstSkill'])) return 1;
  const remaining = conditionInputLayers({ min: 0, max: 50 }, null, inputs['char_1048_orchd2:talent:1:remainingAttacks']);
  if (!(remaining > 0)) return 1;
  return Number(state?.operator?.potential) >= 5 ? 1.2 : 1.15;
}
export const SKILL_ASSUMPTIONS = new Map([
  ['char_2024_chyue:sk1', { name: "冲盈", input: CHYUE_S1_MAX_CHARGED, offEffects: [] }],
  ['char_2024_chyue:sk2', {
    name: "拂尘",
    input: CHYUE_S2_FLOATED,
    component: level => ({
      id: 'chyue2-floated', name: "拂尘 · 浮空落地段", kind: 'additional', damageType: 'physical',
      base: { ref: 'finalAtk', scale: levelValue(level, CHYUE_S2_DOWN) }, trigger: { type: 'explicitCount', count: 1 },
    }),
  }],
  ['char_2024_chyue:sk3', { name: "我无", input: CHYUE_S3_TRANSFORMED, offEffects: [] }],
  ['char_4098_vvana:sk1', { name: "光影迅捷剑", input: VVANA_S1_CHARGED, offEffects: [] }],
  ['char_4121_zuole:sk1', { name: "破虏", input: ZUOLE_S1_EXTRA, offEffects: [] }],
  ['char_4098_vvana:sk2', {
    name: '烛燃影息',
    benefitLabel: '偷取攻击速度固定档',
    input: { key: 'char_4098_vvana:skill:sk2:stolenSpeed', label: '按已偷取目标攻击速度上限计入' },
    hint: '当前等级偷取攻击速度按上限固定档估算；默认满档，关闭按 0。不模拟首次随机成功时点；概率二连击未计入。',
    effects: level => {
      const speed = levelValue(level, [20, 20, 20, 25, 25, 25, 30, 33, 36, 40]);
      return [{ type: 'aspd', mode: 'add', value: speed, source: '烛燃影息 · 已偷取攻击速度 ' + speed }];
    },
    offEffects: [],
  }],
  ['char_180_amgoat:sk1', {
    name: '二重咏唱', benefitLabel: '第二次起额外加攻',
    input: { key: 'char_180_amgoat:skill:sk1:secondActivation' },
    label: '第二次及以后开启',
    hint: level => `首次仅攻速 +${levelValue(level, EYJA_SPEED)}，第二次起另加攻击力 ${levelValue(level, EYJA_SPEED)}%。`,
    effects: level => [{ type: 'attack', mode: 'directPct', value: levelValue(level, EYJA_SPEED) / 100, source: '二重咏唱 · 第二次及以后开启' }],
  }],
  ['char_134_ifrit:sk3', {
    name: '灼地', benefitLabel: '技能固定减抗',
    input: { key: 'char_134_ifrit:skill:sk3:resDown' },
    label: '目标已受灼地减抗',
    hint: level => `每跳按法术抗性 -${levelValue(level, IFRIT_REDUCTION)} 估算，关闭则全程不计技能减抗。首跳减抗顺序待核实。`,
    effects: level => [{ type: 'resistance', mode: 'flatReduce', value: levelValue(level, IFRIT_REDUCTION), source: '灼地 · 固定减抗' }],
  }],
  ['char_1023_ghost2:sk3', {
    name: '生存的重压',
    input: { key: 'char_1023_ghost2:skill:sk3:hpRatio' },
    label: '目标生命比例 ≥ 自身生命比例',
    hint: level => `每次攻击追加一次攻击力 ${percent(ghostScale(level))} 的物理伤害，单独扣防。关闭仅算主击，不模拟自身失血。`,
    component: level => ({
      id: 'ghost2-sk3-followup', name: `生存的重压 · 生命比例追击（${percent(ghostScale(level))}）`,
      kind: 'additional', damageType: 'physical', hits: 1,
      base: { ref: 'finalAtk', scale: ghostScale(level) }, trigger: { type: 'onAttack' },
    }),
  }],
  ['char_1032_excu2:sk3', {
    name: '圣约决裁',
    input: { key: 'char_1032_excu2:skill:sk3:maxStacks' },
    label: () => '按满 20 层弹药攻击力叠层计入',
    hint(level) {
      const per = levelValue(level, EXCU_ATK);
      const base = `当前等级每层攻击力 +${percent(per)}，满 20 层为额外 +${percent(per * 20)}；按技能 16 发弹药与铳弹共感最多 4 发计入。关闭按零层，不计追击和末击。`;
      return isCurrentPackage() ? `仅影响单发参考：${base}` : base;
    },
    effects(level) {
      const per = levelValue(level, EXCU_ATK);
      return [{
        type: 'attack', mode: 'directPct', value: number(per * 20),
        source: `圣约决裁 · 满 20 层叠攻（每层 ${percent(per)}，额外 +${percent(per * 20)}）`,
      }];
    },
  }],
  ['char_1043_leizi2:sk2', {
    name: '正霆摄威',
    input: { key: 'char_1043_leizi2:skill:sk2:maxStacks' },
    label: () => '按满 25 层落雷攻击力叠层计入',
    hint: () => '每层攻击力 +10%，满 25 层为额外 +250%；关闭按零层。落雷次数、天赋倍率与额外目标不自动推算。',
    effects: () => [{
      type: 'attack', mode: 'directPct', value: 2.5,
      source: '正霆摄威 · 满 25 层落雷加攻（额外攻击力 +250%）',
    }],
  }],
  ['char_4226_veen:sk2', {
    name: '“以鲜血洗去”',
    input: { key: 'char_4226_veen:skill:sk2:maxStacks' },
    label(level) {
      return `按满 ${levelValue(level, VEEN)[2]} 层攻击力、攻速叠层计入`;
    },
    hint(level) {
      const [atk, aspd, max] = levelValue(level, VEEN);
      return `当前等级每层攻击力 +${percent(atk)}、攻速 +${aspd}，满 ${max} 层为额外 +${percent(atk * max)} 攻击力、攻速 +${aspd * max}；关闭按零层，按所选层数固定计算。储能和弹道次序不推算。`;
    },
    effects(level) {
      const [atk, aspd, max] = levelValue(level, VEEN);
      return [
        {
          type: 'attack', mode: 'directPct', value: number(atk * max),
          source: `“以鲜血洗去” · 满 ${max} 层叠攻（额外攻击力 +${percent(atk * max)}）`,
        },
        {
          type: 'aspd', mode: 'add', value: aspd * max,
          source: `“以鲜血洗去” · 满 ${max} 层攻速（+${aspd * max}）`,
        },
      ];
    },
  }],
  ['char_4082_qiubai:sk3', {
    name: '问雪',
    input: { key: 'char_4082_qiubai:skill:sk3:maxStacks' },
    label(level) {
      return `按满 ${levelValue(level, QIUBAI)[2]} 层攻击速度叠层计入`;
    },
    hint(level) {
      const [atk, aspd, max] = levelValue(level, QIUBAI);
      return `当前等级攻击力 +${percent(atk)}、每层攻速 +${aspd}，满 ${max} 层为攻速 +${aspd * max}；关闭按首次攻击零层。`;
    },
    effects(level) {
      const [, aspd, max] = levelValue(level, QIUBAI);
      return [{
        type: 'aspd', mode: 'add', value: aspd * max,
        source: `问雪 · 满 ${max} 层攻击速度（+${aspd * max}）`,
      }];
    },
  }],
  ['char_4247_oxi:sk2', {
    name: '阂断骤雪',
    input: { key: 'char_4247_oxi:skill:sk2:maxStacks' },
    label: () => '按满 5 层攻击力叠层计入',
    hint(level) {
      const per = levelValue(level, OX_I_ATK);
      return `每层攻击力 +${percent(per)}，最多 5 层。关闭时反击段按 0 层、后续普攻按 1 层（+${percent(per)}）；开启另补 4 层（反击段共 4 层 +${percent(per * 4)}、普攻段共 5 层 +${percent(per * 5)}）。两段共用此层数切换、均含一次反击；足迹仅随窗口按所填跳数整窗计一次，不模拟重复刷新、衰减与层数持续时间。`;
    },
    effects(level) {
      const per = levelValue(level, OX_I_ATK);
      return [{
        type: 'attack', mode: 'directPct', value: number(per * 4),
        source: `阂断骤雪 · 满 5 层叠攻（在首次 1 层之上额外 +${percent(per * 4)}）`,
      }];
    },
  }],
  ['char_4152_morphs:sk1', {
    name: '群星高高挂',
    input: { key: 'char_4152_morphs:skill:sk1:maxStacks' },
    label: () => '按满 5 层技能倍率增益计入',
    hint: () => '每层使本次技能的倍率 ×1.15，满层 ×1.75；关闭按零层。卡尔顿击倒与充能流程不推算。',
    effects: () => [{
      type: 'attackScale', mode: 'mult', value: 1.75, primaryOnly: true,
      source: '群星高高挂 · 满 5 层伤害增益（技能倍率 ×1.75）',
    }],
  }],
  ['char_293_thorns:sk3', {
    name: '至高之术 · 第二次及以后开启',
    benefitLabel: '二次开启加成',
    input: { key: 'char_293_thorns:skill:sk3:secondActivation' },
    label: () => '按第二次及以后开启计入（能力加成翻倍、持续无限）',
    hint(level) {
      const [atk, aspd] = levelValue(level, THORNS_S3_FIRST);
      const [secondAtk, secondAspd] = levelValue(level, THORNS_S3_SECOND);
      return `首次开启攻击力 +${atk}%、攻击速度 +${aspd}；第二次及以后攻击力 +${secondAtk}%、攻击速度 +${secondAspd}，持续无限。关闭按首次开启；不推算再部署重置与技能回转。`;
    },
    effects(level) {
      const [atk, aspd] = levelValue(level, THORNS_S3_FIRST);
      const [secondAtk, secondAspd] = levelValue(level, THORNS_S3_SECOND);
      return [{
        type: 'attack', mode: 'directPct', value: number((secondAtk - atk) / 100),
        source: `至高之术 · 第二次及以后开启（在首次 +${atk}% 之上再 +${secondAtk - atk}%，共 +${secondAtk}%）`,
      }, {
        type: 'aspd', mode: 'add', value: secondAspd - aspd,
        source: `至高之术 · 第二次及以后开启（攻速在首次 +${aspd} 之上再 +${secondAspd - aspd}，共 +${secondAspd}）`,
      }];
    },
  }],
]);

export const HSGMA2_S3_CLOSE_AT = {
  type: 'number',
  key: 'char_1044_hsgma2:skill:sk3:closeAt',
  label: '主动关闭时点',
  min: 0,
  max: 32,
  default: 32,
  step: 1,
  unit: '秒',
  hint: '填 32 秒（默认，自然结束）不提前关闭，保留原 32 秒窗口二连击计算，主动关闭后 11 秒四连击未计入且不与其相加；填 0 表示立即关闭，按关闭前 0 秒 + 关闭后 11 秒四连击结算；填 1–31 时，仅当所选窗口秒数不小于关闭时点，才按关闭前该秒数二连击 + 关闭后 11 秒四连击分别结算，合计可超过原 32 秒，所选窗口代表关闭前观测上限，短于关闭时点则不触发提前关闭分段。不推算关闭后其他效果与目标。',
};

// 按技能输入调整每击段数（充能、变身、蓄力、低血追加）。
export function skillAssumptionHits(key, state, baseHits) {
  const inputs = state?.talentInputs ?? {};
  switch (key) {
    case 'char_2024_chyue:sk1':
      return conditionInputOn(CHYUE_S1_MAX_CHARGED, inputs[CHYUE_S1_MAX_CHARGED.key]) ? baseHits + 2 : baseHits;
    case 'char_2024_chyue:sk3':
      return conditionInputOn(CHYUE_S3_TRANSFORMED, inputs[CHYUE_S3_TRANSFORMED.key]) ? baseHits + 1 : baseHits;
    case 'char_4098_vvana:sk1':
      return conditionInputOn(VVANA_S1_CHARGED, inputs[VVANA_S1_CHARGED.key]) ? baseHits + 1 : baseHits;
    case 'char_4121_zuole:sk1':
      return baseHits + conditionInputLayers(ZUOLE_S1_EXTRA, null, inputs[ZUOLE_S1_EXTRA.key]);
    default:
      return baseHits;
  }
}

function heyakAssumptions(operator, skill, level, state) {
  const rule = SKILL_RULES.get(`${operator.id}:${skill.id}`);
  if (rule?.kind !== 'steady') return [];
  const rules = [];
  if (skill.id === 'sk3') {
    const min = levelValue(level, rule.levels).scale;
    const max = levelValue(level, [3.2,3.3,3.4,3.5,3.6,3.7,3.8,4,4.1,4.2]);
    const input = {
      key: 'char_4027_heyak:skill:sk3:cycloneProgress', type: 'number', label: '旋风增幅进度',
      min: 0, max: 100, step: 1, unit: '%',
      hint: `按一股旋风命中。0% 取最低倍率 ${percent(min)}，100% 取最高倍率 ${percent(max)}，中间线性插值。按命中时的增幅估算，不推算弹道。`,
    };
    const progress = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const scale = min + (max - min) * progress / 100;
    rules.push({ name: skill.name, input, effects: progress ? [{
      type: 'attackScale', mode: 'mult', value: scale / min, primaryOnly: true,
      source: `博览者的狂语 · 旋风增幅进度 ${progress}%（技能倍率 ${percent(scale)}）`,
    }] : [] });
  }
  const { moduleId, moduleStage } = state?.operator ?? {};
  if (getModule(operator, moduleId)?.type === 'CCR-Y' && moduleStage >= 2) {
    const value = moduleStage === 3 ? 0.2 : 0.1;
    rules.push({ name: '曾有羽翼', input: {
      key: 'char_4027_heyak:module:ccry:lowHpTarget', label: '攻击范围内目标生命值低于 50%',
      hint: `全程按法术脆弱 +${percent(value)} 计算。恰好半血、生命值更高或目标在范围外时关闭。`,
    }, offEffects: [], effects: [{
      type: 'fragile', mode: 'namedMax', value, scope: 'arts', effectKey: '法术脆弱',
      source: `曾有羽翼 · CCR-Y 法术脆弱 +${percent(value)}`,
    }] });
  }
  return rules;
}

const SKILL_EXTRA_ASSUMPTIONS = new Map([
  ['char_426_billro:sk2', {
    name: '沙缚镣锁', benefitLabel: '蓄力加攻',
    input: { key: 'char_426_billro:skill:sk2:charged', label: '蓄力开启', hint: '关闭只保留攻击间隔缩短。' },
  }],
  ['char_479_sleach:sk3', {
    name: '光辉旗帜', benefitLabel: '落旗前脆弱',
    input: { key: 'char_479_sleach:skill:sk3:inFlagRange', label: '落旗时目标在军旗脆弱范围内',
      hint: '脆弱先于落旗伤害生效，关闭仅计算落旗物伤。' },
  }],
  ['char_017_huang:sk3', { name: '沸腾爆裂', input: HUANG_CUTS }],
  ['char_391_rosmon:sk3', {
    name: '战术装备', benefitLabel: '阻挡减防',
    input: { key: 'char_391_rosmon:skill:sk3:deviceBlock', label: '地面目标由战术装备阻挡',
      hint: '开启按目标防御力降低 160 计算，关闭按其他单位阻挡。主击和余震均受益，不与天赋固定穿防混算。' },
    effects: [{ type: 'defense', mode: 'flatReduce', value: 160, source: '战术装备 · 阻挡减防 160' }],
  }],
  ['char_2014_nian:sk2', { name: '铜印', input: NIAN_COUNTER }],
  ['char_4039_horn:sk2', { name: '暴风号令', input: HORN_OVERLOAD }],
  ['char_4194_rmixer:sk3', { name: '退休前布道', input: RMIXER_COUNTER }],
  ['char_4193_lemuen:sk3', {
    name: '礼炮·强制追思', offEffects: [],
    input: {
      key: 'char_4193_lemuen:skill:sk3:blastCenter', label: '轰炸中心命中',
      hint: '同一目标可重复锁定。默认每发命中中心，关闭后每发按外圈计算。',
    },
  }],
  ['char_1041_angel2:sk2', {
    name: '开火成瘾症', offEffects: [],
    input: {
      key: 'char_1041_angel2:skill:sk2:stolenSpeed', label: '成功偷取攻击速度',
      hint: '开启按偷取攻击速度 +70、整匣 35 + 5 发计算；关闭按未偷速、整匣 35 发计算。保留整匣发数与总伤，不推算打空时间。',
    },
    effects: [{ type: 'aspd', mode: 'add', value: 70, source: '开火成瘾症 · 偷取攻击速度 +70' }],
  }],
  ['char_1013_chen2:sk2', {
    name: '“堇青之夜” · 蓄力',
    benefitLabel: '蓄力弹药加成',
    input: {
      key: 'char_1013_chen2:skill:sk2:charged',
      label: '按蓄力后 20 发弹药计入',
      hint: '蓄力额外效果使弹药数改为 20 发（基础 8 发）；开启按 20 发弹药窗口估算，关闭按基础 8 发。不推算蓄力所需时间。',
    },
    rounds: 20,
  }],
  ['char_1043_leizi2:sk2', {
    name: '正霆摄威',
    input: {
      key: 'char_1043_leizi2:skill:sk2:fullCharge',
      label: '按满蓄力 +200% 计入',
      hint: '开启按满蓄力攻击力 +200% 计入；关闭不计蓄力加成。不推算蓄力所需时间。',
    },
    effects: [{
      type: 'attack', mode: 'directPct', value: 2,
      source: '正霆摄威 · 满蓄力攻击力 +200%',
    }],
  }],
  ['char_2025_shu:sk3', {
    name: '离离枯荣', benefitLabel: '播种地块增益',
    input: { key: 'char_2025_shu:skill:sk3:seededGroundEnemy' },
    label: '有地面敌人处于播种地块',
    hint: level => {
      const atk = levelValue(level, SHU_SEED_ATK);
      const aspd = levelValue(level, SHU_SEED_ASPD);
      return `按技能范围内我方单位（含黍自身）攻击力 +${percent(atk)}、攻击速度 +${aspd} 计入；关闭不计。仅按该固定状态估算，不推演播种覆盖、治疗或传送。`;
    },
    effects(level) {
      const atk = levelValue(level, SHU_SEED_ATK);
      const aspd = levelValue(level, SHU_SEED_ASPD);
      return [{
        type: 'attack', mode: 'directPct', value: atk,
        source: `离离枯荣 · 播种地块我方攻击力 +${percent(atk)}`,
      }, {
        type: 'aspd', mode: 'add', value: aspd,
        source: `离离枯荣 · 播种地块我方攻击速度 +${aspd}`,
      }];
    },
  }],
  ['char_4195_radian:sk3', {
    name: '手牵手', benefitLabel: '法术脆弱',
    input: { key: 'char_4195_radian:skill:sk3:artsFragile' },
    label: '目标受手牵手法术脆弱（35%）',
    hint: '开启按目标受到 35% 法术脆弱计入，按项目维护口径该效果为伤害附加且于本次伤害前生效；关闭不计。不含召唤物与协同攻击。',
    effects: [{
      type: 'fragile', mode: 'namedMax', value: 0.35, scope: 'arts', effectKey: '法术脆弱',
      source: '手牵手 · 法术脆弱 +35%',
    }],
  }],
  ['char_4011_lessng:sk3', {
    name: '苦修破誓', benefitLabel: '阻挡目标倍率',
    input: { key: 'char_4011_lessng:skill:sk3:blockedTarget' },
    label: '目标被阻挡',
    hint: level => {
      const scale = levelValue(level, LESSNG_BLOCKED_SCALE);
      return `开启按目标被阻挡取 ${percent(scale)}（140% 至 220% 按等级），关闭按未阻挡 100%；不区分任意阻挡与自身阻挡，不计解控自伤与其他目标。`;
    },
    effects(level) {
      const scale = levelValue(level, LESSNG_BLOCKED_SCALE);
      return [{
        type: 'attackScale', mode: 'mult', value: scale, primaryOnly: true,
        source: `苦修破誓 · 阻挡目标 ${percent(scale)}`,
      }];
    },
  }],
]);

export const SKILL_ASSUMPTION_FEATURE = 'skill-assumptions-v1';

const selectedLevel = (state, skill) => Math.max(1, Math.min(10, Math.trunc(state?.skill?.level ?? skill?.levels?.at(-1)?.level ?? 10)));

export function skillAssumptionRules(operator, skill, level, state) {
  if (!operator?.id || !skill?.id) return [];
  if (skill.normal) return [normalTrait(operator, state)].filter(Boolean);
  const key = `${operator.id}:${skill.id}`;
  const effectiveTick = effectiveTickEntry(key, level);
  if (effectiveTick) return [{ name: skill.name, input: effectiveTick.input }];
  if (key === 'char_4182_oblvns:sk2') {
    return [
      { name: skill.name, input: SAKIKO_S2_ORGAN, offEffects: [] },
      { name: skill.name, input: SAKIKO_S2_FEVER, offEffects: [] },
    ];
  }
  if (key === 'char_4182_oblvns:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    return [
      { name: skill.name, input: SAKIKO_S3_PIANO_HITS },
      {
        name: skill.name, input: SAKIKO_S3_ORGAN_HITS,
        component: level => {
          const count = conditionInputLayers(SAKIKO_S3_ORGAN_HITS, null, state?.talentInputs?.[SAKIKO_S3_ORGAN_HITS.key]);
          if (!(count > 0)) return [];
          return {
            id: 'sakiko3-organ-arts', name: '残月的余响 · 风琴法术音符', kind: 'additional',
            damageType: 'arts', hits: count,
            base: { ref: 'finalAtk', scale: levelValue(level, SAKIKO_S3_SCALES) },
            trigger: { type: 'onAttack' },
          };
        },
      },
    ];
  }
  const windowAssumption = steadyWindowAssumptions(key, level, state);
  if (windowAssumption) return windowAssumption;
  if (key === 'char_1040_blaze2:sk2' && SKILL_RULES.get(key)?.kind === 'steady') {
    const input = {
      type: 'number', key: 'char_1040_blaze2:skill:sk2:explicitCount', label: '灼烧地段有效跳数',
      min: 0, max: 35, step: 1, unit: '跳', default: 32,
      hint: '灼烧地段自 2.5 秒首击生成至 35 秒约 32 跳（每秒 1 跳），按同一目标实际有效覆盖跳数填写 0–35；不叠加多段地段、不对空，不计灼燃损伤。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    return [{ name: skill.name, input, component: () => ({
      id: 'blaze2-sk2-ground', name: '沸血燎原 · 灼烧地段', damageType: 'arts',
      base: { ref: 'finalAtk', scale: 0.35 }, trigger: { type: 'explicitCount', count },
    }) }];
  }
  if (key === 'char_2026_yu:sk2' && SKILL_RULES.get(key)?.kind === 'steady') {
    const input = {
      key: 'char_2026_yu:skill:sk2:openingHit', label: '开场命中当前目标',
      hint: '开启时先提升攻击力，再造成一次 100% 攻击力开场法伤；关闭仅计窗口内普攻。',
    };
    return [{ name: skill.name, benefitLabel: '开场法术伤害', input, component: () => ({
      id: 'yu-sk2-opening', name: '厚礼上宾 · 开场法术伤害', damageType: 'arts',
      base: { ref: 'finalAtk', scale: 1 }, trigger: { type: 'explicitCount', count: 1 },
    }) }];
  }
  if (key === 'char_4146_nymph:sk1' && SKILL_RULES.get(key)?.kind === 'steady') {
    const input = {
      type: 'number', key: 'char_4146_nymph:skill:sk1:explicitCount', label: '爆发期额外元素段有效命中次数',
      min: 0, max: 12, step: 1, unit: '次', default: 12,
      hint: '目标处于凋亡损伤爆发期间时，每次攻击额外造成 20%–50% 攻击力元素伤害（按等级）；按实际有效命中次数填写 0–12，默认 12。关闭天赋中的爆发条件则不计。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const burst = conditionInputOn(null, state?.talentInputs?.['char_4146_nymph:talent:1:necrosisBurst']);
    const scale = levelValue(level, [0.2, 0.2, 0.2, 0.3, 0.3, 0.3, 0.4, 0.4, 0.4, 0.5]);
    return [{ name: skill.name, input, component: () => burst ? {
      id: 'nymph-sk1-burst', name: '笞心击 · 爆发期额外元素伤害', damageType: 'elemental',
      base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count },
    } : [] }];
  }
  if (key === 'char_4204_mantra:sk2' && SKILL_RULES.get(key)?.kind === 'steady') {
    const nominal = levelValue(level, [22, 22, 22, 24, 24, 24, 27, 27, 27, 31]);
    const input = {
      type: 'number', key: 'char_4204_mantra:skill:sk2:explicitCount', label: '爆发期有效命中次数',
      min: 0, max: nominal, step: 1, unit: '次', default: nominal,
      hint: '每轮主击命中处于神经损伤爆发期间的目标时额外造成当前等级 16%–25% 攻击力元素伤害；按实际有效命中次数填写 0–' + nominal + '，默认 ' + nominal + '。不推算神经损伤积累或跳跃。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const scale = levelValue(level, [0.16, 0.16, 0.16, 0.18, 0.18, 0.18, 0.2, 0.22, 0.25, 0.25]);
    return [{ name: skill.name, input, component: () => ({
      id: 'mantra2-burst', name: '意识联协 · 爆发期元素伤害', damageType: 'elemental',
      base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count },
    }) }];
  }
  if (key === 'char_4204_mantra:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    const input = {
      type: 'number', key: 'char_4204_mantra:skill:sk3:explicitCount', label: '麻痹溢出有效跳数',
      min: 0, max: 4, step: 1, unit: '跳', default: 0,
      hint: '范围内敌人每有 1 层麻痹超过上限，就在目标及另一名敌人间跳跃一次 80%–185% 攻击力元素伤害；仅计命中当前目标的跳跃。单目标不推演其他干员开技或初始层数，默认 0，可填 0–4。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const scale = levelValue(level, [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.45, 1.65, 1.65, 1.85]);
    return [{ name: skill.name, input, component: () => ({
      id: 'mantra3-overflow', name: '无言为真 · 麻痹溢出跳跃', damageType: 'elemental',
      base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count },
    }) }];
  }
  if (key === 'char_1043_leizi2:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    const input = {
      type: 'number', key: 'char_1043_leizi2:skill:sk3:explicitCount', label: '电流有效覆盖跳数',
      min: 0, max: 40, step: 1, unit: '跳', default: 0,
      hint: '电流所在地块上同一地面目标每 0.6 秒受到当前等级 35%–70% 攻击力法术伤害；24 秒窗口单块最多约 40 跳。按目标实际有效覆盖跳数填写 0–40，默认 0，不假设来回多条电流叠加或反弹路径；独立扣抗，不乘主击，不对空，不计战栗与其他目标。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const scale = levelValue(level, [0.35, 0.38, 0.42, 0.45, 0.48, 0.52, 0.56, 0.6, 0.65, 0.7]);
    return [{ name: skill.name, input, component: () => count > 0 ? {
      id: 'leizi2-current', name: '天地通明 · 电流持续法术伤害', damageType: 'arts',
      base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count },
    } : [] }];
  }
  if (key === 'char_4235_thumpy:sk2' && SKILL_RULES.get(key)?.kind === 'steady') {
    const input = {
      type: 'number', key: 'char_4235_thumpy:skill:sk2:explicitCount', label: '强力胶有效覆盖跳数',
      min: 0, max: 28, step: 1, unit: '跳', default: 28,
      hint: '强力胶每 0.7 秒造成 30%–50% 攻击力物理伤害，20 秒窗口标称 28 跳；按同一目标实际有效覆盖跳数填写 0–28，不乘地块数。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const scale = levelValue(level, [0.3, 0.32, 0.34, 0.37, 0.39, 0.41, 0.43, 0.45, 0.47, 0.5]);
    return [{ name: skill.name, input, component: () => ({
      id: 'thumpy2-glue', name: '“慢慢走~” · 强力胶', damageType: 'physical',
      base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count },
    }) }];
  }
  if (key === 'char_4235_thumpy:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    const conveyorInput = {
      type: 'number', key: 'char_4235_thumpy:skill:sk3:explicitCount', label: '传送带有效覆盖跳数',
      min: 0, max: 60, step: 1, unit: '跳', default: 0,
      hint: '传送带伤害范围内同一地面目标每秒受到当前等级 20%–40% 攻击力物理伤害；60 秒窗口最多约 60 跳。目标阻挡与未阻挡阶段的覆盖时点不唯一，按实际有效覆盖跳数填写 0–60，默认 0，不乘主击；独立扣防，受侵蚀爆发减防影响，不含其他目标。',
    };
    const conveyorCount = conditionInputLayers(conveyorInput, null, state?.talentInputs?.[conveyorInput.key]);
    const conveyorScale = levelValue(level, [0.2, 0.22, 0.24, 0.27, 0.29, 0.31, 0.33, 0.35, 0.37, 0.4]);
    return [{
      name: skill.name, benefitLabel: '侵蚀爆发减防',
      input: {
        key: 'char_4235_thumpy:skill:sk3:erosionBurst', label: '目标处于侵蚀损伤爆发期间',
        hint: '开启按目标防御力额外 -30 计入，主击与传送带共用；关闭不计。不推断侵蚀损伤积累或爆发时长。',
      },
      effects: [{ type: 'defense', mode: 'flatReduce', value: 30, source: '“不准走！” · 侵蚀损伤爆发防御力 -30' }],
    }, {
      name: skill.name, input: conveyorInput,
      component: () => conveyorCount > 0 ? {
        id: 'thumpy3-conveyor', name: '“不准走！” · 传送带持续物理伤害', damageType: 'physical',
        base: { ref: 'finalAtk', scale: conveyorScale }, trigger: { type: 'explicitCount', count: conveyorCount },
      } : [],
    }];
  }
  if (key === 'char_1044_hsgma2:sk2') {
    const input = {
      type: 'number', key: 'char_1044_hsgma2:skill:sk2:explicitCount', label: '飞盾接触法术伤害有效跳数',
      min: 0, max: 30, step: 1, unit: '跳', default: 1,
      hint: '盾牌环绕接触期间每 0.5 秒对同一目标造成 50%–130% 攻击力法术伤害；按实际有效命中跳数填写 0–30，默认按 1 跳估算。不推算弹道、停顿与治疗。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const scale = levelValue(level, [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.25, 1.3]);
    return [{ name: skill.name, input, component: () => ({
      id: 'hsgma2-sk2-shield', name: '无始无明 · 飞盾接触法术伤害', damageType: 'arts',
      base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count },
    }) }];
  }
  if (key === 'char_1046_sbell2:sk2' && SKILL_RULES.get(key)?.kind === 'steady') {
    const input = {
      type: 'number', key: 'char_1046_sbell2:skill:sk2:explicitCount', label: '积雪持续法术伤害有效跳数',
      min: 0, max: 30, step: 1, unit: '跳', default: 30,
      hint: '处于积雪上的地面敌人每秒受到 20% 攻击力法术伤害；30 秒观察窗按 30 跳估算，填 0–30，不乘地块数或敌人数量。永续稳定 DPS 按持续覆盖计入：跳数>0 表示持续覆盖（每秒 1 跳），填 0 关闭不计。无垠的雪景经过地块单次伤害另按天赋输入，不并入持续 DPS。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    return [{ name: skill.name, input, component: () => ({
      id: 'sbell2-sk2-snow', name: '霜涛覆岭 · 积雪持续法术伤害', damageType: 'arts',
      base: { ref: 'finalAtk', scale: 0.2 }, trigger: { type: 'explicitCount', count },
    }) }];
  }
  if (key === 'char_4088_hodrer:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    const input = {
      type: 'number', key: 'char_4088_hodrer:skill:sk3:explicitCount', label: '死境硝烟真实伤害有效跳数',
      min: 0, max: 70, step: 1, unit: '跳', default: 69,
      hint: '攻击过或攻击过自身的敌人每秒受到固定 200 点真实伤害；按延迟 1 秒首跳、70 秒窗估算约 69 跳，可按实际覆盖填写 0–70，不推算交战相位。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    return [{ name: skill.name, input, component: () => ({
      id: 'hodrer-dot', name: '死境硝烟 · 持续真实伤害', damageType: 'true',
      base: { value: 200 }, trigger: { type: 'explicitCount', count },
    }) }];
  }
  const extraSkillHits = extraSkillHitAssumptions(key, level, state);
  if (extraSkillHits) return extraSkillHits;
  const extraShots = extraShotAssumptions(key, level, state, operator);
  if (extraShots) return extraShots;
  if (operator.id === 'char_4027_heyak' && ['sk2', 'sk3'].includes(skill.id)) return heyakAssumptions(operator, skill, level, state);
  if (operator.id === 'char_1020_reed2' && ['sk2', 'sk3'].includes(skill.id) && SKILL_RULES.get(key)?.kind === 'steady') {
    return reedAssumptions(skill, level, state);
  }
  if (operator.id === 'char_1028_texas2' && SKILL_RULES.get(key)?.kind === 'steady') return texasAssumptions(skill, level, state);
  if (key === 'char_427_vigil:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    // 狼群天性的同一开关决定阻挡、特性和本体附伤，穿防已由天赋提供。
    const blocked = TALENT_RULES.get(operator.id)?.find(rule => rule.name === '狼群天性')?.input;
    if (!blocked || !conditionInputOn(blocked, state?.talentInputs?.[blocked.key])) return [];
    const { moduleId, moduleStage } = state?.operator ?? {};
    const y = getModule(operator, moduleId)?.type === 'TAC-Y';
    const scale = y ? 1.65 : 1.5;
    const ratio = levelValue(level, [0.1, 0.13, 0.16, 0.2, 0.23, 0.26, 0.3, 0.35, 0.4, 0.5]);
    const rules = [{ name: skill.name, input: blocked,
      effects: [{ type: 'attackScale', mode: 'mult', value: scale, primaryOnly: true, source: `战术家 · 狼群阻挡倍率 ${percent(scale)}` }],
      // 附伤不继承主击的攻击倍率；按项目维护的校正，本体法术附伤也享受特性。
      component: () => ({ id: 'vigil-arts', name: '领袖的尊严 · 伺夜阻挡附伤', damageType: 'arts',
        base: { ref: 'finalAtk', scale: number(scale * ratio) }, trigger: { type: 'onDamage' } }) }];
    if (y && moduleStage >= 2) {
      const input = { key: 'char_427_vigil:skill:sk3:stolenDef', type: 'number', label: '当前目标已被偷取的防御力',
        min: 0, max: 100, step: 1, unit: '点',
        hint: `每次偷取 ${moduleStage === 3 ? 20 : 15} 点，上限 100。按所填减防值全程固定计算，不推演逐次偷取。` };
      const value = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
      rules.push({ name: '狼群天性', input, effects: value
        ? [{ type: 'defense', mode: 'flatReduce', value, source: `狼群天性 · TAC-Y 已偷取防御 ${value}` }] : [] });
    }
    return rules;
  }
  if (key === 'char_4072_ironmn:sk1' && SKILL_RULES.get(key)?.kind === 'steady') {
    const { moduleId, moduleStage } = state?.operator ?? {};
    const speed = getModule(operator, moduleId)?.type === 'CRA-Y' && moduleStage >= 2 ? (moduleStage === 3 ? 6 : 4) : 0;
    const bonus = number(0.12 * levelValue(level, [2, 2, 2, 2.5, 2.5, 2.5, 3, 3.5, 3.5, 4]));
    const input = { key: 'char_4072_ironmn:skill:sk1:devices', type: 'number', label: '全程作用于白铁的装置数',
      min: 0, max: 2, step: 1, unit: '台',
      hint: `每台装置为白铁加攻 ${percent(bonus)}，仅给队友时填 0。`
        + (speed ? `CRA-Y 每台另加 ${speed} 攻速，按两台可叠加估算，不受技能倍数影响。` : '') };
    const n = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const effects = [];
    if (n) {
      effects.push({ type: 'attack', mode: 'directPct', value: n * bonus, source: `支援火力 · ${n} 台装置加攻 ${percent(n * bonus)}` });
      if (speed) effects.push({ type: 'aspd', mode: 'add', value: n * speed, source: `战地工程师 · CRA-Y 攻速 +${n * speed}` });
    }
    return [{ name: skill.name, input, effects }];
  }
  if (key === 'char_1014_nearl2:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    const blocked = { key: 'char_1014_nearl2:skill:sk3:blockedBySelf', label: '自身或耀阳阻挡目标',
      hint: '开启时本体造成真实伤害，关闭为物理伤害。其他干员阻挡只影响 DRE-X 特性。' };
    const effects = getModule(operator, state?.operator?.moduleId)?.type === 'DRE-X'
      ? [{ type: 'attackScale', mode: 'mult', value: 1.15, primaryOnly: true, source: '模组 · DRE-X · 自身或耀阳阻挡' }] : [];
    return [{ name: skill.name, input: blocked, effects, offEffects: [] }];
  }
  if (key === 'char_206_gnosis:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    const rules = [];
    const temperature = TALENT_RULES.get(operator.id)?.find(rule => rule.name === '坚冰')?.input;
    if (temperature && conditionInputOption(temperature, state?.talentInputs?.[temperature.key]) === 'frozen') {
      // 冻结状态的法术抗性 -15 在引爆前生效。引爆失败也不移除攻击期的冻结。
      const effects = [{ type: 'resistance', mode: 'flatReduce', value: 15, source: '冻结 · 法术抗性 -15' }];
      const input = { key: 'char_206_gnosis:skill:sk3:detonate', label: '技能结束时成功引爆',
        hint: '按当前目标全程冻结，结束时另计一次法术伤害。若无法行动导致引爆失败请关闭，仍保留冻结减抗。' };
      const scale = levelValue(level, [2, 2.3, 2.7, 3, 3.3, 3.7, 4, 4.5, 5, 6]);
      rules.push({ name: skill.name, input, effects, offEffects: effects,
        component: () => conditionInputOn(input, state?.talentInputs?.[input.key]) ? {
          id: 'gnosis-finale', name: '失温症 · 冻结引爆', damageType: 'arts',
          base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count: 1 },
        } : [] });
    }
    const { moduleId, moduleStage } = state?.operator ?? {};
    if (getModule(operator, moduleId)?.type === 'UMD-Y' && moduleStage >= 2) {
      const value = moduleStage === 3 ? 0.15 : 0.1;
      rules.push({ name: '殊途同归', offEffects: [],
        input: { key: 'char_206_gnosis:skill:sk3:deployed10s', label: '灵知已部署满 10 秒',
          hint: `灵知属于谢拉格，按窗口内自身全程获得攻击力 +${percent(value)} 计算，关闭则不计。` },
        effects: [{ type: 'attack', mode: 'directPct', value, source: `殊途同归 · 自身攻击力 +${percent(value)}` }] });
    }
    return rules;
  }
  if (key === 'char_4087_ines:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    const scale = levelValue(level, [0.8,0.9,1,1.1,1.2,1.3,1.4,1.6,1.8,2]);
    return [{ name: skill.name, input: { key: 'char_4087_ines:skill:sk3:crossed', label: '影哨收回路径穿过当前目标',
      hint: '首次部署只放置影哨，伤害为零。本窗口按后续部署，勾选计一次穿过伤害，不叠加其他目标。' },
      component: () => ({ id: 'ines-recall', name: '独影归途 · 回收影哨', damageType: 'physical',
        base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count: 1 } }) }];
  }
  if (key === 'char_293_thorns:sk2') return [{ name: skill.name, input: thornsCounter(level) }];
  if (key === 'char_2023_ling:sk3') {
    const seconds = skill.levels[level - 1].duration;
    const input = { key: 'char_2023_ling:skill:sk3:explicitCount', type: 'number', label: '宁作吾地面法伤有效跳数',
      min: 0, max: 1000, default: seconds * 2, step: 1, unit: '跳',
      hint: '默认一处覆盖全程，每 0.5 秒一跳。空中或未覆盖填 0，多处按实际合计填写，1000 为输入上限。' };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    return [{ name: skill.name, input, component: () => ({ id: 'ling-field', name: '宁作吾 · 地面持续法伤',
      damageType: 'arts', base: { ref: 'finalAtk', scale: 0.2 }, trigger: { type: 'explicitCount', count } }) }];
  }
  if (operator.id === 'char_485_pallas' && ['sk2','sk3'].includes(skill.id)) {
    const trait = normalTrait(operator, state);
    const hp = { name: '精力充沛', input: { key: `${operator.id}:skill:${skill.id}:hpPercent`, type: 'number',
      min: 0, max: 100, step: 1, unit: '%', label: '自身生命比例', hint: '按固定生命比例判断天赋与自身祝福，同类加攻只取最高值。' } };
    const blessing = { name: skill.name, offEffects: [], input: { key: 'char_485_pallas:skill:sk3:selfBlessing',
      label: '自身获得英勇的祝福', hint: '前格无符合条件的友方时由自身获得。关闭按队友获得祝福，技能基础加攻仍生效。' } };
    return [trait && { ...trait, offEffects: [] }, hp, skill.id === 'sk3' && blessing].filter(Boolean);
  }
  if (operator.id === 'char_1032_excu2' && skill.id !== 'sk3') {
    const magazine = executorMagazine(skill.id, state?.talentInputs);
    if (magazine) return magazine.controls.map(input => ({ name: skill.name, input, offEffects: [] }));
  }
  if (key === 'char_1040_blaze2:sk3') {
    const { refill, burning } = blazeMagazine(level, state);
    return [refill, burning].map(input => ({ name: skill.name, input }));
  }
  if (key === 'char_4231_clemnt:sk3') {
    const currentPackage = isCurrentPackage();
    const input = { key: 'char_4231_clemnt:skill:sk3:explicitCount', type: 'number', label: '轰炸有效跳数',
      min: 0, max: 30, default: currentPackage ? 30 : 3, step: 1, unit: '跳',
      hint: currentPackage
        ? '每发至多 3 跳，10 发全中至多 30 跳。当前包默认按 10 发全中 30 跳估算，可按实际有效跳数填写 0–30，未命中填 0；每跳分别造成物理和元素伤害。生死定夺对主击和轰炸物理段均按未触发/触发两支分别扣防御、判保底后取期望，元素伤害不受益，不增加段数。'
        : '每发至多 3 跳，10 发至多 30 跳。快速按一发全中，未命中填 0。每跳分别造成物理和元素伤害。' };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const physical = levelValue(level, [2, 2, 2.3, 2.5, 2.5, 2.5, 2.7, 2.8, 2.9, 3]);
    const elemental = levelValue(level, [1.5, 1.5, 1.5, 1.8, 1.8, 1.8, 2, 2.1, 2.3, 2.5]);
    const bomb = (damageType, name, scale) => ({ id: 'clemnt-bombard-' + damageType, name, damageType,
      base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count } });
    return [{ name: skill.name, input, scenario: `本体一次主击与 ${count} 跳轰炸，10 发仅用于轰炸。`,
      missing: [currentPackage
        ? '侵蚀损伤积累不折算为伤害。'
        : '生死定夺已计主击，未计轰炸物理段可能触发的倍率。侵蚀损伤积累不折算为伤害。'],
      component: () => [bomb('physical', '舰船轰炸 · 物理', physical), bomb('elemental', '舰船轰炸 · 元素', elemental)] }];
  }
  if (key === 'char_4230_mcnist:sk2') {
    const input = { key: 'char_4230_mcnist:skill:sk2:explicitCount', type: 'number', label: '本体破盾命中次数',
      min: 0, max: levelValue(level, [5,5,5,6,6,6,7,7,7,8]), default: 1, step: 1, unit: '次',
      hint: '快速按一次估算。每次破盾消耗一发，对当前目标造成 200% 法伤。仅计机械师自己的屏障。' };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    return [{ name: skill.name, input, scenario: `本体一次主击与 ${count} 次破盾法伤，弹量不决定主击次数。`,
      component: () => ({ id: 'mcnist-barrier-break', name: '协防术式 · 本体破盾', damageType: 'arts',
        base: { ref: 'finalAtk', scale: 2 }, trigger: { type: 'explicitCount', count } }) }];
  }
  if (key === 'char_456_ash:sk2') {
    const { load, stun } = ashMagazine(state);
    return [{ name: skill.name, input: load, offEffects: [] }, { name: skill.name, input: stun }];
  }
  if (key === 'char_2012_typhon:sk3') return [{ name: skill.name, input: typhonArrows(level) }];
  // 阶段三 · 技能次数假设（麒麟R夜刀、弑君者、魔王、玛露西尔、死芒）
  if (key === 'char_1029_yato2:sk3') return [{ name: skill.name, input: YATO2_S3_COUNT }];
  if (key === 'char_1502_crosly:sk3') return [{ name: skill.name, input: CROSLY_S3_COUNT }];
  if (key === 'char_4134_cetsyr:sk2') return [{ name: skill.name, input: CETSYR_S2_COUNT }];
  if (key === 'char_4141_marcil:sk3') return [{ name: skill.name, input: MARCIL_S3_EXTRA }];
  if (key === 'char_450_necras:sk1') return [{ name: skill.name, input: NECRAS_S1_COUNT }];
  // 阶段三 · 技能次数假设结束（麒麟R夜刀、弑君者、魔王、玛露西尔、死芒）
  // 阶段三 · 技能次数假设（莱伊、玛露西尔、斩业星熊、菲亚梅塔、老鲤）
  if (key === 'char_4117_ray:sk3') return [{ name: skill.name, input: RAY_S3_COUNT }];
  if (key === 'char_4141_marcil:sk1') return [{ name: skill.name, input: MARCIL_S1_COUNT }];
  if (key === 'char_1044_hsgma2:sk1' && getModule(operator, state?.operator?.moduleId)?.type !== 'AST-X') return [{ name: skill.name, input: HSGMA2_S1_COUNT }];
  if (key === 'char_300_phenxi:sk2') {
    const endpoint = conditionInputLayers(PHENXI_S2_ENDPOINT, null, state?.talentInputs?.[PHENXI_S2_ENDPOINT.key]);
    const cinders = conditionInputLayers(PHENXI_S2_CINDERS, null, state?.talentInputs?.[PHENXI_S2_CINDERS.key]);
    const effects = endpoint === 0 && cinders > 0
      ? [{ type: 'attackScale', mode: 'mult', value: 0.5, primaryOnly: true, source: '“你须愧悔” · 未命中终点爆炸，按路径灼痕倍数折算' }]
      : [];
    return [{ name: skill.name, input: PHENXI_S2_ENDPOINT, effects }, { name: skill.name, input: PHENXI_S2_CINDERS }];
  }
  if (key === 'char_322_lmlee:sk2') {
    const maxStack = levelValue(level, [20,20,20,20,20,20,25,25,25,30]);
    const input = {
      key: 'char_322_lmlee:skill:sk2:explicitCount',
      type: 'number',
      label: '标记期间累计伤害次数',
      min: 0, max: maxStack, default: 0, step: 1, unit: '次',
      hint: '标记 5 秒后爆炸，期间我方每对目标造成一次伤害使爆炸倍率增加' + percent(levelValue(level, [0.05,0.05,0.05,0.1,0.1,0.1,0.15,0.15,0.15,0.2])) + '（最多 ' + maxStack + ' 次）；按实际累计伤害次数填写 0–' + maxStack + '，默认 0 次。保持单次爆炸，不模拟队友事件。',
    };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const base = levelValue(level, [2,2.1,2.2,2.3,2.4,2.5,2.6,2.7,2.8,3]);
    const factor = levelValue(level, [0.05,0.05,0.05,0.1,0.1,0.1,0.15,0.15,0.15,0.2]);
    const scale = base + factor * count;
    return [{ name: skill.name, input, effects: count > 0 ? [{
      type: 'attackScale', mode: 'mult', value: number(scale / base), primaryOnly: true,
      source: '驱凶辟邪 · 标记累计 ' + count + ' 次伤害（爆炸倍率 ' + percent(scale) + '）',
    }] : [] }];
  }
  // 阶段三 · 技能次数假设结束（莱伊、玛露西尔、斩业星熊、菲亚梅塔、老鲤）
  if (key === 'char_1048_orchd2:sk1') {
    const rapidOn = conditionInputOn(ORCHD2_S1_CHARGE, state?.talentInputs?.[ORCHD2_S1_CHARGE.key]);
    const rules = [
      { name: skill.name, input: ORCHD2_S1_BASE },
      { name: skill.name, input: ORCHD2_S1_CHARGE, offEffects: [] },
    ];
    if (rapidOn) rules.push({
      name: skill.name, input: ORCHD2_S1_RAPID,
      component: level => {
        const count = conditionInputLayers(ORCHD2_S1_RAPID, null, state?.talentInputs?.[ORCHD2_S1_RAPID.key]);
        if (!(count > 0)) return [];
        const scale = levelValue(level, ORCHD2_S1_RAPID_SCALE) * orchd2TalentFactor(state);
        return { id: 'orchd2-s1-rapid', name: '刚连射 · 五箭', kind: 'additional', damageType: 'physical',
          hits: 1, base: { ref: 'finalAtk', scale: number(scale) }, trigger: { type: 'explicitCount', count } };
      },
    });
    return rules;
  }
  if (key === 'char_1048_orchd2:sk2') return [{ name: skill.name, input: ORCHD2_S2_ARROWS }];
  if (key === 'char_362_saga:sk3') {
    const count = conditionInputLayers(SAGA_S3_LOW_HP, null, state?.talentInputs?.[SAGA_S3_LOW_HP.key]);
    return [{ name: skill.name, input: SAGA_S3_LOW_HP,
      ...(count > 0 ? { component: () => ({ id: 'saga-s3-lowhp', name: '怒目 · 低血追加攻击',
        kind: 'additional', damageType: 'physical', hits: 1,
        base: { ref: 'finalAtk', scale: 1 }, trigger: { type: 'explicitCount', count } }) } : {}) }];
  }
  if (key === 'char_4116_blkkgt:sk2') return [{ name: skill.name, input: BLKKGT_S2_BLOCKED, offEffects: [] }];
  if (key === 'char_4009_irene:sk3' && SKILL_RULES.get(key)?.kind === 'primary') {
    return [{ name: skill.name, input: ireneBombInput(level) }];
  }
  if (key === 'char_4247_oxi:sk3' && state?.skill?.measure !== 'hit') {
    const composition = SKILL_RULES.get(key)?.levels?.[level - 1]?.composition;
    if (composition?.timing === 'waves') {
      return [
        ...oxiS3WaveControls(composition, state).inputs.map(input => ({ name: skill.name, input })),
        { name: skill.name, input: OXI_S3_BURNING_BURST, offEffects: [] },
      ];
    }
  }
  if (key === 'char_1044_hsgma2:sk3' && state?.skill?.measure !== 'hit') {
    const composition = SKILL_RULES.get(key)?.levels?.[level - 1]?.composition;
    if (composition?.type === 'fixed') {
      return [{ name: skill.name, input: HSGMA2_S3_CLOSE_AT }];
    }
  }
  const rules = [SKILL_ASSUMPTIONS.get(key), SKILL_EXTRA_ASSUMPTIONS.get(key)];
  if (key === 'char_1032_excu2:sk3') {
    const magazine = executorMagazine('sk3', state?.talentInputs);
    if (magazine) rules.push(...magazine.controls.map(input => ({ name: skill.name, input, offEffects: [] })));
  }
  if (key === 'char_4082_qiubai:sk3' && SKILL_RULES.get(key)?.kind === 'steady') {
    if (state?.skill?.measure !== 'hit') rules.shift();
    const { moduleId, moduleStage } = state?.operator ?? {};
    const dual = qiubaiDualStatus(getModule(operator, moduleId), moduleStage);
    const talent = TALENT_RULES.get(operator.id)?.find(rule => rule.name === '入隙')?.input;
    if (dual && talent && conditionInputOn(talent, state?.talentInputs?.[talent.key])) {
      rules.push({ name: '入隙', input: dual.input, offEffects: [] });
    }
  }
  return rules.filter(Boolean).map(rule => ({
    ...rule,
    input: {
      ...rule.input,
      ...(rule.label ? { label: typeof rule.label === 'function' ? rule.label(level) : rule.label } : {}),
      ...(rule.hint ? { hint: typeof rule.hint === 'function' ? rule.hint(level) : rule.hint } : {}),
    },
    ...(rule.effects ? { effects: typeof rule.effects === 'function' ? rule.effects(level) : rule.effects } : {}),
  }));
}

export function activeSkillAssumptions(operator, skill, state) {
  const level = selectedLevel(state, skill);
  return skillAssumptionRules(operator, skill, level, state).flatMap(rule =>
    rule.input.type === 'number' || conditionInputOn(rule.input, state?.talentInputs?.[rule.input.key], { skillId: skill?.id })
      ? [rule] : rule.offEffects ? [{ ...rule, effects: rule.offEffects }] : []);
}

export function describeSkillAssumptions(operator, skill, state) {
  const level = selectedLevel(state, skill);
  // 狼群阻挡由天赋卡片控制，避免重复显示同一开关。
  return skillAssumptionRules(operator, skill, level, state).filter(rule =>
    rule.input.key !== 'char_427_vigil:talent:2:alwaysActive').map(rule => rule.input.type === 'number' ? {
    ...rule.input, value: conditionInputLayers(rule.input, null, state?.talentInputs?.[rule.input.key]),
  } : ({
    key: rule.input.key,
    type: 'checkbox',
    label: rule.input.label,
    hint: rule.input.hint,
    checked: conditionInputOn(rule.input, state?.talentInputs?.[rule.input.key], { skillId: skill?.id }),
  }));
}

export function skillAssumptionMissing(operator, skill, state) {
  const level = selectedLevel(state, skill);
  return skillAssumptionRules(operator, skill, level, state)
    .filter(rule => rule.input.type !== 'number' && !rule.offEffects && !rule.component && !conditionInputOn(rule.input, state?.talentInputs?.[rule.input.key], { skillId: skill?.id }))
    .map(rule => `未勾选「${rule.input.label}」，未计入「${rule.name}」的${rule.benefitLabel ?? '叠层收益'}`);
}
