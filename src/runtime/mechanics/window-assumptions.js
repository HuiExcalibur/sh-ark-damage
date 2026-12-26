import { conditionInputLayers, conditionInputOn } from './condition-inputs.js';
import { SKILL_RULES, TALENT_RULES } from '../data/active-data.js';
import { getModule } from '../data/prts-dataset.js';
import { levelValue, percent, isCurrentPackage } from './assumption-helpers.js';

export function normalTrait(operator, state) {
  const moduleType = getModule(operator, state?.operator?.moduleId)?.type;
  const trait = {
    散射手: ['目标在正前方一横排', moduleType === 'RPR-X' ? 1.6 : 1.5],
    战术家: ['目标被援军阻挡', moduleType === 'TAC-Y' ? 1.65 : 1.5],
    教官: moduleType === 'INS-X' ? null : ['目标未被自身阻挡', 1.2],
    领主: ['按近战攻击计算', 1],
  }[operator.subProfession];
  if (!trait) return null;
  const [label, value] = trait;
  const lord = operator.subProfession === '领主';
  return {
    name: operator.subProfession, benefitLabel: '特性倍率',
    input: { key: `${operator.id}:skill:normal:trait`, label,
      hint: lord ? '开启按近战 100%，关闭按远程 80%。' : `开启按主击 ${percent(value)} 计算，关闭按 100%。` },
    effects: [{ type: 'attackScale', mode: 'mult', value, primaryOnly: true, source: label }],
    ...(lord ? { offEffects: [{ type: 'attackScale', mode: 'mult', value: 0.8, primaryOnly: true, source: '领主 · 远程攻击' }] } : {}),
  };
}

export function reedAssumptions(skill, level, state) {
  const key = 'char_1020_reed2:skill:' + skill.id + ':explicitCount';
  const fireballs = skill.id === 'sk2';
  if (!fireballs) {
    const burn = TALENT_RULES.get('char_1020_reed2')?.find(rule => rule.name === '灼痕')?.input;
    if (!burn || !conditionInputOn(burn, state?.talentInputs?.[burn.key])) return [];
  }
  const seconds = skill.levels[level - 1].duration;
  const max = Math.ceil(seconds / 1.5) * (level < 7 ? 3 : 6);
  // 参照扩散灼痕的同名 reed2_talent_1[skill_3_dot]，直接命中的首跳时刻未实测。
  const firstTick = state?.skill?.firstHit === 'immediate' ? 0.2 : 1.8;
  const input = fireballs ? { type: 'number', key, min: 0, step: 1, unit: '次', max, default: max,
    label: '当前目标被火球命中总次数',
    hint: `默认每颗火球立即命中同一地面目标，此后每 1.5 秒命中一次，按理论上限 ${max} 次估算。可按实际合计填写，对空填 0。` }
    : { type: 'number', key, min: 0, max: seconds, default: Math.ceil(seconds - firstTick), step: 1, unit: '跳',
      label: '技能期间灼痕有效跳数',
      hint: `按技能首击施加，参照扩散灼痕延迟 0.2 秒，估算第 ${firstTick} 秒首跳，随后每秒一跳。攻速或弹道改变命中时间时可调整。` };
  const scale = levelValue(level, fireballs ? [1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.2, 2.4]
    : [0.1, 0.1, 0.1, 0.2, 0.2, 0.2, 0.3, 0.4, 0.5, 0.6]);
  const count = conditionInputLayers(input, null, state?.talentInputs?.[key]);
  return [{ name: skill.name, input, component: () => ({
    id: fireballs ? 'reed2-fireball' : 'reed2-burn', name: fireballs ? '枯荣共息 · 火球命中' : '生命火种 · 灼痕持续伤害', damageType: 'arts',
    base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count },
  }) }];
}

export function texasAssumptions(skill, level, state) {
  const prefix = 'char_1028_texas2:skill:' + skill.id;
  const seconds = skill.levels[level - 1].duration;
  const arts = (id, name, base, count, hits = 1) => ({
    id, name, base, hits, damageType: 'arts', trigger: { type: 'explicitCount', count },
  });
  const rules = [];
  if (skill.id !== 'sk1') {
    const second = skill.id === 'sk2';
    const scale = levelValue(level, second ? [1.2,1.3,1.4,1.5,1.6,1.7,1.8,2,2.2,2.4]
      : [1,1.05,1.1,1.15,1.2,1.25,1.3,1.35,1.5,1.65]);
    const reduction = levelValue(level, [0.1,0.1,0.1,0.15,0.15,0.15,0.2,0.25,0.3,0.3]);
    rules.push({ name: skill.name,
      input: { key: prefix + ':opening', label: '落地命中当前目标',
        hint: second ? '关闭同时移除落地法伤与减抗。默认估算落地伤害也享受本次减抗。' : '落地两段法伤分别扣抗，后续剑雨另计。' },
      effects: second ? [{ type: 'resistance', mode: 'pctReduce', independent: true,
        value: reduction, source: '阵雨连绵 · 法抗降低 ' + percent(reduction) }] : [],
      component: () => arts('texas2-opening', skill.name + ' · 落地', { ref: 'finalAtk', scale }, 1, second ? 1 : 2) });
  }
  if (skill.id !== 'sk2') {
    const first = skill.id === 'sk1';
    const input = { type: 'number', key: prefix + ':explicitCount', min: 0, step: 1, unit: '跳',
      max: seconds + (first ? levelValue(level, [3,3,3,5,5,5,8,8,8,10]) : 0), default: seconds,
      label: first ? '持续法伤有效跳数' : '剑雨有效跳数',
      hint: first ? '默认每秒一跳，重复施加不叠加，可按实际计入技能结束后的余跳。' : '默认每秒一跳，可调整当前目标实际命中次数。' };
    const base = first ? { value: levelValue(level, [200,220,240,260,280,300,320,350,380,400]) }
      : { ref: 'finalAtk', scale: levelValue(level, [0.7,0.75,0.8,0.85,0.9,0.95,1,1.1,1.2,1.3]) };
    const count = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    rules.push({ name: skill.name, input, component: () => arts(first ? 'texas2-dot' : 'texas2-rain',
      first ? '细雨无声 · 持续法伤' : '剑雨滂沱 · 剑雨', base, count) });
  }
  return rules;
}

