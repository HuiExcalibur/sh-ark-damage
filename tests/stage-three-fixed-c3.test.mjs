import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { getOperatorById, getSkill } from '../src/runtime/data/prts-dataset.js';
import { describeSkillAssumptions } from '../src/runtime/mechanics/skill-assumptions.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
  (label ? label + ': ' : '') + actual + ' != ' + expected);
const textOf = coverage => coverage.reason + ' ' + coverage.missing.join(' ');
const row = (result, id) => result.executions.find(item => item.id === id);

const LEIZI_ID = 'char_1043_leizi2';
const LEIZI_SKILL = 'sk2';
const LEIZI_BASE = 390;
const LEIZI_SCALES = [1, 1.03, 1.07, 1.1, 1.15, 1.2, 1.25, 1.3, 1.4, 1.5];
const LEIZI_TALENT = 1.07;
const LEIZI_SECONDS = 36;
const LEIZI_FRAMES = 36;
const LEIZI_ROUNDS = 29;
const LEIZI_MAX_STACKS = 'char_1043_leizi2:skill:sk2:maxStacks';
const LEIZI_FULL_CHARGE = 'char_1043_leizi2:skill:sk2:fullCharge';
const LEIZI_DUTY = 'char_1043_leizi2:talent:2:explicitCount';

const LOGOS_ID = 'char_4133_logos';
const LOGOS_SKILL = 'sk2';
const LOGOS_BASE = 761;
const LOGOS_SCALES = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.65, 0.75];
const LOGOS_TICKS = 'char_4133_logos:skill:sk2:explicitCount';
const LOGOS_DECREE = 'char_4133_logos:talent:2:decreeActive';

test('C3 司霆惊蛰 S2 十档固定窗口、明断与追责整窗仅计一次', () => {
  const base = setup(LEIZI_ID, LEIZI_SKILL);
  for (let i = 0; i < 10; i++) {
    const result = run(setSkillLevelSelection(base, i + 1));
    const m = result.summary;
    const label = 'Lv' + (i + 1) + ' ';
    const scale = LEIZI_SCALES[i];
    const fullAtk = LEIZI_BASE * 5.5;
    const perRound = fullAtk * scale * LEIZI_TALENT;
    assert.equal(m.measure, 'window', label + 'measure');
    assert.equal(m.firstHit, 'after', label + 'firstHit');
    assert.equal(m.windowDuration, LEIZI_SECONDS, label + 'window');
    assert.equal(m.frames, LEIZI_FRAMES, label + 'frames');
    assert.equal(m.attackRounds, LEIZI_ROUNDS, label + 'rounds');
    assert.equal(m.aspd, 100, label + 'aspd');
    close(m.finalAtk, fullAtk, label + 'finalAtk ');
    close(m.attackScale, scale * LEIZI_TALENT, label + 'attackScale ');
    close(m.roundDamage, perRound, label + 'roundDamage ');
    const primary = row(result, 'primary');
    assert.ok(primary, label + 'primary');
    assert.equal(primary.trigger, 'onHit', label + 'primary trigger');
    assert.equal(primary.expectedCount, LEIZI_ROUNDS, label + 'primary count');
    close(primary.singleDamage, perRound, label + 'primary single ');
    close(primary.total, perRound * LEIZI_ROUNDS, label + 'primary total ');
    const duty = row(result, 'leizi2-duty');
    assert.ok(duty, label + 'duty');
    assert.equal(duty.trigger, 'explicitCount', label + 'duty trigger');
    assert.equal(duty.damageType, 'arts', label + 'duty type');
    assert.equal(duty.expectedCount, 1, label + 'duty count');
    close(duty.singleDamage, fullAtk, label + 'duty single ');
    close(duty.total, fullAtk, label + 'duty total ');
    close(m.totalDamage, perRound * LEIZI_ROUNDS + fullAtk, label + 'total ');
    close(m.dps, m.totalDamage / LEIZI_SECONDS, label + 'dps ');
    assert.equal(result.coverage.status, 'partial', label + 'coverage');
    const text = textOf(result.coverage);
    for (const pattern of [/36 秒窗口/, /攻击间隔后/, /左闭右开/, /25 层/, /满蓄力/, /明断/, /固定参考/, /随机落雷/, /逐次叠层/, /整窗一次/]) {
      assert.match(text, pattern, label + '未计说明');
    }
  }
  const level10 = setup(LEIZI_ID, LEIZI_SKILL, 10);
  const after = run(level10);
  const fullAtk = LEIZI_BASE * 5.5;
  const perRound = fullAtk * LEIZI_SCALES[9] * LEIZI_TALENT;
  const immediateResult = run({ ...level10, skill: { ...level10.skill, firstHit: 'immediate' } });
  const immediate = immediateResult.summary;
  assert.equal(immediate.firstHit, 'immediate', '立即首击');
  assert.equal(immediate.attackRounds, LEIZI_ROUNDS + 1, '立即首击轮数');
  close(immediate.totalDamage, after.summary.totalDamage + perRound, '立即首击总伤 ');
  const immediateDuty = row(immediateResult, 'leizi2-duty');
  assert.equal(immediateDuty.expectedCount, 1, '立即首击不改追责整窗次数');
  close(immediateDuty.total, fullAtk, '立即首击追责合计 ');
});

