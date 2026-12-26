import { huangCutCount, HSGMA2_S3_CLOSE_AT } from '../skill-assumptions.js';
import { conditionInputLayers } from '../condition-inputs.js';
import { SKILL_TEMPLATE } from '../../../public/skill-templates.js';
import { droneProfile, scatterScale, shockCount } from '../skill-profiles.js';
import { windowNotes, SKILL_COVERAGE_DATA as DATA, skillSpecialCase, ammoTalentRounds } from '../special-cases.js';
import { skillOutputSingleReleaseRule } from '../rules/skill-output.js';
import { getActiveDatasetVersion } from '../../data/active-data.js';
import { DATASET_VERSION } from '../../data/versions.js';

const sourcesPrefix = ctx => ctx.sources ? `已计入${ctx.sources}。` : '';
const aftDeltaBurningNote = ctx => ctx.intrinsic.damageComponents.some(item => item.id === 'aftdelta-burning')
  ? '灼燃爆发期间，每次主命中追加攻击力 15% 的元素伤害，按主命中次数汇总。' : '';
const activeSkillNote = (ctx, burning) => burning
  ? ctx.primaryRule.note.replace(/与条件(?:元素附伤|模组效果)/g, '') : ctx.primaryRule.note;
const modulePanelHint = (operator, fallback) => operator.stars === 4 || operator.stars === 5
  ? '模组面板已计入，特性与天赋强化按详情中列出的生效项计算'
  : fallback;
const talentModuleMissing = (ctx, fallback) => ctx.operator.stars === 3
  ? '天赋按详情中列出的生效项计算'
  : fallback;

const simple = {
  [SKILL_TEMPLATE.stats]: ctx => ctx.report('partial', `${sourcesPrefix(ctx)}按单个目标的普通主击计算。`, [talentModuleMissing(ctx, '天赋与模组效果按详情中列出的生效项计算')]),
  [SKILL_TEMPLATE.interval]: ctx => ctx.key === 'char_311_mudrok:sk3'
    ? ctx.report('partial', sourcesPrefix(ctx) + '前 10 秒无法行动，后 20 秒攻击阻挡目标。窗口 DPS 按后 20 秒攻击期计算。')
    : ctx.key === 'char_2015_dusk:sk3'
    ? ctx.report('partial', sourcesPrefix(ctx) + '按所选化境层数固定计算夕本体法伤。')
    : ctx.intrinsic.damageComponents.some(item => item.base.ref === 'defAfterReduce')
    ? ctx.report('partial', `${sourcesPrefix(ctx)}每次命中按减防后、穿透前的防御力追加法伤。`)
    : ctx.report('partial', `${sourcesPrefix(ctx)}按单个目标的普通主击计算。`, [talentModuleMissing(ctx, '天赋与模组效果按详情中列出的生效项计算')]),
  [SKILL_TEMPLATE.steady]: ctx => {
    const burning = aftDeltaBurningNote(ctx);
    const note = activeSkillNote(ctx, burning);
    const missing = ctx.key === 'char_423_blemsh:sk3' ? ['仁慈按主击倍率计入，额外法术段按自身倍率单独结算。']
      : ctx.key === 'char_474_glady:sk2' && ctx.mod === 'HOK-X' ? ['HOK-X 拖拽法术伤害按失衡移动距离变化，本次按技能主击与当前面板估算。'] : [];
    if (ctx.key === 'char_1044_hsgma2:sk3' && ctx.primaryRule?.data?.composition?.type === 'fixed') {
      return hsgma2S3Coverage(ctx, ctx.primaryRule.data.composition, burning, missing);
    }
    if (windowNotes.has(ctx.key)) return ctx.report('partial', sourcesPrefix(ctx) + note + burning, missing);
    if (burning) return ctx.report('partial', `${sourcesPrefix(ctx)}${note}${burning}`);
    return ctx.report('partial', `按指定状态计算单个目标的本体攻击。${sourcesPrefix(ctx)}`, [talentModuleMissing(ctx, '天赋与模组效果按详情中列出的生效项计算')]);
  },
  [SKILL_TEMPLATE.normalDouble]: ctx => ctx.report('partial', `普通攻击按每轮 ${ctx.state.skill.hitsPerAttack} 段分别扣防。`, ['天赋效果按详情中列出的生效项计算']),
  [SKILL_TEMPLATE.solo]: ctx => ctx.report('partial', `${sourcesPrefix(ctx)}按单个目标、每次命中且未击杀估算。`, ['外部附伤按常规倍率计算，单目标命中倍率仅作用于本次主击。']),
  [SKILL_TEMPLATE.procWindow]: ctx => ctx.report('partial', `${sourcesPrefix(ctx)}按单个目标、固定触发条件计算攻击期望。`),
};

