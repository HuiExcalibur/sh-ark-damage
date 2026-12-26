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
const base = (id, skill, level = 10) => {
  const operator = getOperatorById(id);
  let state = setSkillLevelSelection(
    setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level,
  );
  if (id === 'char_4226_veen' && skill === 'sk2') {
    state = setTalentInput(state, 'char_4226_veen:skill:sk2:maxStacks', false);
  }
  if (id === 'char_4146_nymph') {
    state = setTalentInput(state, 'char_4146_nymph:talent:2:layers', 0);
  }
  return { state, operator };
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

test('维伊战争技艺：固定法伤每跳 90、5 跳、默认 3 层；Y 模组二/三级 100/120 与 4 层', () => {
  const id = 'char_4226_veen';
  const single = state => ({ ...state, skill: { ...state.skill, measure: 'hit' } });
  const { state: rawState } = base(id, 'sk2');
  const state = single(rawState);
  const ticksKey = 'char_4226_veen:talent:2:ticks';
  const layersKey = 'char_4226_veen:talent:2:layers';
  // P1 无模组：最终攻击 1510×1.10 = 1661；每跳 90×3 层 = 270，5 跳 1350。
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 1510 * 1.1);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'arts', 'onHit', 1], ['veen-war-craft', 'arts', 'explicitCount', 5]]);
  close(fullRows[1].singleDamage, 270);
  close(fullRows[1].total, 1350);
  close(full.roundDamage, 1661);
  close(full.scenarioDamage, 1661 + 1350);
  // 法抗 30：主击 1661×0.7=1162.7，毒每跳 270×0.7=189 ×5=945。
  const resisted = run(target(state, 0, 30)).summary;
  close(resisted.roundDamage, 1661 * 0.7);
  close(resisted.scenarioDamage, 1661 * 0.7 + 270 * 0.7 * 5);
  // 层数与跳数开关。
  const { summary: one, executions: oneRows } = run(setTalentInput(state, layersKey, 1));
  close(oneRows[1].singleDamage, 90);
  close(oneRows[1].total, 450);
  close(one.roundDamage, 1661);
  close(one.scenarioDamage, 1661 + 450);
  const { summary: twoTicks, executions: twoTicksRows } = run(setTalentInput(state, ticksKey, 2));
  close(twoTicksRows[1].expectedCount, 2);
  close(twoTicks.roundDamage, 1661);
  close(twoTicks.scenarioDamage, 1661 + 540);
  const zeroLayers = run(setTalentInput(state, layersKey, 0));
  assert.equal(zeroLayers.executions.length, 1);
  close(zeroLayers.summary.roundDamage, 1661);
  assert.match(zeroLayers.coverage.missing.join(''), /战争技艺叠加层数为 0/);
  const zeroTicks = run(setTalentInput(state, ticksKey, 0));
  close(zeroTicks.summary.roundDamage, 1661);
  assert.match(zeroTicks.coverage.missing.join(''), /战争技艺有效跳数为 0/);
  close(run(setTalentInput(state, layersKey, 99)).executions[1].singleDamage, 270, '层数封顶 3');

  for (const [type, stage, potential, atk, finalAtk, tick, maxLayers, maxTicks] of [
    ['MSC-Y', 1, 1, 1595, 1595 * 1.1, 90, 3, 5],
    ['MSC-Y', 2, 1, 1622, 1622 * 1.1, 100, 4, 5],
    ['MSC-Y', 3, 1, 1630, 1630 * 1.1, 120, 4, 5],
    ['MSC-Y', 3, 5, 1630, 1630 * 1.12, 120, 4, 5],
  ]) {
    const s = single(withModule(state, id, type, stage, potential));
    assert.equal(computeOperatorPanel(getOperatorById(id), s.operator).baseAtk, atk, `${type}${stage} P${potential} 面板`);
    const { summary: m, executions: mRows } = run(s);
    close(m.finalAtk, finalAtk, `${type}${stage} P${potential} 攻击`);
    close(mRows[1].singleDamage, tick * maxLayers, `${type}${stage} P${potential} 每跳`);
    close(mRows[1].expectedCount, maxTicks);
    close(m.roundDamage, finalAtk);
    close(m.scenarioDamage, finalAtk + tick * maxLayers * maxTicks);
    assert.equal(detail(s, id, '战争技艺').inputs.find(input => input.key === layersKey).max, maxLayers);
  }
  const card = renderTalentCard(single(withModule(state, id, 'MSC-Y', 3, 5)));
  assert.match(card, /data-talent-number="char_4226_veen:talent:2:layers"[^>]*value="4"[^>]*max="4"/);
});

