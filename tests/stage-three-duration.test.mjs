import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderEnemyCard } from '../src/runtime/ui/controls.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';
import { encodeState, decodeState } from '../src/runtime/application/share.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), skill === 'normal' ? 1 : 10);
const withModule = (state, type, stage) => {
  const module = getOperatorById(state.operator.id).modules.find(item => item.type === type);
  return setModuleStageSelection(setModuleSelection(state, module.id), stage);
};
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('棘刺三技能首开与二开均以 30 秒对比，毒伤按窗口汇总，立即攻击只增加主击', () => {
  const state = setup('char_293_thorns', 'sk3');
  for (const [second, frames, rounds, hit] of [[true, 26, 34, 1630.2], [false, 31, 29, 1185.6]]) {
    const s = setTalentInput(state, 'char_293_thorns:skill:sk3:secondActivation', second);
    const m = run(s).summary;
    assert.deepEqual([m.windowDuration, m.frames, m.attackRounds], [30, frames, rounds]);
    close(m.totalDamage, hit * rounds + 7500);
    const immediate = { ...s, skill: { ...s.skill, firstHit: 'immediate' } };
    close(run(immediate).summary.totalDamage, hit * (rounds + 1) + 7500);
  }
});

test('独影归途非首次部署：按固定偷攻档比较影哨是否穿过当前目标', () => {
  const s = setup('char_4087_ines', 'sk3');
  const path = 'char_4087_ines:skill:sk3:crossed';
  const steal = 'char_4087_ines:talent:1:stolenAttack';
  const m = run(s).summary;
  assert.deepEqual([m.windowDuration, m.frames, m.attackRounds], [16, 30, 15]);
  close(m.totalDamage, 729 * 2.6 * 17);
  close(run(setTalentInput(s, path, false)).summary.totalDamage, 729 * 2.6 * 15);
  close(run(setTalentInput(s, steal, false)).summary.totalDamage, 639 * 2.6 * 17);
  close(run(withModule(s, 'AGE-Y', 3)).summary.totalDamage, (639 + 35 + 110) * 2.6 * 17);
  for (const [i, pct] of [60,70,80,90,100,110,120,140,150,160].entries()) {
    const state = setSkillLevelSelection(s, i + 1);
    const n = [8,8,8,10,10,10,12,13,14,15][i];
    const scale = [0.8,0.9,1,1.1,1.2,1.3,1.4,1.6,1.8,2][i];
    state.enemy.defense = 500;
    const atk = 729 * (1 + pct / 100);
    close(run(state).summary.totalDamage, (atk - 500) * n + atk * scale - 500);
    state.skill.firstHit = 'immediate';
    close(run(state).summary.totalDamage, (atk - 500) * (n + 1) + atk * scale - 500);
  }
});

test('固定窗口按间隔后首击，结束帧不算，立即首击只多一轮', () => {
  for (const [id, skill, seconds, frames, rounds, damage] of [
    ['char_112_siege', 'sk3', 25, 62, 12, 575 * 1.08 * 3.8],
    ['char_180_amgoat', 'sk1', 25, 30, 24, 735 * 1.74],
    ['char_340_shwaz', 'sk2', 40, 48, 24, 940 * 2.38 * 1.3],
    ['char_340_shwaz', 'sk3', 25, 60, 12, 940 * 2.88 * 1.6],
    ['char_188_helage', 'sk2', 13, 18, 21, 832 * 1.8 * 2],
  ]) {
    const state = setup(id, skill);
    const m = run(state).summary;
    assert.equal(m.measure, 'window', id);
    assert.equal(m.windowDuration, seconds);
    assert.equal(m.frames, frames);
    assert.equal(m.attackRounds, rounds);
    close(m.totalDamage, damage * rounds);
    state.skill.firstHit = 'immediate';
    close(run(state).summary.totalDamage, damage * (rounds + 1));
  }
});

