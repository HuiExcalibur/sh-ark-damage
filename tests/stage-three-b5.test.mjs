import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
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

test('B5 烛煌 S2 沸血燎原：35 秒 13 轮主击与灼烧地段有效跳数分开', () => {
  const id = 'char_1040_blaze2';
  const key = 'char_1040_blaze2:skill:sk2:explicitCount';
  for (let level = 1; level <= 10; level++) {
    const state = setTalentInput(setup(id, 'sk2', level), 'char_1040_blaze2:talent:1:burnBurst', false);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 35);
    assert.equal(m.frames, 75);
    assert.equal(m.attackRounds, 13);
    const primary = row(result, 'primary');
    const ground = row(result, 'blaze2-sk2-ground');
    assert.equal(primary.trigger, 'onHit');
    assert.equal(primary.damageType, 'arts');
    assert.equal(primary.expectedCount, 13);
    close(primary.singleDamage, m.finalAtk, id + ' Lv' + level + ' primary ');
    assert.equal(ground.trigger, 'explicitCount');
    assert.equal(ground.damageType, 'arts');
    assert.equal(ground.expectedCount, 32);
    close(ground.singleDamage, m.finalAtk * 0.35, id + ' Lv' + level + ' ground ');
    close(m.totalDamage, m.finalAtk * 13 + m.finalAtk * 0.35 * 32, id + ' Lv' + level + ' total ');
    for (const [value, expected] of [[0, 0], [1, 1], [32, 32], [99, 35]]) {
      const changed = run(setTalentInput(state, key, value));
      const changedGround = row(changed, 'blaze2-sk2-ground');
      assert.equal(changedGround.expectedCount, expected, id + ' Lv' + level + ' ground count ' + value);
      close(changedGround.total, m.finalAtk * 0.35 * expected, id + ' Lv' + level + ' ground total ' + value);
      close(changed.summary.totalDamage, m.finalAtk * 13 + m.finalAtk * 0.35 * expected,
        id + ' Lv' + level + ' changed total ' + value);
    }
  }
  const result = run(setup(id, 'sk2'));
  const melting = row(result, 'blaze2-melting');
  assert.equal(melting.trigger, 'explicitCount');
  assert.equal(melting.expectedCount, 1);
  close(melting.total, melting.singleDamage);
});

test('B5 司霆惊蛰 S3 天地通明：24 秒 8 轮主击，追责落雷不随轮数复制', () => {
  const id = 'char_1043_leizi2';
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 24);
    assert.equal(m.frames, 87);
    assert.equal(m.attackRounds, 8);
    const primary = row(result, 'primary');
    const duty = row(result, 'leizi2-duty');
    assert.equal(primary.damageType, 'physical');
    assert.equal(primary.expectedCount, 8);
    close(primary.total, primary.singleDamage * 8, id + ' Lv' + level + ' primary ');
    assert.equal(duty.trigger, 'explicitCount');
    assert.equal(duty.expectedCount, 1);
    close(duty.total, duty.singleDamage, id + ' Lv' + level + ' duty ');
    close(m.totalDamage, primary.total + duty.total, id + ' Lv' + level + ' total ');
    const zero = run(setTalentInput(state, 'char_1043_leizi2:talent:2:explicitCount', 0));
    assert.deepEqual(zero.executions.map(item => item.id), ['primary']);
    close(zero.summary.totalDamage, primary.total, id + ' Lv' + level + ' no duty ');
    const three = run(setTalentInput(state, 'char_1043_leizi2:talent:2:explicitCount', 3));
    const threeDuty = row(three, 'leizi2-duty');
    assert.equal(threeDuty.expectedCount, 3);
    close(threeDuty.total, threeDuty.singleDamage * 3, id + ' Lv' + level + ' three duty ');
  }
  const coverage = run(setup(id, 'sk3')).coverage;
  assert.match(coverage.reason, /电流/);
  assert.match(coverage.reason, /物理主击/);
});