// 阶段三 A4：固定窗口与首开/后续档位，全部使用现有开关或层数输入。
const HEADB2_S2_ATK = [0.45,0.5,0.55,0.6,0.65,0.7,0.75,0.8,0.85,0.9];
const PEPE_S2_EXTRA = [20,20,20,25,25,25,30,40,40,40];
const MARCIL_S2_ASPD = [30,30,30,35,35,35,45,50,55,60];
export function steadyWindowAssumptions(key, level, state) {
  if (!['char_1051_headb2:sk2','char_4058_pepe:sk2','char_4141_marcil:sk2','char_4246_dminon:sk2'].includes(key)
      || SKILL_RULES.get(key)?.kind !== 'steady') return null;
  const currentPackage = isCurrentPackage();
  if (key === 'char_1051_headb2:sk2') {
    const atk = levelValue(level, HEADB2_S2_ATK);
    const input = {
      key: 'char_1051_headb2:skill:sk2:secondActivation',
      label: '按第二次及以后开启计入（攻击力加成翻倍、持续无限）',
      hint: currentPackage
        ? `关闭按首次开启（攻击力 +${percent(atk)}）；开启后第二次及以后攻击力 +${percent(atk * 2)} 且持续时间无限，当前包满收益默认按第二次及以后计入。`
        : `关闭按首次开启（攻击力 +${percent(atk)}）；开启后第二次及以后攻击力 +${percent(atk * 2)} 且持续时间无限，旧版本包保持按首次开启默认计入。`,
      default: currentPackage,
    };
    return [{ name: '绝不罢休', input, offEffects: [],
      effects: [{ type: 'attack', mode: 'directPct', value: atk,
        source: `绝不罢休 · 第二次及以后开启（在首次 +${percent(atk)} 基础上再 +${percent(atk)}）` }] }];
  }
  if (key === 'char_4058_pepe:sk2') {
    const extra = levelValue(level, PEPE_S2_EXTRA);
    const input = { type: 'number', key: 'char_4058_pepe:skill:sk2:stacks',
      label: '后续开启攻速叠加层数', min: 0, max: 2, step: 1, unit: '层',
      hint: `每次使用使后续开启技能攻击速度额外 +${extra}，最多 2 层。按固定层数计算整窗；0 层按首次开启，2 层按第三次及以后，不推演部署重置或打断。` };
    const stacks = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    return [{ name: '阻遏混乱锤', input,
      effects: stacks > 0 ? [{ type: 'aspd', mode: 'add', value: stacks * extra,
        source: `阻遏混乱锤 · 后续开启攻速叠加 ${stacks} 层（+${stacks * extra}）` }] : [] }];
  }
  if (key === 'char_4141_marcil:sk2') {
    const speed = levelValue(level, MARCIL_S2_ASPD);
    const input = {
      key: 'char_4141_marcil:skill:sk2:secondActivation',
      label: '按第二次及以后开启计入（使魔升级，攻击速度提升）',
      hint: `关闭按首次开启（不含使魔升级攻速）；开启按第二次及以后使魔升级，攻击速度 +${speed}，效果与原效果叠加。持续时间无限，按最终形态计算。`,
    };
    return [{ name: '召唤使魔', input, offEffects: [],
      effects: [{ type: 'aspd', mode: 'add', value: speed,
        source: `召唤使魔 · 第二次及以后使魔升级（攻击速度 +${speed}）` }] }];
  }
  if (key === 'char_4246_dminon:sk2') {
    const input = {
      key: 'char_4246_dminon:skill:sk2:secondActivation',
      label: '按第二次及以后开启计入（攻速 +30、持续无限）',
      hint: currentPackage
        ? '关闭按首次开启（无技能攻速加成）；开启按第二次及以后额外攻击速度 +30 且持续时间无限，当前包满收益默认按第二次及以后计入。'
        : '关闭按首次开启（无技能攻速加成）；开启按第二次及以后额外攻击速度 +30 且持续时间无限，旧版本包保持按首次开启默认计入。',
      default: currentPackage,
    };
    return [{ name: '受戮', input, offEffects: [],
      effects: [{ type: 'aspd', mode: 'add', value: 30,
        source: '受戮 · 第二次及以后开启（攻击速度 +30）' }] }];
  }
  return null;
}
