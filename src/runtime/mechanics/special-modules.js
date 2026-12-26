import { conditionInputOn } from './condition-inputs.js';
import { nearl2Window } from './nearl2-window.js';

const celloSkill3Ticks = {
  2: [159.4, 169.3, 179.2, 189.1, 199, 208.9, 218.8, 228.7, 238.6, 248.5],
  3: [239.4, 254.3, 269.2, 284.1, 299, 313.9, 328.8, 343.7, 358.6, 373.5],
};

/** Module-only reviewed exceptions layered on top of the generated trait rule. */
export const SPECIAL_MODULE_RULES = [
  {
    operatorId: 'char_245_cello', moduleType: 'RIT-Y', template: 'module.conditional-effect',
    name: '精神逆构 · 凋亡爆发', shareFeature: 'module-conditions-v1',
    applies: (panel, context) => panel.moduleStage >= 2 && ['sk1', 'sk2', 'sk3'].includes(context.skillId),
    input: {
      type: 'number', key: 'char_245_cello:module:rity:explicitCount', label: '凋亡爆发期间模组有效跳数',
      min: 0, max: 15, step: 1, default: 15, unit: '跳',
      hint: '假设目标受精神逆构影响，按一次完整爆发 15 秒、每秒 1 跳估算。未爆发填 0，不计通用爆发伤害。',
    },
    components: (count, context, panel) => [{
      id: 'rity-apoptosis', name: '精神逆构 · 凋亡爆发', kind: 'additional', damageType: 'elemental',
      base: { value: context.skillId === 'sk3'
        ? celloSkill3Ticks[panel.moduleStage][context.skillLevel - 1]
        : panel.moduleStage === 2 ? 100 : 150 },
      trigger: { type: 'explicitCount', count },
    }],
  },
  {
    operatorId: 'char_4098_vvana', moduleType: 'AFT-Δ', template: 'module.conditional-effect',
    name: '目不能及之处 · 灼燃爆发附伤', shareFeature: 'module-conditions-v1',
    input: {
      type: 'checkbox', key: 'char_4098_vvana:module:aftdelta:burning', label: '目标处于灼燃损伤爆发期间',
      hint: '每次主命中另计攻击力 15% 的元素伤害。灼燃损伤积累不计入生命伤害。',
    },
    components: () => [{
      id: 'aftdelta-burning', name: '目不能及之处 · 灼燃爆发附伤', kind: 'additional', damageType: 'elemental',
      base: { ref: 'finalAtk', scale: 0.15 }, trigger: { type: 'onHit' },
    }],
  },
  {
    operatorId: 'char_1044_hsgma2', moduleType: 'AST-X', template: 'module.conditional-effect',
    name: '无迹 · 受击反伤', shareFeature: 'module-conditions-v1',
    input: {
      type: 'number', key: 'char_1044_hsgma2:module:astx:explicitCount', label: '当前目标造成的受击次数',
      min: 0, max: 1_000_000, step: 1, default: 1, unit: '次',
      hint: '默认按受击 1 次估算，0 次不计反伤。仅计当前目标的攻击。',
    },
    components(count, context) {
      const base = { kind: 'additional', damageType: 'arts', base: { ref: 'finalAtk', scale: 0.1 } };
      const counter = { ...base, id: 'astx-counter', name: '无迹 · 受击反伤', trigger: { type: 'explicitCount', count } };
      const extra = { ...base, id: 'astx-attack', name: '无迹 · 普攻附伤', trigger: { type: 'onHit' } };
      return context.skillId === 'sk3' || context.skillId === 'normal' ? [extra, counter] : [counter];
    },
  },
  {
    operatorId: 'char_180_amgoat',
    moduleType: 'CCR-X',
    template: 'module.special-penetration',
    type: 'resPen', mode: 'flat', value: 10,
    source: '无视目标10点法术抗性',
    clearMissing: '未计入无视 10 法抗（独立附伤适用范围待核）',
    shareFeature: 'module-penetration-v1',
  },
  {
    operatorId: 'char_172_svrash',
    moduleType: 'LOR-X',
    template: 'module.special-component',
    component: {
      id: 'module-lor-x-arts', name: '雪境羽兽护理套组 · 攻击附带法术伤害', kind: 'additional', damageType: 'arts',
      base: { ref: 'finalAtk', scale: 0.1 }, trigger: { type: 'onAttack' }, hits: 1,
    },
    shareFeature: 'module-extra-arts-v1',
  },
];

