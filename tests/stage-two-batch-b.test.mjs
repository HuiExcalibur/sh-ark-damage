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
  if (id === 'char_4247_oxi') {
    state = setTalentInput(state, 'char_4247_oxi:talent:1:idleRamp', false);
    if (skill === 'sk2') state = setTalentInput(state, 'char_4247_oxi:skill:sk2:maxStacks', false);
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

test('机械师战斗精通Ⅱ：仅计本体对阻挡目标每秒 50% 攻击力法伤，不叠加召唤物那一份', () => {
  const id = 'char_4230_mcnist';
  const state = setup(id, 'sk2');
  const ticksKey = 'char_4230_mcnist:talent:8:ticks';
  const blockedKey = 'char_4230_mcnist:talent:8:blockedTarget';
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 573 * 2.5);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 1], ['mcnist-combat-ii', 'arts', 'explicitCount', 30], ['mcnist-barrier-break', 'arts', 'explicitCount', 1]]);
  close(fullRows[0].singleDamage, 573 * 2.5, '主击');
  close(fullRows[1].singleDamage, 573 * 2.5 * 0.5, '每跳 50% 最终攻击力');
  close(fullRows[1].total, 573 * 2.5 * 0.5 * 30);
  close(full.roundDamage, 573 * 2.5, '每轮仅主击');
  close(full.scenarioDamage, 573 * 2.5 + 573 * 2.5 * 0.5 * 30 + 573 * 2.5 * 2, '含 30 跳与破盾');
  const { summary: two, executions: twoRows } = run(target(setTalentInput(state, ticksKey, 2), 500, 30));
  assert.deepEqual(twoRows.map(row => [row.id, row.trigger, row.expectedCount]),
    [['primary', 'onHit', 1], ['mcnist-combat-ii', 'explicitCount', 2], ['mcnist-barrier-break', 'explicitCount', 1]]);
  close(twoRows[0].singleDamage, 1432.5 - 500);
  close(twoRows[1].singleDamage, 716.25 * 0.7);
  close(two.roundDamage, 932.5, '每轮仅主击');
  close(two.scenarioDamage, 932.5 + 716.25 * 0.7 * 2 + 1432.5 * 2 * 0.7, '含 2 跳与破盾');
  const off = run(setTalentInput(state, blockedKey, false));
  assert.deepEqual(off.executions.map(row => row.id), ['primary', 'mcnist-barrier-break']);
  close(off.summary.roundDamage, 1432.5);
  assert.match(off.coverage.missing.join(''), /未勾选「目标被机械师本体阻挡（黑流树海）」/);
  const zero = run(setTalentInput(state, ticksKey, 0));
  close(zero.summary.roundDamage, 1432.5);
  assert.match(zero.coverage.missing.join(''), /战斗精通Ⅱ有效跳数为 0/);
  // SO-α3 P1：攻击 573+100=673，二技能 +150% → 1682.5。
  const x3 = withModule(setTalentInput(state, ticksKey, 2), id, 'SO-α', 3, 1);
  const { summary: m, executions: mRows } = run(x3);
  close(m.finalAtk, 673 * 2.5);
  assert.deepEqual(mRows.map(row => [row.id, row.trigger, row.expectedCount]),
    [['primary', 'onHit', 1], ['mcnist-combat-ii', 'explicitCount', 2], ['mcnist-barrier-break', 'explicitCount', 1]]);
  close(m.roundDamage, 673 * 2.5, '每轮仅主击');
  close(m.scenarioDamage, 673 * 2.5 + 673 * 2.5 * 0.5 * 2 + 673 * 2.5 * 2, '含 2 跳与破盾');
  // 三技能 steady 窗口：+280% 且倍率 2.6，40 秒间隔 105 帧 → 11 轮主击；法抗 30 下每轮主击 3962.868，roundDamage 仅主击。
  // 战斗精通Ⅱ改为独立触发，2 跳每跳 762.09，窗口总伤 3962.868×11+762.09×2。
  const { summary: sk3, executions: sk3Rows } = run(target(setTalentInput(setup(id, 'sk3'), ticksKey, 2), 0, 30));
  assert.equal(sk3.measure, 'window');
  assert.equal(sk3.attackRounds, 11);
  close(sk3.finalAtk, 573 * 3.8);
  assert.deepEqual(sk3Rows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'arts', 'onHit', 11], ['mcnist-combat-ii', 'arts', 'explicitCount', 2]]);
  close(sk3Rows[0].singleDamage, 573 * 3.8 * 2.6 * 0.7);
  close(sk3.roundDamage, 573 * 3.8 * 2.6 * 0.7);
  close(sk3Rows[1].singleDamage, 573 * 3.8 * 0.5 * 0.7);
  close(sk3.totalDamage, 573 * 3.8 * 2.6 * 0.7 * 11 + 573 * 3.8 * 0.5 * 0.7 * 2);
});