function primaryCoverage(ctx) {
  const { state, unit, primaryRule } = ctx;
  const composition = primaryRule?.data?.composition;
  const currentPackage = getActiveDatasetVersion() === DATASET_VERSION;
  if (state.skill.measure !== 'hit' && !composition) return ctx.block('当前按单次伤害核对，暂无该技能的窗口时长或分段参数。');
  if (ctx.key === 'char_479_sleach:sk3') {
    const range = ctx.assumptions.some(item => item.input.key.endsWith(':inFlagRange'));
    return ctx.report('partial', `停止攻击，按军旗落地时一次物理伤害计算。${range ? '落旗前目标已受脆弱，扣防后增伤 ' + Math.round(ctx.primaryRule.data.fragile * 100) + '%。' : '目标不在脆弱范围内。'}`);
  }
  if (ctx.key === 'char_017_huang:sk3' && ctx.primaryRule.data.segments) {
    return ctx.report('partial', sourcesPrefix(ctx) + `主段为第 9 秒满攻爆炸。另计从第 1 秒开始的 ${huangCutCount(state)} 次切割，按 8.95 秒线性加攻估算，逐次扣防和保底。`,
      ['切割按整秒取样，动画实际命中帧未核实。']);
  }
  if (currentPackage && ctx.key === 'char_136_hsguma:sk2') {
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}主动稳定 DPS 按普通攻击 1 倍率与段数计算，受击反伤按一次受击单独结算。`,
      [talentModuleMissing(ctx, '天赋与模组效果按详情中列出的生效项计算')]);
  }
  if (currentPackage && ctx.key === 'char_1044_hsgma2:sk1') {
    const counter = ctx.intrinsic.damageComponents.find(item => item.id === 'astx-counter');
    const hits = counter?.trigger?.count ?? ctx.ammo?.rounds ?? 1;
    const detail = counter
      ? `技能反伤与 AST-X 受击反伤按受击 ${hits} 次分别结算`
      : `按当前目标受击触发技能反伤 ${hits} 次估算`;
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}主动稳定 DPS 按普通攻击 1 倍率与段数计算，反伤按受击次数计算：${detail}。`,
      ['反伤按所填受击次数结算。']);
  }
  if (currentPackage && ctx.key === 'char_1044_hsgma2:sk2') {
    const release = skillOutputSingleReleaseRule(ctx.operator.id, ctx.skill.id);
    const counter = ctx.intrinsic.damageComponents.find(item => item.id === 'astx-counter');
    return ctx.report('partial',
      sourcesPrefix(ctx) + (release?.note ?? '本体三连击与按手填有效跳数汇总的飞盾接触法伤合计；AST-X 受击反伤按受击次数独立结算。'),
      counter ? ['AST-X 受击反伤按所填次数计入；投盾攻击是否触发普攻附伤存在不确定性，当前不计该普攻附伤。'] : []);
  }
  if (currentPackage && ctx.key === 'char_4145_ulpia:sk3') {
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}默认按船锚命中单个目标的一次伤害（锚击）计算；填写「有效攻击时间」后按实际窗口计算锚击一次与后续普通攻击，沿用自身攻速，船锚倍率用于锚击，后续普攻按普通倍率，结果按固定参考估算。`,
      ['船锚飞行、移动与停攻耗时由有效攻击时间扣除；击杀叠层按零层计算。']);
  }
  if (currentPackage && ctx.key === 'char_4179_monstr:sk3') {
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}默认按移动至重构体位置后对一名阻挡目标的本体真实伤害计算；填写「有效攻击时间」后按实际窗口逐轮计算真实伤害，沿用战术协同自身攻速与既有状态，结果按固定参考估算。`);
  }
  if (currentPackage && ctx.key === 'char_4146_nymph:sk2') {
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}直击与溅射两段命中；目标处于凋亡损伤爆发期间时，失魂元素伤害按有效跳数计入一次，每跳倍率按技能等级提高。`,
      ['假定同一目标0.33秒后仍在溅射范围内，目标移动按静止处理。', talentModuleMissing(ctx, '天赋与模组效果按详情中列出的生效项计算')]);
  }
  if (currentPackage && ctx.key === 'char_4247_oxi:sk1') {
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}按目标地块内一名地面敌人的一次法术主击与手动关联足迹有效跳数一次汇总的法伤计算；足迹按手动关联触发（非自动触发），0 跳时结果为一次主击。`,
      [talentModuleMissing(ctx, '天赋与模组效果按详情中列出的生效项计算')]);
  }
  const scenario = ctx.assumptions.find(item => item.scenario);
  if (scenario) {
    if (currentPackage && (ctx.key === 'char_4230_mcnist:sk2' || ctx.key === 'char_4231_clemnt:sk3')) {
      return ctx.report('partial',
        `${sourcesPrefix(ctx)}${scenario.scenario}情景合计按参考值列出。技能期间按永续展示稳定 DPS，触发伤害独立结算。`,
        scenario.missing ?? []);
    }
    return ctx.report('partial', sourcesPrefix(ctx) + scenario.scenario, scenario.missing ?? []);
  }
  if (ctx.ammo) {
    if (ctx.ammo.counter || unit === 'tick') return ctx.report('partial', sourcesPrefix(ctx) + ctx.ammo.note);
    const { rounds, ammoPerRound = 1, note } = ctx.ammo;
    return ctx.report('partial', `${sourcesPrefix(ctx)}按一次释放 ${rounds * ammoPerRound} 发计算，每轮消耗 ${ammoPerRound} 发，全程打满。${note}`);
  }
  if (ctx.key === 'char_2027_wang:sk3') {
    return ctx.report('partial', '按一枚手放棋子对当前目标触发一次计算，20 发弹药用于额外部署。', ['单枚伤害按棋子自身攻击力与技能倍率结算。']);
  }
  if (ctx.key === 'char_4226_veen:sk3') {
    const base = '按一次弹射主击计算，初击与额外弹射按有效次数另计，战争技艺有效跳数单独汇总。每个储存或转置能量分别消耗 1 或 3 发，主攻击次数按能量类型确定。';
    const detail = currentPackage
      ? '当前版本技能说明为“仅在发射每个储存能量时消耗1发弹药，发射转置能量消耗3发弹药”“优先不同目标”：储能可一齐发射，战争技艺使其暂不选中受影响敌人；专三 27 发全转置为 9 个转置能量；本次按所选一次弹射与有效命中次数对当前目标计算。'
      : '';
    return ctx.report('partial', sourcesPrefix(ctx) + base + detail, ['按所选一次弹射与当前目标计算；储存与转置能量分别消耗 1 发和 3 发弹药，初击与额外弹射按所填有效次数计入当前目标。']);
  }
  if (ctx.key === 'char_1032_excu2:sk3') {
    if (!currentPackage) {
      return ctx.report('partial', sourcesPrefix(ctx) + '按当前叠攻与追加概率计算单发。', ['单发按所选耗弹叠攻与追加概率计算，技能结束伤害只在整匣按耗尽层数计一次。']);
    }
    return ctx.report('partial',
      sourcesPrefix(ctx) + '单发按所选耗弹叠攻与追加概率计算，原明细保留单发结果；整匣按 16+0–4 发实际容量计算，逐发叠攻与追加概率；技能结束按耗尽时层数计一次；首发顺序可选，非实测。',
      ['单发按所选耗弹叠攻与追加概率计算，技能结束伤害只在整匣按耗尽层数计一次；首发耗弹与追加判定顺序可在高级配置切换。']);
  }
  if (ctx.key === 'char_4193_lemuen:sk2') {
    return ctx.report('partial', `${sourcesPrefix(ctx)}当前目标未被通缉，按一次普通攻击计算，本击不耗弹，按普通攻击倍率结算。`);
  }
  if (ctx.key === 'char_1023_ghost2:sk3') {
    const followup = ctx.assumptions.find(item => item.component);
    const detail = followup ? `主击与${followup.component(ctx.level.level).name}分别扣防` : '生命比例条件未满足，按主击计算';
    return ctx.report('partial', `${sourcesPrefix(ctx)}本体按单个目标完成一次攻击：${detail}。`);
  }
  if (unit === 'tick' && Number(state.skill.hitsPerAttack) !== 1) return ctx.block('单跳按一段计算，整段跳数需另选计算方式。');
  if (composition && primaryRule) {
    return compositionCoverage(ctx);
  }
  const burning = aftDeltaBurningNote(ctx);
  if (burning) return ctx.report('partial', `${sourcesPrefix(ctx)}${burning}`);
  const decay = ctx.intrinsic.damageComponents.find(item => item.id === 'rity-apoptosis');
  if (decay) {
    const main = ctx.skill.id === 'sk1' ? '未爆发时的一次主击与其后' : '一次主击与';
    return ctx.report('partial', `${main}按假设的凋亡爆发合计计算，模组每跳 ${decay.base.value} 点元素伤害，共 ${decay.trigger.count} 跳。未爆发时对应跳数填 0。`);
  }
  if (ctx.operator.id === 'char_1044_hsgma2') {
    const counter = ctx.intrinsic.damageComponents.find(item => item.id === 'astx-counter');
    if (!counter) return ctx.report('partial', unit === 'impact' ? '按当前目标受击一次计算技能反伤。' : '按单个目标的所选攻击段计算。');
    const detail = unit === 'impact' ? '技能与模组反伤分别结算' :
      ctx.skill.id === 'sk3' ? '每次普攻命中附加 10% 攻击力法伤，反伤独立结算' : '按三连击与模组受击反伤结算';
    return ctx.report('partial', `${detail}。按受击 ${counter.trigger.count} 次估算。`,
      ctx.skill.id === 'sk2' ? ['AST-X 受击反伤按所填次数计入；投盾攻击是否触发普攻附伤存在不确定性，当前不计该普攻附伤。'] : []);
  }
  if (ctx.intrinsic.damageComponents.some(item => item.base.ref === 'defAfterReduce')) {
    return ctx.report('partial', `${sourcesPrefix(ctx)}按本次主击和附伤计算。`);
  }
  const scope = {
    body: '本体按单个目标的主击计算', tick: '按单个目标的单跳伤害计算',
    shot: '按单发主击计算', impact: '按指定主伤段计算',
  }[unit];
  return ctx.report('partial', `${sourcesPrefix(ctx)}${scope}。`, [...ctx.hints, talentModuleMissing(ctx, '天赋与模组效果按详情中列出的生效项计算')]);
}

