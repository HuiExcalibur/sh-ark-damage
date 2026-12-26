import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const close = (actual, expected, label = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-6, (label || '') + actual + ' != ' + expected);
const row = (result, id) => {
  const found = result.executions.find(item => item.id === id);
  assert.ok(found, '缺少执行段 ' + id);
  return found;
};

test('B6 真言 S3 无言为真：40 秒 24 轮主击，麻痹溢出与噤声限域独立', () => {
  const id = 'char_4204_mantra';
  const key = 'char_4204_mantra:skill:sk3:explicitCount';
  const scales = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.45, 1.65, 1.65, 1.85];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 40);
    assert.equal(m.frames, 48);
    assert.equal(m.attackRounds, 24);
    const primary = row(result, 'primary');
    const overflow = row(result, 'mantra3-overflow');
    const silence = row(result, 'mantra-silence');
    assert.equal(primary.expectedCount, 24);
    close(primary.singleDamage, m.finalAtk, id + ' Lv' + level + ' primary ');
    assert.equal(overflow.trigger, 'explicitCount');
    assert.equal(overflow.expectedCount, 0);
    close(overflow.total, 0);
    assert.equal(silence.trigger, 'explicitCount');
    assert.equal(silence.expectedCount, 1);
    for (const [value, expected] of [[1, 1], [4, 4], [99, 4]]) {
      const changed = run(setTalentInput(state, key, value));
      const changedOverflow = row(changed, 'mantra3-overflow');
      assert.equal(changedOverflow.expectedCount, expected, id + ' Lv' + level + ' overflow count ' + value);
      close(changedOverflow.singleDamage, m.finalAtk * scales[level - 1],
        id + ' Lv' + level + ' overflow single ' + value);
      close(changedOverflow.total, changedOverflow.singleDamage * expected,
        id + ' Lv' + level + ' overflow total ' + value);
      close(changed.summary.totalDamage, m.totalDamage - overflow.total + changedOverflow.total,
        id + ' Lv' + level + ' changed total ' + value);
    }
  }
  const coverage = run(setup(id, 'sk3')).coverage;
  assert.match(coverage.reason, /麻痹溢出/);
});

test('B6 珊比 S2 “慢慢走~”：20 秒 12 轮本体与强力胶 28 跳分开扣防', () => {
  const id = 'char_4235_thumpy';
  const key = 'char_4235_thumpy:skill:sk2:explicitCount';
  const scales = [0.3, 0.32, 0.34, 0.37, 0.39, 0.41, 0.43, 0.45, 0.47, 0.5];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk2', level);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 20);
    assert.equal(m.frames, 48);
    assert.equal(m.attackRounds, 12);
    const primary = row(result, 'primary');
    const glue = row(result, 'thumpy2-glue');
    assert.equal(primary.expectedCount, 12);
    assert.equal(primary.damageType, 'physical');
    close(primary.singleDamage, m.finalAtk, id + ' Lv' + level + ' primary ');
    assert.equal(glue.trigger, 'explicitCount');
    assert.equal(glue.damageType, 'physical');
    assert.equal(glue.expectedCount, 28);
    close(glue.singleDamage, m.finalAtk * scales[level - 1], id + ' Lv' + level + ' glue ');
    close(glue.total, glue.singleDamage * 28, id + ' Lv' + level + ' glue total ');
    for (const [value, expected] of [[0, 0], [1, 1], [99, 28]]) {
      const changed = run(setTalentInput(state, key, value));
      const changedGlue = row(changed, 'thumpy2-glue');
      assert.equal(changedGlue.expectedCount, expected, id + ' Lv' + level + ' glue count ' + value);
      close(changedGlue.total, changedGlue.singleDamage * expected,
        id + ' Lv' + level + ' glue total ' + value);
    }
  }
  const state = setup(id, 'sk2');
  state.enemy.defense = 200;
  const result = run(state);
  const atk = result.summary.finalAtk;
  close(row(result, 'primary').singleDamage, Math.max(atk - 200, atk * 0.05));
  close(row(result, 'thumpy2-glue').singleDamage, Math.max(atk * 0.5 - 200, atk * 0.5 * 0.05));
});