const lorArts = {
  id: 'module-lor-x-arts', name: '模组 · 攻击附带法术伤害', kind: 'additional', damageType: 'arts',
  base: { ref: 'finalAtk', scale: 0.1 }, trigger: { type: 'onAttack' }, hits: 1,
};
for (const operatorId of [
  'char_193_frostl', 'char_140_whitew', 'char_294_ayer', 'char_293_thorns', 'char_4082_qiubai',
]) {
  SPECIAL_MODULE_RULES.push({
    operatorId, moduleType: 'LOR-X', template: 'module.special-component',
    component: { ...lorArts }, shareFeature: 'module-extra-arts-v1',
  });
}

const reviewedPenetrations = [
  ['CCR-X', 'resPen', 'flat', 10, '未计入无视 10 法抗（独立附伤适用范围待核）',
    ['char_141_nights', 'char_2013_cerber', 'char_4027_heyak', 'char_405_absin']],
  ['ART-Y', 'defPen', 'flat', 100, '未计入无视 100 防御（技能及独立伤害来源待核）',
    ['char_113_cqbw', 'char_118_yuki', 'char_219_meteo', 'char_300_phenxi', 'char_4078_bdhkgt']],
  ['SWO-Y', 'defPen', 'flat', 70, '未计入无视 70 防御（技能及多段攻击适用范围待核）',
    ['char_010_chen', 'char_301_cutter', 'char_4009_irene', 'char_4116_blkkgt']],
];
for (const [moduleType, type, mode, value, clearMissing, operatorIds] of reviewedPenetrations) {
  for (const operatorId of operatorIds) {
    SPECIAL_MODULE_RULES.push({
      operatorId, moduleType, template: 'module.special-penetration',
      type, mode, value, clearMissing, source: `特性 · 无视${type === 'defPen' ? '防御' : '法抗'} ${value} 点`,
      shareFeature: 'module-penetration-v1',
    });
  }
}