test('国度实质坍缩：国度内地面敌人每秒 13% 攻击力法伤，AMB-X 二/三级 17%/20%', () => {
  const id = 'char_4246_dminon';
  const collapseOnly = chosen => setTalentInput(chosen, 'char_4246_dminon:talent:2:leavingField', false);
  const state = collapseOnly(setTalentInput(setup(id, 'sk2'), 'char_4246_dminon:skill:sk2:secondActivation', false));
  const ticksKey = 'char_4246_dminon:talent:1:ticks';
  const domainKey = 'char_4246_dminon:talent:1:inDomain';
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 967 * 1.75);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 5], ['dminon-collapse', 'arts', 'explicitCount', 30]]);
  close(fullRows[1].singleDamage, 1692.25 * 0.13);
  close(full.totalDamage, 1692.25 * 5 + 1692.25 * 0.13 * 30);
  const { summary: three, executions: threeRows } = run(target(setTalentInput(state, ticksKey, 3), 500, 30));
  close(threeRows[0].singleDamage, 1692.25 - 500);
  close(threeRows[1].singleDamage, 1692.25 * 0.13 * 0.7);
  close(three.totalDamage, 1192.25 * 5 + 1692.25 * 0.13 * 0.7 * 3);
  const off = run(setTalentInput(state, domainKey, false));
  assert.equal(off.executions.length, 1);
  close(off.summary.roundDamage, 1692.25);
  assert.match(off.coverage.missing.join(''), /未勾选「目标在国度内且为地面」/);
  const zero = run(setTalentInput(state, ticksKey, 0));
  close(zero.summary.roundDamage, 1692.25);
  assert.match(zero.coverage.missing.join(''), /实质坍缩有效跳数为 0/);

  for (const [stage, atk, scale] of [[1, 967 + 60, 0.13], [2, 967 + 72, 0.17], [3, 967 + 80, 0.20]]) {
    const s = withModule(setTalentInput(state, ticksKey, 3), id, 'AMB-X', stage, 1);
    assert.equal(computeOperatorPanel(getOperatorById(id), s.operator).baseAtk, atk, `AMB-X${stage} 面板`);
    const { summary: m, executions: mRows } = run(s);
    close(m.finalAtk, atk * 1.75);
    close(mRows[1].singleDamage, atk * 1.75 * scale, `AMB-X${stage} 每跳`);
    close(m.totalDamage, atk * 1.75 * 5 + atk * 1.75 * scale * 3);
  }
  // 三技能固定窗口：攻击 +100% → 1934；实质坍缩 3 跳 × 251.42 按技能有效跳数独立结算，不乘攻击轮数。
  const sk3 = collapseOnly(setup(id, 'sk3'));
  const { summary: w, executions: wRows } = run(target(setTalentInput(sk3, ticksKey, 3), 0, 0));
  assert.equal(w.measure, 'window');
  close(w.finalAtk, 967 * 2);
  assert.equal(wRows[1].trigger, 'explicitCount');
  close(w.roundDamage, 1934);
  assert.ok(w.attackRounds > 1);
  close(w.totalDamage, w.roundDamage * w.attackRounds + 1934 * 0.13 * 3);
  assert.equal(wRows[1].expectedCount, 3);
});

