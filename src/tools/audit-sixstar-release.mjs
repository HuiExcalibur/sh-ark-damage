import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { loadDataPackageSync } from './node-data.mjs';
import { writeReport } from './write-report.mjs';
import { PRTS_OPERATORS, getSkill } from '../runtime/data/prts-dataset.js';
import { APP_VERSION, DATASET_VERSION } from '../runtime/data/versions.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection } from '../runtime/state/defaults.js';
import { calculate } from '../runtime/application/calculate.js';
import { needsSkillTimeInput } from '../runtime/application/skill-output-status.js';
import { standardAdapter } from '../runtime/adapters/standard.js';
import { skillRule } from '../runtime/mechanics/skills.js';
import { skillOutputSingleReleaseRule } from '../runtime/mechanics/rules/skill-output.js';
import { skillAttackReference } from '../runtime/mechanics/rules/skill-reference.js';
import { PRTS_INTRINSICS } from './source/prts-intrinsics.js';

loadDataPackageSync();
const file = name => new URL(`../../reports/${name}`, import.meta.url);
const read = async name => JSON.parse(await readFile(file(name), 'utf8'));
const zeroBaseline = JSON.parse(await readFile(new URL('./sixstar-zero-baseline.json', import.meta.url), 'utf8'));
const zeroSourceDataset = zeroBaseline.dataset;
const currentRules = JSON.parse(await readFile(new URL(`../../data/versions/${DATASET_VERSION}/skill-rules.json`, import.meta.url), 'utf8'));
const scope = await read('sixstar-scope.json');
assert.equal(scope.dataset, DATASET_VERSION);
const talents = (await read('talent-coverage.json')).rows;
const types = new Map((await read('mechanic-coverage.json')).map(row => [row.key, row.status]));
const operators = PRTS_OPERATORS.filter(operator => operator.stars === 6);
// 保留 3.4 基线，完成的窗口仍可按原技能标识追溯。
const reviewedDurations = new Map([
  ['char_1020_reed2:sk2', '法术主击与地面火球有效命中分别计数'],
  ['char_1020_reed2:sk3', '灼痕持续法伤按有效跳数，排除击倒溅射'],
  ['char_4082_qiubai:sk3', '每轮攻击后叠加攻速，主击和入隙各自扣抗'],
  ['char_4082_qiubai:sk2', '5 秒按开场法击、持续普攻、收尾物击固定分段；开场与收尾为独立单次、时间未知不触发随击附伤，持续普攻按近身 39 帧、首击在间隔后、窗口左闭右开，专三 3 轮；收尾在 4.88 秒且仅实际窗超过 4.88 秒计，假设末击仍吃加攻，入隙等随击只在中段，按贴近地面、无特性衰减，均为假设'],
  ['char_1029_yato2:sk1', '每 4 个攻击间隔按 2/2/4/2 段循环，42 间隔 104 段，立即 108 段；EXE-Y 逐层叠层暂缺'],
  ['char_4087_ines:sk3', '非首次部署，按固定偷攻状态，回收路径至多命中目标一次'],
  ['char_4027_heyak:sk2', '同一目标每轮全部九发，分别扣抗'],
  ['char_4027_heyak:sk3', '按所选行程增幅固定，每轮仅算一股旋风'],
  ['char_4064_mlynar:sk1', '按满蓄力固定，受击反伤单列'],
  ['char_4064_mlynar:sk2', '满蓄力，间隔加 0.3 秒，每轮两击独立扣防'],
  ['char_4064_mlynar:sk3', '满蓄力且未击倒，主击与光环真伤分别结算'],
  ['char_4072_ironmn:sk1', '只计作用于白铁自身的装置增益'],
  ['char_427_vigil:sk3', '自身每轮三击，狼群阻挡时分别计算附加法伤'],
  ['char_4065_judge:sk2', '停止攻击，每秒一跳共 20 跳，屏障反击按次数单列'],
  ['char_1028_texas2:sk1', '本体物理攻击与有效法伤跳数分开，不重复叠毒'],
  ['char_1028_texas2:sk2', '落地命中时按全程减抗，法术二连击'],
  ['char_1028_texas2:sk3', '物理主击、落地两段法伤、每秒剑雨独立结算'],
  ['char_1014_nearl2:sk3', '自身或耀阳阻挡时本体真伤，不计耀阳独立伤害'],
  ['char_206_gnosis:sk3', '固定寒冷状态，冻结且成功引爆时只在结束另计一击'],
  ['char_377_gdglow:sk1', '25 秒本体攻击，浮游单元只列首轮情景'],
  ['char_377_gdglow:sk3', '本体停攻，保留单元首轮参考，不推算整段'],
  ['char_1023_ghost2:sk3', '固定生命比例条件，间隔加 1 秒，主击和追击分别扣防'],
  ['char_293_thorns:sk2', '停止主动攻击，按有效反击次数与独立毒伤跳数结算'],
  ['char_293_thorns:sk3', '当前包满收益默认第二次及以后开启（持续无限，永续稳定 DPS，不采用观察窗），关闭按首次 30 秒；神经腐蚀按每秒 1 跳计入稳定 DPS；默认条件登记，非实测'],
  ['char_485_pallas:sk2', '自身精力充沛与未阻挡条件按选定状态固定'],
  ['char_485_pallas:sk3', '祝福归属固定，自身精力充沛加攻取最高'],
  ['char_2023_ling:sk1', '只计本体加攻加速后的法术主击'],
  ['char_2023_ling:sk3', '本体主击另加归令的地面法伤，默认每 0.5 秒一跳'],
  ['char_474_glady:sk2', '同一目标，攻击间隔增加 50%'],
  ['char_474_glady:sk3', '技能 8 秒，龙卷风 9 秒，每 1.5 秒一跳，最后拖拽不计'],
  ['char_1012_skadi2:sk3', '自身范围内每秒一跳，海嗣不并入'],
  ['char_426_billro:sk2', '蓄力增加攻击力，两种状态共用缩短的间隔'],
  ['char_479_sleach:sk3', '全程停攻，约 1 秒后落旗一次，先脆弱后伤害'],
  ['char_017_huang:sk3', '第 1 至 8 秒分别切割，第 9 秒满加攻爆炸，按整秒取样'],
  ['char_423_blemsh:sk2', '按选定沉睡状态固定，仅算本体主击'],
  ['char_423_blemsh:sk3', '每轮物理主击与法术附伤，仁慈对附伤待核'],
  ['char_311_mudrok:sk3', '前 10 秒无法行动，醒后 20 秒间隔缩短 30%'],
  ['char_391_rosmon:sk3', '阻挡地面目标，每轮主击与余震，装备减防可关闭'],
  ['char_332_archet:sk3', '每轮三击，分别扣防'],
  ['char_2015_dusk:sk3', '间隔延长 40%，仅计本体法术主击'],
  ['char_248_mgllan:sk1', '本体法术普攻，控制不计伤害'],
  ['char_248_mgllan:sk2', '本体加速法术攻击'],
  ['char_248_mgllan:sk3', '本体加攻法术攻击'],
  ['char_213_mostma:sk2', '未缴械，固定每秒 1 跳，按持续秒数估算'],
  ['char_197_poca:sk3', '全程链接，每秒 1 跳，发射不另加首击'],
  ['char_2014_nian:sk2', '停攻，按当前目标触发次数反伤，默认 1 次'],
  ['char_112_siege:sk3', '固定强化主击，间隔 +1 秒'],
  ['char_134_ifrit:sk3', '每秒 1 跳，整段 20 跳，首跳减抗顺序待核'],
  ['char_180_amgoat:sk1', '首次只加攻速，再次开启另加攻击力'],
  ['char_340_shwaz:sk2', '按固定减防状态逐轮取期望'],
  ['char_340_shwaz:sk3', '间隔 +0.4 秒，必触发破甲箭头'],
  ['char_188_helage:sk2', '固定损血比例，每轮二连击'],
  ['char_1019_siege2:sk3', '25 秒窗口本体真伤逐轮结算，间隔缩短 0.25 秒；不含黄金盟誓与战栗增伤'],
  ['char_1038_whitw2:sk2', '按等级持续时间计算本体法术窗口；不计浮游单元、索敌与恐惧'],
  ['char_1038_whitw2:sk3', '40 秒窗口本体法术主击；不计浮游单元与周围持续法伤'],
  ['char_1050_chen3:sk1', '18 秒窗口本体法术二连击；天赋加攻与攻速已计入，不重复列技能攻速'],
  ['char_1050_chen3:sk2', '6 秒按开场十连斩、移动后持续普攻固定分段；开场为独立单次、时间未知不触发随击附伤，持续普攻按 33 帧、首击在间隔后、窗口左闭右开，专三 5 轮；默认同一目标存活、移动后可继续攻击，6 秒不含斩击移动，不计动画与转移追加，均为假设'],
  ['char_245_cello:sk2', '20 秒窗口本体法术攻击，攻速按等级计入；不计凋亡损伤与额外目标'],
  ['char_4152_morphs:sk2', '按等级持续时间计算本体法术窗口；满 15 层天赋法穿计入，惊醒溅射待证'],
  ['char_4152_morphs:sk3', '按等级持续时间计算本体主击窗口；仅当前目标 230% 主击，不计溅射与卡尔顿'],
  ['char_4195_radian:sk1', '25 秒窗口仅计本体法术普攻；防御、屏障与召唤物不计'],
  ['char_4195_radian:sk2', '25 秒窗口本体加攻法术攻击；不计赛柯多弹道'],
  ['char_4195_radian:sk3', '30 秒窗口本体加攻法术攻击；35% 法术脆弱按条件计入，按项目维护口径于本次伤害前生效；不含协同'],
  ['char_4228_closur:sk3', '30 秒窗口本体物理主击，间隔缩短 0.5 秒；不计援军、迟钝与目标数增长'],
  ['char_2025_shu:sk3', '30 秒窗口本体物理攻击；播种地块我方加攻与攻速含自身按条件计入，天赋不重复'],
  ['char_4123_ela:sk2', '20 秒窗口本体主击，固定穿防与正中靶心期望按等级计入；不计陷阱与其他目标'],
  ['char_249_mlyss:sk2', '15 秒窗口本体物理单击；流形阻挡影响未建模，不计复制体与流形'],
  ['char_4011_lessng:sk2', '按等级持续时间计算本体二连击窗口；天赋加攻计入，不把第一天倍率当攻击倍率'],
  ['char_4011_lessng:sk3', '20 秒窗口本体物理主击，目标被阻挡用等级倍率、未阻挡 100%；不计解控自伤'],
  ['char_2026_yu:sk3', '按等级持续时间计算本体物理窗口；礼尚往来有效跳数独立结算，不含火墙灼燃'],
  ['char_4230_mcnist:sk3', '40 秒窗口本体十字星主击，间隔加 2.3 秒；弹道延迟未扣，天赋持续法伤独立按跳数'],
  ['char_450_necras:sk2', "12 秒每 0.5 秒单目标未中断标称 24 跳，有效跳数可调"],
  ['char_4229_aphris:sk2', "8 秒每 0.5 秒单目标连续覆盖标称 16 跳，有效跳数可调"],
  ['char_4010_etlchi:sk2', "停攻，12 秒每 0.5 秒单处血镰标称 24 跳，有效跳数可调"],
  ['char_4056_titi:sk2', "停攻，10/12/15 秒每秒 1 跳，按有效跳数汇总"],
  ['char_4202_haruka:sk3', "仅按有效浮空跳数，每秒 1 次，单次上限 4"],
  ['char_1051_headb2:sk2', '当前包满收益默认第二次及以后开启（攻击力加成翻倍、持续无限，永续稳定 DPS，不采用观察窗），关闭按首次 16 秒固定窗口；不计溅射与回费；默认条件登记，非实测'],
  ['char_4058_pepe:sk2', '18 秒固定窗口，攻速按 0–2 层后续叠加档位，默认满层；不计随机选敌与溅射'],
  ['char_4098_vvana:sk3', '首次 15 秒固定窗口二连击，间隔 +0.5 秒；后续三连击与 25 秒需新档位机制，未计入'],
  ['char_4246_dminon:sk2', '当前包满收益默认第二次及以后开启（攻速 +30、持续无限，永续稳定 DPS，不采用观察窗），关闭按首次 20 秒固定窗口；实质坍缩按每秒 1 跳计入稳定 DPS，此身为界离场单次伤害不计入；默认条件登记，非实测'],
  ['char_4037_demetr:sk2', '按等级持续时间固定窗口，攻速按等级，家族手段减防固定 8 层档；不逐击叠层'],
  ['char_4037_demetr:sk3', '按等级持续时间固定窗口，概率高倍率分支独立扣防取期望，家族手段减防按固定层数档'],
  ['char_4098_vvana:sk2', '按等级持续时间固定窗口，偷取攻速固定上限档；概率二连击未计入，现有概率分支无法分段结算'],
  ['char_1040_blaze2:sk2', '35 秒窗口本体法术主击与灼烧地段有效跳数分开结算；不计灼燃损伤与地段叠加'],
  ['char_1043_leizi2:sk3', '24 秒窗口本体物理主击；追责落雷独立，电流按有效覆盖跳数可填，默认 0'],
  ['char_2026_yu:sk2', '20 秒窗口本体法术普攻，开场加攻后一击独立结算；礼尚往来有效跳数独立'],
  ['char_4146_nymph:sk1', '20 秒窗口本体法术主击；爆发期额外元素段与失魂有效跳数分别结算'],
  ['char_4204_mantra:sk2', '25 秒窗口本体法术主击；爆发期元素段与噤声限域分别结算，不含跳跃目标'],
  ['char_4204_mantra:sk3', '40 秒窗口本体法术主击；麻痹溢出与噤声限域分别结算，不含第二目标'],
  ['char_4235_thumpy:sk2', '20 秒窗口本体物理普攻与强力胶有效跳数分别结算；不含其他干员侵蚀损伤'],
  ['char_4235_thumpy:sk3', '60 秒窗口本体物理主击与侵蚀爆发减防；传送带按有效覆盖跳数可填，默认 0，不含其他目标'],
  ['char_4088_hodrer:sk3', '70 秒窗口本体物理主击与每秒固定真实伤害有效跳数分别结算；不推算交战相位'],
  ['char_1502_crosly:sk3', "16 秒内按同一目标有效现身次数汇总，每次两段分别扣防；标记刷新与首发时点待核"],
  ['char_4134_cetsyr:sk2', "不普攻，按同一目标实际微尘碰撞次数结算真实伤害；不把 6 枚微尘当作固定命中"],
  ['char_4117_ray:sk3', "按实际攻击发数汇总，每发分别扣防；不推算装填与起手周期"],
  ['char_1048_orchd2:sk2', '4.2 秒仅起飞与降落动作时长，不按普攻间隔折算；默认 1 支箭加落地冲击一次，实际中箭数 1–12 可调'],
  ['char_4182_oblvns:sk3', '25 秒 39 帧 19 轮，主物理与随击法术各自按命中数扣防抗，不猜 +12 攻速'],
  ['char_4039_horn:sk3', '24 秒半程切换，普通与过载阶段分别结算；专三攻击 +70%/+140%，25 帧 14+14 轮，首击在间隔后，零防总伤 63378、DPS 2640.75'],
  ['char_1035_wisdel:sk2', '25 秒 42 帧连续计时，专三 8+9 轮共 44 次主击；过载每轮固定 4 发全中，余震暂沿用单发好礼 ×0.5 并标注，残影按每次余震 15% 期望'],
  ['char_4247_oxi:sk3', '36 秒半程切换，普通/过载阶段各 18 秒，固定 30 帧/秒基准按 80/60 帧周期分波；每波首次主击 100%、同波追加按 ×15% 单独结算，默认 6+8 波、立即首击 7+9 波；停攻不计随击附伤，足迹只计一次，窗口可切法术/元素且保留原单击'],
  ['char_1044_hsgma2:sk3', '32 秒默认 closeAt=32 自然结束、不用分段，保持未主动关闭的二连击，48 帧 19 轮；closeAt 可填 0–32 整数，仅小于 32 且窗口秒数不少于关闭时点时按关闭前 closeAt 秒二连击加关闭后 11 秒四连击固定分段结算，合计可超 32 秒，窗口为关闭前观测上限，关闭后重启间隔为假设；AST-X 攻击附伤按命中沿用，反伤按输入次数整窗计一次'],
  ['char_4058_pepe:sk3', '40 秒按 0 层固定档，技能攻击间隔 +0.2 秒（十档已核对），60 帧 19 轮；未计每击后叠攻与溅射'],
  ['char_4026_vulpis:sk3', '10 秒固定技能攻速 +0 档，不推算衰减，32 帧 9 轮'],
  ['char_4244_tocka:sk3', '20 秒不触发衰减加攻，技能攻速按十档 +50/+60/+70/+80，35 帧 17 轮；雪的印痕法伤按输入次数整窗计一次'],
  ['char_1050_chen3:sk3', '20 秒只计每轮 3 段主击，满收益 33 帧 18 轮；剑气生命比例及取高另缺，不称完整技能'],
  ['char_1015_aglna2:sk2', '22 秒假设计入 2.5 秒滑翔吟唱，默认有效攻击 19.5 秒（另计可手调 22 秒）；技能间隔加值按十档 -0.5/-0.5/-0.6/-0.6/-0.7/-0.7/-0.8/-0.8/-0.8/-0.8 秒，专三 21 帧 27 轮、按 22 秒另计 31 轮；保留轻目标条件附伤，DPS 按有效攻击窗，均为假设，不称实测或完整总伤'],
  ['char_4231_clemnt:sk2', '16 秒假设舱走满 3 格、速度 2、缴械 1.5 秒，默认有效攻击 14.5 秒可手改；固定攻速 +100、18 帧 24 轮，生死定夺按主击概率期望；不计漩涡、侵蚀与实际地形，DPS 按有效攻击窗，均为假设，不称实测或完整总伤'],
  ['char_4226_veen:sk2', '28 秒窗口间隔加值 -0.5，满收益维持当前等级满层固定档（可关至零层），不推弹道储能与逐击叠层；专三满 9 层 44 帧 19 轮、零层 75 帧 11 轮；战争技艺按所填跳数与层数整窗一次，DPS 按有效攻击窗，均为假设，不称实测或完整总伤'],
  ['char_4010_etlchi:sk3', '20 秒只打原敌人，攻速 +100、20 帧 29 轮；不经心烛，不计心烛保底与传伤；萃血按有效跳数整窗一次，DPS 按有效攻击窗，均为假设，不称实测或完整总伤'],
  ['char_1043_leizi2:sk2', '36 秒窗口默认 36 帧 29 轮，首击在攻击间隔后、窗口左闭右开；按现有勾选固定 0/25 层、满蓄力 +200% 可关闭，明断保留；满收益按全程固定参考，不模拟随机落雷与逐次叠层，追责按所填次数整窗只计一次'],
  ['char_4133_logos:sk2', '20 秒每 0.5 秒标称 40 跳，按输入有效跳数 0–40（默认 40）×本等级初始倍率单跳，专三 75%；剜魂具辞按条件保留，沿用过滤语汇演化；仅作固定初始倍率参考，未计锁定渐增、重锁、打断与首跳边界，不称实际完整总伤'],
]);
const unverifiedWindowReasons = new Map([
  ['char_426_billro:sk3', '21 秒渐变时点不明，仅满攻参考'],
  ['char_2012_typhon:sk2', '首开 20 秒未计，仅二次起稳定 DPS'],
]);
const rows = [];
let runs = 0;
// 当前包满收益默认变化：修正旧结算说明中容易误会成旧默认或观察窗总伤口径的文案。
const DEFAULT_CONDITION_FIXES = new Map([
  ['char_2012_typhon:sk2', [
    ['仅算一支箭命中，另一支箭按额外有效命中次数另计且不默认双箭同目标；不计首次增伤与天赋穿防。',
      '当前包满收益默认按第二次及以后无限形态（永续稳定 DPS，不采用观察窗）计算；每次攻击双箭，按单目标双箭全中假设默认额外计 1 支（旧版本包默认只计一支，可改 0）；不计首次增伤与天赋穿防。默认条件登记，非实测。'],
  ]],
  ['char_1051_headb2:sk2', [
    ['按首次开启的 16 秒固定窗口计算本体物理主击，计入万众巨潮攻击力加成；可勾选第二次及以后开启，使攻击力加成翻倍且持续时间无限，按所选窗口观察；不计周围溅射、防御、回费与其他目标。',
      '当前包满收益默认按第二次及以后开启（攻击力加成翻倍、持续无限，永续稳定 DPS，不采用观察窗），关闭按首次开启的 16 秒固定窗口计算本体物理主击，计入万众巨潮攻击力加成；不计周围溅射、防御、回费与其他目标。旧版本包默认首次；默认条件登记，非实测。'],
  ]],
  ['char_4246_dminon:sk2', [
    ['按首次开启的 20 秒固定窗口计算本体物理主击；实质坍缩有效跳数与此身为界离场法伤按独立次数各结算一次，不乘攻击轮数。可勾选第二次及以后开启使攻击速度 +30 且持续无限，按观察秒数修改窗口；不计无法闪避、晕眩与其他目标。',
      '当前包满收益默认按第二次及以后开启（攻击速度 +30、持续无限，永续稳定 DPS，不采用观察窗），关闭按首次开启的 20 秒固定窗口计算本体物理主击；实质坍缩按每秒 1 跳计入稳定 DPS，此身为界离场单次伤害不计入，不乘攻击轮数；不计无法闪避、晕眩与其他目标。旧版本包默认首次；默认条件登记，非实测。'],
    ['离场一次性法伤按独立触发次数结算，不乘攻击轮数；不计晕眩、国度消失时序与延迟伤害。',
      '永续稳定 DPS 不计此身为界离场单次伤害；旧观察窗汇总按独立触发次数计入，不乘攻击轮数，不计晕眩、国度消失时序与延迟伤害。'],
  ]],
  ['char_293_thorns:sk3', [
    ['首次持续 30 秒，二次起持续无限，默认观察 30 秒。按全窗有效跳数单独汇总神经腐蚀。',
      '当前包满收益默认按第二次及以后开启（持续无限，永续稳定 DPS，不采用观察窗），关闭按首次持续 30 秒；神经腐蚀按每秒 1 跳计入稳定 DPS。旧版本包口径保留在旧结算明细；默认条件登记，非实测。'],
  ]],
]);
function correctDefaultWording(key, result) {
  const fixes = DEFAULT_CONDITION_FIXES.get(key);
  if (!fixes || !result) return result;
  const fix = text => typeof text === 'string'
    ? fixes.reduce((value, [from, to]) => value.replaceAll(from, to), text)
    : text;
  return {
    ...result,
    reason: fix(result.reason),
    missing: Array.isArray(result.missing) ? result.missing.map(fix) : result.missing,
  };
}
function correctSingleReleaseWording(operatorId, skillId, result, rule) {
  const declaration = skillOutputSingleReleaseRule(operatorId, skillId);
  const previous = rule?.note, next = declaration?.note;
  if (typeof previous !== 'string' || !previous || typeof next !== 'string' || !next
      || previous === next) return result;
  const fix = text => text === previous ? next : text;
  return {
    ...result,
    reason: fix(result.reason),
    missing: Array.isArray(result.missing) ? result.missing.map(fix) : result.missing,
  };
}
function sample(state, defense = 0, resistance = 0, review, inspection) {
  const result = calculate({ ...state, enemy: { ...state.enemy, defense, resistance } },
    { adapter: standardAdapter, withBreakdown: false, trace: false });
  runs++;
  const metrics = result.summary;
  if (inspection) {
    inspection.skillOutput = result.skillOutput;
    inspection.summary = metrics;
  }
  if (review && metrics?.measure === 'window') {
    const { frames, fps, attackRounds, firstHit, windowDuration } = metrics;
    Object.assign(review, { frames, fps, attackRounds, firstHit, windowDuration, boundary: '左闭右开' });
    if (state.operator.id === 'char_1029_yato2' && state.skill.id === 'sk1') review.skillHits = metrics.hitCount;
    if (state.operator.id === 'char_4082_qiubai' && state.skill.id === 'sk3' && metrics.stages) {
      review.spans = metrics.stages.map(({ startFrame, frames, rounds }) => ({ startFrame, frames, rounds }));
    }
    if (metrics.parts) {
      const operator = PRTS_OPERATORS.find(item => item.id === state.operator.id);
      const composition = result.facts?.composition ?? (operator
        ? skillRule(operator, getSkill(operator, state.skill.id), state.skill.level)?.data?.composition
        : null);
      const waves = composition?.timing === 'waves';
      review.parts = metrics.parts.map(({ id, name, duration, attackRounds, hitCount, damageType }, index) => ({
        id, name, duration, attackRounds, hitCount, ...(damageType ? { damageType } : {}),
        ...(waves ? { frames: composition.parts[index]?.intervalFrames } : {}),
      }));
      if (waves) {
        review.fps = 30;
      }
    }
  }
  const damage = metrics ? metrics.totalDamage ?? metrics.scenarioDamage ?? metrics.castDamage ?? metrics.roundDamage : null;
  assert.ok(!metrics || Number.isFinite(damage), `${state.operator.id}:${state.skill.id}`);
  const baseUnit = !metrics ? (result.coverage.status === 'zero' ? '零直接伤害' : '待输入')
    : metrics.totalDamage != null ? '技能窗口' : metrics.scenarioDamage != null ? '本次场景'
    : state.skill.id === 'normal' ? '一次普攻' : metrics.tickOnly && !metrics.singleCast ? '单跳'
    : metrics.singleCast ? '一次释放' : '单轮/选段';
  const declaration = skillOutputSingleReleaseRule(state.operator.id, state.skill.id);
  const singleRelease = declaration && result.skillOutput?.type === 'single'
    && Number.isFinite(result.skillOutput.totalDamage)
    && result.skillOutput.totalDamage === damage
    && ['单轮/选段', '本次场景'].includes(baseUnit);
  const unit = singleRelease ? '一次释放' : baseUnit;
  return { status: result.coverage.status, damage, unit,
    ...(metrics?.castDamage != null ? { roundDamage: metrics.roundDamage, castRounds: metrics.castRounds } : {}),
    reason: result.coverage.reason, missing: result.coverage.missing, subject: result.facts.subject };
}
for (const operator of operators) {
  const source = PRTS_INTRINSICS.find(item => item.id === operator.id);
  assert.equal(source.source.revid, operator.source.revid);
  const moduleEvidence = operator.modules.map(module => {
    const entry = source.modules.find(item => item.type === module.type);
    return { type: module.type, trait: entry.trait?.text, upgrades: entry.talents.map(item => ({
      stage: item.stage, talent: item.targetTalent, text: item.text, potential: item.potential?.text,
    })) };
  });
  const base = setOperatorSelection(createInitialState(), operator.id);
  const skills = [];
  for (const skill of operator.skills.filter(item => item.id !== 'normal')) {
    const selected = setSkillSelection(base, skill.id);
    const levels = skill.levels.map(level => {
      const state = setSkillLevelSelection(selected, level.level);
      const result = sample(state);
      const target = sample(state, 500, 30);
      return { level: level.level, damage: result.damage, status: result.status, targetDamage: target.damage,
        ...(result.roundDamage != null ? { roundDamage: result.roundDamage, targetRoundDamage: target.roundDamage, castRounds: result.castRounds } : {}) };
    });
    const state = setSkillLevelSelection(selected, skill.levels.at(-1).level);
    const phase = reviewedDurations.get(`${operator.id}:${skill.id}`);
    const review = {};
    const inspection = {};
    const result = sample(state, 0, 0, phase ? review : null, inspection);
    const modules = operator.modules.map(module => ({
      type: module.type, name: module.name, traitStatus: types.get(module.type),
      stages: module.stages.map((stage, index) => {
        const value = sample(setModuleStageSelection(setModuleSelection(state, module.id), index + 1));
        return { damage: value.damage, status: value.status, missing: value.missing.filter(text => !result.missing.includes(text)) };
      }),
    }));
    const potentials = [2,3,4,5,6].map(rank => sample(setPotentialSelection(state, rank)).damage);
    const { desc: description, duration } = skill.levels.at(-1);
    const checks = [];
    if (result.status === 'input') checks.push('核对输入主体');
    if (result.status === 'zero') checks.push('复核零直接伤害');
    const rule = skillRule(operator, skill, state.skill.level);
    const reference = skillAttackReference(operator.id, skill.id);
    const declaredTimeInput = ['anchor', 'moving'].includes(reference?.kind);
    if (declaredTimeInput) {
      assert.equal(needsSkillTimeInput(inspection.skillOutput), true,
        `${operator.id}:${skill.id} 声明需有效攻击时间输入`);
    }
    const pendingTimeInput = declaredTimeInput && needsSkillTimeInput(inspection.skillOutput);
    if (['单轮/选段', '一次释放'].includes(result.unit) && !result.castRounds &&
        (['nextHit', 'strike', 'volley'].includes(rule?.kind) || /^(?:下次攻击|下一次攻击)/.test(description))) {
      result.unit = '下一击';
    } else if (result.unit === '单轮/选段') {
      if (rule?.kind === 'droneScenarios') result.unit = '浮游单元情景';
      else if (rule?.unit === 'shot') result.unit = '单发';
      else if (rule?.unit === 'impact') result.unit = '选定伤害段';
      else if (rule?.unit === 'body') result.unit = '单轮主击';
    }
    if (result.status === 'partial' && result.unit !== '技能窗口') {
      const ammo = description.match(/(?:装有|拥有)(\d+)(?:发|枚)|弹药量为(\d+)/);
      if (ammo) {
        review.ammo = Number(ammo[1] ?? ammo[2]);
        if (['char_4230_mcnist:sk2', 'char_4231_clemnt:sk3'].includes(`${operator.id}:${skill.id}`)) {
          review.ammoUnit = '独立触发次数上限';
        } else if (operator.id === 'char_1032_excu2' && skill.id === 'sk3') {
          review.ammoUnit = '底层保持单发参考，耗弹叠攻按所选状态；整匣按 16 发加铳弹共感额外 0–4 发逐发累加，并计入结束一次伤害；整匣结果见 skillOutput';
          if (inspection.skillOutput) review.skillOutput = inspection.skillOutput;
        } else if (operator.id === 'char_2027_wang' && skill.id === 'sk3') {
          result.unit = '单枚棋子';
          review.ammoUnit = '本体停攻，仅单枚棋子参考；20 弹用于额外部署';
        } else if (operator.id === 'char_4226_veen' && skill.id === 'sk3') {
          result.unit = '单次弹射';
          review.ammoUnit = '储存与转置能量分别消耗 1、3 发，主攻击次数不确定';
        } else if (!result.castRounds) checks.push('明确弹药数但未核定整匣');
      }
      if (!phase && !pendingTimeInput && duration > 0 && !/下次攻击|下一次攻击/.test(description)) {
        review.duration = duration;
        const reason = unverifiedWindowReasons.get(`${operator.id}:${skill.id}`);
        if (reason) review.reason = reason;
        checks.push('有持续时间但未核定窗口');
      }
    }
    if (pendingTimeInput) {
      assert.notEqual(result.unit, '技能窗口', `${operator.id}:${skill.id} 保留底层选段单位`);
      const input = inspection.skillOutput.inputs.find(item => item.key.endsWith(':durationSeconds'));
      assert.ok(input, `${operator.id}:${skill.id} 缺少有效攻击时间输入`);
      assert.equal(input.max, duration, `${operator.id}:${skill.id} 有效攻击时间输入上限`);
      assert.equal(input.value, 0, `${operator.id}:${skill.id} 有效攻击时间不得自动填满`);
      const { fps, frames, firstHit, windowDuration } = inspection.summary;
      assert.equal(windowDuration, duration, `${operator.id}:${skill.id} 标称时长`);
      assert.ok(Number.isFinite(fps) && fps > 0, `${operator.id}:${skill.id} FPS`);
      assert.ok(Number.isFinite(frames) && frames > 0, `${operator.id}:${skill.id} 帧`);
      assert.equal(firstHit, 'after', `${operator.id}:${skill.id} firstHit`);
      Object.assign(review, {
        duration, fps, frames, firstHit, boundary: '左闭右开', inputMax: input.max,
      });
      checks.push('有效攻击时间待输入');
    }
    if (phase) {
      if (operator.id === 'char_017_huang' && skill.id === 'sk3') {
        assert.equal(result.unit, '一次释放');
        review.skillHits = rule.data.segments.length + 1;
      }
      if (operator.id === 'char_479_sleach' && skill.id === 'sk3') {
        assert.equal(result.unit, '一次释放');
        review.skillHits = rule.data.hits;
      }
      if (operator.id === 'char_1029_yato2' && skill.id === 'sk1') {
        assert.equal(result.unit, '技能窗口');
      }
      if (operator.id === 'char_377_gdglow' && skill.id === 'sk3') {
        assert.equal(result.unit, '浮游单元情景');
        review.attackRounds = 0;
      } else if (operator.id === 'char_1048_orchd2' && skill.id === 'sk2') {
        assert.equal(result.unit, '一次释放');
        assert.equal(result.castRounds, 1);
        review.skillHits = (rule.data.hits ?? 1) + (rule.data.segments?.length ?? 0);
      } else assert.ok(duration > 0 && (result.unit === '技能窗口' || result.castRounds || review.skillHits));
      Object.assign(review, { duration, phase });
    }
    if (result.missing.some(text => /余震|追击|附伤|追加伤害|毒伤|持续伤害|额外伤害|残影/.test(text))) checks.push('核对附伤来源与触发');
    if (result.missing.some(text => /未完整计入/.test(text))) checks.push('泛化提示需具体化');
    const corrected = correctSingleReleaseWording(operator.id, skill.id,
      correctDefaultWording(`${operator.id}:${skill.id}`, result), rule);
    skills.push({ id: skill.id, name: skill.name, description, duration, checks,
      ...(Object.keys(review).length ? { review } : {}), ...corrected, levels, potentials, modules });
  }
  const normal = getSkill(operator, 'normal');
  const normalState = setSkillSelection(base, 'normal');
  const normalResult = sample(normalState);
  rows.push({ name: operator.name, id: operator.id, revision: operator.source.revid, moduleEvidence,
    normal: { ...normal.normal, branch: operator.subProfession, trait: source.trait.text, ...normalResult,
      targetDamage: sample(normalState, 500, 30).damage },
    talents: talents.filter(row => row.operatorId === operator.id).map(row => ({
      name: row.name, status: row.status, scope: scope.rows.find(item => item.id === row.id)?.scope,
    })), skills });
}
const skills = rows.flatMap(row => row.skills);
const levels = skills.flatMap(skill => skill.levels);
assert.deepEqual([rows.length, skills.length, levels.length], [142, 426, 4260]);
const skillKeys = [];
for (const row of rows) {
  for (const skill of row.skills) {
    const key = `${row.id}:${skill.id}`;
    skillKeys.push(key);
    assert.ok(typeof skill.unit === 'string' && skill.unit.trim(), `${key} 缺少非空 unit`);
    assert.ok(typeof skill.reason === 'string' && skill.reason.trim(), `${key} 缺少非空 reason`);
    assert.equal(skill.levels.length, 10, `${key} 等级档数量`);
    assert.ok(skill.levels.every(level => level.status === skill.status), `${key} 十档状态不一致`);
  }
}
assert.equal(new Set(skillKeys).size, 426);
const sixstarKeys = new Set(skillKeys);
const oldZeroKeys = zeroBaseline.zero;
const oldInputKeys = zeroBaseline.input;
const currentZeroKeys = Object.keys(currentRules.zeroRules).filter(key => sixstarKeys.has(key));
const oldZeroKeySet = new Set(oldZeroKeys);
const oldInputKeySet = new Set(oldInputKeys);
const currentZeroKeySet = new Set(currentZeroKeys);
assert.equal(oldZeroKeys.length, 45);
assert.equal(oldZeroKeySet.size, 45, '旧零伤清单存在重复键');
assert.equal(oldInputKeys.length, 5);
assert.equal(oldInputKeySet.size, 5, '旧 input 清单存在重复键');
for (const key of oldZeroKeySet) {
  assert.ok(sixstarKeys.has(key), `${key} 旧零伤不在当前 426 键`);
  assert.ok(!oldInputKeySet.has(key), `${key} 旧零伤与旧 input 重复`);
}
for (const key of oldInputKeySet) assert.ok(sixstarKeys.has(key), `${key} 旧 input 不在当前 426 键`);
assert.equal(currentZeroKeys.length, 59);
for (const key of oldZeroKeys) assert.ok(currentZeroKeySet.has(key), `${key} 旧零伤未保留`);
const zeroRows = [];
const zeroSourceCounts = { zero: 0, input: 0, partial: 0 };
for (const row of rows) {
  for (const skill of row.skills.filter(item => item.status === 'zero')) {
    const key = `${row.id}:${skill.id}`;
    const currentZero = currentRules.zeroRules[key];
    assert.ok(currentZero, `${key} 缺少当前 zeroRules`);
    let from = 'zero';
    if (oldZeroKeySet.has(key)) {
      zeroSourceCounts.zero++;
    } else {
      from = oldInputKeySet.has(key) ? 'input' : 'partial';
      zeroSourceCounts[from]++;
      assert.equal(currentZero.kind, 'nonBody', `${key} 迁入类别`);
    }
    skill.zeroSource = { dataset: zeroSourceDataset, from, kind: currentZero.kind };
    zeroRows.push({ row, skill, key });
  }
}
assert.equal(zeroRows.length, 59);
assert.deepEqual(zeroRows.map(({ key }) => key).sort(), [...currentZeroKeys].sort());
assert.deepEqual(zeroSourceCounts, { zero: 45, input: 4, partial: 10 });
function counts(items, field = 'status') {
  const totals = {};
  for (const item of items) totals[item[field]] = (totals[item[field]] ?? 0) + 1;
  return totals;
}
const summary = { app: APP_VERSION, dataset: DATASET_VERSION, runs, operators: rows.length,
  normalEntries: rows.filter(row => row.normal).length, normalKinds: counts(rows.map(row => row.normal), 'kind'),
  skills: counts(skills), levels: counts(levels),
  units: counts(skills, 'unit'),
  modules: rows.reduce((sum, row) => sum + row.skills[0].modules.length, 0),
  upgrades: rows.flatMap(row => row.moduleEvidence.flatMap(item => item.upgrades)).length,
  talents: counts(rows.flatMap(row => row.talents)), talentScope: scope.counts };
