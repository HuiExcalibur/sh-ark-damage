import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { renderTalentCard } from '../src/runtime/ui/controls.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const close = (actual, expected, message = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-5, `${message} ${actual} != ${expected}`);
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level,
);
const withModule = (state, id, type, stage, potential = 1) => {
  const module = getOperatorById(id).modules.find(item => item.type === type);
  assert.ok(module, `${id} ${type}`);
  return setModuleStageSelection(setModuleSelection(setPotentialSelection(state, potential), module.id), stage);
};
const target = (state, defense = 0, resistance = 0, extra = {}) =>
  ({ ...state, enemy: { ...state.enemy, defense, resistance, ...extra } });

test('烛煌熔点引爆：灼燃爆发一次 350% 元素伤，P5 与 PRI-X 档位、元素抗性与 5% 保底', () => {
  const id = 'char_1040_blaze2';
  const burstKey = 'char_1040_blaze2:talent:1:burnBurst';
  const countKey = 'char_1040_blaze2:talent:1:explicitCount';
  const state = setup(id, 'sk3');
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 752 * 2.15);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'arts', 'onHit', 25], ['blaze2-melting', 'elemental', 'explicitCount', 1],
      ['blaze2-burning-hit', 'elemental', 'explicitCount', 25]]);
  close(fullRows[1].singleDamage, 1616.8 * 3.5);
  close(fullRows[1].total, 1616.8 * 3.5);
  close(full.roundDamage, 1616.8);
  close(full.castDamage, 1616.8 * (25 + 20 + 3.5));
  // 元素伤害走 EpDamageResistance 与 5% 保底，不影响法术主击。
  const { summary: er20, executions: er20Rows } = run(target(state, 0, 0, { elementalResistance: 20 }));
  close(er20Rows[0].singleDamage, 1616.8);
  close(er20Rows[1].singleDamage, 1616.8 * 3.5 * 0.8);
  close(er20.castDamage, 1616.8 * (25 + (20 + 3.5) * 0.8));
  close(run(target(state, 0, 0, { elementalResistance: 100 })).executions[1].singleDamage, 1616.8 * 3.5 * 0.05);
  // 次数可调；0 次或关闭爆发条件均不计并给出缺项。
  const { summary: three, executions: threeRows } = run(setTalentInput(state, countKey, 3));
  assert.equal(threeRows[1].expectedCount, 3);
  close(three.castDamage, 1616.8 * (25 + 20 + 3.5 * 3));
  const zero = run(setTalentInput(state, countKey, 0));
  assert.deepEqual(zero.executions.map(row => row.id), ['primary', 'blaze2-burning-hit']);
  assert.equal(zero.summary.scenarioDamage, undefined);
  assert.match(zero.coverage.missing.join(''), /熔点引爆触发次数为 0/);
  const off = run(setTalentInput(state, burstKey, false));
  assert.deepEqual(off.executions.map(row => row.id), ['primary', 'blaze2-burning-hit']);
  assert.match(off.coverage.missing.join(''), /未勾选「当前目标在本窗口发生灼燃损伤爆发」/);
  // 潜能 4 加 31 攻击；潜能 5 将倍率提升至 380%。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(state, 4));
  close(p4.finalAtk, 783 * 2.15);
  close(p4Rows[1].singleDamage, 783 * 2.15 * 3.5);
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(state, 5));
  close(p5.finalAtk, 783 * 2.15);
  close(p5Rows[1].singleDamage, 783 * 2.15 * 3.8);
  // PRI-X 二/三级：倍率 390%/420%，且对处于元素爆发目标的 110% 伤害倍率同时放大附伤。
  const { summary: x2, executions: x2Rows } = run(withModule(state, id, 'PRI-X', 2, 1));
  close(x2.finalAtk, 818 * 2.15);
  close(x2Rows[0].singleDamage, 818 * 2.15 * 1.1);
  close(x2Rows[1].singleDamage, 818 * 2.15 * 3.9 * 1.1);
  const { summary: x3, executions: x3Rows } = run(withModule(state, id, 'PRI-X', 3, 1));
  close(x3.finalAtk, 834 * 2.15);
  close(x3Rows[1].singleDamage, 834 * 2.15 * 4.2 * 1.1);
  const { summary: x2p5, executions: x2p5Rows } = run(withModule(state, id, 'PRI-X', 2, 5));
  close(x2p5.finalAtk, (818 + 31) * 2.15);
  close(x2p5Rows[1].singleDamage, (818 + 31) * 2.15 * 4.2 * 1.1);
  const { summary: x3p5, executions: x3p5Rows } = run(withModule(state, id, 'PRI-X', 3, 5));
  close(x3p5.finalAtk, (834 + 31) * 2.15);
  close(x3p5Rows[1].singleDamage, (834 + 31) * 2.15 * 4.5 * 1.1);
  // PRI-Y 不改第一天赋倍率。
  const { summary: y3, executions: y3Rows } = run(withModule(state, id, 'PRI-Y', 3, 1));
  close(y3.finalAtk, 839 * 2.15);
  close(y3Rows[1].singleDamage, 839 * 2.15 * 3.5);
  // 一、二技能为 tickOnly 周期单跳口径，当前引擎过滤直接附伤组件（既定阻塞）。
  const { summary: sk1, executions: sk1Rows } = run(setup(id, 'sk1'));
  assert.equal(sk1.tickOnly, true);
  assert.equal(sk1Rows.length, 1);
});