test('隐德来希萃血：固定法伤 200/250（潜能 5），REA-Y 二/三级 350/450 与 5/6 跳', () => {
  const id = 'char_4010_etlchi';
  const single = state => ({ ...state, skill: { ...state.skill, measure: 'hit' } });
  const { state: rawState } = base(id, 'sk3');
  const state = single(rawState);
  const ticksKey = 'char_4010_etlchi:talent:1:ticks';
  // P1 无模组：攻击 750，技能 +135% → 1762.5；毒 200×5=1000。
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 750 * 2.35);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 1], ['etlchi-essence', 'arts', 'explicitCount', 5]]);
  close(fullRows[1].singleDamage, 200);
  close(full.roundDamage, 750 * 2.35);
  close(full.scenarioDamage, 750 * 2.35 + 1000);
  // 500 防 30 抗：主击 1762.5−500=1262.5；毒每跳 140 ×5=700。
  const resisted = run(target(state, 500, 30)).summary;
  close(resisted.roundDamage, 1762.5 - 500);
  close(resisted.scenarioDamage, 1762.5 - 500 + 140 * 5);
  const twoTicks = run(setTalentInput(state, ticksKey, 2)).summary;
  close(twoTicks.roundDamage, 1762.5);
  close(twoTicks.scenarioDamage, 1762.5 + 400);
  const zero = run(setTalentInput(state, ticksKey, 0));
  close(zero.summary.roundDamage, 1762.5);
  assert.match(zero.coverage.missing.join(''), /萃血有效跳数为 0/);
  // 保底：法抗 100 时每跳 max(200×5%, 0) = 10。
  close(run(target(state, 0, 100)).executions[1].singleDamage, 10);

  for (const [stage, potential, atk, tick, ticks] of [
    [2, 1, 820, 350, 5], [3, 1, 825, 450, 6],
    [2, 5, 850, 400, 5], [3, 5, 855, 500, 6],
  ]) {
    const s = single(withModule(state, id, 'REA-Y', stage, potential));
    assert.equal(computeOperatorPanel(getOperatorById(id), s.operator).baseAtk, atk);
    const { summary: m, executions: mRows } = run(s);
    close(m.finalAtk, atk * 2.35);
    close(mRows[1].singleDamage, tick, `REA-Y${stage} P${potential}`);
    close(mRows[1].expectedCount, ticks);
    close(m.roundDamage, atk * 2.35);
    close(m.scenarioDamage, atk * 2.35 + tick * ticks);
  }
  const plainP5 = run(setPotentialSelection(state, 5)).summary;
  close(plainP5.finalAtk, 780 * 2.35);
  close(plainP5.roundDamage, 780 * 2.35);
  close(plainP5.scenarioDamage, 780 * 2.35 + 250 * 5);
  // X 模组不改萃血：REA-X3 P1 攻击 820，毒仍 200×5。
  const rx = run(single(withModule(state, id, 'REA-X', 3, 1))).summary;
  close(rx.finalAtk, 820 * 2.35);
  close(rx.roundDamage, 820 * 2.35);
  close(rx.scenarioDamage, 820 * 2.35 + 1000);
});

test('隐德来希一技能连击：两段分别扣防，萃血按一次攻击触发 5 跳', () => {
  const id = 'char_4010_etlchi';
  const { state } = base(id, 'sk1');
  const { summary: m, executions: mRows } = run(target(state, 300, 30));
  const hit = 750 * 1.75;
  close(m.hitsPerAttack, 2);
  close(mRows[0].singleDamage, hit - 300);
  close(mRows[1].singleDamage, 200 * 0.7);
  close(mRows[1].expectedCount, 5);
  close(m.roundDamage, (hit - 300) * 2 + 700);
});

