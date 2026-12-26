import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { getOperatorById, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { describeModuleAssumptions } from '../src/runtime/mechanics/passives.js';
import { renderTalentCard } from '../src/runtime/ui/controls.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setPotentialSelection, setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const id = 'char_1014_nearl2';
const operator = getOperatorById(id);
const blocked = id + ':skill:sk3:blockedBySelf';
const blockedTarget = id + ':module:drex:blockedTarget';
const revived = id + ':module:drey:revived';
const count = id + ':skill:sk3:explicitCount';
const deployment = id + ':talent:1:explicitCount';
const setup = (type, stage) => {
  const state = setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), id), 'sk3'), 10);
  state.enemy.defense = 500;
  return type ? setModuleStageSelection(setModuleSelection(state, operator.modules.find(item => item.type === type).id), stage) : state;
};
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('耀阳颔首十档只计本体 25 秒，阻挡转真伤，否则按破晓穿防后扣防', () => {
  const s = setup();
  for (const [i, pct] of [40,50,60,70,80,90,100,110,125,140].entries()) {
    const state = setSkillLevelSelection(s, i + 1);
    const { summary: m, executions } = run(state);
    assert.deepEqual([m.measure, m.windowDuration, m.frames, m.attackRounds], ['window', 25, 45, 16]);
    assert.deepEqual(executions.map(row => [row.id, row.damageType, row.expectedCount]), [['primary', 'true', 16]]);
    close(m.totalDamage, 1149 * (1 + pct / 100) * 16);
    const free = run(setTalentInput(state, blocked, false)).summary;
    assert.equal(free.damageType, 'physical');
    close(free.totalDamage, (1149 * (1 + pct / 100) - 400) * 16);
  }
  close(run(s).summary.totalDamage, 44121.6);
  close(run(setTalentInput(s, blocked, false)).summary.totalDamage, 37721.6);
  close(run({ ...s, skill: { ...s.skill, firstHit: 'immediate' } }).summary.totalDamage, 2757.6 * 17);
  const p5 = setPotentialSelection(setTalentInput(s, blocked, false), 5);
  close(run(p5).summary.totalDamage, (1184 * 2.4 - 385) * 16);
  close(run({ ...p5, enemy: { ...p5.enemy, defense: 99999 } }).summary.totalDamage, 1184 * 2.4 * 0.05 * 16);
  assert.doesNotMatch(renderTalentCard(s), /data-talent-number="char_1014_nearl2:.*:explicitCount"/);
});

test('耀阳颔首 DRE-X 只计一次阻挡倍率，自身或耀阳阻挡优先于残留模组开关', () => {
  const inputs = state => describeModuleAssumptions(id, computeOperatorPanel(operator, state.operator), {
    skillId: 'sk3', talentInputs: state.talentInputs,
  });
  for (const [stage, atk, effectiveDefense] of [[1, 1219, 400], [2, 1244, 375], [3, 1254, 360]]) {
    const s = setup('DRE-X', stage);
    assert.equal(inputs(s).length, 0);
    const result = run(s);
    assert.doesNotMatch(result.coverage.missing.join(''), /未假设阻挡状态/);
    close(result.summary.totalDamage, atk * 2.4 * 1.15 * 16);
    close(run(setTalentInput(s, blockedTarget, false)).summary.totalDamage, atk * 2.4 * 1.15 * 16);
    const other = setTalentInput(s, blocked, false);
    assert.equal(inputs(other)[0].key, blockedTarget);
    close(run(other).summary.totalDamage, (atk * 2.4 * 1.15 - effectiveDefense) * 16);
    const free = setTalentInput(other, blockedTarget, false);
    close(run(decodeState(encodeState(free))).summary.totalDamage, (atk * 2.4 - effectiveDefense) * 16);
  }
});

test('耀阳颔首 DRE-Y 固定复起攻速，免死真伤只按本窗口显式填写的 0 或 1 次', () => {
  const y1 = setTalentInput(setup('DRE-Y', 1), count, 1);
  assert.equal(run(y1).executions.length, 1);
  for (const [stage, atk, scale] of [[2, 1228, 0.8], [3, 1239, 1]]) {
    const s = setTalentInput(setup('DRE-Y', stage), deployment, 2);
    const m = run(s).summary;
    assert.deepEqual([m.aspd, m.frames, m.attackRounds], [130, 35, 21]);
    close(m.totalDamage, atk * 2.4 * 21);
    close(run(setTalentInput(s, revived, false)).summary.totalDamage, atk * 2.4 * 16);
    assert.match(renderTalentCard(s), new RegExp(`data-talent-number="${count}"[^>]*value="0"[^>]*max="1"`));
    const once = setTalentInput(s, count, 1);
    const event = run(decodeState(encodeState(once)));
    assert.deepEqual(event.executions.map(row => [row.id, row.damageType, row.expectedCount]),
      [['primary', 'true', 21], ['nearl2-valor', 'true', 2]]);
    close(event.summary.totalDamage, atk * 2.4 * (21 + scale * 2));
    close(run(setTalentInput(once, count, 2)).summary.totalDamage, event.summary.totalDamage);
    close(run(setTalentInput(once, id + ':talent:1:prevKazimierz', false)).summary.totalDamage, atk * 2.4 * (21 + scale));
    close(run(setTalentInput(once, id + ':talent:1:inSurrounding', false)).summary.totalDamage, m.totalDamage);
    close(run(automaticCounts(once)).summary.totalDamage, m.totalDamage);
    close(run(setTalentInput(once, count, 0)).summary.totalDamage, m.totalDamage);
    assert.equal(run(setModuleSelection(once, 'none')).executions.length, 1);
  }
});