function compositionCoverage(ctx) {
  const { state, operator, primaryRule, fields } = ctx;
  const composition = primaryRule?.data?.composition;
  const hit = state.skill.measure === 'hit';
  const parts = Array.isArray(composition?.parts) ? composition.parts : [];
  const normal = parts[0] ?? { name: '普通阶段', hits: 1 };
  const note = primaryRule?.note ? [primaryRule.note] : [];
  const combined = parts.map(part => part.name).filter(Boolean).join('与') || '各阶段';
  const source = sourcesPrefix(ctx);
  if (composition?.type === 'fixed') return fixedCompositionCoverage(ctx, composition, hit);
  if (composition?.timing === 'waves') {
    const repeatScale = Number.isFinite(composition.repeatScale) ? composition.repeatScale : 0.15;
    const repeatPct = Number((repeatScale * 100).toFixed(2));
    const frameText = parts.map(part => part.intervalFrames).filter(Number.isFinite).join('/') || '80/60';
    const firstWave = state.skill.firstHit === 'immediate'
      ? '立即首击，各阶段自段起点起算' : '首波在各阶段一个周期后';
    const waveAssumption = '首波时点与过载时重新计时为假设（固定 30 帧/秒）';
    if (hit) {
      const typeText = fields?.damageType === 'elemental' ? '元素' : '法术';
      return ctx.report('partial',
        `${source}按${normal.name}单波首次主击计算（${frameText} 帧，${firstWave}，当前${typeText}，按技能攻击倍率）。`,
        [...note, waveAssumption]);
    }
    return ctx.report('partial',
      `${source}按${combined}估算整窗：${firstWave}，${frameText} 帧一波（固定 30 帧/秒，不受攻速与帧率影响）；每波首次主击与同波后续 ${repeatPct}% 分别结算，可调波数。`,
      [...note, `${waveAssumption}；停攻期间按零随击附伤计算，足迹等整窗独立次数按一次汇总。`]);
  }
  if (operator.id === 'char_1035_wisdel') {
    if (hit) {
      return ctx.report('partial',
        `按${normal.name}单次主击计算（普通阶段每轮 ${normal.hits ?? 1} 发）。`,
        note);
    }
    return ctx.report('partial',
      `${source}按${combined}估算整窗：过载阶段每轮固定 4 发、单目标四发全中，仅改变主击倍率；每发余震暂沿用好礼×50%，每次余震 15% 残影爆炸。`,
      [...note, '按当前目标结算主击、余震与残影爆炸。']);
  }
  if (operator.id === 'char_4039_horn') {
    if (hit) {
      return ctx.report('partial',
        `按${normal.name}（原 12 秒，过载前）的单次主击计算，按普通阶段加成结算。`,
        note);
    }
    return ctx.report('partial',
      `${source}按原 12 秒普通阶段接续过载阶段结算：过载阶段替换攻击加成；窗口缩短时按缩短后的时长结算。`,
      note);
  }
  const hitsChange = parts.some(part => part.hits !== normal.hits);
  if (hit) {
    return ctx.report('partial',
      `按${normal.name}（过载前）的单次主击计算。`,
      note);
  }
  return ctx.report('partial',
    `${source}按${combined}连续结算：过载阶段替换攻击加成${hitsChange ? '与段数' : ''}；窗口缩短时按缩短后的时长结算。`,
    note);
}

