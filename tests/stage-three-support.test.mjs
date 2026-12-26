import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const setup = (id, skill) => setSkillSelection(setOperatorSelection(createInitialState(), id), skill);
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const devices = 'char_4072_ironmn:skill:sk1:devices';
const iron = setup('char_4072_ironmn', 'sk1');
const vigil = setup('char_427_vigil', 'sk3');
const blocked = 'char_427_vigil:talent:2:alwaysActive';
const stolen = 'char_427_vigil:skill:sk3:stolenDef';

test('白铁 S1 十档装置加攻与自身攻击倍率分别计算，结束帧不计', () => {
  // sktok_ironmn_pile1 的 talent_scale 只放大每台装置的 12% 加攻。
  for (const [i, buff] of [24, 24, 24, 30, 30, 30, 36, 42, 42, 48].entries()) {
    const s = setSkillLevelSelection(iron, i + 1);
    const { summary: m, executions } = run(s);
    const rounds = [9, 9, 9, 10, 10, 10, 11, 11, 12, 13][i];
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, [15, 15, 15, 16, 16, 16, 17, 18, 19, 20][i]);
    assert.equal(m.frames, 45);
    assert.equal(m.attackRounds, rounds);
    close(m.finalAtk, 633 * (1 + 2 * buff / 100));
    close(m.totalDamage, m.finalAtk * (110 + i * 10) / 100 * rounds);
    assert.equal(executions.length, 1);
    s.skill.firstHit = 'immediate';
    close(run(s).summary.totalDamage, m.totalDamage + m.roundDamage);
  }
  for (const [n, total] of [[0, 16458], [1, 24357.84], [2, 32257.68], [3, 32257.68]]) {
    close(run(setTalentInput(iron, devices, n)).summary.totalDamage, total);
  }
});

test('白铁 CRA-Y 攻速按受益装置数估算，技能倍率不放大攻速，换 CRA-X 后只留面板', () => {
  const y = setModuleSelection(iron, 'mod2');
  for (const [i, speed] of [0, 4, 6].entries()) {
    const s = setModuleStageSelection(y, i + 1);
    for (const n of [0, 1, 2]) {
      const m = run(setTalentInput(s, devices, n)).summary;
      assert.equal(m.aspd, 100 + n * speed);
      close(m.finalAtk, 633 * (1 + n * 0.48));
    }
  }
  const x = setPotentialSelection(setModuleStageSelection(setModuleSelection(y, 'mod1'), 3), 4);
  const m = run(decodeState(encodeState(setTalentInput(x, devices, 1)))).summary;
  assert.equal(m.aspd, 105);
  close(m.finalAtk, (633 + 45 + 25) * 1.48);
});

test('伺夜 S3 十档只计自身三连击，每次造成伤害再独立结算法术附伤', () => {
  // 15 秒、每秒一轮，排除恰好落在末端的第 15 轮。每段法伤享受战术家特性一次。
  for (const [i, ratio] of [10, 13, 16, 20, 23, 26, 30, 35, 40, 50].entries()) {
    const s = setSkillLevelSelection(vigil, i + 1);
    const { summary: m, executions } = run(s);
    assert.equal(m.windowDuration, 15);
    assert.equal(m.attackRounds, 14);
    assert.equal(m.hitsPerAttack, 3);
    assert.deepEqual(executions.map(x => [x.id, x.damageType, x.expectedCount]), [
      ['primary', 'physical', 42], ['vigil-arts', 'arts', 42],
    ]);
    assert.equal(executions[1].trigger, 'onDamage');
    close(executions[1].singleDamage, 813 * ratio / 100);
    close(m.totalDamage, 813 * (1 + ratio / 100) * 42);
    s.skill.firstHit = 'immediate';
    close(run(s).summary.totalDamage, m.totalDamage + m.roundDamage);
  }
});

test('伺夜 S3 阻挡开关同时控制倍率、穿防、附伤与 TAC-Y 已偷防，分享保留条件', () => {
  const s = { ...vigil, enemy: { ...vigil.enemy, defense: 500, resistance: 30 } };
  close(run(s).summary.totalDamage, 32447.1);
  const minimum = run({ ...s, enemy: { ...s.enemy, defense: 5000, resistance: 100 } });
  close(minimum.summary.totalDamage, (813 + 406.5) * 0.05 * 42);
  const immune = run({ ...s, enemy: { ...s.enemy, damageReduction: 100 } });
  assert.equal(immune.executions[1].expectedCount, 0);
  const off = run(decodeState(encodeState(setTalentInput(s, blocked, false))));
  assert.equal(off.executions.length, 1);
  close(off.summary.totalDamage, 1764);
  const y = setModuleSelection(s, 'mod2');
  for (const [i, attack] of [572, 582, 592].entries()) {
    const equipped = setModuleStageSelection(y, i + 1);
    for (const amount of [0, 15, 20, 100, 120]) {
      const def = 500 - (i ? Math.min(amount, 100) : 0);
      const penetration = i === 2 ? 225 : 175;
      const { summary: m, executions } = run(setTalentInput(equipped, stolen, amount));
      assert.equal(m.defAfterReduce, def);
      assert.equal(m.effectiveDefense, def - penetration);
      close(executions[0].singleDamage, attack * 1.65 - def + penetration);
      close(executions[1].singleDamage, attack * 1.65 * 0.5 * 0.7);
    }
    const inactive = run(setTalentInput(equipped, blocked, false));
    close(inactive.summary.totalDamage, (attack - 500) * 42);
  }
  const p5 = setPotentialSelection(setModuleStageSelection(y, 3), 5);
  assert.equal(run(p5).summary.effectiveDefense, 150);
  const x = setModuleSelection(p5, 'mod1');
  assert.equal(run(x).summary.effectiveDefense, 300);
  close(run(x).summary.attackScale, 1.5);
});