test('B6 珊比 S3 “不准走！”：60 秒 37 轮主击，侵蚀爆发减防可关闭，传送带按有效覆盖跳数可输入', () => {
  const id = 'char_4235_thumpy';
  const burstKey = 'char_4235_thumpy:skill:sk3:erosionBurst';
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 60);
    assert.equal(m.frames, 48);
    assert.equal(m.attackRounds, 37);
    const primary = row(result, 'primary');
    assert.equal(primary.expectedCount, 37);
    assert.equal(primary.damageType, 'physical');
    close(primary.singleDamage, m.finalAtk, id + ' Lv' + level + ' primary ');
    close(m.totalDamage, primary.total, id + ' Lv' + level + ' total ');
    assert.equal(result.executions.some(item => /传送带|conveyor/.test(item.id)), false);
    const off = run(setTalentInput(state, burstKey, false));
    close(off.summary.finalAtk, m.finalAtk, id + ' Lv' + level + ' off atk ');
    assert.match(off.coverage.missing.join(''), /未勾选「目标处于侵蚀损伤爆发期间」/);
  }
  const state = setup(id, 'sk3');
  state.enemy.defense = 500;
  const on = run(state);
  const off = run(setTalentInput(state, burstKey, false));
  close(on.summary.effectiveDefense, 470);
  close(off.summary.effectiveDefense, 500);
  close(on.summary.totalDamage - off.summary.totalDamage, 30 * on.summary.attackRounds);
  assert.match(on.coverage.reason, /传送带/);
  assert.match(on.coverage.reason, /阻挡/);
});

test('B6 斩业星熊 S2 无始无明：三连击 3 段与飞盾接触法术伤害独立', () => {
  const id = 'char_1044_hsgma2';
  const key = 'char_1044_hsgma2:skill:sk2:explicitCount';
  const scales = [0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9];
  const shieldScales = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.25, 1.3];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk2', level);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'hit');
    assert.equal(m.hitsPerAttack, 3);
    const primary = row(result, 'primary');
    const shield = row(result, 'hsgma2-sk2-shield');
    assert.equal(primary.damageType, 'arts');
    assert.equal(primary.trigger, 'onHit');
    assert.equal(primary.expectedCount, 3);
    close(primary.singleDamage, m.finalAtk * scales[level - 1], id + ' Lv' + level + ' primary ');
    assert.equal(shield.trigger, 'explicitCount');
    assert.equal(shield.damageType, 'arts');
    assert.equal(shield.expectedCount, 1);
    close(shield.singleDamage, m.finalAtk * shieldScales[level - 1], id + ' Lv' + level + ' shield ');
    close(m.roundDamage, primary.total, id + ' Lv' + level + ' round ');
    close(m.scenarioDamage, primary.total + shield.total, id + ' Lv' + level + ' scenario ');
    for (const [value, expected] of [[0, 0], [3, 3], [99, 30]]) {
      const changed = run(setTalentInput(state, key, value));
      const changedShield = row(changed, 'hsgma2-sk2-shield');
      assert.equal(changedShield.expectedCount, expected, id + ' Lv' + level + ' shield count ' + value);
      close(changed.summary.scenarioDamage, primary.total + changedShield.total,
        id + ' Lv' + level + ' scenario changed ' + value);
    }
  }
  const base = run(setup(id, 'sk2'));
  const resistedState = setup(id, 'sk2');
  resistedState.enemy.resistance = 50;
  const resisted = run(resistedState);
  close(row(resisted, 'primary').singleDamage, row(base, 'primary').singleDamage * 0.5);
  close(row(resisted, 'hsgma2-sk2-shield').singleDamage, row(base, 'hsgma2-sk2-shield').singleDamage * 0.5);
});