test('国度此身为界：离场一次 500%/600% 攻击力法伤，离场与国度地面条件分别可关', () => {
  const id = 'char_4246_dminon';
  const leaveOnly = chosen => setTalentInput(chosen, 'char_4246_dminon:talent:1:inDomain', false);
  const state = leaveOnly(setTalentInput(setup(id, 'sk2'), 'char_4246_dminon:skill:sk2:secondActivation', false));
  const leaveKey = 'char_4246_dminon:talent:2:leavingField';
  const domainKey = 'char_4246_dminon:talent:2:inDomainGround';
  const full = run(state);
  const finalAtk = 967 * 1.75;
  assert.deepEqual(full.executions.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 5], ['dminon-leaving', 'arts', 'explicitCount', 1]]);
  close(full.executions[1].singleDamage, finalAtk * 5);
  close(full.summary.roundDamage, finalAtk, '离场伤害为独立触发，不计入每轮主击');
  close(full.summary.totalDamage, finalAtk * 5 + finalAtk * 5, '窗口合计含 5 轮主击与一次离场');
  const { summary: resisted, executions: resistedRows } = run(target(state, 0, 30));
  close(resistedRows[0].singleDamage, finalAtk, '二技能主击为物理，法抗不影响');
  close(resistedRows[1].singleDamage, finalAtk * 5 * 0.7);
  close(resisted.totalDamage, finalAtk * 5 + finalAtk * 5 * 0.7);
  // 潜能 5：600%；P4 无攻击潜能，最终攻击仍 1692.25。
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(state, 5));
  close(p5Rows[1].singleDamage, finalAtk * 6);
  close(p5.totalDamage, finalAtk * 5 + finalAtk * 6);
  // 条件分别关闭：不出独立段，不计伤害并给出具体缺项。
  const noLeave = run(setTalentInput(state, leaveKey, false));
  assert.equal(noLeave.executions.length, 1);
  assert.equal(noLeave.summary.scenarioDamage, undefined);
  close(noLeave.summary.roundDamage, finalAtk);
  assert.match(noLeave.coverage.missing.join(''), /未勾选「本次窗口本体离场」/);
  const noDomain = run(setTalentInput(state, domainKey, false));
  assert.equal(noDomain.executions.length, 1);
  assert.match(noDomain.coverage.missing.join(''), /未勾选「目标位于国度内且为地面」/);
  // 三技能固定窗口：每个武器轮次的主击另加一次离场；窗口总伤含离场一次。
  const sk3 = leaveOnly(setup(id, 'sk3'));
  const w = run(sk3);
  const amt = 967 * 2;
  close(w.executions[1].singleDamage, amt * 5);
  close(w.summary.roundDamage, amt);
  close(w.summary.totalDamage, amt * w.summary.attackRounds + amt * 5);
  const wx = run(withModule(sk3, id, 'AMB-X', 3, 1));
  const amtX = (967 + 80) * 2;
  close(wx.executions[1].singleDamage, amtX * 5);
  close(wx.summary.totalDamage, amtX * wx.summary.attackRounds + amtX * 5);
});

test('冻河雪的印痕：施加后普攻每秒 80% 攻击力法伤，基础 6 跳、潜能 5 为 8 跳', () => {
  const id = 'char_4244_tocka';
  const base = setup(id, 'sk3');
  const state = { ...base, skill: { ...base.skill, measure: 'hit' } };
  const ticksKey = 'char_4244_tocka:talent:2:ticks';
  const appliedKey = 'char_4244_tocka:talent:2:appliedAndHit';
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 851);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 1], ['tocka-snowmark', 'arts', 'explicitCount', 6]]);
  close(fullRows[0].singleDamage, 851 * 2.2);
  close(fullRows[1].singleDamage, 851 * 0.8);
  close(full.scenarioDamage, 851 * 2.2 + 851 * 0.8 * 6);
  close(full.roundDamage, 851 * 2.2);
  const { summary: resisted, executions: resistedRows } = run(target(state, 500, 30));
  close(resistedRows[0].singleDamage, 851 * 2.2 - 500);
  close(resistedRows[1].singleDamage, 851 * 0.8 * 0.7);
  close(resisted.scenarioDamage, 851 * 2.2 - 500 + 851 * 0.8 * 0.7 * 6);
  close(resisted.roundDamage, 851 * 2.2 - 500);
  const { summary: two, executions: twoRows } = run(setTalentInput(state, ticksKey, 2));
  close(twoRows[1].expectedCount, 2);
  close(two.scenarioDamage, 851 * 2.2 + 851 * 0.8 * 2);
  close(two.roundDamage, 851 * 2.2);
  const zero = run(setTalentInput(state, ticksKey, 0));
  assert.equal(zero.executions.length, 1);
  close(zero.summary.roundDamage, 851 * 2.2);
  assert.match(zero.coverage.missing.join(''), /雪的印痕有效跳数为 0/);
  const off = run(setTalentInput(state, appliedKey, false));
  assert.equal(off.executions.length, 1);
  close(off.summary.roundDamage, 851 * 2.2);
  assert.match(off.coverage.missing.join(''), /未勾选「已施加触发型效果且本次普攻命中」/);
  // 潜能 4 只加 40 攻击；潜能 5 再加持续到 8 跳。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(state, 4));
  close(p4.finalAtk, 891);
  close(p4Rows[1].expectedCount, 6);
  close(p4.scenarioDamage, 891 * 2.2 + 891 * 0.8 * 6);
  close(p4.roundDamage, 891 * 2.2);
  const p5state = setPotentialSelection(state, 5);
  const { summary: p5, executions: p5Rows } = run(p5state);
  close(p5.finalAtk, 891);
  close(p5Rows[1].expectedCount, 8);
  close(p5Rows[1].singleDamage, 891 * 0.8);
  close(p5.scenarioDamage, 891 * 2.2 + 891 * 0.8 * 8);
  close(p5.roundDamage, 891 * 2.2);
  assert.equal(detail(p5state, id, '雪的印痕').inputs.find(input => input.key === ticksKey).max, 8);
});

