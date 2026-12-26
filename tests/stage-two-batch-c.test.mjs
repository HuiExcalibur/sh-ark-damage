import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { describeTalents } from '../src/runtime/mechanics/passives.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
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
const setup = (id, skill, level = 10) => {
  let state = setSkillLevelSelection(
    setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level,
  );
  if (id === 'char_1041_angel2') {
    state = setTalentInput(state, 'char_1041_angel2:talent:2:isLateranoAmmo', false);
  }
  if (id === 'char_4133_logos') {
    state = setTalentInput(state, 'char_4133_logos:talent:2:decreeActive', false);
  }
  return state;
};
const withModule = (state, id, type, stage, potential = 1) => {
  const module = getOperatorById(id).modules.find(item => item.type === type);
  assert.ok(module, `${id} ${type}`);
  return setModuleStageSelection(setModuleSelection(setPotentialSelection(state, potential), module.id), stage);
};
const target = (state, defense = 0, resistance = 0, extra = {}) =>
  ({ ...state, enemy: { ...state.enemy, defense, resistance, ...extra } });
const detail = (state, id, name) => {
  const operator = getOperatorById(id);
  const skill = operator.skills.find(item => item.id === state.skill.id);
  return describeTalents(id, computeOperatorPanel(operator, state.operator), {
    talentInputs: state.talentInputs ?? {}, skillId: state.skill.id, skillLevel: state.skill.level,
    skillRule: skillRule(operator, skill, state.skill.level),
  }).find(item => item.name === name);
};

test('新约能天使火力电台：自身每轮耗弹逐发判定、单次 150% 先扣防再加权，不再乘五连击段数', () => {
  const id = 'char_1041_angel2';
  const state = setup(id, 'sk1');
  const shotsKey = 'char_1041_angel2:talent:1:shots';
  const atk = 778 * 1.09; // 铳弹协约未选入时仍为弹药类干员提供 +9% 攻击力
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, atk);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 8], ['angel2-radio-bombard', 'physical', 'onAttack', 2]]);
  close(fullRows[0].singleDamage, atk * 2.5);
  close(fullRows[1].singleDamage, atk * 1.5);
  close(fullRows[1].probability, 0.25);
  close(full.roundDamage, atk * 2.5 + atk * 1.5 * 0.25);
  const { summary: guarded, executions: guardedRows } = run(target(state, 500, 0));
  close(guardedRows[0].singleDamage, atk * 2.5 - 500);
  close(guardedRows[1].singleDamage, atk * 1.5 - 500);
  close(guarded.roundDamage, atk * 2.5 - 500 + (atk * 1.5 - 500) * 0.25);
  // 2200 防：主击与轰炸均落入 5% 保底。
  close(run(target(state, 2200, 0)).executions[0].singleDamage, atk * 2.5 * 0.05);
  close(run(target(state, 2200, 0)).executions[1].singleDamage, atk * 1.5 * 0.05);
  // 本轮耗弹数可调：1 发 → 0.25 次期望；0 发不计。
  close(run(setTalentInput(state, shotsKey, 1)).executions[1].expectedCount, 2);
  close(run(setTalentInput(state, shotsKey, 1)).summary.roundDamage, atk * 2.5 + atk * 1.5 * 0.25);
  const zero = run(setTalentInput(state, shotsKey, 0));
  assert.equal(zero.executions.length, 1);
  close(zero.summary.roundDamage, atk * 2.5);
  assert.match(zero.coverage.missing.join(''), /本轮自身消耗弹药数为 0/);
  // 三技能五连击 160%：攻击 +30% 与 +9% 加算（778×1.39），轰炸只按 5 发算 1.25 次，不乘 5 段。
  const { summary: sk3, executions: sk3Rows } = run(setup(id, 'sk3'));
  const sk3Atk = 778 * 1.39;
  close(sk3.finalAtk, sk3Atk);
  close(sk3Rows[0].expectedCount, 50);
  close(sk3Rows[1].expectedCount, 12.5);
  close(sk3.roundDamage, sk3Atk * 1.6 * 5 + sk3Atk * 1.5 * 1.25);
  close(sk3.roundDamage, 10679.0225);
});