test('艾雅法拉首次只加攻速，赫拉格血量影响轮数，黑按模组保留概率分支', () => {
  const s = setup('char_180_amgoat', 'sk1');
  const key = 'char_180_amgoat:skill:sk1:secondActivation';
  for (const [i, value] of [30,32,35,38,40,42,45,50,55,60].entries()) {
    const next = setSkillLevelSelection(s, i + 1);
    const first = run(setTalentInput(next, key, false)).summary;
    assert.equal(first.aspd, 100 + value);
    close(first.finalAtk, 735 * 1.14);
    close(run(next).summary.finalAtk, 735 * (1.14 + value / 100));
  }
  const h = setTalentInput(setup('char_188_helage', 'sk2'), 'char_188_helage:talent:1:lostHpPercent', 0);
  assert.equal(run(h).summary.attackRounds, 10);
  const black = withModule(setup('char_340_shwaz', 'sk2'), 'ARC-Y', 3);
  black.enemy.defense = 3500;
  const m = run(black).summary;
  close(m.totalDamage, m.attackRounds * (m.finalAtk * 1.05 * (0.05 + 1.7) - 3500 * 0.75) / 2);
});

test('灼地每秒一跳，整段 20 跳不吃普攻附伤，技能固定减抗先于天赋百分比', () => {
  const s = setup('char_134_ifrit', 'sk3');
  s.enemy.resistance = 50;
  s.offense.effects = [{type:'extra_arts_onHit_finalAttack',label:'附伤',id:'extra',value:100,enabled:true}];
  for (const [i, amount] of [7,7,7,7,7,7,10,13,16,20].entries()) {
    const current = setSkillLevelSelection(s, i + 1);
    const m = run(current).summary;
    assert.equal(m.castRounds, 20);
    close(m.effectiveRes, (50 - amount) * 0.6);
    close(m.castDamage, 980 * [0.75,0.8,0.85,0.9,0.95,1,1.1,1.2,1.3,1.4][i] * (1 - m.effectiveRes / 100) * 20);
  }
  close(run(setTalentInput(s, 'char_134_ifrit:skill:sk3:resDown', false)).summary.castDamage, 1372 * 0.7 * 20);
});

test('麦哲伦只算本体，三技能不套无人机物理爆炸，二技能按等级提升攻速', () => {
  const op = 'char_248_mgllan';
  const s2 = setup(op, 'sk2');
  for (const [i, bonus] of [60,65,70,80,85,90,100,115,130,150].entries()) {
    const m = run(setSkillLevelSelection(s2, i + 1)).summary;
    assert.equal(m.aspd, 100 + bonus);
    close(m.totalDamage, 509 * (Math.ceil(450 / Math.round(4800 / (100 + bonus))) - 1));
  }
  close(run(setup(op, 'sk1')).summary.totalDamage, 509 * 9);
  assert.doesNotMatch(run(s2).coverage.missing.join(''), /无人机/);
  assert.match(run(s2).coverage.reason, /本体攻速/);
  const s3 = setup(op, 'sk3');
  s3.enemy.resistance = 40;
  close(run(s3).summary.totalDamage, 509 * 2.5 * 0.6 * 9);
});

test('莫斯提马与早露按标称持续时间每秒一次，年只按敌人实际触发次数反伤', () => {
  for (const [op, skill, counts, damage] of [
    ['char_213_mostma','sk2',[4,4,4,5,5,5,6,6,7,7],939 * 1.4],
    ['char_197_poca','sk3',[6,6,6,6,6,6,7,7,7,8],1142 * 1.33],
  ]) {
    const s = setup(op, skill);
    for (const [i, n] of counts.entries()) {
      const m = run(setSkillLevelSelection(s, i + 1)).summary;
      assert.equal(m.castRounds, n);
      close(m.castDamage, m.roundDamage * n);
    }
    close(run(s).summary.castDamage, damage * counts.at(-1));
  }
  const nian = setup('char_2014_nian', 'sk2');
  nian.enemy.resistance = 50;
  close(run(nian).summary.castDamage, 619 * 0.9 * 0.5);
  for (const n of [0, 3, 30]) {
    const m = run(setTalentInput(nian, 'char_2014_nian:skill:sk2:explicitCount', n)).summary;
    close(m.castDamage, 619 * 0.9 * 0.5 * n);
  }
});

