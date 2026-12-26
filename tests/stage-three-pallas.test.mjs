import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const id = 'char_485_pallas';
const self = id + ':skill:sk3:selfBlessing';
const state = (skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const hp = (s, percent) => setTalentInput(s, id + ':skill:' + s.skill.id + ':hpPercent', percent);
const run = s => calculate(s, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('英勇的祝福只给持有者，同类精力充沛仅取最高，生命值须严格高于门槛', () => {
  const s = state('sk3');
  close(run(s).summary.finalAtk, 737 * 2.5);
  assert.match(run(s).coverage.reason, /英勇的祝福.*50%/);
  close(run(setTalentInput(s, self, false)).summary.finalAtk, 737 * 2.25);
  close(run(hp(s, 80)).summary.finalAtk, 737 * 2);
  close(run(hp(s, 81)).summary.finalAtk, 737 * 2.5);
  const x = setModuleSelection(s, 'mod1');
  close(run(hp(x, 50)).summary.finalAtk, 820 * 2);
  close(run(hp(x, 51)).summary.finalAtk, 820 * 2.3);
  close(run(hp(x, 80)).summary.finalAtk, 820 * 2.3);
  close(run(hp(x, 81)).summary.finalAtk, 820 * 2.5);
  close(run(hp(setModuleStageSelection(x, 2), 80)).summary.finalAtk, 810 * 2.27);
  close(run(hp(setModuleStageSelection(x, 1), 80)).summary.finalAtk, 792 * 2);
  close(run(hp(state('sk2'), 80)).summary.finalAtk, 737 * 1.8);
  close(run(setSkillSelection(hp(s, 50), 'sk1')).summary.finalAtk, 737 * 1.25);
});

test('帕拉斯二、三技能十档，先计算攻击力和未阻挡倍率，再逐击扣防', () => {
  const durations = [20,20,20,20,20,22,22,22,22,25];
  const rounds = [18,18,18,18,18,20,20,20,20,23];
  const second = [20,25,30,35,40,45,50,60,70,80];
  const third = [40,45,50,55,60,65,70,80,90,100];
  const blessing = [30,30,30,35,35,35,40,45,45,50];
  for (let i = 0; i < 10; i++) {
    for (const [skill, seconds, count, bonus] of [
      ['sk2', durations[i], rounds[i], second[i] + 25],
      ['sk3', 30, 28, third[i] + blessing[i]],
    ]) {
      const s = state(skill, i + 1);
      s.enemy.defense = 500;
      const m = run(s).summary;
      assert.equal(m.windowDuration, seconds);
      assert.equal(m.frames, 32);
      assert.equal(m.attackRounds, count);
      const atk = 737 * (1 + bonus / 100);
      close(m.totalDamage, (atk * 1.2 - 500) * count);
      close(run(setTalentInput(s, id + ':skill:normal:trait', false)).summary.totalDamage, (atk - 500) * count);
    }
  }
});

test('帕拉斯 INS-X 取代基础特性，INS-Y 攻速和末帧边界，分享保留受益人和生命值', () => {
  const s = state('sk3');
  const x = setModuleSelection(s, 'mod1');
  x.enemy = { ...x.enemy, defense: 9999 };
  close(run(x).summary.totalDamage, 820 * 2.5 * 1.3 * 0.05 * 28);
  close(run(setTalentInput(x, id + ':module:insx:unblockedTarget', false)).summary.totalDamage, 820 * 2.5 * 0.05 * 28);
  const y = setPotentialSelection(setModuleSelection(s, 'mod2'), 6);
  assert.equal(run(y).summary.frames, 30);
  assert.equal(run(y).summary.attackRounds, 29);
  close(run(y).summary.totalDamage, 822 * 2.5 * 1.2 * 29);
  y.skill.firstHit = 'immediate';
  close(run(y).summary.totalDamage, 822 * 2.5 * 1.2 * 30);
  const restored = decodeState(encodeState(setTalentInput(hp(y, 81), self, false)));
  assert.equal(restored.talentInputs[id + ':skill:sk3:hpPercent'], 81);
  assert.equal(restored.talentInputs[self], false);
  close(run(restored).summary.totalDamage, 822 * 2.25 * 1.2 * 30);
});

test('保守模式与生命输入一致，默认不触发精力充沛', t => {
  setConditionDefaultMode('conservative');
  t.after(() => setConditionDefaultMode('full'));
  const s = state('sk3');
  close(run(s).summary.finalAtk, 737 * 2);
  close(run(hp(s, 100)).summary.finalAtk, 737 * 2.25);
  close(run(setTalentInput(hp(s, 100), self, true)).summary.finalAtk, 737 * 2.5);
});