test('司霆惊蛰追责：开技落雷一次 100% 法伤，目标地面范围条件与明断倍率不放大附伤', () => {
  const id = 'char_1043_leizi2';
  const groundKey = 'char_1043_leizi2:talent:2:targetGroundInRange';
  const countKey = 'char_1043_leizi2:talent:2:explicitCount';
  // 旧单轮用例：S2 已改为固定窗口 steady，手动切回单次命中口径以保留原数值期望。
  const base = setup(id, 'sk2');
  const state = { ...base, skill: { ...base.skill, measure: 'hit' } };
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 390 * 5.5);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 1], ['leizi2-duty', 'arts', 'explicitCount', 1]]);
  close(fullRows[0].singleDamage, 390 * 5.5 * 1.5 * 1.07, '明断只放大主击');
  close(fullRows[1].singleDamage, 390 * 5.5);
  close(full.roundDamage, 390 * 5.5 * 1.5 * 1.07);
  close(full.scenarioDamage, 390 * 5.5 * 1.5 * 1.07 + 390 * 5.5);
  // 法术抗性 30 与 100：落雷独立走法抗与 5% 保底。
  const { summary: resisted, executions: resistedRows } = run(target(state, 0, 30));
  close(resistedRows[0].singleDamage, 390 * 5.5 * 1.5 * 1.07, '主击物理不受法抗影响');
  close(resistedRows[1].singleDamage, 390 * 5.5 * 0.7);
  close(resisted.scenarioDamage, 390 * 5.5 * 1.5 * 1.07 + 390 * 5.5 * 0.7);
  close(run(target(state, 0, 100)).executions[1].singleDamage, 390 * 5.5 * 0.05);
  // 次数可调；0 次或目标不在范围地面均不计并给出缺项。
  const { summary: three, executions: threeRows } = run(setTalentInput(state, countKey, 3));
  assert.equal(threeRows[1].expectedCount, 3);
  close(three.scenarioDamage, 390 * 5.5 * 1.5 * 1.07 + 390 * 5.5 * 3);
  const zero = run(setTalentInput(state, countKey, 0));
  assert.equal(zero.executions.length, 1);
  assert.equal(zero.summary.scenarioDamage, undefined);
  assert.match(zero.coverage.missing.join(''), /追责触发次数为 0/);
  const off = run(setTalentInput(state, groundKey, false));
  assert.equal(off.executions.length, 1);
  assert.match(off.coverage.missing.join(''), /未勾选「当前目标位于地面且在攻击范围内」/);
  // 潜能 4 加 29 攻击；P3/P5 只改战栗秒数与第一天赋，不改变追责倍率。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(state, 4));
  close(p4.finalAtk, 419 * 5.5);
  close(p4Rows[1].singleDamage, 419 * 5.5);
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(state, 5));
  close(p5.finalAtk, 419 * 5.5);
  close(p5Rows[1].singleDamage, 419 * 5.5);
  // LIB-X 三级：面板 432、明断 113% 只放大主击，追责仍按最终攻击力 100%。
  const { summary: x3, executions: x3Rows } = run(withModule(state, id, 'LIB-X', 3, 1));
  close(x3.finalAtk, 432 * 5.5);
  close(x3Rows[0].singleDamage, 432 * 5.5 * 1.5 * 1.13);
  close(x3Rows[1].singleDamage, 432 * 5.5);
});