test('B5 余 S2 厚礼上宾：开场一击与 12 轮普攻分开，礼尚往来不乘窗口', () => {
  const id = 'char_2026_yu';
  const openingKey = 'char_2026_yu:skill:sk2:openingHit';
  const talentKey = 'char_2026_yu:talent:1:ticks';
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk2', level);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 20);
    assert.equal(m.frames, 48);
    assert.equal(m.attackRounds, 12);
    const primary = row(result, 'primary');
    const opening = row(result, 'yu-sk2-opening');
    const hospitality = row(result, 'yu-hospitality');
    assert.equal(primary.expectedCount, 12);
    assert.equal(opening.trigger, 'explicitCount');
    assert.equal(opening.expectedCount, 1);
    close(opening.singleDamage, m.finalAtk, id + ' Lv' + level + ' opening ');
    close(opening.total, m.finalAtk, id + ' Lv' + level + ' opening total ');
    assert.equal(hospitality.trigger, 'explicitCount');
    assert.equal(hospitality.expectedCount, 30);
    close(hospitality.total, hospitality.singleDamage * 30, id + ' Lv' + level + ' hospitality ');
    const noOpening = run(setTalentInput(state, openingKey, false));
    assert.equal(noOpening.executions.some(item => item.id === 'yu-sk2-opening'), false);
    close(noOpening.summary.totalDamage, m.totalDamage - opening.total, id + ' Lv' + level + ' no opening ');
    const noTalent = run(setTalentInput(state, 'char_2026_yu:talent:1:blockingTarget', false));
    close(noTalent.summary.totalDamage, primary.total + opening.total, id + ' Lv' + level + ' no talent ');
    const zero = run(setTalentInput(state, talentKey, 0));
    const one = run(setTalentInput(state, talentKey, 1));
    close(one.summary.totalDamage - zero.summary.totalDamage, row(one, 'yu-hospitality').singleDamage,
      id + ' Lv' + level + ' tick delta ');
  }
});

test('B5 妮芙 S1 笞心击：20 秒 12 轮主击，爆发期元素段与失魂跳数独立', () => {
  const id = 'char_4146_nymph';
  const layersKey = 'char_4146_nymph:talent:2:layers';
  const burstKey = 'char_4146_nymph:talent:1:necrosisBurst';
  const extraKey = 'char_4146_nymph:skill:sk1:explicitCount';
  const ticksKey = 'char_4146_nymph:talent:1:ticks';
  for (let level = 1; level <= 10; level++) {
    const state = setTalentInput(setup(id, 'sk1', level), layersKey, 0);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 20);
    assert.equal(m.frames, 48);
    assert.equal(m.attackRounds, 12);
    const primary = row(result, 'primary');
    const extra = row(result, 'nymph-sk1-burst');
    const lingering = row(result, 'nymph-lingering');
    assert.equal(primary.expectedCount, 12);
    close(primary.singleDamage, m.finalAtk, id + ' Lv' + level + ' primary ');
    assert.equal(extra.trigger, 'explicitCount');
    assert.equal(extra.expectedCount, 12);
    const extraScale = [0.2, 0.2, 0.2, 0.3, 0.3, 0.3, 0.4, 0.4, 0.4, 0.5][level - 1];
    close(extra.singleDamage, m.finalAtk * extraScale, id + ' Lv' + level + ' extra ');
    assert.equal(lingering.trigger, 'explicitCount');
    assert.equal(lingering.expectedCount, 15);
    close(lingering.total, lingering.singleDamage * 15, id + ' Lv' + level + ' lingering ');
    const oneBurst = run(setTalentInput(state, extraKey, 1));
    const oneExtra = row(oneBurst, 'nymph-sk1-burst');
    assert.equal(oneExtra.expectedCount, 1);
    close(oneBurst.summary.totalDamage, m.totalDamage - extra.total + extra.singleDamage,
      id + ' Lv' + level + ' extra total ');
    const zero = run(setTalentInput(state, ticksKey, 0));
    const one = run(setTalentInput(state, ticksKey, 1));
    close(one.summary.totalDamage - zero.summary.totalDamage, row(one, 'nymph-lingering').singleDamage,
      id + ' Lv' + level + ' tick delta ');
    const off = run(setTalentInput(state, burstKey, false));
    assert.deepEqual(off.executions.map(item => item.id), ['primary']);
    close(off.summary.totalDamage, primary.total, id + ' Lv' + level + ' burst off ');
    assert.match(off.coverage.missing.join(''), /未勾选「目标处于凋亡损伤爆发期间」/);
  }
});

test('B5 真言 S2 意识联协：25 秒窗口轮数随间隔变化，爆发期元素段独立', () => {
  const id = 'char_4204_mantra';
  const burstKey = 'char_4204_mantra:skill:sk2:explicitCount';
  const frames = [33, 33, 33, 30, 30, 30, 27, 27, 27, 24];
  const rounds = [22, 22, 22, 24, 24, 24, 27, 27, 27, 31];
  const scales = [1.6, 1.6, 1.6, 1.7, 1.7, 1.9, 2.1, 2.1, 2.1, 2.4];
  const extraScales = [0.16, 0.16, 0.16, 0.18, 0.18, 0.18, 0.2, 0.22, 0.25, 0.25];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk2', level);
    const result = run(state);
    const m = result.summary;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 25);
    assert.equal(m.frames, frames[level - 1], id + ' Lv' + level + ' frames');
    assert.equal(m.attackRounds, rounds[level - 1], id + ' Lv' + level + ' rounds');
    const primary = row(result, 'primary');
    const burst = row(result, 'mantra2-burst');
    const silence = row(result, 'mantra-silence');
    assert.equal(primary.expectedCount, rounds[level - 1]);
    close(primary.singleDamage, m.finalAtk * scales[level - 1], id + ' Lv' + level + ' primary ');
    assert.equal(burst.trigger, 'explicitCount');
    assert.equal(burst.expectedCount, rounds[level - 1]);
    close(burst.singleDamage, m.finalAtk * extraScales[level - 1], id + ' Lv' + level + ' burst ');
    assert.equal(silence.trigger, 'explicitCount');
    assert.equal(silence.expectedCount, 1);
    for (const [value, expected] of [[0, 0], [1, 1], [99, rounds[level - 1]]]) {
      const changed = run(setTalentInput(state, burstKey, value));
      const changedBurst = row(changed, 'mantra2-burst');
      assert.equal(changedBurst.expectedCount, expected, id + ' Lv' + level + ' burst count ' + value);
      close(changedBurst.total, changedBurst.singleDamage * expected,
        id + ' Lv' + level + ' burst total ' + value);
    }
  }
  const coverage = run(setup(id, 'sk2')).coverage;
  assert.match(coverage.reason, /跳跃/);
});

