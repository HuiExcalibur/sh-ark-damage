import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { renderSkillCard } from '../src/runtime/ui/controls.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setPotentialSelection, setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const id = 'char_4027_heyak';
const airborne = id + ':talent:1:alwaysActive';
const progress = id + ':skill:sk3:cycloneProgress';
const lowHp = id + ':module:ccry:lowHpTarget';
const setup = (skill, level = 10) =>
  setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const equip = (state, type, stage) => setModuleStageSelection(
  setModuleSelection(state, getOperatorById(id).modules.find(item => item.type === type).id), stage);
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('群星逶迤十档按唯一目标九连发，窗口末帧不计，浮空条件固定', () => {
  for (const [i, pct] of [20,22,24,27,29,31,35,38,41,45].entries()) {
    const state = setup('sk2', i + 1);
    const m = run(state).summary;
    assert.deepEqual([m.measure, m.windowDuration, m.frames, m.attackRounds, m.hitCount], ['window', 16, 48, 9, 81]);
    close(m.totalDamage, 723 * 1.2 * pct / 100 * 81);
    close(run(setTalentInput(state, airborne, false)).summary.totalDamage, 723 * pct / 100 * 81);
  }
  const state = setup('sk2');
  close(run(state).summary.totalDamage, 31624.02);
  close(run({ ...state, skill: { ...state.skill, firstHit: 'immediate' } }).summary.totalDamage, 390.42 * 90);
  state.enemy.resistance = 100;
  close(run(state).summary.totalDamage, 390.42 * 0.05 * 81);
});

test('博览者的狂语十档逐档取旋风上下限，线性进度只影响主击倍率，按一股命中', () => {
  const min = [213,220,227,233,240,247,253,267,273,280];
  const max = [320,330,340,350,360,370,380,400,410,420];
  for (const [i, upper] of max.entries()) {
    const s = setup('sk3', i + 1);
    const m = run(s).summary;
    assert.deepEqual([m.measure, m.windowDuration, m.frames, m.attackRounds, m.hitCount], ['window', 45, 90, 14, 14]);
    close(m.totalDamage, 723 * 1.2 * upper / 100 * 14);
    close(run(setTalentInput(s, progress, 0)).summary.totalDamage, 723 * 1.2 * min[i] / 100 * 14);
    const half = run(setTalentInput(s, progress, 50)).summary;
    close(half.finalAtk, 723);
    close(half.totalDamage, 723 * 1.2 * (min[i] + upper) / 200 * 14);
  }
  const state = setup('sk3');
  close(run(setTalentInput(state, progress, -1)).summary.totalDamage, 34009.92);
  close(run(setTalentInput(state, progress, 101)).summary.totalDamage, 51014.88);
  close(run({ ...state, skill: { ...state.skill, firstHit: 'immediate' } }).summary.totalDamage, 723 * 1.2 * 4.2 * 15);
  const quarter = decodeState(encodeState(setTalentInput(state, progress, 25)));
  close(run(quarter).summary.totalDamage, 723 * 1.2 * 3.15 * 14);
  assert.match(renderSkillCard(quarter), /旋风增幅进度/);
  assert.doesNotMatch(renderSkillCard(setSkillSelection(quarter, 'sk2')), /旋风增幅进度/);
});

test('霍尔海雅 CCR-Y 只在二三级对低于半血目标施加法术脆弱，换 CCR-X 后只计穿抗与对空', () => {
  for (const [skill, ratio] of [['sk2', 0.45 * 81], ['sk3', 4.2 * 14]]) {
    const state = setup(skill);
    state.enemy.resistance = 50;
    for (const [stage, atk, factor] of [[1,755,1], [2,763,1.1], [3,768,1.2]]) {
      const y = equip(state, 'CCR-Y', stage);
      close(run(y).summary.totalDamage, atk * 1.2 * 0.5 * factor * ratio);
      close(run(setTalentInput(y, lowHp, false)).summary.totalDamage, atk * 1.2 * 0.5 * ratio);
      close(run(setTalentInput(y, airborne, false)).summary.totalDamage, atk * 0.5 * factor * ratio);
    }
    const y3 = setTalentInput(equip(state, 'CCR-Y', 3), lowHp, true);
    assert.match(renderSkillCard(y3), /目标生命值低于 50%/);
    const x3 = setPotentialSelection(equip(y3, 'CCR-X', 3), 5);
    assert.doesNotMatch(renderSkillCard(x3), /目标生命值低于 50%/);
    close(run(x3).summary.totalDamage, 815 * 1.38 * 0.6 * ratio);
  }
});