const FIXED_TYPE_LABELS = { physical: '物理', arts: '法术', true: '真实', elemental: '元素' };
const fixedTypeLabel = part => FIXED_TYPE_LABELS[part?.damageType] ?? '伤害';

function fixedHitCoverage(ctx) {
  const selected = {
    'char_4082_qiubai:sk2': '按开场法击计算',
    'char_1050_chen3:sk2': '按开场十连斩计算',
    'char_4247_oxi:sk2': '按阻挡普攻和原附伤计算',
  }[ctx.key];
  const scope = selected ?? {
    body: '本体按单个目标的主击计算', tick: '按单个目标的单跳伤害计算',
    shot: '按单发主击计算', impact: '按指定主伤段计算',
  }[ctx.unit] ?? '本体按单个目标的主击计算';
  return ctx.report('partial', `${sourcesPrefix(ctx)}${scope}。`,
    [...ctx.hints, talentModuleMissing(ctx, '天赋与模组效果按详情中列出的生效项计算')]);
}

function fixedWindowSeconds(ctx, nominal) {
  const raw = Number(ctx.state?.skill?.windowDuration);
  const requested = Number.isFinite(raw) && raw > 0 ? raw : nominal;
  return { requested, seconds: Math.min(requested, nominal) };
}

function fixedCompositionCoverage(ctx, composition, hit) {
  if (hit) return fixedHitCoverage(ctx);
  const parts = Array.isArray(composition.parts) ? composition.parts : [];
  const part = id => parts.find(item => item.id === id);
  const duration = Number.isFinite(composition.duration) ? composition.duration : null;
  if (ctx.key === 'char_4082_qiubai:sk2') {
    const open = part('open');
    const win = part('window');
    const end = part('end');
    const nominal = duration ?? 5;
    const { requested, seconds } = fixedWindowSeconds(ctx, nominal);
    const windowDetail = seconds !== nominal
      ? `，实际按所填 ${seconds} 秒`
      : requested > nominal ? `，实际按标称上限 ${nominal} 秒` : '';
    const at = Number.isFinite(end?.at) ? end.at : 4.88;
    const atk = Number.isFinite(win?.atk) ? `（当前档 +${win.atk}%）` : '';
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}按固定分段估算（技能标称 ${nominal} 秒窗口${windowDetail}）：${open?.name ?? '开场法击'}（法术、单次，开场不吃后续加攻）、${win?.name ?? '持续普攻'}（物理、持续 ${seconds} 秒${atk}，按近身）与${end?.name ?? '收尾物击'}（物理、${at} 秒单次）分别独立扣防/扣抗；实际窗口超过 ${at} 秒时，收尾物击按 ${at} 秒单次计入，按当前假设末击仍吃技能加攻；入隙等随击附伤随中段普攻触发。`,
      [`假设收尾在第 ${at} 秒命中，按持续攻击同一目标计算。`]);
  }
  if (ctx.key === 'char_1050_chen3:sk2') {
    const open = part('open');
    const win = part('window');
    const nominal = duration ?? 6;
    const { requested, seconds } = fixedWindowSeconds(ctx, nominal);
    const windowDetail = seconds !== nominal
      ? `，实际按所填 ${seconds} 秒`
      : requested > nominal ? `，实际按标称上限 ${nominal} 秒` : '';
    const hits = Number.isFinite(open?.hits) ? open.hits : 10;
    const atk = Number.isFinite(win?.atk) ? `按当前等级技能加攻 ${win.atk}%` : '按当前等级技能加攻';
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}按固定分段估算（技能标称 ${nominal} 秒窗口，自移动后开始计时${windowDetail}）：${open?.name ?? '十连斩'}（法术 ${hits} 段、单次，开场不吃后续加攻）与${win?.name ?? '移动后普攻'}（法术、${seconds} 秒，${atk}）分别独立扣抗；沿用法术档，弱点伤害类型在目标防御与法抗变化时按固定法术档处理。默认同一目标存活、移动后可持续攻击。`,
      ['假设同一目标持续存活，计入开场十连斩与移动后对该目标的持续普攻。']);
  }
  if (ctx.key === 'char_4247_oxi:sk2') {
    const open = part('open');
    const win = part('window');
    const nominal = duration ?? 5;
    const { requested, seconds } = fixedWindowSeconds(ctx, nominal);
    const windowNote = seconds === nominal && requested <= nominal
      ? `实际窗口默认 ${nominal} 秒`
      : seconds === nominal ? `实际窗口按默认上限 ${nominal} 秒` : `实际窗口 ${seconds} 秒，默认 ${nominal} 秒`;
    const perPct = Number.isFinite(win?.atk) ? win.atk : null;
    const per = perPct != null ? `（每层 +${perPct}%）` : '';
    const layers = count => `${count} 层${perPct != null ? `（+${perPct * count}%）` : ''}`;
    const full = ctx.assumptions.some(item => item.input?.key === 'char_4247_oxi:skill:sk2:maxStacks');
    const layerText = full
      ? `满层开关开启：反击段 ${layers(4)}、普攻段 ${layers(5)}`
      : `满层开关关闭：反击段 ${layers(0)}、普攻段 ${layers(1)}`;
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}按固定分段估算（${windowNote}）：${open?.name ?? '受击反击'}（法术、单次，开场不吃后续叠层加攻）与${win?.name ?? '阻挡普攻'}（法术、${seconds} 秒，按所选叠层）分别独立扣抗；满层开关两段共用${per}，${layerText}，按先反击后叠层的假设结算，整窗开场计一次反击；足迹按所填有效跳数整窗计一次、按普攻段攻击力计算，层数与足迹按固定状态估算。`,
      ['假设先反击后叠层，后续效果持续 5 秒。按所填状态计算对单个目标的伤害。']);
  }
  const detail = parts.map(item => {
    const span = Number.isFinite(item.duration) ? ` ${item.duration} 秒`
      : item.id === 'window' && duration != null ? ` ${duration} 秒` : '';
    const at = Number.isFinite(item.at) ? ` ${item.at} 秒时` : '';
    return `${item.name ?? item.id}（${fixedTypeLabel(item)}${span}${at}，独立结算）`;
  }).join('、') || '各段';
  return ctx.report('partial', `${sourcesPrefix(ctx)}按固定分段估算：${detail}；各段分别独立结算。`, ctx.hints);
}

const HSGMA2_DEFAULT_NOTE = '默认按自然结束计算，按关闭前二连击窗口结算二连击。';
function hsgma2S3Coverage(ctx, composition, burning, missing) {
  const astx = ctx.mod === 'AST-X' ? 'AST-X 攻击附伤按命中计入，受击反伤整窗按一次汇总。' : '';
  if (ctx.state.skill.measure === 'hit') {
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}单击按关闭前的本体法术二连击计算。${astx}${burning}`, missing);
  }
  const closeAt = conditionInputLayers(HSGMA2_S3_CLOSE_AT, null, ctx.state?.talentInputs?.[HSGMA2_S3_CLOSE_AT.key]);
  const rawWindow = Number(ctx.state?.skill?.windowDuration);
  const windowSeconds = Number.isFinite(rawWindow) && rawWindow > 0
    ? rawWindow : (Number.isFinite(composition.duration) ? composition.duration : 32);
  const after = Array.isArray(composition.parts) ? composition.parts.find(item => item.id === 'after') : null;
  const afterDuration = Number.isFinite(after?.duration) ? after.duration : 11;
  if (closeAt < 32 && windowSeconds >= closeAt) {
    const total = Number((closeAt + afterDuration).toFixed(10));
    return ctx.report('partial',
      `${sourcesPrefix(ctx)}按主动关闭时点 ${closeAt} 秒拆分：关闭前 ${closeAt} 秒本体法术二连击 + 关闭后 ${afterDuration} 秒本体法术四连击（合计 ${total} 秒，含四连击并与前段相加），两段分别独立结算法抗、保底与限伤；所选窗口 ${windowSeconds} 秒不小于关闭时点，原窗口代表关闭前观测上限；关闭后攻击间隔重新起算为假设。${astx}${burning}`,
      missing);
  }
  const note = closeAt < 32
    ? `所选窗口 ${windowSeconds} 秒短于关闭时点 ${closeAt} 秒，按原窗口计算关闭前二连击；关闭后 ${afterDuration} 秒四连击在关闭时点落入所选窗口时分段结算。`
    : HSGMA2_DEFAULT_NOTE;
  return ctx.report('partial', `${sourcesPrefix(ctx)}${note}${astx}${burning}`, missing);
}