const lines = [
  '# 六星发布核查明细', '',
  `APP ${APP_VERSION}，数据 ${DATASET_VERSION}。运行 \`node src/tools/audit-sixstar-release.mjs\` 更新。`, '',
  '本表是旧结算各段参考与观察窗明细，永续不取此表窗口总伤，以四类输出表 [sixstar-skill-output.md](sixstar-skill-output.md) 为准。', '',
  `共 ${runs} 次通用模式计算。${summary.normalEntries} 人有独立普攻入口：伤害 ${summary.normalKinds.damage}、治疗 ${summary.normalKinds.healing}、通常不攻击 ${summary.normalKinds.inactive}。`,
  '本次场景含独立触发次数，不等于完整技能窗口。弹药数按技能说明列候选，整匣轮数另计每轮消耗、蓄力与节约期望。',
  '专三、潜能 1、无模组、满收益。表内为零防零抗和 500 防 30 抗。单轮/选段不能当整次技能；零直接伤害不代表普攻停止。', '',
  '[逐档 JSON](sixstar-release-matrix.json) 含十档双目标面板、专三潜能 2 至 6 和各模组逐阶零防零抗结果。模组状态来自类型表，不代表强化天赋已验收。各项独立变更，不是组合穷举。', '',
  '提示照录当前运行结果，含范围外说明和旧文案，不等于已确认漏算。没有提示也不等于已验证。', '',
];
const cell = value => String(value ?? '无').replaceAll('|', '／').replaceAll('\n', ' ');
const number = value => value == null ? '无' : value.toFixed(2);
lines.push('## 零直接伤害来源对照', '',
  `来源版本 ${zeroSourceDataset}；旧 zeroRules 45 条全部保留，迁入 14 项（input ${zeroSourceCounts.input}、partial ${zeroSourceCounts.partial}）均为 nonBody；未签署。`, '',
  '| 姓名 | 技能ID（干员ID） | 旧状态 | 当前类别 |', '|---|---|---|---|');
