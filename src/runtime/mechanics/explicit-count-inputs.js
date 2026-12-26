import { conditionInputLayers } from './condition-inputs.js';
import { levelValue } from './assumption-helpers.js';

export const ORCHD2_S1_BASE = {
  key: 'char_1048_orchd2:skill:sk1:explicitCount', type: 'number',
  label: '基础四箭实际命中数', min: 1, max: 4, default: 1, step: 1, unit: '支',
  hint: '一次释放发射 4 支基础箭矢；按当前目标实际命中数填写 1–4，默认 1 支，不假定 4 支全部命中。',
};
export const ORCHD2_S1_CHARGE = {
  key: 'char_1048_orchd2:skill:sk1:hasCharge',
  label: '有额外充能施展刚连射', default: false,
  hint: '开启后额外消耗 1 层充能发射 5 支刚连射箭矢；关闭只计基础箭矢，不假定拥有额外充能。',
};
export const ORCHD2_S1_RAPID = {
  key: 'char_1048_orchd2:skill:sk1:rapidHits', type: 'number',
  label: '刚连射五箭实际命中数', min: 0, max: 5, step: 1, unit: '支',
  hint: '刚连射发射 5 支 200% 档箭矢；按当前目标实际命中数填写 0–5，未填按满收益 5 支，可下调。',
};
export const ORCHD2_S2_ARROWS = {
  key: 'char_1048_orchd2:skill:sk2:explicitCount', type: 'number',
  label: '起飞三轮实际中箭数', min: 1, max: 12, default: 1, step: 1, unit: '支',
  hint: '起飞三轮分别发射 3、4、5 支共 12 支同倍率箭矢；按当前目标实际中箭数填写 1–12，默认 1 支，不把发射数当作必定全部命中；落地冲击固定另计。',
};
export const SAGA_S3_LOW_HP = {
  key: 'char_362_saga:skill:sk3:explicitCount', type: 'number',
  label: '低血量追加攻击次数', min: 0, max: 12, default: 0, step: 1, unit: '次',
  hint: '目标生命低于一半时每次攻击额外追加一次攻击；按当前目标低血期间实际追加次数填写 0–12，默认 0 次，不让追加攻击触发整轮独立效果。',
};
export const BLKKGT_S2_BLOCKED = {
  key: 'char_4116_blkkgt:skill:sk2:blockedTarget',
  label: '目标被阻挡', default: false,
  hint: '开启后按攻击被阻挡目标改为 3 次斩击（仅切换段数）；关闭按未阻挡 2 次斩击。技能期间「天生的武者」发动概率提升至 100%，两种分支均按 100% 与既有天赋攻击倍率计算；不假定目标被阻挡，不推算充能与目标数。',
};

export const HORN_OVERLOAD = {
  key: 'char_4039_horn:skill:sk2:explicitCount', type: 'number', label: '过载法伤命中数',
  min: 0, max: 10, step: 1, default: 5, unit: '发',
  hint: '10 发正常打空，剩余一半时进入过载。默认按后 5 发附加法伤估算，可按实际命中修改。未模拟弹道和主动倾泻。',
};

export const HUANG_CUTS = {
  key: 'char_017_huang:skill:sk3:explicitCount', type: 'number', label: '前段切割命中次数',
  min: 0, max: 8, step: 1, default: 8, unit: '次',
  hint: '按从第 1 秒起连续命中估算，每次切割独立扣防。第 9 秒满攻爆炸固定计一次，只看爆炸请填 0。',
};

export const huangCutCount = state => conditionInputLayers(HUANG_CUTS, null, state?.talentInputs?.[HUANG_CUTS.key]);
// 艾丽妮 S3 快速轰击：每档上限 8/10/12，按实际命中次数截取独立段数。
const IRENE_BOMB_TIMES = [8, 8, 8, 10, 10, 10, 10, 12, 12, 12];
export function ireneBombInput(level) {
  const max = levelValue(level, IRENE_BOMB_TIMES);
  return {
    key: 'char_4009_irene:skill:sk3:explicitCount', type: 'number',
    label: '快速轰击实际命中次数', min: 0, max, default: max, step: 1, unit: '次',
    hint: `每档最多 8/10/12 次轰击，当前档上限 ${max} 次；按当前目标实际命中次数填写 0–${max}，默认全部命中 ${max} 次。每次轰击独立扣防。`,
  };
}
export function ireneBombCount(state, level = 10) {
  const input = ireneBombInput(level);
  return conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
}