test('C3 司霆惊蛰 S2 满层与满蓄力独立关闭，追责 0/2 仅整窗一次', () => {
  const operator = getOperatorById(LEIZI_ID);
  const skill = getSkill(operator, LEIZI_SKILL);
  const base = setup(LEIZI_ID, LEIZI_SKILL);
  const described = describeSkillAssumptions(operator, skill, base);
  for (const key of [LEIZI_MAX_STACKS, LEIZI_FULL_CHARGE]) {
    const input = described.find(item => item.key === key);
    assert.ok(input, key + ' 缺失');
    assert.equal(input.type, 'checkbox', key + ' 类型');
    assert.equal(input.checked, true, key + ' 默认满收益');
  }
  for (let i = 0; i < 10; i++) {
    const state = setSkillLevelSelection(base, i + 1);
    const scale = LEIZI_SCALES[i];
    const cases = [
      [setTalentInput(state, LEIZI_MAX_STACKS, false), LEIZI_BASE * 3, '按满 25 层落雷攻击力叠层计入', '关满层'],
      [setTalentInput(state, LEIZI_FULL_CHARGE, false), LEIZI_BASE * 3.5, '按满蓄力 +200% 计入', '关满蓄力'],
      [setTalentInput(setTalentInput(state, LEIZI_MAX_STACKS, false), LEIZI_FULL_CHARGE, false),
        LEIZI_BASE, '按满蓄力 +200% 计入', '两开关均关'],
    ];
    for (const [next, finalAtk, missingLabel, tag] of cases) {
      const result = run(next);
      const m = result.summary;
      const label = 'Lv' + (i + 1) + ' ' + tag + ' ';
      const perRound = finalAtk * scale * LEIZI_TALENT;
      close(m.finalAtk, finalAtk, label + '最终攻击 ');
      close(m.attackScale, scale * LEIZI_TALENT, label + '明断 ');
      close(m.roundDamage, perRound, label + '单轮 ');
      close(m.totalDamage, perRound * LEIZI_ROUNDS + finalAtk, label + '整窗 ');
      assert.equal(row(result, 'leizi2-duty').expectedCount, 1, label + '追责仍一次');
      close(row(result, 'leizi2-duty').total, finalAtk, label + '追责攻击力 ');
      assert.ok(result.coverage.missing.some(note => note.includes('未勾选「' + missingLabel + '」')), label + '未勾选说明');
    }
  }
  const level10 = setup(LEIZI_ID, LEIZI_SKILL, 10);
  const fullAtk = LEIZI_BASE * 5.5;
  const perRound = fullAtk * LEIZI_SCALES[9] * LEIZI_TALENT;
  const zeroResult = run(setTalentInput(level10, LEIZI_DUTY, 0));
  assert.deepEqual(zeroResult.executions.map(item => item.id), ['primary'], '追责 0 次不计');
  close(zeroResult.summary.totalDamage, perRound * LEIZI_ROUNDS, '追责 0 次总伤 ');
  assert.match(textOf(zeroResult.coverage), /追责触发次数为 0/, '追责 0 次说明');
  const twoResult = run(setTalentInput(level10, LEIZI_DUTY, 2));
  const twoDuty = row(twoResult, 'leizi2-duty');
  assert.equal(twoDuty.trigger, 'explicitCount', '追责 2 次触发');
  assert.equal(twoDuty.expectedCount, 2, '追责 2 次');
  close(twoDuty.singleDamage, fullAtk, '追责 2 次每跳 ');
  close(twoDuty.total, fullAtk * 2, '追责 2 次合计 ');
  close(twoResult.summary.totalDamage, perRound * LEIZI_ROUNDS + fullAtk * 2, '追责 2 次整窗一次 ');
});

