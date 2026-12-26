import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = (state, withCurve = false) => calculate(state, { adapter: standardAdapter, withCurve });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
  (label ? label + ': ' : '') + actual + ' != ' + expected);
const framesFor = (baseInterval, aspd, intervalAdd = 0) => Math.max(1,
  Math.round((baseInterval + intervalAdd) / (aspd / 100) * 30 * (1 + 4 * Number.EPSILON)));
const roundsFor = (seconds, frames) => Math.ceil(seconds * 30 / frames - 1e-9) - 1;
const textOf = coverage => coverage.reason + ' ' + coverage.missing.join(' ');

const AGLNA_ATK = [75, 85, 95, 105, 115, 125, 135, 145, 155, 165];
const AGLNA_INTERVAL_ADD = [-0.5, -0.5, -0.6, -0.6, -0.7, -0.7, -0.8, -0.8, -0.8, -0.8];
const CLEMNT_SCALE = [2, 2, 2, 2.2, 2.2, 2.2, 2.3, 2.3, 2.35, 2.5];
const VEEN = [
  [0.06, 5, 7], [0.07, 5, 7], [0.07, 6, 7], [0.09, 6, 8], [0.09, 6, 8],
  [0.09, 7, 8], [0.11, 7, 9], [0.13, 7, 9], [0.13, 8, 9], [0.15, 8, 9],
];
const ETLCHI_ATK = [50, 60, 70, 80, 90, 100, 110, 120, 130, 135];

const cases = [
  {
    id: 'char_1015_aglna2', skill: 'sk2', seconds: 19.5,
    omitted: [/滑翔|2\.5/, /轻|重量/, /失重|起飞/, /假设.*DPS按有效攻击时长/],
    expected(i) {
      const finalAtk = 836 * (1 + 0.13 + AGLNA_ATK[i] / 100);
      const frames = framesFor(1.5, 100, AGLNA_INTERVAL_ADD[i]);
      const rounds = roundsFor(19.5, frames);
      const perRound = finalAtk + finalAtk * 0.35;
      return { finalAtk, aspd: 100, frames, rounds, perRound, totalDamage: perRound * rounds };
    },
  },
  {
    id: 'char_4231_clemnt', skill: 'sk2', seconds: 14.5,
    omitted: [/缴械|放逐|舱/, /漩涡/, /侵蚀/, /地形/, /假设.*DPS按有效攻击时长/],
    expected(i) {
      const finalAtk = 1030;
      const frames = framesFor(1.2, 200, 0);
      const rounds = roundsFor(14.5, frames);
      const perRound = finalAtk * CLEMNT_SCALE[i] * (0.5 + 0.5 * 1.35);
      return { finalAtk, aspd: 200, frames, rounds, perRound, totalDamage: perRound * rounds };
    },
  },
  {
    id: 'char_4226_veen', skill: 'sk2', seconds: 28,
    omitted: [/弹道|储能/, /逐击叠层|叠层/, /整窗/, /满层固定档/],
    expected(i) {
      const [atkPer, aspdPer, maxStacks] = VEEN[i];
      const finalAtk = 1510 * (1 + 0.10 + atkPer * maxStacks);
      const aspd = 100 + aspdPer * maxStacks;
      const frames = framesFor(3.0, aspd, -0.5);
      const rounds = roundsFor(28, frames);
      const perRound = finalAtk;
      const totalDamage = perRound * rounds + 90 * 3 * 5;
      return { finalAtk, aspd, frames, rounds, perRound, totalDamage };
    },
  },
  {
    id: 'char_4010_etlchi', skill: 'sk3', seconds: 20,
    omitted: [/心烛/, /传伤|保底/, /整窗/, /只打原敌人/],
    expected(i) {
      const finalAtk = 750 * (1 + ETLCHI_ATK[i] / 100);
      const frames = framesFor(1.3, 200, 0);
      const rounds = roundsFor(20, frames);
      const perRound = finalAtk;
      const totalDamage = perRound * rounds + 200 * 5;
      return { finalAtk, aspd: 200, frames, rounds, perRound, totalDamage };
    },
  },
];

