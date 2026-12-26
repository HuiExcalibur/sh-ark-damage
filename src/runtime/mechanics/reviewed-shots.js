import { getModule } from '../data/prts-dataset.js';
import { ashMagazine, blazeMagazine, effectiveTickShot, executorMagazine, HORN_OVERLOAD, NIAN_COUNTER, RMIXER_COUNTER, thornsCounter, typhonArrows, YATO2_S3_COUNT, CROSLY_S3_COUNT, CETSYR_S2_COUNT, MARCIL_S3_EXTRA, NECRAS_S1_COUNT, RAY_S3_COUNT, MARCIL_S1_COUNT, HSGMA2_S1_COUNT, PHENXI_S2_ENDPOINT, PHENXI_S2_CINDERS, ORCHD2_S1_BASE, ORCHD2_S2_ARROWS, BLKKGT_S2_BLOCKED } from './skill-assumptions.js';
import { conditionInputLayers, conditionInputOn } from './condition-inputs.js';

// 这些窗口的备注描述计算条件，不应作为未计伤害列入缺项。
export const windowNotes = new Set([
  'char_1020_reed2:sk2', 'char_1020_reed2:sk3', 'char_4082_qiubai:sk3',
  'char_4087_ines:sk3', 'char_4027_heyak:sk2', 'char_4027_heyak:sk3',
  'char_4064_mlynar:sk1', 'char_4064_mlynar:sk2', 'char_4064_mlynar:sk3',
  'char_4072_ironmn:sk1', 'char_427_vigil:sk3',
  'char_1028_texas2:sk1', 'char_1028_texas2:sk2', 'char_1028_texas2:sk3',
  'char_1014_nearl2:sk3', 'char_206_gnosis:sk3', 'char_1023_ghost2:sk3',
  'char_293_thorns:sk3', 'char_485_pallas:sk2', 'char_485_pallas:sk3', 'char_2023_ling:sk1', 'char_2023_ling:sk3',
  'char_474_glady:sk2', 'char_426_billro:sk2',
  'char_423_blemsh:sk2', 'char_423_blemsh:sk3', 'char_332_archet:sk3',
  'char_112_siege:sk3', 'char_180_amgoat:sk1', 'char_340_shwaz:sk2', 'char_340_shwaz:sk3',
  'char_188_helage:sk2', 'char_248_mgllan:sk1', 'char_248_mgllan:sk2', 'char_248_mgllan:sk3',
  'char_1040_blaze2:sk2',
  'char_1043_leizi2:sk2', 'char_1043_leizi2:sk3',
  'char_2026_yu:sk2',
  'char_4146_nymph:sk1',
  'char_4204_mantra:sk2',
  'char_4204_mantra:sk3',
  'char_4235_thumpy:sk2',
  'char_4235_thumpy:sk3',
  'char_1046_sbell2:sk2',
  'char_4088_hodrer:sk3',
  'char_1044_hsgma2:sk3', 'char_4058_pepe:sk3', 'char_4026_vulpis:sk3',
  'char_4244_tocka:sk3', 'char_1050_chen3:sk3',
  'char_1015_aglna2:sk2', 'char_4231_clemnt:sk2', 'char_4226_veen:sk2', 'char_4010_etlchi:sk3',
  'char_4236_tmslot:sk2',
]);

