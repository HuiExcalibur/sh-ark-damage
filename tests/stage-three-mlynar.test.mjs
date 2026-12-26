import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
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
const id = 'char_4064_mlynar';
const crowd = id + ':talent:1:alwaysActive';
const reflect = id + ':talent:2:selfReflect';
const count = id + ':talent:2:explicitCount';
const inRange = id + ':talent:2:reflectInAura';
const state = (skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const run = s => calculate(s, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('游侠按周围敌人数取一档，基础倍率、潜能与模组均不乘给真伤', () => {
  for (const [stage, potential, base, boosted] of [
    [0, 1, 1.1, 1.15], [0, 3, 1.13, 1.18], [1, 1, 1.1, 1.15],
    [2, 1, 1.15, 1.2], [2, 3, 1.18, 1.23], [3, 1, 1.2, 1.25], [3, 3, 1.23, 1.28],
  ]) {
    const s = setPotentialSelection(state('sk1'), potential);
    const equipped = stage ? setModuleStageSelection(setModuleSelection(s, 'mod1'), stage) : s;
    for (const [input, multiplier] of [[equipped, boosted], [setTalentInput(equipped, crowd, false), base]]) {
      const r = run(input);
      close(r.summary.roundDamage, r.facts.baseAttack * 3 * 2 * multiplier);
      close(r.executions[1].total, r.facts.baseAttack * 3 * 0.15);
    }
  }
});

test('未照耀的荣光每轮附带真伤，反伤另按范围内次数触发，不递归', () => {
  const s = state('sk3');
  const r = run(s);
  assert.deepEqual(r.executions.map(x => [x.id, x.expectedCount]), [
    ['primary', 23], ['mlynar-aura', 23], ['mlynar-reflect', 1], ['mlynar-reflect-aura', 1],
  ]);
  close(r.summary.roundDamage, 3984.75 + 231);
  close(r.summary.totalDamage, 97482);
  const three = setTalentInput(s, count, 3);
  close(run(three).summary.totalDamage, (3984.75 + 231) * 23 + (288.75 + 231) * 3);
  const outside = decodeState(encodeState(setTalentInput(three, inRange, false)));
  close(run(outside).summary.totalDamage, (3984.75 + 231) * 23 + 288.75 * 3);
  for (const off of [setTalentInput(three, count, 0), setTalentInput(three, reflect, false)]) {
    close(run(off).summary.totalDamage, (3984.75 + 231) * 23);
    assert.deepEqual(run(off).executions.map(x => x.id), ['primary', 'mlynar-aura']);
  }
  const x = setPotentialSelection(setModuleSelection(three, 'mod1'), 5);
  x.enemy = { ...x.enemy, defense: 99999, resistance: 100 };
  const boosted = run(x).summary;
  assert.equal(boosted.frames, 34);
  assert.equal(boosted.attackRounds, 24);
  close(boosted.totalDamage, 445 * 5 * ((1.8 * 1.28 * 0.05 + 0.12) * 24 + (0.18 + 0.12) * 3));
  assert.match(renderTalentCard(s), /data-talent-input="char_4064_mlynar:talent:2:reflectInAura"[^>]*checked/);
  assert.doesNotMatch(renderTalentCard(setSkillSelection(s, 'sk2')), /reflectInAura/);
  assert.equal(run(setSkillSelection(s, 'normal')).summary, null);
});

test('玛恩纳满蓄力十档，仅计当前目标，二技能两击分别扣防，窗口末帧不计', () => {
  const scales = [
    [130,135,140,145,150,160,170,180,190,200],
    [100,110,120,130,140,150,160,170,180,190],
    [110,115,120,125,130,140,150,160,170,180],
  ];
  const aura = [8,8,8,10,10,10,11,11,11,12];
  for (let i = 0; i < 10; i++) {
    for (const [skill, duration, frames, rounds, hits, attack, extra] of [
      [1, [20,20,20,25,25,25,30,30,30,30][i], 36, [16,16,16,20,20,20,24,24,24,24][i], 1, 1155, 0],
      [2, 20, 45, 13, 2, 1155, 0],
      [3, [25,25,25,26,26,26,26,27,27,28][i], 36, [20,20,20,21,21,21,21,22,22,23][i], 1, 1925, aura[i]],
    ]) {
      const s = setTalentInput(state('sk' + skill, i + 1), count, 0);
      s.enemy.defense = 500;
      const m = run(s).summary;
      assert.equal(m.windowDuration, duration);
      assert.equal(m.frames, frames);
      assert.equal(m.attackRounds, rounds);
      const round = (attack * scales[skill - 1][i] / 100 * 1.15 - 500) * hits + attack * extra / 100;
      close(m.totalDamage, round * rounds);
      s.skill.firstHit = 'immediate';
      close(run(s).summary.totalDamage, round * (rounds + 1));
    }
  }
});