test('C2 四技能十档固定窗口、默认伤害与未计说明', () => {
  for (const c of cases) {
    const base = setup(c.id, c.skill);
    for (let i = 0; i < 10; i++) {
      const { summary: m, executions, coverage } = run(setSkillLevelSelection(base, i + 1));
      const e = c.expected(i);
      const label = c.id + ' Lv' + (i + 1) + ' ';
      assert.equal(coverage.status, 'partial', label);
      assert.equal(m.measure, 'window', label);
      assert.equal(m.firstHit, 'after', label);
      assert.equal(m.windowDuration, c.seconds, label);
      close(m.finalAtk, e.finalAtk, label + 'atk ');
      assert.equal(m.aspd, e.aspd, label + 'aspd');
      assert.equal(m.frames, e.frames, label + 'frames');
      assert.equal(m.attackRounds, e.rounds, label + 'rounds');
      close(m.roundDamage, e.perRound, label + 'round ');
      close(m.totalDamage, e.totalDamage, label + 'total ');
      close(m.dps, e.totalDamage / c.seconds, label + 'dps ');
      if (c.id === 'char_1015_aglna2') {
        const row = executions.find(item => item.id === 'talent-light-target-arts');
        assert.ok(row, label + '轻目标附伤缺失');
        assert.equal(row.trigger, 'onHit', label + '轻目标触发');
        close(row.singleDamage, e.finalAtk * 0.35, label + '轻目标单次 ');
        close(row.total, e.finalAtk * 0.35 * e.rounds, label + '轻目标合计 ');
      }
      if (c.id === 'char_4231_clemnt') {
        assert.equal(executions.length, 1, label + '不追加独立伤害段');
        assert.equal(executions[0].id, 'primary', label + '主击');
        close(m.proc.chance, 0.5, label + '期望概率 ');
        close(m.proc.scale, 1.35, label + '期望倍率 ');
      }
      if (c.id === 'char_4226_veen') {
        const row = executions.find(item => item.id === 'veen-war-craft');
        assert.ok(row, label + '战争技艺缺失');
        assert.equal(row.trigger, 'explicitCount', label + '战争技艺整窗一次');
        assert.equal(row.expectedCount, 5, label + '战争技艺默认跳数');
        close(row.singleDamage, 270, label + '战争技艺每跳 ');
        close(row.total, 1350, label + '战争技艺合计 ');
      }
      if (c.id === 'char_4010_etlchi') {
        const row = executions.find(item => item.id === 'etlchi-essence');
        assert.ok(row, label + '萃血缺失');
        assert.equal(row.trigger, 'explicitCount', label + '萃血整窗一次');
        assert.equal(row.expectedCount, 5, label + '萃血默认跳数');
        close(row.singleDamage, 200, label + '萃血每跳 ');
        close(row.total, 1000, label + '萃血合计 ');
      }
      const text = textOf(coverage);
      for (const pattern of c.omitted) assert.match(text, pattern, label + '未计说明');
    }
  }
});

test('C2 四技能手改有效时长与立即首击', () => {
  for (const c of cases) {
    const base = setup(c.id, c.skill);
    const e = c.expected(9);
    const after = run(base);
    const immediateState = { ...base, skill: { ...base.skill, firstHit: 'immediate' } };
    const immediate = run(immediateState);
    assert.equal(immediate.summary.firstHit, 'immediate', c.id);
    assert.equal(immediate.summary.attackRounds, e.rounds + 1, c.id + ' 立即轮数');
    close(immediate.summary.totalDamage, after.summary.totalDamage + after.summary.roundDamage, c.id + ' 立即总伤');
    if (c.id === 'char_1015_aglna2') {
      assert.equal(immediate.executions.find(item => item.id === 'talent-light-target-arts')?.expectedCount, e.rounds + 1);
    }
    if (c.id === 'char_4226_veen' || c.id === 'char_4010_etlchi') {
      const id = c.id === 'char_4226_veen' ? 'veen-war-craft' : 'etlchi-essence';
      const before = after.executions.find(item => item.id === id);
      const next = immediate.executions.find(item => item.id === id);
      assert.equal(next.expectedCount, before.expectedCount, c.id + ' 首击不改独立跳数');
      close(next.total, before.total, c.id + ' 首击不改整窗独立附伤 ');
    }
  }

  const aglna = cases[0];
  const aglBase = setup(aglna.id, aglna.skill);
  const aglExpected = aglna.expected(9);
  const aglManual = run({ ...aglBase, skill: { ...aglBase.skill, windowDuration: 22 } }).summary;
  assert.equal(aglManual.windowDuration, 22, '安洁莉娜手改 22 秒');
  assert.equal(aglManual.frames, 21, '安洁莉娜专三帧数');
  assert.equal(aglManual.attackRounds, 31, '安洁莉娜 22 秒轮数');
  close(aglManual.roundDamage, aglExpected.perRound, '安洁莉娜手改单轮 ');
  close(aglManual.totalDamage, aglExpected.perRound * 31, '安洁莉娜手改总伤 ');
  close(aglManual.dps, aglManual.totalDamage / 22, '安洁莉娜手改 DPS ');

  const clemnt = cases[1];
  const clemBase = setup(clemnt.id, clemnt.skill);
  const clemExpected = clemnt.expected(9);
  const clemManual = run({ ...clemBase, skill: { ...clemBase.skill, windowDuration: 16 } }).summary;
  assert.equal(clemManual.windowDuration, 16, '克莱门莎手改 16 秒');
  assert.equal(clemManual.frames, 18, '克莱门莎帧数');
  assert.equal(clemManual.attackRounds, 26, '克莱门莎 16 秒轮数');
  close(clemManual.roundDamage, clemExpected.perRound, '克莱门莎手改单轮 ');
  close(clemManual.totalDamage, clemExpected.perRound * 26, '克莱门莎手改总伤 ');
  close(clemManual.dps, clemManual.totalDamage / 16, '克莱门莎手改 DPS ');
});