test('新约能天使火力电台：潜能 4 加攻击、潜能 5 与 GEE-X 档位改概率和单次倍率', () => {
  const id = 'char_1041_angel2';
  const state = setup(id, 'sk1');
  for (const [stage, potential, atk, chance, scale] of [
    [0, 4, 778 + 30, 0.25, 1.5],
    [0, 5, 778 + 30, 0.25, 1.65],
    [1, 1, 778 + 50, 0.25, 1.5],
    [2, 1, 778 + 58, 0.30, 1.65],
    [2, 5, 778 + 58 + 30, 0.30, 1.80],
    [3, 1, 778 + 65, 0.35, 1.85],
    [3, 5, 778 + 65 + 30, 0.35, 2.0],
  ]) {
    const s = stage ? withModule(state, id, 'GEE-X', stage, potential) : setPotentialSelection(state, potential);
    assert.equal(computeOperatorPanel(getOperatorById(id), s.operator).baseAtk, atk, `${stage}/${potential} 面板`);
    const { summary: m, executions: mRows } = run(s);
    const finalAtk = atk * (potential >= 3 ? 1.13 : 1.09);
    close(m.finalAtk, finalAtk);
    close(mRows[1].probability, chance, `${stage}/${potential} 概率`);
    close(mRows[1].singleDamage, finalAtk * scale, `${stage}/${potential} 单次轰炸`);
    close(mRows[1].expectedCount, 8 * chance, `${stage}/${potential} 整匣期望次数`);
    close(m.roundDamage, finalAtk * 2.5 + finalAtk * scale * chance);
  }
});

test('逻各斯语汇演化：唯一可选目标保留 40% 概率与 60% 额外法伤，P5 与 Y/Δ 模组换档', () => {
  const id = 'char_4133_logos';
  const base = setup(id, 'sk1');
  const { summary: full, executions: fullRows } = run(base);
  close(full.finalAtk, 761 * 2);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'arts', 'onHit', 1], ['logos-evolution-arts', 'arts', 'onAttack', 0.4]]);
  close(fullRows[1].singleDamage, 1522 * 0.6);
  close(full.roundDamage, 1522 + 1522 * 0.6 * 0.4);
  const { summary: resisted, executions: resistedRows } = run(target(base, 0, 30));
  close(resistedRows[0].singleDamage, 1522 * 0.7);
  close(resisted.roundDamage, 1522 * 0.7 + 1522 * 0.6 * 0.7 * 0.4);
  // 潜能 4 加 27 攻击；潜能 5 只提高额外法伤倍率 60%→65%。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(base, 4));
  close(p4.finalAtk, 788 * 2);
  close(p4Rows[1].singleDamage, 1576 * 0.6);
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(base, 5));
  close(p5.finalAtk, 1576);
  close(p5Rows[1].singleDamage, 1576 * 0.65);
  close(p5.roundDamage, 1576 + 1576 * 0.65 * 0.4);
  for (const [stage, atk, scale] of [[2, 761 + 50, 0.63], [3, 761 + 60, 0.65]]) {
    const s = withModule(base, id, 'CCR-Y', stage, 1);
    assert.equal(computeOperatorPanel(getOperatorById(id), s.operator).baseAtk, atk);
    const { summary: m, executions: mRows } = run(s);
    close(m.finalAtk, atk * 2);
    close(mRows[1].singleDamage, atk * 2 * scale);
    close(mRows[1].expectedCount, 0.4);
    close(m.roundDamage, atk * 2 + atk * 2 * scale * 0.4);
  }
  // Y 三级 P5：63%+5%=68%，攻击 761+60+27=848。
  const y3p5Rows = run(withModule(base, id, 'CCR-Y', 3, 5)).executions;
  close(y3p5Rows[1].singleDamage, 848 * 2 * 0.70);
});

