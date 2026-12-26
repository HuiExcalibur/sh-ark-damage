import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { renderSkillCard } from '../src/runtime/ui/controls.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const id = 'char_4082_qiubai';
const both = id + ':skill:sk3:both';
const active = id + ':talent:1:alwaysActive';
const state = (level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), 'sk3'), level);
const run = s => calculate(s, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('问雪十档从零层起逐轮叠攻速，专精只放大入隙，远程主击无衰减', () => {
  const atk = [120,123,127,130,133,137,140,145,150,155];
  const talent = [1,1,1,1,1,1,1,1.5,1.75,2];
  const rounds = [29,30,31,33,34,35,38,38,41,43];
  const immediate = [30,31,32,34,36,37,40,40,43,45];
  for (let i = 0; i < 10; i++) {
    const s = state(i + 1);
    s.enemy = { ...s.enemy, defense: 9999, resistance: 50 };
    const m = run(s).summary;
    assert.equal(m.windowDuration, 30);
    assert.equal(m.attackRounds, rounds[i]);
    const round = 768 * atk[i] / 100 * (1 + 0.4 * talent[i]) * 0.5;
    close(m.totalDamage, round * rounds[i]);
    s.skill.firstHit = 'immediate';
    close(run(s).summary.totalDamage, round * immediate[i]);
  }
  const s = state();
  const stages = run(s).summary.stages;
  assert.deepEqual(stages.map(x => x.frames), [39,35,31,28,26,24,22,20,19]);
  assert.equal(stages.at(-1).startFrame, 244);
  assert.doesNotMatch(renderSkillCard(s), /:sk3:maxStacks|:sk3:both/);
  close(run(setTalentInput(s, id + ':skill:sk3:maxStacks', true)).summary.totalDamage, 92136.96);
});

test('问雪的双状态倍率只增强 X2/X3 入隙，独立模组附伤不吃专精与双状态', () => {
  for (const [mod, stage, potential, ruxi, boost, extra] of [
    ['mod1', 1, 1, 0.4, 1, 0.1], ['mod1', 2, 1, 0.45, 1.1, 0.1],
    ['mod1', 3, 1, 0.45, 1.2, 0.1], ['mod1', 3, 5, 0.48, 1.2, 0.1],
    ['mod2', 3, 1, 0.4, 1, 0], ['mod2', 3, 5, 0.43, 1, 0],
  ]) {
    const s = setPotentialSelection(setModuleStageSelection(setModuleSelection(state(), mod), stage), potential);
    const r = run(s);
    const atk = r.facts.baseAttack * 1.55;
    close(r.summary.roundDamage, atk * (1 + ruxi * 2 * boost + extra));
    assert.equal(r.executions.filter(x => x.id === 'talent-always-ruxi').length, 1);
    if (stage === 3 && potential === 1) assert.equal(r.summary.attackRounds, mod === 'mod1' ? 46 : 49);
    assert.equal(renderSkillCard(s).includes(both), boost > 1);
    if (boost > 1) {
      const single = decodeState(encodeState(setTalentInput(s, both, false)));
      close(run(single).summary.roundDamage, atk * (1 + ruxi * 2 + extra));
      assert.ok(!r.coverage.missing.some(note => note.includes('额外倍率未计入')));
    }
    const off = setTalentInput(s, active, false);
    assert.doesNotMatch(renderSkillCard(off), /:sk3:both/);
    close(run(off).summary.roundDamage, atk * (1 + extra));
  }
});