test('泥岩只算醒后 20 秒，夕不计召唤物，空弦对同一目标每轮三击', () => {
  for (const [id, seconds, frames, count, round] of [
    ['char_311_mudrok', 20, 34, 17, 882 * 2.4],
    ['char_2015_dusk', 60, 122, 14, 1028 * 2.5],
    ['char_332_archet', 20, 30, 19, 618 * 1.3 * 3],
  ]) {
    const m = run(setup(id, 'sk3')).summary;
    assert.equal(m.windowDuration, seconds, id);
    assert.equal(m.frames, frames, id);
    assert.equal(m.attackRounds, count, id);
    close(m.totalDamage, round * count);
  }
});

test('瑕光物理与法术逐轮分开，仁慈按主击倍率，友方治疗不算伤害', () => {
  const s = setup('char_423_blemsh', 'sk3');
  assert.match(renderEnemyCard(s), /data-bind="enemy\.resistance"/);
  s.enemy.defense = 300;
  s.enemy.resistance = 40;
  for (const [i, scale] of [0.5,0.5,0.5,0.6,0.6,0.6,0.7,0.8,0.9,1].entries()) {
    const m = run(setSkillLevelSelection(s, i + 1)).summary;
    close(m.totalDamage, (m.finalAtk * 1.4 - 300 + m.finalAtk * scale * 0.6) * m.attackRounds);
  }
  const awake = setTalentInput(s, 'char_423_blemsh:talent:2:sleepingOrNightmare', false);
  close(run(awake).summary.totalDamage, (581 * 2.1 * 1.6 - 300) * 24);
  close(run(setup('char_423_blemsh', 'sk2')).summary.totalDamage, 581 * 2.1 * 1.4 * 8);
});

test('迷迭香三技能对阻挡地面目标按 50% 间隔，装备减防、天赋穿防和余震分别结算', () => {
  const s = setup('char_391_rosmon', 'sk3');
  s.enemy.defense = 600;
  const m = run(s).summary;
  assert.equal(m.frames, 32);
  assert.equal(m.attackRounds, 28);
  assert.equal(m.effectiveDefense, 280);
  close(m.totalDamage, (748 * 1.83 * 1.5 - 280 * 2) * 28);
  const off = setTalentInput(s, 'char_391_rosmon:skill:sk3:deviceBlock', false);
  assert.equal(run(off).summary.effectiveDefense, 440);
  const x = run(withModule(s, 'BOM-X', 3));
  assert.equal(x.summary.effectiveDefense, 220);
  assert.equal(x.executions[1].expectedCount, x.summary.attackRounds * 2);
});

test('独立技能段加攻在攻击力乘区结算，保留外部加攻和最终加算，不串入其他段', () => {
  const plan = {
    facts: { baseAttack: 100, damageType: 'physical', measure: 'hit', singleCast: true },
    effects: [
      { type: 'attack', mode: 'directPct', value: 0.8, primaryOnly: true },
      { type: 'attack', mode: 'directPct', value: 0.2 },
      { type: 'attack', mode: 'finalAdd', value: 10 },
      { type: 'defense', mode: 'base', value: 150 },
    ],
    skillSegments: [
      { damageType: 'physical', scale: 1, attackPct: 0.1 },
      { damageType: 'physical', scale: 1, attackPct: 0.5 },
      { damageType: 'physical', scale: 1 },
    ],
  };
  const result = evaluatePlan(plan);
  assert.deepEqual(result.executions.map(row => row.total), [60, 7, 30, 6.5]);
  assert.equal(result.executions[1].stages.attackPower.outputs.finalAtk, 140);
  assert.equal(result.executions[2].stages.attackPower.outputs.finalAtk, 180);
  assert.equal(result.shared.attackPower.outputs.finalAtk, 210);
  for (const attackPct of [NaN, Infinity, '0.8', null, -1]) {
    assert.throws(() => evaluatePlan({ ...plan, skillSegments: [{ damageType: 'physical', scale: 1, attackPct }] }), /独立段/);
  }
});