test('逻各斯 Δ 模组语汇演化：概率 50%/60%，凋亡爆发追加 40%/60% 元素段，复选框可关', () => {
  const id = 'char_4133_logos';
  const base = setup(id, 'sk1');
  const burstKey = 'char_4133_logos:talent:1:necroticBurst';
  for (const [stage, atkBonus, chance, arts, elem] of [[2, 54, 0.5, 0.60, 0.40], [3, 67, 0.6, 0.60, 0.60]]) {
    const s = withModule(base, id, 'CCR-Δ', stage, 1);
    const atk = (761 + atkBonus) * 2;
    const { summary: m, executions: mRows } = run(s);
    assert.deepEqual(mRows.map(row => [row.id, row.damageType]),
      [['primary', 'arts'], ['logos-evolution-arts', 'arts'], ['logos-evolution-elemental', 'elemental']]);
    close(m.finalAtk, atk);
    close(mRows[1].singleDamage, atk * arts);
    close(mRows[1].expectedCount, chance);
    close(mRows[2].singleDamage, atk * elem);
    close(mRows[2].expectedCount, chance);
    close(m.roundDamage, atk + atk * arts * chance + atk * elem * chance);
    // 元素抗性 20：只影响元素追加段。
    const erRows = run(target(s, 0, 30, { elementalResistance: 20 })).executions;
    close(erRows[1].singleDamage, atk * arts * 0.7);
    close(erRows[2].singleDamage, atk * elem * 0.8);
    // 关闭爆发：只保留法术额外段并给出缺项。
    const off = run(setTalentInput(s, burstKey, false));
    assert.deepEqual(off.executions.map(row => row.id), ['primary', 'logos-evolution-arts']);
    assert.match(off.coverage.missing.join(''), /未勾选「目标处于凋亡损伤爆发期间」/);
    assert.equal(detail(s, id, '语汇演化').inputs.some(input => input.key === burstKey), true);
  }
  const y2 = withModule(base, id, 'CCR-Y', 2, 1);
  assert.equal(detail(y2, id, '语汇演化').inputs.some(input => input.key === burstKey), false, 'Y 模组不出现爆发开关');
});

test('逻各斯剜魂具辞：目标法抗 -10、受法伤攻击倍率后法抗前 +150/165，主击与语汇追加段分别结算', () => {
  const id = 'char_4133_logos';
  const base = setup(id, 'sk1');
  const decreeKey = 'char_4133_logos:talent:2:decreeActive';
  const marked = setTalentInput(base, decreeKey, true);
  const { summary: m, executions: mRows } = run(target(marked, 0, 30));
  assert.equal(m.effectiveRes, 20, '30 法抗 -10');
  close(m.finalAtk, 1522);
  // 主击 basic=1522+150=1672；法抗 20 → 1672×0.8=1337.6。
  close(mRows[0].singleDamage, (1522 + 150) * 0.8);
  // 语汇演化 60%=913.2，另加固定 150 后 1063.2 ×0.8=850.56，按 40% 概率。
  close(mRows[1].singleDamage, 1522 * 0.6 * 0.8);
  close(mRows[2].singleDamage, 150 * 0.8);
  close(m.roundDamage, 1522 * 0.6 * 0.8 * 0.4 + 150 * 0.8 * 0.4 + (1522 + 150) * 0.8);
  // 0 法抗：法抗不降为负，主击 1672；追加段 (913.2+150)×0.4=425.28。
  close(run(setTalentInput(marked, decreeKey, true)).summary.roundDamage, 1522 + 150 + (1522 * 0.6 + 150) * 0.4);
  // 潜能 3 起固定加伤 165：P2 为 150，P3 为 165（攻击均 1522）。
  const { summary: p2, executions: p2Rows } = run(setPotentialSelection(marked, 2));
  const { summary: p3, executions: p3Rows } = run(setPotentialSelection(marked, 3));
  close(p2Rows[0].singleDamage, 1522 + 150);
  close(p2.roundDamage, 1522 + 150 + (1522 * 0.6 + 150) * 0.4);
  close(p3Rows[0].singleDamage, 1522 + 165);
  close(p3.roundDamage, 1522 + 165 + (1522 * 0.6 + 165) * 0.4);
  // 关闭开关：不加固定法伤也不减抗，并给出缺项。
  const off = run(target(base, 0, 30));
  close(off.summary.effectiveRes, 30);
  close(off.summary.roundDamage, 1522 * 0.7 + 1522 * 0.6 * 0.7 * 0.4);
  assert.match(off.coverage.missing.join(''), /未勾选「目标处于剜魂具辞效果中」/);
  // Δ2 + P5：额外法伤倍率 65%，固定加伤 165；法抗 30→20 时元素段仍按 30 法抗无关。
  const delta = setTalentInput(withModule(base, id, 'CCR-Δ', 2, 5), decreeKey, true);
  const { summary: dm, executions: dmRows } = run(target(delta, 0, 30));
  close(dm.finalAtk, (761 + 27 + 54) * 2);
  const atk = (761 + 27 + 54) * 2;
  close(dmRows[0].singleDamage, (atk + 165) * 0.8);
  close(dmRows[1].singleDamage, atk * 0.65 * 0.8);
  close(dmRows[2].singleDamage, 165 * 0.8);
  close(dmRows[3].singleDamage, atk * 0.4);
  close(dm.roundDamage, (atk + 165) * 0.8 + (atk * 0.65 * 0.8 + 165 * 0.8) * 0.5 + atk * 0.4 * 0.5);
});