// 阶段三 · 技能次数输入（麒麟R夜刀、弑君者、魔王、玛露西尔、死芒）
export const YATO2_S3_COUNT = {
  "key": "char_1029_yato2:skill:sk3:explicitCount",
  "type": "number",
  "label": "当前目标有效斩击次数",
  "min": 0,
  "max": 1000,
  "default": 1,
  "step": 1,
  "unit": "次",
  "hint": "按弹道实际命中同一目标的次数填写 0–1000（1000 为计算上限），默认 1 次；每次分别结算物理斩击与第一天赋法伤，不按突进距离推算满段。"
};
export const CROSLY_S3_COUNT = {
  "key": "char_1502_crosly:skill:sk3:explicitCount",
  "type": "number",
  "label": "同一目标有效现身次数",
  "min": 0,
  "max": 3,
  "default": 3,
  "step": 1,
  "unit": "次",
  "hint": "16 秒内每 2 秒现身一次、每次 2 段，同一目标受 6 秒标记限制，按最多 3 次估算并默认 3 次；可按实际填写 0–3，不推算标记刷新与首发时点。"
};
export const CETSYR_S2_COUNT = {
  "key": "char_4134_cetsyr:skill:sk2:explicitCount",
  "type": "number",
  "label": "同一目标微尘碰撞次数",
  "min": 0,
  "max": 1000,
  "default": 1,
  "step": 1,
  "unit": "次",
  "hint": "按 35 秒内同一目标实际被微尘碰撞的次数填写 0–1000（1000 为计算上限），默认 1 次；不把获得 6 枚微尘当作固定命中，不推算公转轨迹。"
};
export const MARCIL_S3_EXTRA = {
  "key": "char_4141_marcil:skill:sk3:explicitCount",
  "type": "number",
  "label": "追加爆炸次数",
  "min": 0,
  "max": 9,
  "default": 0,
  "step": 1,
  "unit": "次",
  "hint": "基础吟唱后固定 1 次爆炸；追加吟唱每额外消耗 8 点魔力追加 1 次。按最多 80 魔力至多追加 9 次填写 0–9，默认 0 次；不推算实际魔力、吟唱时长、碎片晕眩或治疗。"
};
export const NECRAS_S1_COUNT = {
  "key": "char_450_necras:skill:sk1:explicitCount",
  "type": "number",
  "label": "噩愿有效触发次数",
  "min": 0,
  "max": 1000,
  "default": 1,
  "step": 1,
  "unit": "次",
  "hint": "按死芒自身造成噩愿伤害的有效触发次数填写 0–1000（1000 为计算上限），默认 1 次；每个仆役生成或升级各结算一段，仆役普攻不计。"
};
// 阶段三 · 技能次数输入结束（麒麟R夜刀、弑君者、魔王、玛露西尔、死芒）

// 阶段三 · 技能次数输入（莱伊、玛露西尔、斩业星熊、菲亚梅塔、老鲤）
export const RAY_S3_COUNT = {
  "key": "char_4117_ray:skill:sk3:explicitCount",
  "type": "number",
  "label": "实际攻击发数",
  "min": 0,
  "max": 9,
  "default": 1,
  "step": 1,
  "unit": "发",
  "hint": "按同一目标实际命中发数填写 0–9；按基础攻击间隔 1.6 秒、首击在一个间隔后，16 秒内至多 9 发，默认 1 发。不推算起手装满弹与后续短装填周期。"
};
export const MARCIL_S1_COUNT = {
  "key": "char_4141_marcil:skill:sk1:explicitCount",
  "type": "number",
  "label": "实际攻击次数",
  "min": 0,
  "max": 40,
  "default": 1,
  "step": 1,
  "unit": "次",
  "hint": "每次攻击消耗 2 点魔力；按满 80 魔力最多 40 次填写 0–40，默认 1 次。不自动按魔力换算，不推算关闭时机或治疗。"
};
export const HSGMA2_S1_COUNT = {
  "key": "char_1044_hsgma2:skill:sk1:explicitCount",
  "type": "number",
  "label": "当前目标受击触发次数",
  "min": 0,
  "max": 1000,
  "default": 1,
  "step": 1,
  "unit": "次",
  "hint": "按同一目标实际触发技能反伤的受击次数填写 0–1000（1000 为计算上限），默认 1 次；不计本体强化普攻与其他目标。"
};
export const PHENXI_S2_ENDPOINT = {
  "key": "char_300_phenxi:skill:sk2:explicitCount",
  "type": "number",
  "label": "终点爆炸命中次数",
  "min": 0,
  "max": 1,
  "default": 1,
  "step": 1,
  "unit": "次",
  "hint": "一次释放至多 1 次终点爆炸；命中当前目标填 1，未命中填 0。默认 1 次。"
};
export const PHENXI_S2_CINDERS = {
  "key": "char_300_phenxi:skill:sk2:cinderCount",
  "type": "number",
  "label": "路径灼痕命中次数",
  "min": 0,
  "max": 6,
  "step": 1,
  "unit": "次",
  "hint": "终点前每 0.66 格留下一道灼痕（4 格约 6 道），按实际命中当前目标的灼痕次数填写 0–6；满收益默认 6 次，未命中填 0。每道 200% 物理伤害独立扣防。"
};
// 阶段三 · 技能次数输入结束（莱伊、玛露西尔、斩业星熊、菲亚梅塔、老鲤）