test('煌 S3 各档八次切割分别扣防保底，第九秒满攻爆炸只计一次', () => {
  const s = setup('char_017_huang', 'sk3');
  const key = 'char_017_huang:skill:sk3:explicitCount';
  const bonuses = [30,35,40,45,50,55,60,65,70,80];
  const scales = [3,3,3,3.2,3.2,3.2,3.4,3.6,3.8,4];
  for (const [i, pct] of bonuses.entries()) {
    const state = setSkillLevelSelection(s, i + 1);
    state.enemy.defense = 1100;
    const r = run(state);
    assert.equal(r.summary.skillHits, 9);
    assert.equal(r.summary.singleCast, true);
    const floor = raw => Math.max(raw - 1100, raw * 0.05);
    const explosion = floor(825 * (1 + pct / 100) * scales[i]);
    close(r.executions[0].total, explosion);
    let total = explosion;
    for (let n = 1; n <= 8; n++) {
      const raw = 825 * (1 + pct * n / 895);
      close(r.executions[n].stages.attackPower.outputs.finalAtk, raw);
      close(r.executions[n].total, floor(raw));
      total += floor(raw);
    }
    close(r.summary.primary.value, total);
  }
  s.enemy.defense = 1100;
  const full = calculate(s, { adapter: standardAdapter, withCurve: true });
  close(full.summary.primary.value, 5859.1899441340785);
  assert.equal(full.skillOutput.type, 'duration');
  assert.equal(full.resistanceCurve.metricLabel, '技能 DPS');
  close(full.resistanceCurve.currentY, full.skillOutput.dps);
  close(full.resistanceCurve.currentY, 5859.1899441340785 / 10);
  close(full.resistanceCurve.baselineY, 15194.748603351955 / 10);
  const off = setTalentInput(s, key, 0);
  close(run(off).summary.primary.value, 4840);
  assert.equal(run(off).executions.length, 1);
  const part = decodeState(encodeState(setTalentInput(s, key, 3)));
  assert.equal(run(part).executions.length, 4);
  close(run(part).summary.primary.value, full.executions.slice(0, 4).reduce((v,row) => v + row.total, 0));
  const x = run(withModule(s, 'CEN-X', 3));
  const base = x.summary.baseAttack;
  close(x.executions[1].stages.damageBase.outputs.basicDamage, base * (1.06 + 80 / 895) * 1.1);
  close(x.executions[0].stages.damageBase.outputs.basicDamage, base * 1.86 * 4 * 1.1);
  assert.equal(run(setSkillSelection(s,'normal')).executions.length, 1);
});

test('歌蕾蒂娅区分二技能攻击窗口与三技能龙卷风，浊心斯卡蒂只计本体 20 跳', () => {
  const s2 = run(setup('char_474_glady','sk2')).summary;
  assert.equal(s2.frames, 81);
  assert.equal(s2.attackRounds, 7);
  close(s2.totalDamage, 851 * 1.8 * 1.3 * 7);
  for (const [id, count, damage] of [
    ['char_474_glady', 6, 851 * 1.3 * 1.3 * 0.7],
    ['char_1012_skadi2', 20, 418 * 1.15 * 0.7],
  ]) {
    const s = setup(id, 'sk3');
    s.enemy.resistance = 30;
    s.skill.selfAspd = 100;
    const m = run(s).summary;
    assert.equal(m.castRounds, count);
    close(m.castDamage, count * damage);
  }
});

test('琴柳 S3 先脆弱后落旗，停攻不重复；卡涅利安 S2 仅蓄力加攻', () => {
  const flag = setup('char_479_sleach', 'sk3');
  flag.enemy.defense = 500;
  const caster = setup('char_426_billro', 'sk2');
  for (const [i, factor] of [1.15,1.15,1.15,1.2,1.2,1.2,1.25,1.25,1.27,1.3].entries()) {
    const f = run(setSkillLevelSelection(flag, i + 1)).summary;
    assert.equal(f.singleCast, true);
    close(f.primary.value, (586 * [1.7,1.8,1.9,2,2.1,2.2,2.4,2.6,2.8,3][i] - 500) * factor);
    const c = setSkillLevelSelection(caster, i + 1);
    const m = run(c).summary;
    assert.equal(m.frames, [48,48,48,42,42,42,36,36,36,27][i]);
    const rounds = Math.ceil(750 / m.frames) - 1;
    close(m.totalDamage, 926 * (1 + [5,5,10,10,10,15,15,15,20,20][i] / 100) * rounds);
    close(run(setTalentInput(c,'char_426_billro:skill:sk2:charged',false)).summary.totalDamage, 926 * rounds);
  }
  close(run(setTalentInput(flag,'char_479_sleach:skill:sk3:inFlagRange',false)).summary.primary.value, 1258);
});