test('真言噤声限域：麻痹触发一次 135% 元素伤，P5 与 PRI-X 档位、真言在场开关', () => {
  const id = 'char_4204_mantra';
  const fieldKey = 'char_4204_mantra:talent:1:onField';
  const countKey = 'char_4204_mantra:talent:1:explicitCount';
  const burstKey = 'char_4204_mantra:skill:sk2:explicitCount';
  const state = setup(id, 'sk2');
  const { summary: full, executions: fullRows } = run(setTalentInput(state, burstKey, 0));
  close(full.finalAtk, 755);
  assert.equal(full.measure, 'window');
  assert.equal(full.windowDuration, 25);
  assert.equal(full.frames, 24);
  assert.equal(full.attackRounds, 31);
  const primary = fullRows.find(row => row.id === 'primary');
  const silence = fullRows.find(row => row.id === 'mantra-silence');
  assert.ok(primary && silence);
  assert.deepEqual([primary.trigger, primary.expectedCount], ['onHit', 31]);
  assert.deepEqual([silence.trigger, silence.expectedCount], ['explicitCount', 1]);
  close(primary.singleDamage, 755 * 2.4);
  close(silence.singleDamage, 755 * 1.35);
  close(full.roundDamage, 755 * 2.4);
  close(full.totalDamage, 755 * 2.4 * 31 + 755 * 1.35);
  const withBurst = run(state);
  const burst = withBurst.executions.find(row => row.id === 'mantra2-burst');
  assert.ok(burst);
  assert.deepEqual([burst.trigger, burst.expectedCount], ['explicitCount', 31]);
  close(burst.singleDamage, 755 * 0.25);
  close(withBurst.summary.totalDamage, full.totalDamage + 755 * 0.25 * 31);
  const oneBurst = run(setTalentInput(state, burstKey, 1));
  assert.equal(oneBurst.executions.find(row => row.id === 'mantra2-burst').expectedCount, 1);
  close(oneBurst.summary.totalDamage, full.totalDamage + 755 * 0.25);
  const er20Rows = run(target(state, 0, 0, { elementalResistance: 20 })).executions;
  close(er20Rows.find(row => row.id === 'primary').singleDamage, 755 * 2.4);
  close(er20Rows.find(row => row.id === 'mantra-silence').singleDamage, 755 * 1.35 * 0.8);
  close(er20Rows.find(row => row.id === 'mantra2-burst').singleDamage, 755 * 0.25 * 0.8);
  close(run(target(state, 0, 0, { elementalResistance: 100 })).executions.find(row => row.id === 'mantra2-burst').singleDamage, 755 * 0.25 * 0.05);
  const threeRows = run(setTalentInput(state, countKey, 3)).executions;
  assert.equal(threeRows.find(row => row.id === 'mantra-silence').expectedCount, 3);
  const zero = run(setTalentInput(state, countKey, 0));
  assert.equal(zero.executions.length, 2);
  assert.match(zero.coverage.missing.join(''), /噤声限域触发次数为 0/);
  const off = run(setTalentInput(state, fieldKey, false));
  assert.equal(off.executions.length, 2);
  assert.match(off.coverage.missing.join(''), /未勾选「真言在场」/);
  const { summary: p4, executions: p4Rows } = run(setTalentInput(setPotentialSelection(state, 4), burstKey, 0));
  close(p4.finalAtk, 786);
  close(p4Rows.find(row => row.id === 'mantra-silence').singleDamage, 786 * 1.35);
  const { summary: p5, executions: p5Rows } = run(setTalentInput(setPotentialSelection(state, 5), burstKey, 0));
  close(p5.finalAtk, 786);
  close(p5Rows.find(row => row.id === 'mantra-silence').singleDamage, 786 * 1.45);
  const { summary: x2, executions: x2Rows } = run(setTalentInput(withModule(state, id, 'PRI-X', 2, 1), burstKey, 0));
  close(x2.finalAtk, 824);
  close(x2Rows.find(row => row.id === 'primary').singleDamage, 824 * 2.4 * 1.1);
  close(x2Rows.find(row => row.id === 'mantra-silence').singleDamage, 824 * 1.55 * 1.1);
  const { summary: x3, executions: x3Rows } = run(setTalentInput(withModule(state, id, 'PRI-X', 3, 1), burstKey, 0));
  close(x3.finalAtk, 842);
  close(x3Rows.find(row => row.id === 'mantra-silence').singleDamage, 842 * 1.60 * 1.1);
  const { summary: x2p5, executions: x2p5Rows } = run(setTalentInput(withModule(state, id, 'PRI-X', 2, 5), burstKey, 0));
  close(x2p5.finalAtk, 824 + 31);
  close(x2p5Rows.find(row => row.id === 'mantra-silence').singleDamage, (824 + 31) * 1.65 * 1.1);
  const { summary: x3p5, executions: x3p5Rows } = run(setTalentInput(withModule(state, id, 'PRI-X', 3, 5), burstKey, 0));
  close(x3p5.finalAtk, 842 + 31);
  close(x3p5Rows.find(row => row.id === 'mantra-silence').singleDamage, (842 + 31) * 1.70 * 1.1);
});