test('C2 安洁莉娜轻目标附伤、维伊零层开关与克莱门莎主击期望', () => {
  const aglKey = 'char_1015_aglna2:talent:1:lightTarget';
  const aglBase = setup('char_1015_aglna2', 'sk2');
  const aglOff = run(setTalentInput(aglBase, aglKey, false));
  const aglExpected = cases[0].expected(9);
  assert.equal(aglOff.executions.some(item => item.id === 'talent-light-target-arts'), false, '轻目标附伤可关闭');
  close(aglOff.summary.roundDamage, aglExpected.finalAtk, '轻目标关闭单轮 ');
  close(aglOff.summary.totalDamage, aglExpected.finalAtk * aglExpected.rounds, '轻目标关闭总伤 ');
  assert.match(textOf(aglOff.coverage), /未勾选|未计入/, '轻目标关闭说明');
  assert.match(textOf(aglOff.coverage), /重量|轻/, '轻目标条件说明');

  const veenId = 'char_4226_veen';
  const veenKey = veenId + ':skill:sk2:maxStacks';
  const veenBase = setup(veenId, 'sk2');
  const zeroFrames = framesFor(3.0, 100, -0.5);
  const zeroRounds = roundsFor(28, zeroFrames);
  assert.equal(zeroFrames, 75, '维伊零层帧数');
  assert.equal(zeroRounds, 11, '维伊零层轮数');
  const fullLv10 = run(setSkillLevelSelection(veenBase, 10)).summary;
  assert.equal(fullLv10.frames, 44, '维伊满层专三帧数');
  assert.equal(fullLv10.attackRounds, 19, '维伊满层专三轮数');
  for (let i = 0; i < 10; i++) {
    const state = setSkillLevelSelection(veenBase, i + 1);
    const zero = run(setTalentInput(state, veenKey, false));
    const m = zero.summary;
    assert.equal(m.measure, 'window', `维伊 Lv${i + 1} 零层口径`);
    assert.equal(m.aspd, 100, `维伊 Lv${i + 1} 零层攻速`);
    assert.equal(m.frames, zeroFrames, `维伊 Lv${i + 1} 零层帧数`);
    assert.equal(m.attackRounds, zeroRounds, `维伊 Lv${i + 1} 零层轮数`);
    close(m.finalAtk, 1510 * 1.10, `维伊 Lv${i + 1} 零层攻击 `);
    close(m.roundDamage, 1510 * 1.10, `维伊 Lv${i + 1} 零层单轮 `);
    close(m.totalDamage, 1510 * 1.10 * zeroRounds + 1350, `维伊 Lv${i + 1} 零层总伤 `);
    assert.match(textOf(zero.coverage), /未勾选|未计入/, `维伊 Lv${i + 1} 零层说明`);
    assert.match(textOf(zero.coverage), /叠层|层/, `维伊 Lv${i + 1} 零层条件说明`);
  }

  const clemId = 'char_4231_clemnt';
  const clemKey = clemId + ':talent:1:defenseLowered';
  const clemBase = setup(clemId, 'sk2');
  const clemScale = CLEMNT_SCALE[9];
  const clemDefault = run(clemBase).summary;
  close(clemDefault.proc.chance, 0.5, '克莱门莎默认期望概率 ');
  close(clemDefault.proc.scale, 1.35, '克莱门莎默认期望倍率 ');
  close(clemDefault.roundDamage, 1030 * clemScale * (0.5 + 0.5 * 1.35), '克莱门莎主击期望 ');
  const clemOff = run(setTalentInput(clemBase, clemKey, false));
  close(clemOff.summary.proc.chance, 0.25, '克莱门莎关闭后概率 ');
  close(clemOff.summary.roundDamage, 1030 * clemScale * (0.75 + 0.25 * 1.35), '克莱门莎关闭后期望 ');
  assert.match(textOf(clemOff.coverage), /未勾选.*目标防御力低于初始值|按基础 25%/, '克莱门莎关闭说明');
  const armoredState = { ...clemBase, enemy: { ...clemBase.enemy, defense: 1200 } };
  const armored = run(armoredState).summary;
  const normal = Math.max(1030 * clemScale - 1200, 1030 * clemScale * 0.05);
  const active = Math.max(1030 * clemScale * 1.35 - 1200, 1030 * clemScale * 1.35 * 0.05);
  close(armored.proc.normal.damage, normal, '克莱门莎未触发分支 ');
  close(armored.proc.active.damage, active, '克莱门莎触发分支 ');
  close(armored.roundDamage, normal * 0.5 + active * 0.5, '克莱门莎扣防后主击期望 ');
});

