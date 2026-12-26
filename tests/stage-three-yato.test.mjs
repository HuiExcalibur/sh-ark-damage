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
const id = 'char_1029_yato2';
const talent = id + ':talent:1:alwaysActive';
const state = (level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), 'sk1'), level);
const run = s => calculate(s, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('鬼人化窗口按 2/2/4/2 循环：专三 42 间隔 104 段，立即 43 间隔 108 段', () => {
  const s = state();
  const r = run(s);
  const m = r.summary;
  assert.deepEqual([m.measure, m.windowDuration, m.frames, m.attackRounds, m.hitCount], ['window', 20, 14, 42, 104]);
  close(m.finalAtk, 655 * 1.13);
  close(m.totalDamage, 655 * 1.13 * 1.2 * 104);
  assert.equal(r.executions.find(x => x.id === 'primary').expectedCount, 104);
  assert.equal(r.executions.find(x => x.id === 'talent-always-shuang').expectedCount, 104);
  const immediate = run({ ...s, skill: { ...s.skill, firstHit: 'immediate' } }).summary;
  assert.deepEqual([immediate.frames, immediate.attackRounds, immediate.hitCount], [14, 43, 108]);
  close(immediate.totalDamage, 655 * 1.13 * 1.2 * 108);
});

test('鬼人化每击分别结算物理与第一天赋法伤，关闭天赋只保留物理段', () => {
  const s = state();
  s.enemy = { ...s.enemy, defense: 500, resistance: 30 };
  const r = run(s);
  assert.equal(r.summary.hitCount, 104);
  close(r.summary.totalDamage, 104 * ((655 * 1.13 - 500) + 655 * 1.13 * 0.2 * 0.7));
  const off = run(setTalentInput(s, talent, false)).summary;
  assert.equal(off.hitCount, 104);
  close(off.totalDamage, 104 * (655 * 1.13 - 500));
});