test('阿斯卡纶死亡拘审：按最终攻击比例每跳、25/27/30 跳与最多 3 层，独立扣法抗', () => {
  const id = 'char_4132_ascln';
  const { state } = base(id, 'sk1');
  const ticksKey = 'char_4132_ascln:talent:1:ticks';
  const layersKey = 'char_4132_ascln:talent:1:layers';
  // 无模组 P1：攻击 954，一技能两段 210% → 每段 2003.4；毒每跳 954×10%×3=286.2，25 跳 7155。
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 954);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 2], ['ascln-judgement', 'arts', 'onAttack', 25]]);
  close(fullRows[0].singleDamage, 954 * 2.1);
  close(fullRows[1].singleDamage, 286.2);
  close(full.roundDamage, 954 * 2.1 * 2 + 7155);
  // 100 防 30 抗：每段 1903.4，毒每跳 200.34 ×25=5008.5。
  close(run(target(state, 100, 30)).summary.roundDamage, (954 * 2.1 - 100) * 2 + 286.2 * 0.7 * 25);
  const oneLayerRows = run(setTalentInput(state, layersKey, 1)).executions;
  close(oneLayerRows[1].singleDamage, 95.4);
  close(oneLayerRows[1].total, 95.4 * 25);
  close(run(setTalentInput(state, layersKey, 2)).executions[1].singleDamage, 190.8);
  const clampedRows = run(setTalentInput(state, layersKey, 9)).executions;
  close(clampedRows[1].singleDamage, 286.2);
  const zeroLayers = run(setTalentInput(state, layersKey, 0));
  assert.equal(zeroLayers.executions.length, 1);
  close(zeroLayers.summary.roundDamage, 954 * 2.1 * 2);
  assert.match(zeroLayers.coverage.missing.join(''), /死亡拘审叠加层数为 0/);
  const zeroTicks = run(setTalentInput(state, ticksKey, 0));
  close(zeroTicks.summary.roundDamage, 954 * 2.1 * 2);
  assert.match(zeroTicks.coverage.missing.join(''), /死亡拘审有效跳数为 0/);
  // 5% 保底：法抗 100 时每跳 max(286.2×5%, 0)=14.31。
  close(run(target(state, 0, 100)).executions[1].singleDamage, 14.31);

  for (const [type, stage, atk, scale, ticks] of [
    ['AMB-X', 1, 969, 0.10, 25], ['AMB-X', 2, 987, 0.11, 27], ['AMB-X', 3, 1007, 0.11, 30],
    ['AMB-Y', 2, 1024, 0.10, 25], ['AMB-Y', 3, 1034, 0.10, 25],
  ]) {
    const s = withModule(state, id, type, stage, 1);
    assert.equal(computeOperatorPanel(getOperatorById(id), s.operator).baseAtk, atk, `${type}${stage} 面板`);
    const { summary: m, executions: mRows } = run(s);
    close(m.finalAtk, atk);
    close(mRows[1].singleDamage, atk * scale * 3, `${type}${stage} 每跳`);
    close(mRows[1].expectedCount, ticks);
    close(m.roundDamage, atk * 2.1 * 2 + atk * scale * 3 * ticks);
    assert.equal(detail(s, id, '死亡拘审').inputs.find(input => input.key === ticksKey).max, ticks);
  }
  // 二技能窗口：攻击力 +130% → 954×2.3=2194.2；死亡拘审按当前攻击力每跳 2194.2×30%=658.26，
  // 25 跳 = 16456.5 按技能有效跳数独立结算，不乘攻击轮数。
  const sk2 = base(id, 'sk2').state;
  const { summary: w, executions: wRows } = run(sk2);
  close(w.finalAtk, 954 * 2.3);
  assert.equal(wRows[1].trigger, 'explicitCount');
  close(wRows[1].singleDamage, 2194.2 * 0.3);
  close(w.roundDamage, 2194.2);
  assert.ok(w.attackRounds > 1);
  close(w.totalDamage, w.roundDamage * w.attackRounds + 2194.2 * 0.3 * 25);
  assert.equal(wRows[1].expectedCount, 25);
});