test('C3 逻各斯 S2 十档初始倍率与有效跳数 0/1/40', () => {
  const operator = getOperatorById(LOGOS_ID);
  const skill = getSkill(operator, LOGOS_SKILL);
  const base = setTalentInput(setup(LOGOS_ID, LOGOS_SKILL), LOGOS_DECREE, false);
  const described = describeSkillAssumptions(operator, skill, base);
  const tickInput = described.find(item => item.key === LOGOS_TICKS);
  assert.ok(tickInput, '有效跳数输入缺失');
  assert.equal(tickInput.type, 'number', '有效跳数类型');
  assert.deepEqual([tickInput.min, tickInput.max, tickInput.value, tickInput.default], [0, 40, 40, 40], '有效跳数 0–40 默认 40');
  for (let i = 0; i < 10; i++) {
    const result = run(setSkillLevelSelection(base, i + 1));
    const m = result.summary;
    const scale = LOGOS_SCALES[i];
    const single = LOGOS_BASE * scale;
    const label = 'Lv' + (i + 1) + ' ';
    assert.equal(m.singleCast, true, label + 'singleCast');
    assert.equal(m.tickOnly, true, label + 'tickOnly');
    assert.equal(m.measure, 'hit', label + 'measure');
    close(m.finalAtk, LOGOS_BASE, label + 'finalAtk ');
    close(m.attackScale, scale, label + 'attackScale ');
    close(m.finalDamage, single, label + 'single ');
    close(m.roundDamage, single, label + 'round ');
    assert.equal(m.castRounds, 40, label + 'castRounds');
    assert.equal(m.skillHits, 40, label + 'skillHits');
    close(m.castDamage, single * 40, label + 'castDamage ');
    assert.equal(m.totalDamage ?? null, null, label + '无窗口总伤');
    assert.equal(result.executions.length, 1, label + '只保留主跳');
    const primary = row(result, 'primary');
    assert.ok(primary, label + 'primary');
    assert.equal(primary.expectedCount, 40, label + 'primary expected');
    assert.equal(primary.triggerCount, 40, label + 'primary triggerCount');
    close(primary.singleDamage, single, label + 'primary single ');
    close(primary.total, single * 40, label + 'primary total ');
    assert.equal(result.executions.some(item => item.id.startsWith('logos-evolution')), false, label + '语汇演化不冒出');
    const text = textOf(result.coverage);
    for (const pattern of [/20 秒/, /每 0\.5 秒/, /40 跳/, /75%/, /剜魂具辞/, /语汇演化/, /固定初始倍率参考/, /锁定渐增/, /重锁/, /打断/, /首跳边界/, /不称实际完整总伤/]) {
      assert.match(text, pattern, label + '未计说明');
    }
  }
  const level10 = setSkillLevelSelection(base, 10);
  const single = LOGOS_BASE * LOGOS_SCALES[9];
  assert.equal(run(level10).summary.castRounds, 40, '默认 40 跳');
  close(run(level10).summary.castDamage, single * 40, '默认总跳 ');
  const zero = run(setTalentInput(level10, LOGOS_TICKS, 0));
  assert.equal(zero.summary.castRounds, 0, '0 跳 castRounds');
  assert.equal(zero.summary.castDamage, 0, '0 跳 castDamage');
  assert.equal(zero.summary.skillHits, 0, '0 跳 skillHits');
  close(zero.summary.roundDamage, single, '0 跳仍显示单跳 ');
  assert.equal(zero.executions[0].expectedCount, 0, '0 跳 expectedCount');
  assert.equal(zero.executions[0].total, 0, '0 跳 total');
  const one = run(setTalentInput(level10, LOGOS_TICKS, 1));
  assert.equal(one.summary.castRounds, 1, '1 跳 castRounds');
  close(one.summary.castDamage, single, '1 跳 castDamage ');
  assert.equal(one.executions[0].expectedCount, 1, '1 跳 expectedCount');
  close(one.executions[0].total, single, '1 跳 total ');
  const forty = run(setTalentInput(level10, LOGOS_TICKS, 40));
  assert.equal(forty.summary.castRounds, 40, '40 跳 castRounds');
  close(forty.summary.castDamage, single * 40, '40 跳 castDamage ');
  assert.equal(run(setTalentInput(level10, LOGOS_TICKS, 99)).summary.castRounds, 40, '超上限按 40 跳');
});