test('C2 战争技艺与萃血按所填跳数整窗仅计一次', () => {
  const veenId = 'char_4226_veen';
  const veenBase = setup(veenId, 'sk2');
  const veenExpected = cases[2].expected(9);
  const ticksKey = veenId + ':talent:2:ticks';
  const layersKey = veenId + ':talent:2:layers';
  const warStart = veenExpected.finalAtk * veenExpected.rounds;

  const defaultRun = run(veenBase);
  const defaultWar = defaultRun.executions.find(item => item.id === 'veen-war-craft');
  assert.ok(defaultWar, '战争技艺默认缺失');
  assert.equal(defaultWar.trigger, 'explicitCount', '战争技艺默认整窗一次');
  assert.equal(defaultWar.expectedCount, 5, '战争技艺默认 5 跳');
  close(defaultWar.total, 1350, '战争技艺默认合计 ');
  close(defaultRun.summary.totalDamage, warStart + 1350, '战争技艺默认整窗总伤 ');
  const zeroTicks = run(setTalentInput(veenBase, ticksKey, 0));
  assert.equal(zeroTicks.executions.some(item => item.id === 'veen-war-craft'), false, '战争技艺 0 跳不计');
  close(zeroTicks.summary.totalDamage, warStart, '战争技艺 0 跳总伤 ');
  assert.match(textOf(zeroTicks.coverage), /战争技艺.*0|有效跳数为 0/, '战争技艺 0 跳说明');
  const twoTicks = run(setTalentInput(veenBase, ticksKey, 2));
  const twoWar = twoTicks.executions.find(item => item.id === 'veen-war-craft');
  assert.equal(twoWar.trigger, 'explicitCount', '战争技艺自定跳数整窗一次');
  assert.equal(twoWar.expectedCount, 2, '战争技艺自定 2 跳');
  close(twoWar.total, 540, '战争技艺 2 跳合计 ');
  close(twoTicks.summary.totalDamage, warStart + 540, '战争技艺 2 跳整窗总伤 ');
  const zeroLayers = run(setTalentInput(veenBase, layersKey, 0));
  assert.equal(zeroLayers.executions.some(item => item.id === 'veen-war-craft'), false, '战争技艺 0 层不计');
  close(zeroLayers.summary.totalDamage, warStart, '战争技艺 0 层总伤 ');
  assert.match(textOf(zeroLayers.coverage), /战争技艺.*0|叠加层数为 0/, '战争技艺 0 层说明');
  const oneLayer = run(setTalentInput(veenBase, layersKey, 1));
  const oneWar = oneLayer.executions.find(item => item.id === 'veen-war-craft');
  close(oneWar.singleDamage, 90, '战争技艺 1 层每跳 ');
  close(oneWar.total, 450, '战争技艺 1 层合计 ');
  close(oneLayer.summary.totalDamage, warStart + 450, '战争技艺 1 层整窗总伤 ');

  const etlId = 'char_4010_etlchi';
  const etlBase = setup(etlId, 'sk3');
  const etlExpected = cases[3].expected(9);
  const essenceKey = etlId + ':talent:1:ticks';
  const etlStart = etlExpected.finalAtk * etlExpected.rounds;
  const etlRun = run(etlBase);
  const defaultEssence = etlRun.executions.find(item => item.id === 'etlchi-essence');
  assert.ok(defaultEssence, '萃血默认缺失');
  assert.equal(defaultEssence.trigger, 'explicitCount', '萃血默认整窗一次');
  assert.equal(defaultEssence.expectedCount, 5, '萃血默认 5 跳');
  close(defaultEssence.singleDamage, 200, '萃血每跳 ');
  close(defaultEssence.total, 1000, '萃血默认合计 ');
  close(etlRun.summary.totalDamage, etlStart + 1000, '萃血默认整窗总伤 ');
  const etlZero = run(setTalentInput(etlBase, essenceKey, 0));
  assert.equal(etlZero.executions.some(item => item.id === 'etlchi-essence'), false, '萃血 0 跳不计');
  close(etlZero.summary.totalDamage, etlStart, '萃血 0 跳总伤 ');
  assert.match(textOf(etlZero.coverage), /萃血.*0|有效跳数为 0/, '萃血 0 跳说明');
  const etlTwo = run(setTalentInput(etlBase, essenceKey, 2));
  const twoEssence = etlTwo.executions.find(item => item.id === 'etlchi-essence');
  assert.equal(twoEssence.trigger, 'explicitCount', '萃血自定跳数整窗一次');
  assert.equal(twoEssence.expectedCount, 2, '萃血自定 2 跳');
  close(twoEssence.total, 400, '萃血 2 跳合计 ');
  close(etlTwo.summary.totalDamage, etlStart + 400, '萃血 2 跳整窗总伤 ');
});