test('妮芙失魂：只能对凋亡爆发目标，按 40% 攻击力元素每跳与跳数汇总，PRI-Y 改间隔', () => {
  const id = 'char_4146_nymph';
  const { state } = base(id, 'sk1');
  const ticksKey = 'char_4146_nymph:talent:1:ticks';
  const burstKey = 'char_4146_nymph:talent:1:necrosisBurst';
  const extraKey = 'char_4146_nymph:skill:sk1:explicitCount';
  // 无模组 P1：攻击 745，技能 +110% → 1564.5；20 秒 48 帧 12 轮主击；失魂 0.4×1564.5×15，
  // 爆发期额外元素段按 50% 攻击力 × 有效命中，默认 12 次。
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 745 * 2.1);
  assert.equal(full.measure, 'window');
  assert.equal(full.attackRounds, 12);
  const primary = fullRows.find(row => row.id === 'primary');
  const lingering = fullRows.find(row => row.id === 'nymph-lingering');
  const burstExtra = fullRows.find(row => row.id === 'nymph-sk1-burst');
  assert.ok(primary && lingering && burstExtra);
  assert.deepEqual([primary.trigger, primary.expectedCount], ['onHit', 12]);
  assert.deepEqual([lingering.trigger, lingering.expectedCount], ['explicitCount', 15]);
  assert.deepEqual([burstExtra.trigger, burstExtra.expectedCount], ['explicitCount', 12]);
  close(primary.singleDamage, 1564.5);
  close(lingering.singleDamage, 625.8);
  close(burstExtra.singleDamage, 1564.5 * 0.5);
  close(full.roundDamage, 1564.5);
  close(full.totalDamage, 1564.5 * 12 + 625.8 * 15 + 1564.5 * 0.5 * 12);
  // 法抗 30 只作用于主击；元素抗性 20 作用于失魂与爆发附伤。
  const { summary: resisted, executions: resistedRows } = run(target(state, 0, 30, { elementalResistance: 20 }));
  close(resistedRows.find(row => row.id === 'primary').singleDamage, 1564.5 * 0.7);
  close(resistedRows.find(row => row.id === 'nymph-lingering').singleDamage, 625.8 * 0.8);
  close(resistedRows.find(row => row.id === 'nymph-sk1-burst').singleDamage, 1564.5 * 0.5 * 0.8);
  close(resisted.roundDamage, 1564.5 * 0.7);
  close(resisted.totalDamage, 1564.5 * 0.7 * 12 + 500.64 * 15 + 625.8 * 12);
  close(run(setTalentInput(state, ticksKey, 5)).executions.find(row => row.id === 'nymph-lingering').total, 3129);
  const partial = run(setTalentInput(state, extraKey, 1));
  assert.equal(partial.executions.find(row => row.id === 'nymph-sk1-burst').expectedCount, 1);
  close(partial.summary.totalDamage, full.totalDamage - 1564.5 * 0.5 * 11);
  const off = run(setTalentInput(state, burstKey, false));
  assert.equal(off.executions.length, 1);
  close(off.summary.roundDamage, 1564.5);
  close(off.summary.totalDamage, 1564.5 * 12);
  assert.match(off.coverage.missing.join(''), /未勾选「目标处于凋亡损伤爆发期间」/);
  const zero = run(setTalentInput(state, ticksKey, 0));
  assert.equal(zero.executions.some(row => row.id === 'nymph-lingering'), false);
  close(zero.summary.roundDamage, 1564.5);
  close(zero.summary.totalDamage, 1564.5 * 12 + 1564.5 * 0.5 * 12);
  assert.match(zero.coverage.missing.join(''), /失魂有效跳数为 0/);
  // 元素抗性 100 时的 5% 保底：max(625.8×5%, 0)=31.29。
  close(run(target(state, 0, 0, { elementalResistance: 100 })).executions.find(row => row.id === 'nymph-lingering').singleDamage, 31.29);
  for (const [stage, atk, ticks] of [[2, 805, 18], [3, 820, 21]]) {
    const s = withModule(state, id, 'PRI-Y', stage, 1);
    assert.equal(computeOperatorPanel(getOperatorById(id), s.operator).baseAtk, atk);
    const { summary: m, executions: mRows } = run(s);
    close(m.finalAtk, atk * 2.1);
    const rounds = m.attackRounds;
    close(mRows.find(row => row.id === 'nymph-lingering').expectedCount, ticks, 'PRI-Y' + stage);
    close(mRows.find(row => row.id === 'nymph-lingering').singleDamage, atk * 2.1 * 0.4);
    close(m.totalDamage, atk * 2.1 * rounds + atk * 2.1 * 0.4 * ticks + atk * 2.1 * 0.5 * 12);
    assert.equal(detail(s, id, '失魂').inputs.find(input => input.key === ticksKey).max, ticks);
  }
  // PRI-X3 失魂不变：攻击 745+80=825，仍 0.4×15；P5 攻击 +27，窥心钥在测试里置 0 层。
  const x3p5 = run(withModule(state, id, 'PRI-X', 3, 5));
  close(x3p5.summary.finalAtk, (825 + 27) * 2.1);
  close(x3p5.executions.find(row => row.id === 'nymph-lingering').expectedCount, 15);
});