test('B6 圣聆初雪 S2 霜涛覆岭：30 秒观察 14 轮，积雪 20%/s 与天赋雪景独立', () => {
  const id = 'char_1046_sbell2';
  const snowKey = 'char_1046_sbell2:skill:sk2:explicitCount';
  const talentKey = 'char_1046_sbell2:talent:1:explicitCount';
  const scales = [2.5, 2.7, 2.9, 3.1, 3.2, 3.3, 3.5, 3.6, 3.7, 3.8];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk2', level);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 30);
    assert.equal(m.frames, 60);
    assert.equal(m.attackRounds, 14);
    const primary = row(result, 'primary');
    const snow = row(result, 'sbell2-sk2-snow');
    const talent = row(result, 'sbell2-snow');
    assert.equal(primary.expectedCount, 14);
    close(primary.singleDamage, m.finalAtk * scales[level - 1], id + ' Lv' + level + ' primary ');
    assert.equal(snow.trigger, 'explicitCount');
    assert.equal(snow.expectedCount, 30);
    close(snow.singleDamage, m.finalAtk * 0.2, id + ' Lv' + level + ' snow ');
    assert.equal(talent.trigger, 'explicitCount');
    assert.equal(talent.expectedCount, 1);
    close(talent.singleDamage, m.finalAtk * 0.75, id + ' Lv' + level + ' talent ');
    const oneSnow = run(setTalentInput(state, snowKey, 1));
    close(oneSnow.summary.totalDamage, m.totalDamage - snow.total + snow.singleDamage,
      id + ' Lv' + level + ' snow total ');
    const zeroSnow = run(setTalentInput(state, snowKey, 0));
    close(zeroSnow.summary.totalDamage, m.totalDamage - snow.total, id + ' Lv' + level + ' zero snow ');
    const zeroTalent = run(setTalentInput(state, talentKey, 0));
    const oneTalent = run(setTalentInput(state, talentKey, 1));
    close(oneTalent.summary.totalDamage - zeroTalent.summary.totalDamage,
      row(oneTalent, 'sbell2-snow').singleDamage, id + ' Lv' + level + ' talent delta ');
  }
  const coverage = run(setup(id, 'sk2')).coverage;
  assert.match(coverage.reason, /积雪/);
});

test('B6 赫德雷 S3 死境硝烟：70 秒 27 轮主击与每秒 200 真伤有效跳数独立', () => {
  const id = 'char_4088_hodrer';
  const key = 'char_4088_hodrer:skill:sk3:explicitCount';
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 70);
    assert.equal(m.frames, 75);
    assert.equal(m.attackRounds, 27);
    const primary = row(result, 'primary');
    const dot = row(result, 'hodrer-dot');
    assert.equal(primary.expectedCount, 27);
    assert.equal(primary.damageType, 'physical');
    close(primary.total, primary.singleDamage * 27, id + ' Lv' + level + ' primary ');
    assert.equal(dot.trigger, 'explicitCount');
    assert.equal(dot.damageType, 'true');
    assert.equal(dot.expectedCount, 69);
    close(dot.singleDamage, 200, id + ' Lv' + level + ' dot ');
    close(dot.total, 200 * 69, id + ' Lv' + level + ' dot total ');
    close(m.totalDamage, primary.total + dot.total, id + ' Lv' + level + ' total ');
    for (const [value, expected] of [[0, 0], [1, 1], [99, 70]]) {
      const changed = run(setTalentInput(state, key, value));
      const changedDot = row(changed, 'hodrer-dot');
      assert.equal(changedDot.expectedCount, expected, id + ' Lv' + level + ' dot count ' + value);
      close(changedDot.total, 200 * expected, id + ' Lv' + level + ' dot total ' + value);
    }
  }
  const state = setup(id, 'sk3');
  state.enemy.defense = 500;
  state.enemy.resistance = 50;
  const resisted = run(state);
  close(row(resisted, 'hodrer-dot').singleDamage, 200);
  assert.ok(row(resisted, 'primary').singleDamage < row(run(setup(id, 'sk3')), 'primary').singleDamage);
  assert.match(run(setup(id, 'sk3')).coverage.reason, /相位|起跳/);
});