test('C2 四技能窗口分享往返保留输入、有效时长与首击', () => {
  const entries = [
    {
      id: 'char_1015_aglna2', skill: 'sk2',
      inputs: [['char_1015_aglna2:talent:1:lightTarget', false]],
      skillPatch: { windowDuration: 22, firstHit: 'immediate' },
    },
    {
      id: 'char_4231_clemnt', skill: 'sk2',
      inputs: [['char_4231_clemnt:talent:1:defenseLowered', false]],
    },
    {
      id: 'char_4226_veen', skill: 'sk2',
      inputs: [
        ['char_4226_veen:skill:sk2:maxStacks', false],
        ['char_4226_veen:talent:2:ticks', 2],
        ['char_4226_veen:talent:2:layers', 1],
      ],
    },
    {
      id: 'char_4010_etlchi', skill: 'sk3',
      inputs: [['char_4010_etlchi:talent:1:ticks', 2]],
    },
  ];
  for (const entry of entries) {
    let state = setup(entry.id, entry.skill);
    for (const [key, value] of entry.inputs) state = setTalentInput(state, key, value);
    if (entry.skillPatch) state = { ...state, skill: { ...state.skill, ...entry.skillPatch } };
    const restored = decodeState(encodeState(state));
    assert.ok(restored, entry.id + ' 分享还原');
    for (const [key, value] of entry.inputs) {
      assert.equal(restored.talentInputs[key], value, entry.id + ' 分享输入 ' + key);
    }
    if (entry.skillPatch) {
      for (const [key, value] of Object.entries(entry.skillPatch)) {
        assert.equal(restored.skill[key], value, entry.id + ' 分享技能 ' + key);
      }
    }
    const before = run(state).summary;
    const after = run(restored).summary;
    close(after.totalDamage, before.totalDamage, entry.id + ' 分享总伤 ');
    close(after.dps, before.dps, entry.id + ' 分享 DPS ');
    assert.equal(after.windowDuration, before.windowDuration, entry.id + ' 分享时长');
    assert.equal(after.firstHit, before.firstHit, entry.id + ' 分享首击');
  }
});