// B5B6 补有效覆盖：司霆惊蛰 S3 电流持续法术伤害
test('B5 司霆惊蛰 S3 天地通明：电流持续法伤按有效覆盖跳数独立扣抗，默认 0', () => {
  const id = 'char_1043_leizi2';
  const key = 'char_1043_leizi2:skill:sk3:explicitCount';
  const scales = [0.35, 0.38, 0.42, 0.45, 0.48, 0.52, 0.56, 0.6, 0.65, 0.7];
  for (let level = 1; level <= 10; level++) {
    const state = setup(id, 'sk3', level);
    const zero = run(setTalentInput(state, key, 0));
    assert.equal(zero.executions.some(item => item.id === 'leizi2-current'), false, id + ' Lv' + level + ' 0 跳');
    close(zero.summary.totalDamage, row(zero, 'primary').total + row(zero, 'leizi2-duty').total,
      id + ' Lv' + level + ' 0 跳总伤 ');
    const three = run(setTalentInput(state, key, 3));
    const current = row(three, 'leizi2-current');
    assert.equal(current.trigger, 'explicitCount');
    assert.equal(current.damageType, 'arts');
    assert.equal(current.expectedCount, 3);
    close(current.singleDamage, three.summary.finalAtk * scales[level - 1], id + ' Lv' + level + ' 电流单跳 ');
    close(current.total, current.singleDamage * 3, id + ' Lv' + level + ' 电流3跳 ');
    close(three.summary.totalDamage, row(three, 'primary').total + row(three, 'leizi2-duty').total + current.total,
      id + ' Lv' + level + ' 电流合计 ');
    close(row(three, 'primary').singleDamage, row(zero, 'primary').singleDamage, id + ' Lv' + level + ' 主击不乘电流 ');
    close(row(three, 'leizi2-duty').singleDamage, row(zero, 'leizi2-duty').singleDamage, id + ' Lv' + level + ' 追责不乘电流 ');
  }
  const state = setup(id, 'sk3', 10);
  state.enemy.defense = 500;
  state.enemy.resistance = 30;
  const zero = run(setTalentInput(state, key, 0));
  const three = run(setTalentInput(state, key, 3));
  const m = three.summary;
  assert.equal(m.effectiveRes, 30, 'B5 电流有效法抗 ');
  assert.equal(zero.executions.some(item => item.id === 'leizi2-current'), false, 'B5 真实0跳无电流段');
  close(zero.summary.totalDamage, row(zero, 'primary').total + row(zero, 'leizi2-duty').total, 'B5 真实0跳总伤 ');
  const single = Math.max(m.finalAtk * 0.7 * (100 - m.effectiveRes) / 100, m.finalAtk * 0.7 * 0.05);
  const current = row(three, 'leizi2-current');
  close(current.singleDamage, single, 'B5 电流带防抗单跳 ');
  close(current.total, single * 3, 'B5 电流带防抗3跳 ');
  close(three.summary.totalDamage, row(three, 'primary').total + row(three, 'leizi2-duty').total + single * 3,
    'B5 电流带防抗合计 ');
  close(row(three, 'primary').singleDamage, row(zero, 'primary').singleDamage, 'B5 电流不改变主击 ');
  close(row(three, 'leizi2-duty').singleDamage, row(zero, 'leizi2-duty').singleDamage, 'B5 电流不改变追责 ');
  const defenseOnly = setup(id, 'sk3', 10);
  defenseOnly.enemy.defense = 500;
  const defenseThree = run(setTalentInput(defenseOnly, key, 3));
  close(row(defenseThree, 'leizi2-current').singleDamage, m.finalAtk * 0.7, 'B5 电流不吃防御 ');
  const capped = run(setTalentInput(state, key, 99));
  assert.equal(row(capped, 'leizi2-current').expectedCount, 40, 'B5 电流上限40 ');
});