test('圣聆初雪无垠的雪景：积雪经过一次 75% 法伤，P5 与 PLX-Y 档位、地面目标开关', () => {
  const id = 'char_1046_sbell2';
  const groundKey = 'char_1046_sbell2:talent:1:groundTarget';
  const countKey = 'char_1046_sbell2:talent:1:explicitCount';
  const state = setup(id, 'sk1');
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 916);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'arts', 'onHit', 1], ['sbell2-snow', 'arts', 'explicitCount', 1]]);
  close(fullRows[0].singleDamage, 916 * 5.2);
  close(fullRows[1].singleDamage, 916 * 0.75);
  close(full.roundDamage, 916 * 5.2);
  close(full.scenarioDamage, 916 * 5.2 + 916 * 0.75);
  // 法抗 30 与 100：主击与积雪法伤各自结算法抗与 5% 保底。
  const { summary: resisted, executions: resistedRows } = run(target(state, 0, 30));
  close(resistedRows[0].singleDamage, 916 * 5.2 * 0.7);
  close(resistedRows[1].singleDamage, 916 * 0.75 * 0.7);
  close(resisted.scenarioDamage, 916 * 5.2 * 0.7 + 916 * 0.75 * 0.7);
  close(run(target(state, 0, 100)).executions[1].singleDamage, 916 * 0.75 * 0.05);
  // 次数可调；0 次或目标非地面均不计并给出缺项。
  const threeRows = run(setTalentInput(state, countKey, 3)).executions;
  assert.equal(threeRows[1].expectedCount, 3);
  const zero = run(setTalentInput(state, countKey, 0));
  assert.equal(zero.executions.length, 1);
  assert.match(zero.coverage.missing.join(''), /无垠的雪景触发次数为 0/);
  const off = run(setTalentInput(state, groundKey, false));
  assert.equal(off.executions.length, 1);
  assert.match(off.coverage.missing.join(''), /未勾选「目标为地面敌人」/);
  // 潜能 4 加 34 攻击；潜能 5 将倍率提升至 80%。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(state, 4));
  close(p4.finalAtk, 950);
  close(p4Rows[1].singleDamage, 950 * 0.75);
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(state, 5));
  close(p5.finalAtk, 950);
  close(p5Rows[1].singleDamage, 950 * 0.80);
  // PLX-Y 二/三级：倍率 90%/100%，模组 115% 伤害倍率同时放大附伤；P5 各再加 5%。
  const { summary: y2, executions: y2Rows } = run(withModule(state, id, 'PLX-Y', 2, 1));
  close(y2.finalAtk, 978);
  close(y2Rows[0].singleDamage, 978 * 5.2 * 1.15);
  close(y2Rows[1].singleDamage, 978 * 0.90 * 1.15);
  const { summary: y3, executions: y3Rows } = run(withModule(state, id, 'PLX-Y', 3, 1));
  close(y3.finalAtk, 991);
  close(y3Rows[1].singleDamage, 991 * 1.00 * 1.15);
  const { summary: y2p5, executions: y2p5Rows } = run(withModule(state, id, 'PLX-Y', 2, 5));
  close(y2p5.finalAtk, 978 + 34);
  close(y2p5Rows[1].singleDamage, (978 + 34) * 0.95 * 1.15);
  const { summary: y3p5, executions: y3p5Rows } = run(withModule(state, id, 'PLX-Y', 3, 5));
  close(y3p5.finalAtk, 991 + 34);
  close(y3p5Rows[1].singleDamage, (991 + 34) * 1.05 * 1.15);
});