const conditionalModuleTraits = [
  {
    moduleType: 'MER-Y', field: 'layers', label: '特性消耗费用次数',
    operatorIds: ['char_322_lmlee', 'char_1033_swire2'],
    input: { type: 'number', min: 0, max: 5, step: 1, unit: '层' },
    hint: '每次特性消耗费用，攻击力 +4%，最多 5 层。按当前层数计算。',
    effects: [{ type: 'attack', mode: 'directPct', value: 0.04, source: '特性消耗费用 · 每层攻击力 +4%' }],
  },
  {
    moduleType: 'SOC-X', field: 'summonBlocked', label: '目标被自身召唤物阻挡',
    operatorIds: ['char_4152_morphs', 'char_450_necras'],
    hint: '开启后按目标被自身召唤物阻挡的假设，将攻击倍率按 115% 计入；关闭不假设条件满足。不推断召唤物实际阻挡关系。',
    effects: [{
      type: 'attackScale', mode: 'mult', value: 1.15,
      source: '攻击自身召唤物阻挡的敌人 · 攻击力倍率 115%',
    }],
  },
  {
    moduleType: 'FOR-X', field: 'blockedTarget', label: '攻击目标被阻挡',
    operatorIds: ['char_431_ashlok', 'char_493_firwhl', 'char_4039_horn'],
    hint: '开启后按攻击被阻挡敌人的假设，将攻击倍率按 110% 计入；关闭不假设条件满足。不推断目标是否被阻挡。',
    effects: [{
      type: 'attackScale', mode: 'mult', value: 1.1,
      source: '攻击被阻挡的敌人 · 攻击力倍率 110%',
    }],
  },
  {
    moduleType: 'CRU-Y', field: 'blockedTarget', label: '伤害目标被阻挡',
    operatorIds: ['char_4088_hodrer', 'char_4145_ulpia'],
    hint: '开启后按目标被阻挡的假设，将该模组特性的伤害倍率按 110% 计入；关闭不假设条件满足。不推断目标是否被阻挡。',
    effects: [{
      type: 'damageScale', mode: 'mult', value: 1.1,
      source: '对被阻挡的敌人伤害提升至 110%',
    }],
  },
  {
    moduleType: 'SWO-X', field: 'skillDamage', label: '按技能期间造成的伤害计入',
    operatorIds: ['char_010_chen', 'char_252_bibeak', 'char_459_tachak', 'char_4009_irene', 'char_4116_blkkgt'],
    hint: '开启后按模组特性只对技能造成的伤害生效，将技能伤害倍率按 110% 计入；关闭不假设技能期间。',
    defaultWhen: context => context?.skillId !== 'normal',
    effects: [{
      type: 'damageScale', mode: 'mult', value: 1.1,
      source: '技能造成的伤害提升至 110%',
    }],
  },
  {
    moduleType: 'AFT-X', field: 'notBlocking', label: '未阻挡敌人',
    operatorIds: ['char_1001_amiya2', 'char_1019_siege2', 'char_1050_chen3', 'char_185_frncat', 'char_350_surtr'],
    hint: '开启后按自身未阻挡敌人计入攻击速度 +8；关闭不假设条件满足。不推断阻挡状态。',
    effects: [{ type: 'aspd', mode: 'add', value: 8, source: '未阻挡敌人 · 攻击速度 +8' }],
  },
  {
    moduleType: 'ARC-Y', field: 'frontTarget', label: '目标处于正前方',
    operatorIds: ['char_340_shwaz', 'char_4006_melnte', 'char_4055_bgsnow'],
    hint: '开启后按目标处于正前方计入攻击力倍率 105%；关闭不假设条件满足。不推断站位与朝向。',
    effects: [{ type: 'attackScale', mode: 'mult', value: 1.05, source: '正前方目标 · 攻击力提升至 105%' }],
  },
  {
    moduleType: 'ART-X', field: 'blockedTarget', label: '攻击目标被阻挡',
    operatorIds: ['char_113_cqbw', 'char_300_phenxi', 'char_379_sesa'],
    hint: '开启后按攻击被阻挡敌人的假设，将攻击倍率按 110% 计入；关闭不假设条件满足。不推断目标阻挡状态。',
    effects: [{ type: 'attackScale', mode: 'mult', value: 1.1, source: '攻击目标被阻挡 · 攻击力倍率 110%' }],
  },
  {
    moduleType: 'BLA-X', field: 'farTarget', label: '目标处于 4 格及以上距离',
    operatorIds: ['char_134_ifrit', 'char_4051_akkord', 'char_446_aroma', 'char_489_serum'],
    hint: '开启后按距离达到最高档计入伤害提升至 110%；关闭不假设条件满足。不推断目标距离。',
    effects: [{ type: 'damageScale', mode: 'mult', value: 1.1, source: '目标达到最大距离 · 伤害提升至 110%' }],
  },
  {
    moduleType: 'CEN-X', field: 'blockedTarget', label: '攻击目标被阻挡',
    operatorIds: ['char_017_huang', 'char_1026_gvial2', 'char_143_ghost', 'char_230_savage', 'char_356_broca'],
    hint: '开启后按攻击被阻挡敌人的假设，将攻击倍率按 110% 计入；关闭不假设条件满足。不推断目标阻挡状态。',
    effects: [{ type: 'attackScale', mode: 'mult', value: 1.1, source: '攻击目标被阻挡 · 攻击力倍率 110%' }],
  },
  {
    moduleType: 'CHG-Y', field: 'lowHpTarget', label: '目标生命值低于 40%',
    operatorIds: ['char_222_bpipe', 'char_261_sddrag', 'char_290_vigna'],
    hint: '开启后按目标生命值低于 40% 假设，将攻击倍率按 115% 计入；关闭不假设条件满足。不推断目标实际生命。',
    effects: [{ type: 'attackScale', mode: 'mult', value: 1.15, source: '低生命目标 · 攻击力倍率 115%' }],
  },
  {
    moduleType: 'DRE-X', field: 'blockedTarget', label: '攻击目标被阻挡',
    operatorIds: ['char_1014_nearl2', 'char_106_franka', 'char_154_morgan', 'char_159_peacok', 'char_263_skadi', 'char_4011_lessng'],
    hint: '开启后按攻击被阻挡敌人的假设，将攻击倍率按 115% 计入；关闭不假设条件满足。不推断目标阻挡状态。',
    effects: [{ type: 'attackScale', mode: 'mult', value: 1.15, source: '攻击目标被阻挡 · 攻击力倍率 115%' }],
  },
  {
    moduleType: 'EXE-Y', field: 'noAdjacentAlly', label: '周围四格没有友方干员',
    operatorIds: ['char_1028_texas2', 'char_1029_yato2', 'char_144_red', 'char_1502_crosly', 'char_214_kafka', 'char_250_phatom'],
    hint: '开启后按周围四格没有友方干员的假设，计入攻击力 +10%；关闭不假设条件满足。不推断周边单位。',
    effects: [{ type: 'attack', mode: 'directPct', value: 0.1, source: '周围四格没有友方干员 · 攻击力 +10%' }],
  },
  {
    moduleType: 'HAM-X', field: 'threeTargets', label: '溅射范围内至少 3 名敌人',
    operatorIds: ['char_1051_headb2', 'char_4058_pepe', 'char_4131_odda', 'char_4185_amoris'],
    hint: '开启后按溅射范围内至少有 3 名敌人的假设，将当次攻击倍率按 115% 计入；关闭不假设条件满足。不推断敌人数。',
    effects: [{ type: 'attackScale', mode: 'mult', value: 1.15, source: '溅射范围内至少 3 名敌人 · 攻击力倍率 115%' }],
  },
  {
    moduleType: 'HES-Y', field: 'blockingEnemy', label: '阻挡敌人',
    operatorIds: ['char_416_zumama'],
    hint: '开启后按阻挡敌人计入攻击力 +15%；关闭不假设条件满足。不推断阻挡状态或技力回复。',
    effects: [{ type: 'attack', mode: 'directPct', value: 0.15, source: '阻挡敌人 · 攻击力 +15%' }],
  },
  {
    moduleType: 'INS-X', field: 'unblockedTarget', label: '目标未被自身阻挡',
    operatorIds: ['char_265_sophia', 'char_308_swire', 'char_4106_bryota', 'char_4245_alga', 'char_485_pallas'],
    hint: '开启后按目标未被自身阻挡的假设，将攻击倍率按 130% 计入；关闭不假设条件满足。不推断目标阻挡状态。',
    effects: [{ type: 'attackScale', mode: 'mult', value: 1.3, source: '未被自身阻挡的目标 · 攻击力倍率 130%' }],
  },
  {
    moduleType: 'LPS-X', field: 'adjacentTarget', label: '目标处于周围 8 格内',
    operatorIds: ['char_4100_caper', 'char_4138_narant', 'char_4177_brigid'],
    hint: '开启后按目标处于周围 8 格内计入攻击倍率 110%；关闭不假设条件满足。不推断站位。',
    effects: [{ type: 'attackScale', mode: 'mult', value: 1.1, source: '周围 8 格目标 · 攻击力倍率 110%' }],
  },
  {
    moduleType: 'MSC-Y', field: 'hasStoredEnergy', label: '拥有已储存的攻击能量',
    operatorIds: ['char_4046_ebnhlz', 'char_4110_delphn', 'char_4226_veen'],
    hint: '开启后按已储存攻击能量的假设计入攻击速度 +30；关闭不假设条件满足。不推算储能与消耗。',
    effects: [{ type: 'aspd', mode: 'add', value: 30, source: '拥有已储存的攻击能量 · 攻击速度 +30' }],
  },
  {
    moduleType: 'PLX-Y', field: 'fiveEnemies', label: '攻击范围内至少 5 名敌人',
    operatorIds: ['char_1046_sbell2', 'char_4080_lin', 'char_426_billro'],
    hint: '开启后按攻击范围内至少 5 名敌人计入伤害提升最高档 15%；关闭不假设条件满足。不推断敌人数。',
    effects: [{ type: 'damageScale', mode: 'mult', value: 1.15, source: '范围内至少 5 名敌人 · 伤害提升至 115%' }],
  },
  {
    moduleType: 'PRI-X', field: 'elementalBurstTarget', label: '目标处于元素损伤爆发期间',
    operatorIds: ['char_1040_blaze2', 'char_4081_warmy', 'char_4146_nymph', 'char_4198_christ', 'char_4204_mantra', 'char_499_kaitou'],
    hint: '开启后按目标处于元素损伤爆发期间的假设，将伤害倍率按 110% 计入；关闭不假设条件满足。不推断元素爆发状态。',
    effects: [{ type: 'damageScale', mode: 'mult', value: 1.1, source: '元素损伤爆发目标 · 伤害提升至 110%' }],
  },
  {
    moduleType: 'RAN-X', field: 'allySkillActive', label: '攻击范围内有干员处于技能持续期间',
    operatorIds: ['char_4219_yukari'],
    hint: '开启后按攻击范围内有干员处于技能持续期间的假设，计入攻击力 +8%；关闭不假设条件满足。不推断队友或技能状态。',
    effects: [{ type: 'attack', mode: 'directPct', value: 0.08, source: '攻击范围内有干员处于技能期间 · 攻击力 +8%' }],
  },
  {
    moduleType: 'REA-Y', field: 'twoEnemies', label: '攻击范围内至少 2 名敌人',
    operatorIds: ['char_1032_excu2', 'char_4010_etlchi'],
    hint: '开启后按攻击范围内至少 2 名敌人的假设计入攻击速度 +12；关闭不假设条件满足。不推断敌人数。',
    effects: [{ type: 'aspd', mode: 'add', value: 12, source: '范围内至少 2 名敌人 · 攻击速度 +12' }],
  },
  {
    moduleType: 'SIE-X', field: 'heavyTarget', label: '目标重量等级大于等于 3',
    operatorIds: ['char_197_poca', 'char_2012_typhon', 'char_363_toddi', 'char_4043_erato', 'char_4062_totter', 'char_4221_ju'],
    hint: '开启后按目标重量等级大于等于 3 的假设，将攻击倍率按 115% 计入；关闭不假设条件满足。不推断目标重量。',
    effects: [{ type: 'attackScale', mode: 'mult', value: 1.15, source: '重量等级至少 3 的目标 · 攻击力倍率 115%' }],
  },
  {
    moduleType: 'SOL-X', field: 'blockingEnemy', label: '阻挡敌人',
    operatorIds: ['char_112_siege', 'char_115_headbr', 'char_149_scave', 'char_198_blackd', 'char_362_saga', 'char_4026_vulpis', 'char_420_flamtl', 'char_488_buildr'],
    hint: '开启后按阻挡敌人计入攻击力 +8%（防御力不影响当前输出）；关闭不假设条件满足。不推断阻挡状态。',
    effects: [{ type: 'attack', mode: 'directPct', value: 0.08, source: '阻挡敌人 · 攻击力 +8%' }],
  },
  {
    moduleType: 'UNY-Y', field: 'noSurroundingAlly', label: '周围 8 格没有友方干员',
    operatorIds: ['char_311_mudrok', 'char_4065_judge'],
    hint: '开启后按周围 8 格没有友方干员的假设计入攻击力 +8%；关闭不假设条件满足。不推断周边单位。',
    effects: [{ type: 'attack', mode: 'directPct', value: 0.08, source: '周围 8 格没有友方干员 · 攻击力 +8%' }],
  },
  {
    moduleType: 'AFT-Y', field: 'blockedTarget', label: '目标被自身阻挡（法术脆弱 +10%）',
    operatorIds: ['char_274_astesi', 'char_333_sidero', 'char_350_surtr', 'char_4098_vvana'],
    hint: '开启后按目标被自身阻挡且本次造成法术伤害的假设，计入目标法术脆弱 +10%；关闭不假设条件满足。不推断阻挡关系、伤害类型或多源叠加。',
    effects: [{
      type: 'fragile', mode: 'namedMax', value: 0.1, scope: 'arts', effectKey: 'AFT-Y · 法术脆弱',
      source: '自身阻挡的敌人 · 法术脆弱 +10%',
    }],
  },
  {
    moduleType: 'AFT-Y', field: 'blockedTarget', label: '目标被自身或自身召唤物阻挡（通用脆弱 +10%）',
    operatorIds: ['char_1019_siege2'],
    hint: '开启后按目标被自身或自身召唤物阻挡的假设，计入全类型脆弱 +10%；关闭不假设条件满足。不推断阻挡关系、召唤物存在或归属，也不推断多源叠加。',
    effects: [{
      type: 'fragile', mode: 'namedMax', value: 0.1, scope: 'all', effectKey: 'AFT-Y · 通用脆弱',
      source: '自身或自身召唤物阻挡的敌人 · 全类型脆弱 +10%',
    }],
  },
  {
    moduleType: 'LOR-Y', field: 'twoEnemies', label: '当前检测域内至少 2 名敌人且攻速加成生效',
    operatorIds: ['char_194_leto', 'char_271_spikes', 'char_4067_lolxh', 'char_4082_qiubai', 'char_4182_oblvns'],
    hint: '开启后按当前检测域内至少 2 名敌人且攻速 +12 已生效的假设计入；关闭不假设条件满足。不模拟各人的检测域差异：芳汀、罗小黑、烈夏每 0.1 秒按初始攻击范围检测（芳汀二技能改用 3-1 范围，罗小黑一技能非初始状态改用 x-5 范围），仇白按当前攻击范围光环碰撞并在目标数变化时重判，丰川祥子每 0.2 秒按含第二天赋的当前攻击范围检测。',
    effects: [{ type: 'aspd', mode: 'add', value: 12, source: '当前检测域内至少 2 名敌人 · 攻击速度 +12' }],
  },
  {
    moduleType: 'INC-Y', field: 'providerActive', label: '已受伤友方提供者的伤害加成当前生效',
    operatorIds: ['char_1020_reed2'],
    hint: '开启后按当前确有已受伤友方「提供者」维持加成的假设，计入自身造成的伤害倍率 110%；关闭不假设条件满足。不把「范围内存在已受伤友方」当静态条件，不模拟提供者回满或退场后加成立即失效及其与其他候选下一次 0.2 秒检测之间的空窗。',
    effects: [{
      type: 'damageScale', mode: 'mult', value: 1.1,
      source: '已受伤友方提供者当前提供加成 · 自身造成的伤害提升至 110%',
    }],
  },
  {
    moduleType: 'DRE-Y', field: 'revived', label: '已触发免死',
    operatorIds: ['char_263_skadi', 'char_1014_nearl2', 'char_4011_lessng'],
    hint: '按被击倒后已触发免死计算，攻速 +30，单次部署不叠加。',
    effects: [{ type: 'aspd', mode: 'add', value: 30, source: '免死后 · 攻击速度 +30' }],
  },
  {
    moduleType: 'RIT-Y', field: 'inRange', label: '目标在攻击范围内且受到元素伤害',
    operatorIds: ['char_245_cello'],
    hint: '开启后按目标在塑心攻击范围内且本次伤害类型为元素的假设，计入目标元素脆弱 +10%；关闭不假设条件满足。只放大元素伤害，不放大法术、物理或真实伤害；不推断范围、目标类型或多源叠加。',
    effects: [{
      type: 'fragile', mode: 'namedMax', value: 0.1, scope: 'elemental', effectKey: 'RIT-Y · 元素脆弱',
      source: '攻击范围内敌人 · 元素脆弱 +10%',
    }],
  },
];
for (const { moduleType, field, label, operatorIds, hint, effects, defaultWhen, input } of conditionalModuleTraits) {
  for (const operatorId of operatorIds) {
    SPECIAL_MODULE_RULES.push({
      operatorId, moduleType, template: 'module.conditional-effect',
      // 自身或耀阳阻挡时，技能条件已确定 DRE-X 生效。其余情况才需要独立指定阻挡。
      ...(operatorId === 'char_1014_nearl2' && moduleType === 'DRE-X' ? {
        applies: (_, context) => !nearl2Window(context)
          || !conditionInputOn(null, context.talentInputs?.['char_1014_nearl2:skill:sk3:blockedBySelf']),
      } : {}),
      name: `${moduleType} · ${label}`,
      input: {
        type: 'checkbox', ...input, key: `${operatorId}:module:${moduleType.toLowerCase().replaceAll('-', '')}:${field}`,
        label, hint, ...(defaultWhen ? { defaultWhen } : {}),
      },
      effects,
      shareFeature: 'module-conditions-v1',
    });
  }
}