function droneScenariosCoverage(ctx) {
  const { state, droneRule, panel } = ctx;
  const bodyWindow = ctx.fields.measure === 'window' && state.skill.measure === 'window';
  if ((!bodyWindow && state.skill.measure !== 'hit') || state.skill.damageType !== 'arts' || Number(state.skill.hitsPerAttack) !== 1
      || (!droneRule.data.body && (Number(state.skill.attackScale) !== 1 || Number(state.skill.flatDamage) !== 0 || Number(state.skill.selfDamageScale) !== 1))) {
    return {
      status: 'unsupported', label: '仅支持法术单击', manual: true,
      reason: '按普通法术单击计算；三技能单元倍率由模组确定，窗口需选择对应计算方式。', missing: [],
    };
  }
  const scope = bodyWindow ? '澄闪本体连续法术攻击按窗口合计。'
    : droneRule.data.body ? '按澄闪本体法术一击计算。'
    : `本体停攻，按一个浮游单元对新目标未自爆时的首击（${droneProfile(droneRule, panel.module?.type).initial}%）计算。`;
  if (!ctx.level.duration) return ctx.report('partial', scope + sourcesPrefix(ctx), ['浮游单元自爆参考值按首轮计算。']);
  const detail = ctx.manual ? '' : '浮游单元自爆与普通攻击的并存关系、重锁时机存在不确定性，当前按单元首轮情景估算。';
  return ctx.report('partial', scope + sourcesPrefix(ctx) + detail);
}