test('塔露拉我即火焰：足迹每 0.3 秒 12% 攻击力法伤，潜能 5 改 15% 与约 13 跳', () => {
  const id = 'char_4247_oxi';
  const base = setup(id, 'sk2');
  const state = { ...base, skill: { ...base.skill, measure: 'hit' } };
  const ticksKey = 'char_4247_oxi:talent:2:ticks';
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 965 * 1.6);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'arts', 'onHit', 1], ['oxi-flame-footprint', 'arts', 'onAttack', 10]]);
  close(fullRows[1].singleDamage, 1544 * 0.12);
  close(full.roundDamage, 1544 + 1544 * 0.12 * 10);
  const resisted = run(target(state, 0, 30)).summary;
  close(resisted.roundDamage, 1544 * 0.7 + 1544 * 0.12 * 0.7 * 10);
  const { summary: three, executions: threeRows } = run(setTalentInput(state, ticksKey, 3));
  close(threeRows[1].expectedCount, 3);
  close(three.roundDamage, 1544 + 1544 * 0.12 * 3);
  const zero = run(setTalentInput(state, ticksKey, 0));
  assert.equal(zero.executions.length, 1);
  close(zero.summary.roundDamage, 1544);
  assert.match(zero.coverage.missing.join(''), /我即火焰有效跳数为 0/);
  // 潜能 4 只加 35 攻击；潜能 5 再改每跳 15% 与 13 跳。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(state, 4));
  close(p4.finalAtk, 1000 * 1.6);
  close(p4Rows[1].singleDamage, 1600 * 0.12);
  close(p4Rows[1].expectedCount, 10);
  const p5state = setPotentialSelection(state, 5);
  const { summary: p5, executions: p5Rows } = run(p5state);
  close(p5.finalAtk, 1600);
  close(p5Rows[1].singleDamage, 1600 * 0.15);
  close(p5Rows[1].expectedCount, 13);
  close(p5.roundDamage, 1600 + 1600 * 0.15 * 13);
  close(run(target(p5state, 0, 30)).summary.roundDamage, 1600 * 0.7 + 1600 * 0.15 * 0.7 * 13);
  assert.equal(detail(p5state, id, '我即火焰').inputs.find(input => input.key === ticksKey).max, 13);
  // 一人一天赋生效：绝不妥协仍可在满档开关下乘算（关闭时上述数字不含 1.15）。
  const ramped = run(setTalentInput(state, 'char_4247_oxi:talent:1:idleRamp', true)).summary;
  close(ramped.roundDamage, (1544 + 1544 * 0.12 * 10) * 1.15);
});

test('批 B 界面与分享：条件默认、动态跳数上限与分享往返一致', () => {
  const tocka = setPotentialSelection(setup('char_4244_tocka', 'sk3'), 5);
  const restored = decodeState(encodeState(setTalentInput(tocka, 'char_4244_tocka:talent:2:ticks', 3)));
  assert.equal(restored.talentInputs['char_4244_tocka:talent:2:ticks'], 3);
  close(run(restored).executions[1].total, 891 * 0.8 * 3);
  const html = renderTalentCard(tocka);
  assert.match(html, /data-talent-number="char_4244_tocka:talent:2:ticks"[^>]*value="8"[^>]*max="8"/);
  const dminon = setup('char_4246_dminon', 'sk2');
  const card = renderTalentCard(dminon);
  assert.match(card, /char_4246_dminon:talent:2:leavingField/);
  assert.match(card, /char_4246_dminon:talent:2:inDomainGround/);
  const oxi = renderTalentCard(setup('char_4247_oxi', 'sk2'));
  assert.match(oxi, /我即火焰/);
  assert.match(oxi, /按停攻后的满档增伤计入/);
});