// B5B6 补有效覆盖：珊比 S3 传送带持续物理伤害
test('B6 珊比 S3 “不准走！”：传送带按有效覆盖跳数独立扣防，默认 0，共享侵蚀爆发减防', () => {
  const id = 'char_4235_thumpy';
  const burstKey = 'char_4235_thumpy:skill:sk3:erosionBurst';
  const key = 'char_4235_thumpy:skill:sk3:explicitCount';
  const scales = [0.2, 0.22, 0.24, 0.27, 0.29, 0.31, 0.33, 0.35, 0.37, 0.4];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const zero = run(setTalentInput(state, key, 0));
    assert.equal(zero.executions.some(item => /传送带|conveyor/.test(item.id)), false, id + ' Lv' + level + ' 0 跳');
    close(zero.summary.totalDamage, row(zero, 'primary').total, id + ' Lv' + level + ' 0 跳总伤 ');
    const three = run(setTalentInput(state, key, 3));
    const belt = row(three, 'thumpy3-conveyor');
    assert.equal(belt.trigger, 'explicitCount');
    assert.equal(belt.damageType, 'physical');
    assert.equal(belt.expectedCount, 3);
    close(belt.singleDamage, three.summary.finalAtk * scales[level - 1], id + ' Lv' + level + ' 传送带单跳 ');
    close(belt.total, belt.singleDamage * 3, id + ' Lv' + level + ' 传送带3跳 ');
    close(three.summary.totalDamage, row(three, 'primary').total + belt.total, id + ' Lv' + level + ' 传送带合计 ');
    close(row(three, 'primary').singleDamage, row(zero, 'primary').singleDamage, id + ' Lv' + level + ' 主击不乘传送带 ');
  }
  const state = setup(id, 'sk3', 10);
  state.enemy.defense = 500;
  state.enemy.resistance = 30;
  const zero = run(setTalentInput(state, key, 0));
  const three = run(setTalentInput(state, key, 3));
  const off = run(setTalentInput(setTalentInput(state, key, 3), burstKey, false));
  const atk = three.summary.finalAtk;
  close(three.summary.effectiveDefense, 470, 'B6 传送带减防防御 ');
  close(off.summary.effectiveDefense, 500, 'B6 传送带关闭减防防御 ');
  assert.equal(zero.executions.some(item => /传送带|conveyor/.test(item.id)), false, 'B6 真实0跳无传送带段');
  close(zero.summary.totalDamage, row(zero, 'primary').total, 'B6 真实0跳总伤 ');
  close(row(three, 'primary').singleDamage, Math.max(atk - three.summary.effectiveDefense, atk * 0.05),
    'B6 主击带防单跳 ');
  const onSingle = Math.max(atk * 0.4 - three.summary.effectiveDefense, atk * 0.4 * 0.05);
  const offSingle = Math.max(atk * 0.4 - off.summary.effectiveDefense, atk * 0.4 * 0.05);
  const onBelt = row(three, 'thumpy3-conveyor');
  const offBelt = row(off, 'thumpy3-conveyor');
  close(onBelt.singleDamage, onSingle, 'B6 传送带带防抗单跳 ');
  close(onBelt.total, onSingle * 3, 'B6 传送带带防抗3跳 ');
  close(three.summary.totalDamage, row(three, 'primary').total + onSingle * 3, 'B6 传送带带防抗合计 ');
  close(offBelt.singleDamage, offSingle, 'B6 传送带关闭减防单跳 ');
  close(offBelt.total, offSingle * 3, 'B6 传送带关闭减防3跳 ');
  close(row(three, 'primary').singleDamage, row(zero, 'primary').singleDamage, 'B6 传送带不改变主击 ');
  const capped = run(setTalentInput(state, key, 99));
  assert.equal(row(capped, 'thumpy3-conveyor').expectedCount, 60, 'B6 传送带上限60 ');
});

test('B6 妮芙 S2 怵然震爆：主击两段 7152 与一次失魂 15×894，十档倍率与关闭/零跳', () => {
  const id = 'char_4146_nymph';
  const ticksKey = 'char_4146_nymph:talent:1:ticks';
  const burstKey = 'char_4146_nymph:talent:1:necrosisBurst';
  const mainScales = [2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3, 3.6, 3.8, 4];
  const lingeringScales = [0.6, 0.6, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk2', level);
    const result = run(state);
    const m = result.summary;
    const output = result.skillOutput;
    const primary = row(result, 'primary');
    const lingering = row(result, 'nymph-lingering');
    assert.equal(output.type, 'single', id + ' Lv' + level + ' 单次释放');
    close(m.finalAtk, 894, id + ' Lv' + level + ' finalAtk ');
    assert.equal(primary.expectedCount, 2, id + ' Lv' + level + ' 主击两段');
    close(primary.total, 894 * mainScales[level - 1] * 2, id + ' Lv' + level + ' 主击合计 ');
    assert.equal(lingering.expectedCount, 15, id + ' Lv' + level + ' 失魂 15 跳');
    assert.equal(result.executions.filter(item => item.id === 'nymph-lingering').length, 1,
      id + ' Lv' + level + ' 失魂仅一次');
    close(lingering.singleDamage, 894 * lingeringScales[level - 1], id + ' Lv' + level + ' 失魂单跳 ');
    close(lingering.total, lingering.singleDamage * 15, id + ' Lv' + level + ' 失魂合计 ');
    close(output.totalDamage, primary.total + lingering.total, id + ' Lv' + level + ' 一次释放合计 ');
  }
  const base = setup(id, 'sk2');
  close(run(base).skillOutput.totalDamage, 7152 + 15 * 894, '妮芙 S2 专三合计 ');
  for (const [state, reason] of [
    [setTalentInput(base, burstKey, false), /未勾选「目标处于凋亡损伤爆发期间」/],
    [setTalentInput(base, ticksKey, 0), /失魂有效跳数为 0/],
  ]) {
    const result = run(state);
    assert.equal(result.executions.some(item => item.id === 'nymph-lingering'), false,
      '妮芙 S2 关闭/零跳不含失魂');
    close(result.skillOutput.totalDamage, 7152, '妮芙 S2 关闭/零跳只计主击 ');
    assert.match(result.coverage.missing.join(''), reason);
  }
});