const REVIEWED_SHOTS = new Map([
  ['char_4055_bgsnow:sk2', { rounds: 1, note: '仅算鸿雪本体 3 段命中同一目标，逐段分别扣防；不含打字机，后两段为持续伤害，不推定额外随击触发。' }],
  ['char_4065_judge:sk2', { rounds: 20, note: '停攻期间按当前地面目标每秒 1 跳，共 20 跳。荆棘环身按有自身屏障时的受击次数独立计算。', missing: '首跳时点未核实。' }],
  ['char_474_glady:sk3', { rounds: 6, note: '龙卷风持续 9 秒，每 1.5 秒一跳，共 6 跳法伤。第七次拖拽与收尾拖拽不计伤害。' }],
  ['char_1012_skadi2:sk3', { rounds: 20, note: '本体范围内每秒 1 跳真实伤害，20 秒共 20 跳。自身不受鼓舞，海嗣单独排除。', missing: '首跳时点未核实。' }],
  ['char_134_ifrit:sk3', { rounds: 20, note: '地面目标全程在范围内，20 秒每秒一跳，共 20 跳。减抗按所选状态固定。', missing: '首跳减抗顺序待核实。' }],
  ['char_4193_lemuen:sk1', { rounds: [5, 5, 5, 5, 5, 5, 5, 5, 6, 6], note: '只计算当前目标。' }],
  ['char_4193_lemuen:sk2', { rounds: [5, 5, 5, 6, 6, 6, 6, 6, 7, 7], note: '只计通缉目标，假设每发均瞄准至上限，不推算提前开火。' }],
  ['char_4193_lemuen:sk3', { rounds: 5, note: '每发锁定同一目标，技能结束时逐发轰炸。' }],
  ['char_1041_angel2:sk1', { rounds: 8, note: '按正常射击打空，不另加主动关闭时的余弹。' }],
  ['char_1041_angel2:sk2', { rounds: 35, note: '成功偷取攻速时已包含额外 5 发。' }],
  ['char_1041_angel2:sk3', { rounds: 10, ammoPerRound: 5, note: '每轮五连击分别扣防，火力电台按耗弹逐发取期望；投递坐标溅射按输入次数另计，不乘十轮。', missing: '投递坐标存在且覆盖当前目标时按输入次数计入单次物理溅射，不推算投递部署与坐标位置。' }],
  ['char_1035_wisdel:sk3', { rounds: 6, note: '每发分别结算主击、余震与残影。' }],
  ['char_1034_jesca2:sk3', { rounds: 20, note: '本体连续射击与机动盾牌触发的炮击分别结算。', missing: '机动盾牌炮击按有效次数计作不耗弹本体普攻，不推算盾牌部署与再部署冷却。' }],
  ['char_4123_ela:sk3', { rounds: 40, note: '整匣按同一地雷影响条件计算主击期望和脆弱，不推演覆盖时间，不计陷阱实体。' }],
  ['char_4229_aphris:sk3', { rounds: 20, note: '开场停攻 3 秒不耗弹；本体主击与中继器额外法伤按经过次数分别结算。', missing: '中继器额外法伤按输入有效经过次数计入，不推算中继器部署与攻击路径。' }],
  ['char_1015_aglna2:sk3', { rounds: [30, 30, 30, 30, 31, 31, 31, 33, 33, 33], note: '按起飞后同一目标的主击与条件法伤计算，不乘额外目标数。' }],
]);