function droneVolleyCoverage(ctx) {
  if (ctx.state.skill.measure !== 'hit') return ctx.block('神工意匠按一次强化计算，连续触发需选择窗口计算。');
  return ctx.report('partial', `${sourcesPrefix(ctx)}按本体一次触发结算。`,
    [ctx.manual ? '手动参数按本体单次触发计算；单元协同按新目标情景计入参考值。' : '单元协同按新目标情景计入参考值，主结果按本体单次触发计算。']);
}

function droneCoverage(ctx) {
  const { state, droneRule, panel, operator, proc } = ctx;
  if (Number(state.skill.hitsPerAttack) !== 1) return ctx.block('浮游单元按本体每轮一次攻击协同；手动多段按本体计算。');
  const profile = droneProfile(droneRule, panel.module?.type);
  const scope = state.skill.measure === 'hit'
    ? '单次命中按本体计算，浮游单元按新目标情景计入参考估算。'
    : '主结果按本体计算；浮游单元按同一新目标全程在场、与本体同轮命中估算，计入参考值。';
  const missing = ['按本体从开技起持续攻击同一目标计算，外部附伤由本体触发。'];
  if (DATA.droneLockedNotes[operator.id] && profile.locked) missing.push(DATA.droneLockedNotes[operator.id]);
  const procText = proc?.includeUnit
    ? Number.isFinite(proc.chance)
      ? `单元估算含同一天赋 ${Number((proc.chance * 100).toFixed(4))}% 概率 ×${proc.scale} 的期望，作为参考值。`
      : '单元估算按同一天赋概率取期望，作为参考值。'
    : '';
  return ctx.report('partial', `${sourcesPrefix(ctx)}${procText}${profile.count} 个浮游单元，各从 ${profile.initial}% 开始，每轮增加 ${profile.step} 个百分点，上限 ${profile.cap}%。${scope}`, missing);
}

function scatterCoverage(ctx) {
  const all = Boolean(ctx.traitAttack?.baseScale);
  const scale = scatterScale(ctx.traitAttack, ctx.panel.module?.type) * 100;
  return ctx.report('partial', `${sourcesPrefix(ctx)}${all ? `本技能全范围应用特性倍率 ${scale}%。` : '二连击逐段扣防，按目标不在前排估算。'}`,
    all ? [] : ['目标位置按不在正前一排的假设处理。']);
}

function shockCoverage(ctx) {
  const { state, skill, panel, traitAttack } = ctx;
  if (skill.id === 'sk1' && state.skill.measure !== 'hit') return ctx.block('下次攻击的法术追加按一次触发计算。');
  const count = shockCount(traitAttack, panel.module?.type);
  return ctx.report('partial', `${sourcesPrefix(ctx)}按同一地面目标承受主击、${count} 次半倍率余震${skill.id === 'sk1' ? '和一次法术追加' : ''}，逐段扣抗。`,
    ['余震按同轮归集，外部附伤按主击触发。']);
}

function nextHitCoverage(ctx) {
  const { state, key, operator, hasModule, panel } = ctx;
  if (state.skill.measure !== 'hit') return ctx.block('下次攻击强化按一次触发计算。');
  const omission = DATA.strikeOmissions[key] ?? DATA.nextHitByOperator[operator.id];
  const missing = omission ? [omission] : [];
  if (hasModule && !ctx.sources) {
    missing.push(panel.module.type === 'HOK-X' ? 'HOK-X 拖拽法术伤害按失衡移动距离变化，本次按技能主击与当前面板估算。' : modulePanelHint(operator, '模组面板已计入，特性与天赋强化按详情中列出的生效项计算'));
  }
  return ctx.report('partial', `${sourcesPrefix(ctx)}按下次攻击一次触发对单个目标的 ${state.skill.hitsPerAttack} 段主击计算。`, missing);
}