test('C3 逻各斯 S2 剜魂具辞减抗固定加伤、语汇演化不冒出与保底', () => {
  const baseOff = setTalentInput(setup(LOGOS_ID, LOGOS_SKILL), LOGOS_DECREE, false);
  const withRes = (state, resistance) => ({ ...state, enemy: { ...state.enemy, resistance } });
  const single = LOGOS_BASE * LOGOS_SCALES[9];
  const offResult = run(withRes(baseOff, 30));
  const off = offResult.summary;
  assert.equal(off.effectiveRes, 30, '关闭减抗');
  close(off.finalAtk, LOGOS_BASE, '攻击力 ');
  close(off.finalDamage, single * 0.7, '关闭单跳 ');
  close(off.castDamage, single * 0.7 * 40, '关闭总跳 ');
  assert.equal(offResult.executions.length, 1, '关闭仅主跳');
  assert.equal(offResult.executions.some(item => item.id.startsWith('logos-evolution')), false, '关闭无语汇演化');

  const onResult = run(withRes(setTalentInput(baseOff, LOGOS_DECREE, true), 30));
  const on = onResult.summary;
  const onSingle = (single + 150) * 0.8;
  assert.equal(on.effectiveRes, 20, '剜魂具辞减抗 10');
  close(on.finalAtk, LOGOS_BASE, '固定加伤不改攻击力 ');
  close(on.finalDamage, onSingle, '固定加伤在法抗前 ');
  close(on.castDamage, onSingle * 40, '开启总跳 ');
  assert.equal(onResult.executions.length, 1, '开启仅主跳');
  assert.equal(onResult.executions[0].id, 'primary', '开启主跳');
  assert.equal(onResult.executions.some(item => item.id.startsWith('logos-evolution')), false, '语汇演化不冒出');
  assert.equal((onResult.damageComponents ?? []).length, 0, '单跳过滤附伤组件');

  const dflt = run(withRes(setup(LOGOS_ID, LOGOS_SKILL), 30)).summary;
  assert.equal(dflt.effectiveRes, 20, '默认满收益含剜魂具辞');
  close(dflt.castDamage, onSingle * 40, '默认满收益 ');

  const floorResult = run(withRes(baseOff, 100));
  const floor = floorResult.summary;
  const floorSingle = single * 0.05;
  assert.equal(floor.effectiveRes, 100, '法抗 100');
  assert.equal(floor.isMinimum, true, '5% 保底标记');
  close(floor.finalDamage, floorSingle, '保底单跳 ');
  close(floor.castDamage, floorSingle * 40, '保底总跳 ');
});

test('C3 两人固定窗口与有效跳数分享往返保留输入与结果', () => {
  let leizi = setup(LEIZI_ID, LEIZI_SKILL, 7);
  leizi = setTalentInput(setTalentInput(setTalentInput(leizi, LEIZI_MAX_STACKS, false), LEIZI_FULL_CHARGE, false), LEIZI_DUTY, 2);
  const restoredLeizi = decodeState(encodeState(leizi));
  assert.ok(restoredLeizi, '惊蛰分享还原');
  assert.equal(restoredLeizi.talentInputs[LEIZI_MAX_STACKS], false, '惊蛰满层输入');
  assert.equal(restoredLeizi.talentInputs[LEIZI_FULL_CHARGE], false, '惊蛰满蓄力输入');
  assert.equal(restoredLeizi.talentInputs[LEIZI_DUTY], 2, '惊蛰追责次数');
  const beforeLeizi = run(leizi).summary;
  const afterLeizi = run(restoredLeizi).summary;
  close(afterLeizi.totalDamage, beforeLeizi.totalDamage, '惊蛰分享总伤 ');
  close(afterLeizi.dps, beforeLeizi.dps, '惊蛰分享 DPS ');
  assert.equal(afterLeizi.attackRounds, LEIZI_ROUNDS, '惊蛰分享轮数');
  assert.equal(afterLeizi.windowDuration, LEIZI_SECONDS, '惊蛰分享时长');

  let logos = setup(LOGOS_ID, LOGOS_SKILL, 7);
  logos = setTalentInput(setTalentInput(logos, LOGOS_DECREE, true), LOGOS_TICKS, 1);
  const restoredLogos = decodeState(encodeState(logos));
  assert.ok(restoredLogos, '逻各斯分享还原');
  assert.equal(restoredLogos.talentInputs[LOGOS_DECREE], true, '逻各斯剜魂具辞输入');
  assert.equal(restoredLogos.talentInputs[LOGOS_TICKS], 1, '逻各斯跳数输入');
  const beforeLogos = run(logos).summary;
  const afterLogos = run(restoredLogos).summary;
  close(afterLogos.castDamage, beforeLogos.castDamage, '逻各斯分享总伤 ');
  assert.equal(afterLogos.castRounds, 1, '逻各斯分享跳数');
  assert.equal(afterLogos.tickOnly, true, '逻各斯分享单跳口径');
});
