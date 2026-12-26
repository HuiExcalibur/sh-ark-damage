import { conditionInputLayers, conditionInputOn } from './condition-inputs.js';
import { isCurrentPackage, levelValue } from './assumption-helpers.js';

const executorLaterano = (skillId, hint = '按开技时在场的拉特兰干员数增加弹量，最多 4 发。') => ({
  key: `char_1032_excu2:skill:${skillId}:laterano`, type: 'number', label: '铳弹共感额外弹量',
  min: 0, max: 4, step: 1, unit: '发', hint,
});
const executorCostFirst = (skillId, hint = '判定顺序待核实。开启时首发已加 5 个百分点，关闭时首发按基础概率。每发概率最高 100%。') => ({
  key: `char_1032_excu2:skill:${skillId}:costFirst`, label: '假设首发先耗弹再判定追加攻击', hint,
});
export function executorMagazine(skillId, inputs) {
  if (!['sk1', 'sk2', 'sk3'].includes(skillId)) return null;
  if (skillId === 'sk3') {
    if (!isCurrentPackage()) return null;
    const allies = executorLaterano('sk3', '按开技时在场的拉特兰干员数增加弹量，最多 4 发；满收益默认 4 发，可填 0–4。');
    const extra = conditionInputLayers(allies, null, inputs?.[allies.key]);
    const first = executorCostFirst('sk3', '判定顺序待核实。开启时首发先耗弹，当发按已耗 1 发叠攻且追加概率 +5 个百分点；关闭时首发先判定，当发按未耗弹叠攻与基础概率。每发概率最高 100%。');
    const costFirst = conditionInputOn(first, inputs?.[first.key]);
    return { controls: [allies, first], extra, costFirst };
  }
  const prefix = `char_1032_excu2:skill:${skillId}:`;
  const mode = { key: prefix + 'magazine', label: '按整匣计算',
    hint: '开启逐发累加受选之人概率。关闭按单发并可在天赋中指定已耗弹数。' };
  if (!conditionInputOn(mode, inputs?.[mode.key])) return { controls: [mode] };
  const base = skillId === 'sk1' ? 8 : 12;
  const allies = executorLaterano(skillId);
  const extra = conditionInputLayers(allies, null, inputs?.[allies.key]);
  const first = executorCostFirst(skillId);
  const costFirst = conditionInputOn(first, inputs?.[first.key]);
  const refill = { key: prefix + 'explicitCount', type: 'number', label: '闪避实际补弹次数',
    min: 0, max: 1000 - base - extra, default: 0, step: 1, unit: '次',
    hint: '只填通过本技能闪避实际补入的弹量。快速默认 0 次，不推算受击频率。' };
  const recovered = skillId === 'sk2' ? conditionInputLayers(refill, null, inputs?.[refill.key]) : 0;
  const controls = [mode, allies, first];
  if (skillId === 'sk2') controls.push(refill);
  return { controls, rounds: base + extra + recovered, extra, recovered, costFirst };
}

export function blazeMagazine(level, state) {
  const base = levelValue(level, [15, 16, 17, 18, 19, 20, 21, 23, 25, 25]);
  const refill = { key: 'char_1040_blaze2:skill:sk3:explicitCount', type: 'number', label: '实际补入弹量',
    min: 0, max: 1000 - base, step: 1, default: 0, unit: '发',
    hint: '每次爆发最多补 2 发，填累计实际补入数，扣除满匣溢出。快速按未补弹，计算上限含初始弹量共 1000 发。' };
  const extra = conditionInputLayers(refill, null, state?.talentInputs?.[refill.key]);
  const rounds = base + extra;
  const burning = { key: 'char_1040_blaze2:skill:sk3:burnHits', type: 'number', label: '灼燃爆发期间命中',
    min: 0, max: rounds, step: 1, unit: '发',
    hint: '默认全部命中已处于灼燃爆发的目标。熔点引爆只在爆发开始时另算，未命中爆发期填 0。' };
  const count = conditionInputLayers(burning, null, state?.talentInputs?.[burning.key]);
  return { refill, burning, rounds, extra, count };
}

export function ashMagazine(state) {
  const load = { key: 'char_456_ash:skill:sk2:fullMagazine', label: '满装 31 发',
    hint: '首匣或上次手动结束时开启。上次打空自动结束后，关闭此项按 30 发。' };
  const max = conditionInputOn(load, state?.talentInputs?.[load.key]) ? 31 : 30;
  const stun = { key: 'char_456_ash:skill:sk2:stunnedShots', type: 'number', label: '晕眩期间命中',
    min: 0, max, step: 1, unit: '发',
    hint: '默认目标全程晕眩，可能需要外部控制。自身闪光弹为 4 秒，MAR-X 二、三级为 5、6 秒。请按实际覆盖填写，免疫填 0。' };
  return { load, stun };
}

export const typhonArrows = level => ({
  key: 'char_2012_typhon:skill:sk3:arrowHits', type: 'number', label: '每轮命中箭数',
  min: 1, max: level < 8 ? 4 : 5, unit: '支', step: 1,
  hint: '默认箭雨全部命中同一目标。各箭独立扣防，每轮只消耗 1 发弹药。',
});

export const RMIXER_COUNTER = {
  key: 'char_4194_rmixer:skill:sk3:explicitCount', type: 'number', label: '反击次数',
  min: 0, max: 30, step: 1, unit: '次',
  get default() { return isCurrentPackage() ? 30 : 1; },
  get hint() {
    return isCurrentPackage()
      ? '每次反击消耗 1 发，最多 30 次。当前包快速/未填默认按满 30 次反击估算，可手填 0–30；不推算受击频率。'
      : '每次反击消耗 1 发，最多 30 次。快速计算按 1 次估算，不推算受击频率。';
  },
};

export function thornsCounter(level) {
  const seconds = levelValue(level, [30,31,32,33,34,35,36,37,38,40]);
  const cooldown = levelValue(level, [0.8,0.8,0.8,0.8,0.8,0.8,0.75,0.7,0.65,0.6]);
  return {
    key: 'char_293_thorns:skill:sk2:explicitCount', type: 'number', label: '尖刺命中当前目标次数',
    min: 0, max: Math.ceil(seconds / cooldown), step: 1, default: 1, unit: '次',
    hint: `受到普通伤害后反击，${seconds} 秒内每 ${cooldown} 秒最多一次。按开技即触发估算上限，快速计算默认一次。`,
  };
}

export const NIAN_COUNTER = {
  key: 'char_2014_nian:skill:sk2:explicitCount', type: 'number', label: '当前目标触发反伤次数',
  min: 0, max: 1000, step: 1, default: 1, unit: '次',
  hint: '停攻期间每次受到当前目标攻击时反伤一次。默认一次，1000 为计算上限。时长不决定反伤次数。',
};