test('逻各斯二技能 tickOnly 单跳过滤语汇演化附伤，剔魂具辞减抗与加伤仍作用于主跳', () => {
  const id = 'char_4133_logos';
  const base = setup(id, 'sk2');
  const { summary: off, executions: offRows } = run(base);
  assert.equal(off.tickOnly, true);
  close(off.finalAtk, 761);
  assert.equal(offRows.length, 1, 'tickOnly 过滤语汇演化附伤组件');
  close(off.roundDamage, 761 * 0.75);
  const { summary: on, executions: onRows } = run(setTalentInput(base, 'char_4133_logos:talent:2:decreeActive', true));
  assert.equal(onRows.length, 1);
  close(on.finalDamage, 761 * 0.75 + 150);
  assert.equal(run(setTalentInput(base, 'char_4133_logos:talent:2:decreeActive', true)).summary.roundDamage, 761 * 0.75 + 150);
});

test('克莱门莎生死定夺：物理攻击按 25%/50% 概率替换主击倍率 135%/150%，不追加独立段', () => {
  const id = 'char_4231_clemnt';
  const base = setup(id, 'sk1');
  const loweredKey = 'char_4231_clemnt:talent:1:defenseLowered';
  // 一技能 290%，默认目标防御低于初始：50% 概率 ×135%。
  const { summary: full, executions: fullRows } = run(base);
  close(full.finalAtk, 1030);
  close(full.proc.chance, 0.5);
  close(full.proc.scale, 1.35);
  close(full.finalDamage, 1030 * 2.9 * (0.5 + 0.5 * 1.35));
  assert.ok(!fullRows?.some(row => row.id.includes('talent')), '不追加独立伤害段');
  // 未降低防御：25% 概率；期望 0.75×2987 + 0.25×4032.45。
  const normal = run(setTalentInput(base, loweredKey, false));
  close(normal.summary.proc.chance, 0.25);
  close(normal.summary.finalDamage, 1030 * 2.9 * (0.75 + 0.25 * 1.35));
  assert.match(normal.coverage.missing.join(''), /未勾选「目标防御力低于初始值」，按基础 25% 概率取期望/);
  // 1200 防：未触发 2987−1200，触发 4032.45−1200，再各取 5% 保底后加权。
  const guarded = run(target(base, 1200, 0)).summary;
  close(guarded.proc.normal.damage, 2987 - 1200);
  close(guarded.proc.active.damage, 4032.45 - 1200);
  close(guarded.finalDamage, 0.5 * (2987 - 1200) + 0.5 * (4032.45 - 1200));
  // 潜能 3 起倍率 150%；潜能 4 再加 35 攻击。
  const p2 = run(setPotentialSelection(base, 2)).summary;
  close(p2.proc.scale, 1.35);
  const p3 = run(setPotentialSelection(base, 3)).summary;
  close(p3.proc.scale, 1.5);
  close(p3.finalAtk, 1030);
  close(p3.finalDamage, 1030 * 2.9 * (0.5 + 0.5 * 1.5));
  const p5 = run(setPotentialSelection(base, 5)).summary;
  close(p5.finalAtk, 1065);
  close(p5.proc.scale, 1.5);
  close(p5.finalDamage, 1065 * 2.9 * (0.5 + 0.5 * 1.5));
  // 二技能 250% 单体物理同样按物理主击概率生效。
  const sk2 = run(setup(id, 'sk2')).summary;
  close(sk2.finalDamage, 1030 * 2.5 * (0.5 + 0.5 * 1.35));
});