export function reviewedShots(operator, skill, level, state) {
  const effectiveTick = effectiveTickShot(operator.id, skill.id, level, state?.talentInputs);
  if (effectiveTick) return effectiveTick;
  if (operator.id === 'char_293_thorns' && skill.id === 'sk2') {
    const input = thornsCounter(level);
    const rounds = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    return { rounds, counter: true, note: `停攻期间尖刺命中当前目标 ${rounds} 次，按远程 80% 结算。神经腐蚀按全程有效跳数单独计算。` };
  }
  if (operator.id === 'char_213_mostma' && skill.id === 'sk2') {
    const rounds = skill.levels[level - 1].duration;
    return { rounds, note: `未被缴械，按每秒 1 跳估算，${rounds} 秒共 ${rounds} 跳。攻速不改变跳数。`, missing: '首跳时点未核实。' };
  }
  if (operator.id === 'char_2014_nian' && skill.id === 'sk2') {
    const rounds = conditionInputLayers(NIAN_COUNTER, null, state?.talentInputs?.[NIAN_COUNTER.key]);
    return { rounds, counter: true, note: `停攻期间仅计当前目标触发反伤 ${rounds} 次，不按持续时间推算次数。` };
  }
  if (operator.id === 'char_1032_excu2') {
    const magazine = executorMagazine(skill.id, state?.talentInputs);
    if (!magazine?.rounds) return null;
    const { rounds, extra, recovered, costFirst } = magazine;
    const refill = skill.id === 'sk2' ? `，闪避补入 ${recovered} 发` : '';
    return { rounds, note: `铳弹共感增加 ${extra} 发${refill}。受选之人开启时按首发${costFirst ? '先耗弹' : '先判定'}估算。单轮显示整匣均值。`,
      missing: '首次耗弹与追加判定的先后顺序待核实，可切换首发假设。' };
  }
  if (operator.id === 'char_1040_blaze2' && skill.id === 'sk3') {
    const { rounds, extra, count } = blazeMagazine(level, state);
    const scale = [0.5, 0.5, 0.5, 0.6, 0.6, 0.6, 0.7, 0.7, 0.7, 0.8][level - 1];
    return { rounds, note: `含实际补入 ${extra} 发。单发显示法术主击，灼燃爆发期另加 ${count} 发元素附伤。熔点引爆按爆发开始次数单独结算。`,
      missing: getModule(operator, state?.operator?.moduleId)?.type === 'PRI-X'
        ? 'PRI-X 对爆发目标的伤害倍率按所选状态固定，不随命中发数切换。' : null,
      component: { id: 'blaze2-burning-hit', name: '众恶的焚场 · 灼燃期附伤', kind: 'additional', damageType: 'elemental',
        base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count } } };
  }
  if (operator.id === 'char_456_ash' && skill.id === 'sk2') {
    const { stun } = ashMagazine(state);
    const rounds = stun.max;
    const count = conditionInputLayers(stun, null, state?.talentInputs?.[stun.key]);
    const scale = [1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.1, 2.2, 2.3, 2.5][level - 1];
    const stage = getModule(operator, state?.operator?.moduleId)?.type === 'MAR-X' ? state.operator.moduleStage : 0;
    return { rounds, interval: -0.8,
      note: `晕眩期间命中 ${count} 发（攻击力 ×${scale}），其余 ${rounds - count} 发正常结算。单发显示整匣均值。全程晕眩可能需要外部控制。`,
      missing: stage >= 2 ? `未计入 MAR-X 闪光弹命中后 ${stage + 3} 秒内的限时物伤增益（+${stage === 2 ? 7 : 10}%）。` : null,
      proc: count ? { name: `突击战术 · 晕眩 ${count}/${rounds} 发（固定占比）`, chance: count / rounds, scale } : null };
  }
  if (operator.id === 'char_2012_typhon' && skill.id === 'sk3') {
    const input = typhonArrows(level);
    const hits = conditionInputLayers(input, null, state?.talentInputs?.[input.key]);
    const rounds = [6, 6, 6, 7, 7, 7, 8, 8, 9, 10][level - 1];
    const upgraded = getModule(operator, state?.operator?.moduleId)?.type === 'SIE-Y' && state.operator.moduleStage >= 2;
    const first = state?.talentInputs?.['char_2012_typhon:talent:2:alwaysActive'] === true ? (upgraded ? 2 : 1) : 0;
    const bonus = first ? `重如沼泥仅作用于整匣前 ${first} 箭，单箭和单轮显示整匣均值。` : '未开启重如沼泥。';
    return { rounds, hits, first, note: `每轮命中 ${hits} 箭，逐箭扣防。${bonus}` };
  }
  if (operator.id === 'char_4039_horn' && skill.id === 'sk2') {
    const count = conditionInputLayers(HORN_OVERLOAD, null, state?.talentInputs?.[HORN_OVERLOAD.key]);
    const scale = [0.3, 0.3, 0.3, 0.35, 0.35, 0.35, 0.4, 0.5, 0.5, 0.6][level - 1];
    return { rounds: 10, note: `单发显示主击物伤，过载法伤另按 ${count} 发独立扣抗。默认按后 5 发估算。`,
      missing: '未模拟弹道和主动关闭倾泻时的过载法伤判定。',
      component: { id: 'horn-overload', name: '暴风号令 · 过载法伤', kind: 'additional', damageType: 'arts',
        base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count } } };
  }
  if (operator.id === 'char_4194_rmixer' && ['sk2', 'sk3'].includes(skill.id)) {
    const missing = getModule(operator, state?.operator?.moduleId)?.type === 'SPT-Y' && state.operator.moduleStage >= 2
      ? '未计 SPT-Y 二、三级自身屏障提供的攻击力加成。' : null;
    if (skill.id === 'sk2') return { rounds: [40, 40, 40, 42, 42, 42, 45, 47, 47, 50][level - 1],
      note: '假设未因抵挡致命伤消耗弹药。', missing };
    const rounds = conditionInputLayers(RMIXER_COUNTER, null, state?.talentInputs?.[RMIXER_COUNTER.key]);
    return { rounds, counter: true, note: `按反击 ${rounds} 次计算，每次消耗 1 发，最多 30 发。不计主动攻击或额外目标。`, missing };
  }
  // 阶段三 · 单次释放次数（麒麟R夜刀、弑君者、魔王、玛露西尔、死芒）
  if (operator.id === 'char_1029_yato2' && skill.id === 'sk3') {
    const rounds = conditionInputLayers(YATO2_S3_COUNT, null, state?.talentInputs?.[YATO2_S3_COUNT.key]);
    const skillScale = [2,2.1,2.2,2.3,2.4,2.5,2.6,2.7,2.8,3][level - 1];
    const moduleType = getModule(operator, state?.operator?.moduleId)?.type;
    const talentScale = moduleType === 'EXE-Y' && state?.operator?.moduleStage >= 2
      ? (state.operator.moduleStage === 3 ? 0.25 : 0.23) : 0.2;
    const talentOn = conditionInputOn(null, state?.talentInputs?.['char_1029_yato2:talent:1:alwaysActive']);
    return {
      rounds,
      ...(rounds === 0 ? { counter: true } : {}),
      note: '按当前目标实际被斩击 ' + rounds + ' 次估算，每次物理斩击与第一天赋法伤分别扣防；不按突进距离推算命中次数，不计其他目标。',
      missing: '突进弹道与目标实际被斩次数需按实际填写；不计其他目标与 EXE-Y 术法充盈叠层。',
      ...(talentOn ? { component: {
        id: 'yato2-s3-talent',
        name: '双雷剑麒麟 · 每击法伤',
        kind: 'additional',
        damageType: 'arts',
        base: { ref: 'finalAtk', scale: skillScale * talentScale },
        trigger: { type: 'explicitCount', count: rounds },
      } } : {}),
    };
  }
  if (operator.id === 'char_1502_crosly' && skill.id === 'sk3') {
    const rounds = conditionInputLayers(CROSLY_S3_COUNT, null, state?.talentInputs?.[CROSLY_S3_COUNT.key]);
    return {
      rounds,
      ...(rounds === 0 ? { counter: true } : {}),
      note: '按同一目标在 16 秒内有效现身 ' + rounds + ' 次、每次 2 段估算，共 ' + (rounds * 2) + ' 段分别扣防；不推算标记刷新、首发时点或其他目标。',
      missing: '同一目标 6 秒标记限制与首发现身时点待核实；按实际有效现身次数汇总。',
    };
  }
  if (operator.id === 'char_4134_cetsyr' && skill.id === 'sk2') {
    const rounds = conditionInputLayers(CETSYR_S2_COUNT, null, state?.talentInputs?.[CETSYR_S2_COUNT.key]);
    return {
      rounds,
      ...(rounds === 0 ? { counter: true } : {}),
      note: '不普攻，按同一目标 35 秒内实际被微尘碰撞 ' + rounds + ' 次估算，每次独立结算真实伤害；不推演公转轨迹、其他碰撞或鼓舞。',
      missing: '微尘碰撞次数与目标位置/阶段证据需按实际填写；不把 6 枚微尘当作固定命中。',
    };
  }
  if (operator.id === 'char_4141_marcil' && skill.id === 'sk3') {
    const extra = conditionInputLayers(MARCIL_S3_EXTRA, null, state?.talentInputs?.[MARCIL_S3_EXTRA.key]);
    const rounds = 1 + extra;
    return {
      rounds,
      note: '按首次吟唱后 1 次爆炸与追加吟唱额外 ' + extra + ' 次（共 ' + rounds + ' 次）估算，每次分别扣抗；不推算实际魔力、吟唱时长、碎片晕眩或治疗。',
      missing: '追加爆炸次数需按实际魔力消耗填写；不推算吟唱、碎片晕眩或治疗。',
    };
  }
  if (operator.id === 'char_450_necras' && skill.id === 'sk1') {
    const rounds = conditionInputLayers(NECRAS_S1_COUNT, null, state?.talentInputs?.[NECRAS_S1_COUNT.key]);
    return {
      rounds,
      ...(rounds === 0 ? { counter: true } : {}),
      note: '按死芒自身造成噩愿法伤的有效触发 ' + rounds + ' 次估算，每次分别扣抗；不叠加重新召唤流程，不计仆役普攻或其他目标。',
      missing: '仅按输入有效触发次数汇总，仆役生成/升级与重新召唤流程未推算。',
    };
  }
  // 阶段三 · 单次释放次数结束（麒麟R夜刀、弑君者、魔王、玛露西尔、死芒）
  // 阶段三 · 单次释放次数（莱伊、玛露西尔、斩业星熊、菲亚梅塔、老鲤）
  if (operator.id === 'char_4117_ray' && skill.id === 'sk3') {
    const rounds = conditionInputLayers(RAY_S3_COUNT, null, state?.talentInputs?.[RAY_S3_COUNT.key]);
    return {
      rounds,
      ...(rounds === 0 ? { counter: true } : {}),
      note: '按同一目标实际命中 ' + rounds + ' 发估算，每发分别扣防；不推算起手装满弹、短装填或束缚。',
      missing: '实际发数取决于装填与起手阶段，需按实际填写；16 秒不装填上界为 9 发。',
    };
  }
  if (operator.id === 'char_4141_marcil' && skill.id === 'sk1') {
    const rounds = conditionInputLayers(MARCIL_S1_COUNT, null, state?.talentInputs?.[MARCIL_S1_COUNT.key]);
    return {
      rounds,
      ...(rounds === 0 ? { counter: true } : {}),
      note: '按同一目标实际本体法术攻击 ' + rounds + ' 次估算，每次消耗 2 点魔力并分别扣抗；不推算可用魔力、关闭时机、治疗或其他目标。',
      missing: '实际攻击次数取决于可用魔力与关闭时机，需按实际填写；不自动按魔力换算。',
    };
  }
  if (operator.id === 'char_1044_hsgma2' && skill.id === 'sk1' && getModule(operator, state?.operator?.moduleId)?.type !== 'AST-X') {
    const rounds = conditionInputLayers(HSGMA2_S1_COUNT, null, state?.talentInputs?.[HSGMA2_S1_COUNT.key]);
    return {
      rounds,
      ...(rounds === 0 ? { counter: true } : {}),
      note: '按当前目标受击触发技能反伤 ' + rounds + ' 次估算，不叠加本体主动攻击或其他目标。',
      missing: '按受击结算，需按实际受击次数填写；不计本体主动攻击。',
    };
  }
  if (operator.id === 'char_300_phenxi' && skill.id === 'sk2') {
    const endpoint = conditionInputLayers(PHENXI_S2_ENDPOINT, null, state?.talentInputs?.[PHENXI_S2_ENDPOINT.key]);
    const cinders = conditionInputLayers(PHENXI_S2_CINDERS, null, state?.talentInputs?.[PHENXI_S2_CINDERS.key]);
    if (endpoint === 0) {
      if (cinders === 0) return {
        rounds: 0,
        counter: true,
        note: '未命中终点爆炸且路径灼痕命中 0 次，本次伤害为 0。',
        missing: '终点爆炸与路径灼痕需按目标有效命中数填写；不含再次施放。',
      };
      return {
        rounds: cinders,
        note: '未命中终点爆炸，按路径灼痕命中当前目标 ' + cinders + ' 次（每次 200% 物理）估算，分别扣防；不推算再次施放。',
        missing: '终点爆炸与路径灼痕需按目标有效命中数填写；不含再次施放。',
      };
    }
    const component = cinders > 0 ? {
      id: 'phenxi-cinders',
      name: '“你须愧悔” · 路径灼痕',
      kind: 'additional',
      damageType: 'physical',
      base: { ref: 'finalAtk', scale: [1,1.1,1.2,1.3,1.4,1.5,1.6,1.7,1.8,2][level - 1] },
      trigger: { type: 'explicitCount', count: cinders },
    } : undefined;
    return {
      rounds: endpoint,
      note: '按终点爆炸命中 ' + endpoint + ' 次' + (cinders ? '与路径灼痕命中 ' + cinders + ' 次' : '') + '估算，分别扣防；不推算再次施放。',
      missing: '终点爆炸与路径灼痕需按目标有效命中数填写；不含再次施放。',
      ...(component ? { component } : {}),
    };
  }
  // 阶段三 · 单次释放次数结束（莱伊、玛露西尔、斩业星熊、菲亚梅塔、老鲤）
  if (operator.id === 'char_1048_orchd2' && skill.id === 'sk1') {
    const hits = conditionInputLayers(ORCHD2_S1_BASE, null, state?.talentInputs?.[ORCHD2_S1_BASE.key]);
    return { rounds: 1, hits,
      note: `基础四箭按当前目标实际命中 ${hits} 支估算，逐箭分别扣防；刚连射五箭按开关与命中数另计。不假定四箭全部命中，不计晕眩、其他目标与回转。` };
  }
  if (operator.id === 'char_1048_orchd2' && skill.id === 'sk2') {
    const hits = conditionInputLayers(ORCHD2_S2_ARROWS, null, state?.talentInputs?.[ORCHD2_S2_ARROWS.key]);
    return { rounds: 1, hits,
      note: `起飞三轮共 12 支箭矢按当前目标实际中箭 ${hits} 支估算，逐箭分别扣防；落地冲击固定另计一次。动画三轮不受攻速影响，不按 4.2 秒推普攻轮数；强击瓶专家倍率当前只作用于箭矢主击，落地段未继承。` };
  }
  if (operator.id === 'char_4116_blkkgt' && skill.id === 'sk2'
      && conditionInputOn(BLKKGT_S2_BLOCKED, state?.talentInputs?.[BLKKGT_S2_BLOCKED.key])) {
    return { rounds: 1, hits: 3, counter: true,
      note: '目标被阻挡：3 次斩击（仅切换段数）；「天生的武者」在全技能均按 100% 触发，逐段扣防；不推算充能与目标数。' };
  }
  const shot = REVIEWED_SHOTS.get(`${operator.id}:${skill.id}`);
  if (!shot) return null;
  if (operator.id === 'char_474_glady' && getModule(operator, state?.operator?.moduleId)?.type === 'HOK-X') {
    return { ...shot, missing: '未计 HOK-X 拖拽时按失衡移动距离产生的法术伤害。' };
  }
  let rounds = Array.isArray(shot.rounds) ? shot.rounds[level - 1] : shot.rounds;
  if (operator.id === 'char_4193_lemuen') {
    const inputs = state?.talentInputs;
    const aimed = skill.id === 'sk2';
    if (aimed && !conditionInputOn(null, inputs?.['char_4193_lemuen:talent:1:targetWanted'])) return null;
    const ready = conditionInputOn(null, inputs?.['char_4193_lemuen:talent:2:onFieldSeconds']);
    const upgraded = getModule(operator, state?.operator?.moduleId)?.type === 'DEA-Y' && state.operator.moduleStage >= 2;
    const extra = ready ? (upgraded ? 2 : 1) : 0;
    const center = skill.id === 'sk3' && conditionInputOn(null, inputs?.['char_4193_lemuen:skill:sk3:blastCenter']);
    const scale = aimed ? [3.2, 3.2, 3.2, 3.55, 3.55, 3.55, 3.9, 3.9, 3.9, 4.25][level - 1]
      : center ? [3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.1, 4.3, 4.5][level - 1] : null;
    const area = skill.id === 'sk3' ? `按${center ? '中心' : '外圈'}命中，不触发 DEA-Y 特性。` : '';
    return { rounds: rounds + extra, scale, note: `开技时逃犯引渡手续额外提供 ${extra} 发。${shot.note}${area}` };
  }
  if (operator.id === 'char_1041_angel2' && skill.id === 'sk2') {
    const stolen = conditionInputOn(null, state?.talentInputs?.['char_1041_angel2:skill:sk2:stolenSpeed']);
    return {
      ...shot,
      rounds: rounds + (stolen ? 5 : 0),
      note: stolen
        ? '成功偷取攻速：攻击速度 +70，已包含额外 5 发。'
        : '失败未偷速：未获得攻击速度 +70 与额外 5 发。',
    };
  }
  return { ...shot, rounds };
}