test('批 E 界面与分享：条件默认、触发次数与分享往返一致', () => {
  const blaze = setup('char_1040_blaze2', 'sk3');
  const blazeCard = renderTalentCard(blaze);
  assert.match(blazeCard, /data-talent-input="char_1040_blaze2:talent:1:burnBurst"[^>]*checked/);
  assert.match(blazeCard, /data-talent-number="char_1040_blaze2:talent:1:explicitCount"[^>]*value="1"/);
  const leizi = setTalentInput(setup('char_1043_leizi2', 'sk2'), 'char_1043_leizi2:talent:2:explicitCount', 2);
  const restoredLeizi = decodeState(encodeState(leizi));
  assert.equal(restoredLeizi.talentInputs['char_1043_leizi2:talent:2:explicitCount'], 2);
  close(run(restoredLeizi).executions[1].expectedCount, 2);
  const leiziCard = renderTalentCard(leizi);
  assert.match(leiziCard, /data-talent-input="char_1043_leizi2:talent:2:targetGroundInRange"[^>]*checked/);
  assert.match(leiziCard, /data-talent-number="char_1043_leizi2:talent:2:explicitCount"[^>]*value="2"/);
  const mantra = setup('char_4204_mantra', 'sk2');
  const mantraCard = renderTalentCard(mantra);
  assert.match(mantraCard, /data-talent-input="char_4204_mantra:talent:1:onField"[^>]*checked/);
  assert.match(mantraCard, /data-talent-number="char_4204_mantra:talent:1:explicitCount"[^>]*value="1"/);
  const sbell = setup('char_1046_sbell2', 'sk1');
  const sbellCard = renderTalentCard(sbell);
  assert.match(sbellCard, /data-talent-input="char_1046_sbell2:talent:1:groundTarget"[^>]*checked/);
  assert.match(sbellCard, /data-talent-number="char_1046_sbell2:talent:1:explicitCount"[^>]*value="1"/);
});