test('B6 塔露拉 S1 照霎白夜：主击 6658.5 与足迹 10×133.17 仅一次，0 跳不计', () => {
  const id = 'char_4247_oxi';
  const ticksKey = 'char_4247_oxi:talent:2:ticks';
  const state = setup(id, 'sk1');
  const result = run(state);
  const output = result.skillOutput;
  const primary = row(result, 'primary');
  const footprint = row(result, 'oxi-flame-footprint');
  assert.equal(output.type, 'single', '塔露拉 S1 单次释放');
  assert.equal(primary.expectedCount, 1, '塔露拉 S1 主击一段');
  close(primary.singleDamage, 6658.5, '塔露拉 S1 主击单段 ');
  close(primary.total, 6658.5, '塔露拉 S1 主击合计 ');
  assert.equal(result.executions.filter(item => item.id === 'oxi-flame-footprint').length, 1,
    '塔露拉 S1 足迹仅一次');
  assert.equal(footprint.expectedCount, 10, '塔露拉 S1 足迹 10 跳');
  close(footprint.singleDamage, 133.17, '塔露拉 S1 足迹单跳 ');
  close(footprint.total, 1331.7, '塔露拉 S1 足迹合计 ');
  close(output.totalDamage, 6658.5 + 10 * 133.17, '塔露拉 S1 一次释放合计 ');
  const zero = run(setTalentInput(state, ticksKey, 0));
  assert.equal(zero.executions.some(item => item.id === 'oxi-flame-footprint'), false,
    '塔露拉 S1 0 跳不含足迹');
  close(zero.skillOutput.totalDamage, 6658.5, '塔露拉 S1 0 跳只计主击 ');
  assert.match(zero.coverage.missing.join(''), /我即火焰有效跳数为 0/);
});

test('B6 斩业星熊 S2 无始无明：无模组接触数 0/1/3 合计，AST-X 反伤只留底层明细', () => {
  const id = 'char_1044_hsgma2';
  const contactKey = 'char_1044_hsgma2:skill:sk2:explicitCount';
  const base = setup(id, 'sk2');
  for (const [count, expected] of [[0, 2631.69], [1, 3898.8], [3, 6433.02]]) {
    const result = run(setTalentInput(base, contactKey, count));
    const output = result.skillOutput;
    const primary = row(result, 'primary');
    assert.equal(output.type, 'single', '星熊 S2 接触 ' + count + ' 单次释放');
    assert.equal(primary.expectedCount, 3, '星熊 S2 接触 ' + count + ' 主击三段');
    close(primary.total, 2631.69, '星熊 S2 接触 ' + count + ' 主击合计 ');
    close(output.totalDamage, expected, '星熊 S2 接触 ' + count + ' 合计 ');
    const shieldCount = result.executions
      .filter(item => item.id === 'hsgma2-sk2-shield')
      .reduce((sum, item) => sum + item.expectedCount, 0);
    assert.equal(shieldCount, count, '星熊 S2 接触 ' + count + ' 有效跳数');
  }
  const astxState = setModuleStageSelection(setModuleSelection(base, 'mod1'), 1);
  const astxKey = 'char_1044_hsgma2:module:astx:explicitCount';
  const one = run(astxState);
  const counter = row(one, 'astx-counter');
  assert.equal(counter.trigger, 'explicitCount', 'AST-X 反伤独立次数');
  assert.ok(counter.total > 0, 'AST-X 反伤保留底层明细');
  close(one.skillOutput.totalDamage,
    row(one, 'primary').total + row(one, 'hsgma2-sk2-shield').total,
    'AST-X 反伤不入技能输出 ');
  const three = run(setTalentInput(astxState, astxKey, 3));
  const threeCounter = row(three, 'astx-counter');
  assert.equal(threeCounter.expectedCount, 3, 'AST-X 反伤底层次数可调');
  close(threeCounter.total, counter.singleDamage * 3, 'AST-X 反伤底层合计 ');
  close(three.skillOutput.totalDamage, one.skillOutput.totalDamage,
    'AST-X 反伤次数不改 skillOutput.totalDamage ');
});