function fixedWindowCoverage(ctx) {
  const next = ctx.template === SKILL_TEMPLATE.healingStrike;
  if (next && ctx.state.skill.measure === 'window') return ctx.block('下次攻击按一次强化计算。');
  const special = skillSpecialCase(ctx.key);
  if (special?.coverage) return special.coverage(ctx);
  const omission = DATA.fixedWindowOmissions[ctx.operator.id];
  if (ctx.operator.id === 'char_136_hsguma' && ctx.mod === 'PRO-Y' && ctx.panel.moduleStage >= 2) {
    return ctx.report('partial', `${sourcesPrefix(ctx)}按当前抵挡加攻状态计算单个目标的攻击，抵挡时机按所选状态固定。`, omission ? [omission] : []);
  }
  const reason = ctx.branch === '咒愈师' ? '按咒愈师的法术攻击结算。' : '按技能期间对单个目标的普通攻击计算。';
  return ctx.report('partial', `${next ? '按一次触发计算。' : ''}${reason}`,
    [...(omission ? [omission] : []), ...(ctx.hasModule ? [modulePanelHint(ctx.operator, '模组面板已计入，特性与天赋强化按详情中列出的生效项计算')] : [])]);
}

function periodicCoverage(ctx) {
  if (ctx.state.skill.measure !== 'hit') return ctx.block('周期伤害按固定跳数结算；手动窗口按普通攻击计算。');
  const omission = DATA.periodicOmissions[ctx.operator.id];
  if (ctx.ammo) return ctx.report('partial', `按全程链接、每秒 1 次估算，${ctx.ammo.rounds} 秒共 ${ctx.ammo.rounds} 跳；发射叉枪按该跳数计入。`,
    [...(omission ? [omission] : []), '首跳时点按等间隔每秒 1 跳估算。']);
  return ctx.report('partial', `按每秒一次的单跳伤害计算；标称持续 ${ctx.periodic.duration} 秒，首跳时点按等间隔估算。`,
    ['外部附伤按技能单跳触发计算。', ...(omission ? [omission] : []), ...(ctx.hasModule ? [modulePanelHint(ctx.operator, '模组面板已计入，特性与天赋强化按详情中列出的生效项计算')] : [])]);
}

function followCoverage(ctx) {
  if (ctx.state.skill.measure !== 'hit') return ctx.block('下次攻击及其后续伤害按单次触发计算。');
  const times = ctx.segments[1].hits;
  const missing = ['外部随击附伤按主击触发计算'];
  if (DATA.followOmissions[ctx.operator.id]) missing.push(DATA.followOmissions[ctx.operator.id]);
  if (ctx.hasModule) missing.push(modulePanelHint(ctx.operator, '模组面板已计入，特性与天赋强化按详情中列出的生效项计算'));
  const suffix = times === 1 ? '一次额外法术伤害' : `每秒一次、完整 ${times} 秒的法术持续伤害（按 ${times} 跳估算）`;
  return ctx.report('partial', `按一次主击和${suffix}计算。`, missing);
}

function progressionCoverage(ctx) {
  const [method, omission] = DATA.progression[ctx.operator.id];
  const detail = ctx.state.skill.measure === 'hit' ? '按初始状态单次命中计算。' : `${method}，按同一目标持续在场估算。`;
  return ctx.report('partial', `${ctx.proc ? `已计入${ctx.sources}。` : ''}${detail}`,
    [omission, ...(ctx.hasModule && !ctx.proc ? [modulePanelHint(ctx.operator, '模组面板已计入，特性与天赋强化按详情中列出的生效项计算')] : [])]);
}

function burstCoverage(ctx) {
  if (ctx.state.skill.measure !== 'hit') return ctx.block('独立释放按一次触发计算。');
  const omission = DATA.burstOmissions[ctx.operator.id];
  const missing = omission ? [omission] : [];
  if (ctx.hasModule) {
    missing.push(ctx.panel.module.type === 'HOK-X' ? 'HOK-X 拖拽法术伤害按失衡移动距离变化，本次按技能主击与当前面板估算。' : modulePanelHint(ctx.operator, '模组面板已计入，特性与天赋强化按详情中列出的生效项计算'));
  }
  return ctx.report('partial', `按一次触发命中单个目标计算，独立结算 ${ctx.state.skill.hitsPerAttack} 段。`, missing);
}

function ammoCoverage(ctx) {
  if (ctx.state.skill.measure !== 'hit') return ctx.block('弹药按单次触发计算；手动窗口按主击计算。');
  const missing = [];
  if (DATA.ammoNotes[ctx.operator.id]) missing.push(DATA.ammoNotes[ctx.operator.id]);
  if (ctx.ammo.extra) missing.push(`按延迟爆炸也命中同一目标计算，随击附伤由箭矢触发；${ctx.operator.stars === 5 ? '按所选条件计入对萨卡兹的天赋倍率' : '按常规天赋倍率计算'}`);
  if (ctx.hasModule) missing.push(modulePanelHint(ctx.operator, '模组面板已计入，特性与天赋强化按详情中列出的生效项计算'));
  const assumedRounds = ctx.assumptions?.find(item => Number.isFinite(item.rounds) && item.rounds > 0)?.rounds;
  const baseRounds = assumedRounds ?? ctx.ammo.rounds;
  const ammoText = ctx.ammo.ammoPerRound
    ? `基础 ${ctx.ammo.ammoCount} 发弹药、每次攻击消耗 ${ctx.ammo.ammoPerRound} 发（${ctx.ammo.rounds} 次攻击）`
    : `基础 ${ctx.ammo.rounds} 发弹药、每轮消耗 1 发`;
  const adjustment = ammoTalentRounds(ctx.operator.id, ctx.skill.id, ctx.panel);
  const expected = adjustment ? baseRounds * adjustment.multiplier : baseRounds;
  const expectedText = adjustment
    ? `；${adjustment.name}期望攻击次数 ${baseRounds} ÷ (1 − ${Number((adjustment.probability * 100).toFixed(2))}%) = ${Number(expected.toFixed(4))} 次`
    : '';
  const scatter = ctx.primaryRule?.profile?.kind === 'scatter'
    ? `；全范围散射特性 ${ctx.primaryRule.profile.values[ctx.mod ?? 'none'] ?? 150}%` : '';
  return ctx.report('partial', `按${ammoText}、单个目标全部命中估算${expectedText}${scatter}，全程打满，结果按整匣伤害汇总。`, missing);
}