for (const { row, skill, key } of zeroRows) {
  lines.push(`| ${cell(row.name)} | ${cell(key)} | ${skill.zeroSource.from} | ${skill.zeroSource.kind} |`);
}
lines.push('');
lines.push('## 优先复核索引', '', '按专三技能说明、时长和运行提示筛选，可重叠。先确认伤害主体及技能单位；没有命中筛选的技能仍列在下方。', '');
for (const check of new Set(skills.flatMap(skill => skill.checks))) {
  const names = rows.flatMap(row => row.skills.filter(skill => skill.checks.includes(check)).map(skill => `${row.name}·${skill.name}`));
  lines.push(`### ${check}（${names.length}）`, '');
  for (let start = 0; start < names.length; start += 8) lines.push(`- ${names.slice(start, start + 8).join('、')}`);
  lines.push('');
}
lines.push('## 范围内未接入天赋', '');
for (const item of scope.rows.filter(row => row.scope === 'inScope')) lines.push(`- ${item.operator}·${item.name}：${item.reason}`);
lines.push('');
for (const row of rows) {
  lines.push(`## ${row.name}`, '', `[技能说明](https://prts.wiki/index.php?oldid=${row.revision}) · 普攻：${row.normal.reason}`,
    '', `特性：${row.normal.trait} · 0/0：${number(row.normal.damage)} · 500/30：${number(row.normal.targetDamage)}`,
    '', `天赋：${row.talents.map(item => `${item.name}（${item.scope ?? item.status}）`).join('、')}`,
    '', `模组：${row.skills[0].modules.map(item => `${item.type}（${item.traitStatus ?? '待查'}）`).join('、') || '无'}`,
    '', '| 技能 | 口径 | 0/0 | 500/30 | 当前说明与待核对项 |', '|---|---|---:|---:|---|');
  for (const skill of row.skills) {
    const independent = skill.damage - skill.roundDamage * skill.castRounds;
    const extra = independent > 1e-6 ? ` + 独立伤害 ${number(independent)}` : '';
    const detail = skill.castRounds ? `单轮 ${number(skill.roundDamage)} × ${number(skill.castRounds)} 轮${extra}（零防零抗）；` : '';
    lines.push(`| ${cell(skill.name)} | ${skill.status} · ${skill.unit} | ${number(skill.damage)} | ${number(skill.levels.at(-1).targetDamage)} | ${detail}${cell([skill.reason, ...skill.missing].join('；'))} |`);
  }
  lines.push('', '<details><summary>模组特性与分阶强化（说明文本，具体以技能与模组说明为准）</summary>', '');
  for (const module of row.moduleEvidence) {
    lines.push(`- ${module.type}：${cell(module.trait)}`);
    for (const item of module.upgrades) lines.push(`- ${module.type} ${item.stage} 级 · ${cell(item.talent)}：${cell(item.text)}`);
  }
  lines.push('', '</details>', '');
}
for (const [name, content] of [['sixstar-release-matrix.md', lines.join('\n')], ['sixstar-release-matrix.json', JSON.stringify({ summary, rows }, null, 2) + '\n']]) {
  if (process.argv.includes('--check')) assert.ok((await readFile(file(name), 'utf8')).replaceAll('\r\n', '\n') === content, name);
  else await writeReport(file(name), content);
}
console.log(summary);