test('缇缇凝固的时光：非移动每次攻击 15% 法伤、沉睡每秒 30% 法伤，潜能与 INC-X 换档', () => {
  const id = 'char_4056_titi';
  const base = setup(id, 'sk3');
  const ticksKey = 'char_4056_titi:talent:1:ticks';
  const nonMovingKey = 'char_4056_titi:talent:1:nonMoving';
  const sleepingKey = 'char_4056_titi:talent:1:sleeping';
  const three = setTalentInput(base, ticksKey, 2);
  const { summary: full, executions: fullRows } = run(three);
  close(full.finalAtk, 598 * 2.8);
  const atk = 598 * 2.8;
  assert.equal(full.measure, 'window');
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger]),
    [['primary', 'arts', 'onHit'], ['titi-nonmoving', 'arts', 'onAttack'], ['titi-sleeping', 'arts', 'explicitCount']]);
  assert.equal(fullRows[1].expectedCount, full.attackRounds, '非移动附伤每轮 1 次');
  assert.equal(fullRows[2].expectedCount, 2, '沉睡持续法伤按技能有效跳数独立计入');
  close(fullRows[1].singleDamage, atk * 0.15);
  close(fullRows[2].singleDamage, atk * 0.30);
  close(full.roundDamage, atk + atk * 0.15);
  close(full.totalDamage, full.roundDamage * full.attackRounds + atk * 0.30 * 2);
  // 法抗 30：三段都按法术抗性结算。
  const resisted = run(target(three, 0, 30));
  close(resisted.summary.roundDamage, (atk + atk * 0.15) * 0.7);
  close(resisted.executions[2].singleDamage, atk * 0.30 * 0.7);
  close(resisted.summary.totalDamage, resisted.summary.roundDamage * resisted.summary.attackRounds + atk * 0.30 * 0.7 * 2);
  // 默认 30 跳（完整观察窗口）与显式 0 跳。
  const { summary: day, executions: dayRows } = run(base);
  close(dayRows[2].expectedCount, 30);
  close(day.roundDamage, atk + atk * 0.15);
  close(day.totalDamage, day.roundDamage * day.attackRounds + atk * 0.30 * 30);
  const zero = run(setTalentInput(base, ticksKey, 0));
  close(zero.summary.roundDamage, atk + atk * 0.15);
  assert.match(zero.coverage.missing.join(''), /凝固的时光沉睡有效跳数为 0/);
  // 两个条件可分别关闭。
  const onlyHit = run(setTalentInput(base, sleepingKey, false));
  assert.deepEqual(onlyHit.executions.map(row => row.id), ['primary', 'titi-nonmoving']);
  assert.match(onlyHit.coverage.missing.join(''), /未勾选「目标处于沉睡」/);
  const onlyDot = run(setTalentInput(three, nonMovingKey, false));
  assert.deepEqual(onlyDot.executions.map(row => row.id), ['primary', 'titi-sleeping']);
  assert.match(onlyDot.coverage.missing.join(''), /未勾选「目标非移动」/);

  // 潜能 3：非移动 16%、沉睡 32%（攻击仍 598）。
  const { summary: p3, executions: p3Rows } = run(setTalentInput(setPotentialSelection(base, 3), ticksKey, 2));
  close(p3Rows[1].singleDamage, atk * 0.16);
  close(p3Rows[2].singleDamage, atk * 0.32);
  assert.equal(p3Rows[2].expectedCount, 2);
  close(p3.roundDamage, atk + atk * 0.16);
  close(p3.totalDamage, p3.roundDamage * p3.attackRounds + atk * 0.32 * 2);
  // INC-X2 P1：攻击 598+45=643；20% / 35%。
  for (const [stage, atkBonus, p3on, nm, sl] of [
    [2, 45, false, 0.20, 0.35], [3, 53, false, 0.30, 0.40],
    [3, 53, true, 0.31, 0.42], [3, 53 + 26, true, 0.31, 0.42],
  ]) {
    let s = setPotentialSelection(base, p3on ? (atkBonus > 53 ? 4 : 3) : 1);
    s = setTalentInput(withModule(s, id, 'INC-X', stage, p3on ? (atkBonus > 53 ? 4 : 3) : 1), ticksKey, 2);
    const baseAtk = 598 + atkBonus;
    const a = baseAtk * 2.8;
    const { summary: m, executions: mRows } = run(s);
    close(m.finalAtk, a, `INC-X${stage} P${p3on ? '3+' : '1'} 攻击`);
    close(mRows[1].singleDamage, a * nm, `INC-X${stage} 非移动`);
    close(mRows[2].singleDamage, a * sl, `INC-X${stage} 沉睡`);
    assert.equal(mRows[2].trigger, 'explicitCount', `INC-X${stage} 沉睡独立跳数`);
    assert.equal(mRows[2].expectedCount, 2, `INC-X${stage} 沉睡 2 跳`);
    close(m.roundDamage, a + a * nm);
    close(m.totalDamage, m.roundDamage * m.attackRounds + a * sl * 2);
  }
});