function barrageCoverage(ctx) {
  if (ctx.state.skill.measure !== 'hit') return ctx.block('连续斩击按一次释放计算。');
  return ctx.report('partial', `${sourcesPrefix(ctx)}按同一地面目标始终可选、${ctx.state.skill.hitsPerAttack} 次斩击全部命中估算，每段单独扣防。`,
    ['按同一地面目标全程可选、技能持续期间全部斩击命中估算；击杀、转移与回转按不触发处理。']);
}

function sequenceCoverage(ctx) {
  if (ctx.state.skill.measure !== 'hit') return ctx.block('瞬发技能按单次释放计算；手动窗口按首段参数计算。');
  const order = DATA.sequenceOrder[ctx.operator.id] ?? DATA.sequenceOrder.default;
  const note = ctx.manual ? '手填类型、倍率和段数用于首组，末段按技能原值计算。' : order;
  return ctx.report('partial', `${sourcesPrefix(ctx)}按单个目标存活且全段命中计算，${note}。`,
    ['外部随击附伤按首组主命中触发计算。']);
}

function strikeCoverage(ctx) {
  const omission = DATA.strikeOmissions[ctx.key];
  const missing = omission ? [omission] : ctx.sources ? [] : ['天赋按详情中列出的生效项计算'];
  if (ctx.hasModule && !ctx.sources) missing.push(modulePanelHint(ctx.operator, '模组面板已计入，特性与天赋强化按详情中列出的生效项计算'));
  if (ctx.state.skill.measure === 'window' && !ctx.simulation) return ctx.block('下次攻击强化按一次触发计算，持续窗口需选择对应计算方式。');
  return ctx.report('partial', `${sourcesPrefix(ctx)}按一次触发对单个目标的 ${ctx.state.skill.hitsPerAttack} 段主伤计算。`, missing);
}

const hooks = {
  ...simple,
  [SKILL_TEMPLATE.primary]: primaryCoverage,
  [SKILL_TEMPLATE.droneScenarios]: droneScenariosCoverage,
  [SKILL_TEMPLATE.droneVolley]: droneVolleyCoverage,
  [SKILL_TEMPLATE.drone]: droneCoverage,
  [SKILL_TEMPLATE.scatter]: scatterCoverage,
  [SKILL_TEMPLATE.shock]: shockCoverage,
  [SKILL_TEMPLATE.nextHit]: nextHitCoverage,
  [SKILL_TEMPLATE.fixedWindow]: fixedWindowCoverage,
  [SKILL_TEMPLATE.healingStrike]: fixedWindowCoverage,
  [SKILL_TEMPLATE.periodic]: periodicCoverage,
  [SKILL_TEMPLATE.follow]: followCoverage,
  [SKILL_TEMPLATE.progression]: progressionCoverage,
  [SKILL_TEMPLATE.burst]: burstCoverage,
  [SKILL_TEMPLATE.ammo]: ammoCoverage,
  [SKILL_TEMPLATE.barrage]: barrageCoverage,
  [SKILL_TEMPLATE.sequence]: sequenceCoverage,
  [SKILL_TEMPLATE.strike]: strikeCoverage,
  [SKILL_TEMPLATE.volley]: strikeCoverage,
};

export function decorateSkillCoverage(builder) {
  for (const [id, coverage] of Object.entries(hooks)) builder.decorate(id, { coverage });

  builder.decorate(SKILL_TEMPLATE.zero, {
    coverage(ctx) {
      const decay = ctx.intrinsic.damageComponents.find(item => item.id === 'rity-apoptosis');
      if (ctx.key === 'char_245_cello:sk3' && decay) {
        const detail = `停止攻击，按精神逆构的凋亡爆发附伤计算：三技能强化后每跳基础 ${decay.base.value} 点元素伤害，共 ${decay.trigger.count} 跳。`;
        return {
          status: 'partial', label: '部分伤害估算', manual: false, independentOnly: true, reason: detail,
          missing: ctx.intrinsic.missing,
          evidenceIds: [`prts:${ctx.zero.revision}:${ctx.key}:${ctx.level.level}:${ctx.zero.kind}`],
        };
      }
      const reason = DATA.zeroReasons[ctx.zero.kind];
      if (ctx.simulation) return ctx.report('zero', reason);
      return {
        status: 'zero', label: '直接伤害 0', manual: ctx.manual, reason, missing: [],
        evidenceIds: [`prts:${ctx.zero.revision}:${ctx.key}:${ctx.level.level}:${ctx.zero.kind}`],
      };
    },
  });
}