test('余礼尚往来：阻挡条件开关，按 40% 最终攻击力每跳法伤，有效跳数汇总', () => {
  const id = 'char_2026_yu';
  const { state } = base(id, 'sk3');
  const ticksKey = 'char_2026_yu:talent:1:ticks';
  const blockedKey = 'char_2026_yu:talent:1:blockingTarget';
  const { summary: full, executions: fullRows } = run(target(state, 500, 30));
  close(full.finalAtk, 715 * 2.1);
  // 三技能已转为 steady 窗口：45 秒、间隔 48 帧 → 28 轮主击；礼尚往来改为独立触发，不参与 roundDamage。
  assert.equal(full.measure, 'window');
  assert.equal(full.attackRounds, 28);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 28], ['yu-hospitality', 'arts', 'explicitCount', 30]]);
  // 主击 1501.5−500=1001.5；每跳 0.4×1501.5=600.6，法抗 30 → 420.42 ×30=12612.6；窗口总伤 1001.5×28+420.42×30。
  close(fullRows[0].singleDamage, 1501.5 - 500);
  close(fullRows[1].singleDamage, 600.6 * 0.7);
  close(full.roundDamage, 1001.5);
  close(full.totalDamage, 1001.5 * 28 + 600.6 * 0.7 * 30);
  const { summary: three, executions: threeRows } = run(target(setTalentInput(state, ticksKey, 3), 0, 30));
  close(threeRows[1].expectedCount, 3);
  close(threeRows[1].singleDamage, 0.4 * 1501.5 * 0.7);
  close(three.roundDamage, 1501.5, '技能主击为物理，法抗只作用于礼尚往来');
  close(three.totalDamage, 1501.5 * 28 + 0.4 * 1501.5 * 0.7 * 3);
  const zero = run(target(setTalentInput(state, ticksKey, 0), 500, 30));
  close(zero.summary.roundDamage, 1501.5 - 500);
  close(zero.summary.totalDamage, (1501.5 - 500) * 28);
  assert.match(zero.coverage.missing.join(''), /礼尚往来有效跳数为 0/);
  const blockedOff = run(target(setTalentInput(state, blockedKey, false), 500, 30));
  assert.equal(blockedOff.executions.length, 1);
  close(blockedOff.summary.roundDamage, 1501.5 - 500);
  close(blockedOff.summary.totalDamage, (1501.5 - 500) * 28);
  assert.match(blockedOff.coverage.missing.join(''), /未勾选「目标被自身阻挡」/);
  assert.match(blockedOff.coverage.missing.join(''), /灼燃损伤/);
  // PRP-X3 P1：攻击 715+85=800，技能 +110% → 1680；窗口 28 轮主击 47040；毒每跳 672，3 跳 2016，总伤 49056。
  const x3 = withModule(setTalentInput(state, ticksKey, 3), id, 'PRP-X', 3, 1);
  const m = run(x3).summary;
  close(m.finalAtk, 800 * 2.1);
  close(m.roundDamage, 800 * 2.1);
  close(m.totalDamage, 800 * 2.1 * 28 + 800 * 2.1 * 0.4 * 3);
});

test('批 A 界面与分享：动态上限、开关与输入值往返保留', () => {
  const { state } = base('char_4132_ascln', 'sk1');
  const x3 = withModule(state, 'char_4132_ascln', 'AMB-X', 3, 1);
  const restored = decodeState(encodeState(setTalentInput(x3, 'char_4132_ascln:talent:1:layers', 2)));
  assert.equal(restored.talentInputs['char_4132_ascln:talent:1:layers'], 2);
  close(run(restored).executions[1].singleDamage, 1007 * 0.11 * 2);
  const html = renderTalentCard(restored);
  assert.match(html, /data-talent-number="char_4132_ascln:talent:1:ticks"[^>]*value="30"[^>]*max="30"/);
  assert.match(html, /死亡拘审叠加层数/);
  const nymph = base('char_4146_nymph', 'sk1').state;
  const card = renderTalentCard(setTalentInput(nymph, 'char_4146_nymph:talent:1:necrosisBurst', false));
  assert.match(card, /data-talent-input="char_4146_nymph:talent:1:necrosisBurst"/);
  assert.doesNotMatch(card, /data-talent-input="char_4146_nymph:talent:1:necrosisBurst"[^>]*checked/);
});