test('批 C 界面与分享：开关默认满收益、往返保留，条件关闭给具体说明', () => {
  const angel = setTalentInput(setup('char_1041_angel2', 'sk1'), 'char_1041_angel2:talent:1:shots', 3);
  const restored = decodeState(encodeState(angel));
  assert.equal(restored.talentInputs['char_1041_angel2:talent:1:shots'], 3);
  close(run(restored).executions[1].expectedCount, 2);
  const angelCard = renderTalentCard(angel);
  assert.match(angelCard, /data-talent-number="char_1041_angel2:talent:1:shots"[^>]*value="1"[^>]*max="1"/);
  const logos = setTalentInput(setTalentInput(withModule(setup('char_4133_logos', 'sk3'), 'char_4133_logos', 'CCR-Δ', 2, 1),
    'char_4133_logos:talent:1:necroticBurst', true), 'char_4133_logos:talent:2:decreeActive', true);
  const logosCard = renderTalentCard(logos);
  assert.match(logosCard, /data-talent-input="char_4133_logos:talent:2:decreeActive"[^>]*checked/);
  assert.match(logosCard, /data-talent-input="char_4133_logos:talent:1:necroticBurst"[^>]*checked/);
  const titi = renderTalentCard(setup('char_4056_titi', 'sk3'));
  assert.match(titi, /data-talent-input="char_4056_titi:talent:1:nonMoving"[^>]*checked/);
  assert.match(titi, /data-talent-input="char_4056_titi:talent:1:sleeping"[^>]*checked/);
  const clem = renderTalentCard(setup('char_4231_clemnt', 'sk1'));
  assert.match(clem, /data-talent-input="char_4231_clemnt:talent:1:defenseLowered"[^>]*checked/);
});
