import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  describeSkillAssumptions, SAKIKO_S2_ORGAN, SAKIKO_S2_FEVER,
  SAKIKO_S3_PIANO_HITS, SAKIKO_S3_ORGAN_HITS,
} from '../src/runtime/mechanics/skill-assumptions.js';
import { getOperatorById, getSkill } from '../src/runtime/data/prts-dataset.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected, message = '') => assert.ok(Math.abs(actual - expected) < 1e-6, `${message}${actual} != ${expected}`);
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);

test('丰川祥子 S2 默认钢琴加攻物理无攻速，Fever 二连击；风琴切换为法术加攻速并随分享同步', () => {
  const id = 'char_4182_oblvns';
  const operator = getOperatorById(id);
  const base = setup(id, 'sk2');
  const defaults = describeSkillAssumptions(operator, getSkill(operator, 'sk2'), base);
  assert.deepEqual(defaults.map(input => [input.key, input.label, input.checked]), [
    [SAKIKO_S2_ORGAN.key, '风琴音色(关为钢琴)', false],
    [SAKIKO_S2_FEVER.key, 'Fever', true],
  ]);

  const piano = run(base).summary;
  assert.equal(piano.damageType, 'physical');
  assert.equal(piano.aspd, 100);
  close(piano.finalAtk, 785 * 2.1);
  assert.equal(piano.hitsPerAttack, 2);
  close(piano.roundDamage, 785 * 2.1 * 2);

  const pianoOnce = run(setTalentInput(base, SAKIKO_S2_FEVER.key, false)).summary;
  assert.equal(pianoOnce.hitsPerAttack, 1);
  close(pianoOnce.roundDamage, 785 * 2.1);

  const organState = setTalentInput(base, SAKIKO_S2_ORGAN.key, true);
  const organ = run(organState).summary;
  assert.equal(organ.damageType, 'arts');
  assert.equal(organ.aspd, 240);
  close(organ.finalAtk, 785);
  assert.equal(organ.hitsPerAttack, 2);
  close(organ.roundDamage, 785 * 2);

  const organOnce = setTalentInput(organState, SAKIKO_S2_FEVER.key, false);
  const organOnceSummary = run(organOnce).summary;
  assert.equal(organOnceSummary.hitsPerAttack, 1);
  close(organOnceSummary.roundDamage, 785);

  const restored = decodeState(encodeState(organOnce));
  assert.equal(restored.talentInputs[SAKIKO_S2_ORGAN.key], true);
  assert.equal(restored.talentInputs[SAKIKO_S2_FEVER.key], false);
  assert.equal(restored.skill.damageType, 'arts');
  assert.equal(restored.skill.selfAtkPct, 0);
  assert.equal(restored.skill.selfAspd, 140);
  close(run(restored).summary.roundDamage, 785);
});

test('丰川祥子 S2 十档两侧数值按等级取值，钢琴与风琴互不叠加', () => {
  const id = 'char_4182_oblvns';
  const base = setup(id, 'sk2', 1);
  const atk = [40, 45, 50, 60, 65, 70, 75, 80, 95, 110];
  const aspd = [60, 65, 70, 80, 90, 100, 110, 120, 130, 140];
  for (let i = 0; i < 10; i++) {
    const state = setSkillLevelSelection(base, i + 1);
    const piano = run(state).summary;
    assert.equal(piano.aspd, 100);
    close(piano.finalAtk, 785 * (1 + atk[i] / 100));
    const organ = run(setTalentInput(state, SAKIKO_S2_ORGAN.key, true)).summary;
    assert.equal(organ.aspd, 100 + aspd[i]);
    close(organ.finalAtk, 785);
  }
});

test('丰川祥子 S3 转 25 秒 steady 窗口，钢琴物理与风琴法术分别按实际命中数扣防抗', () => {
  const id = 'char_4182_oblvns';
  const base = setup(id, 'sk3');
  const inputs = describeSkillAssumptions(getOperatorById(id), getSkill(getOperatorById(id), 'sk3'), base);
  assert.deepEqual(inputs.map(input => [input.key, input.value]), [
    [SAKIKO_S3_PIANO_HITS.key, 2],
    [SAKIKO_S3_ORGAN_HITS.key, 2],
  ]);

  const notesKey = 'char_4182_oblvns:talent:1:notes';
  const state = setTalentInput({ ...base, enemy: { ...base.enemy, defense: 500, resistance: 30 } }, notesKey, 10);
  const result = run(state);
  const m = result.summary;
  assert.deepEqual([m.measure, m.windowDuration, m.frames, m.attackRounds, m.aspd], ['window', 25, 39, 19, 100]);
  assert.equal(m.hitsPerAttack, 2);
  const primary = result.executions.find(row => row.id === 'primary');
  const organ = result.executions.find(row => row.id === 'sakiko3-organ-arts');
  assert.ok(primary && organ);
  assert.equal(primary.damageType, 'physical');
  assert.equal(organ.damageType, 'arts');
  assert.equal(primary.expectedCount, 38);
  assert.equal(organ.expectedCount, 38);
  // 颂乐音符 10 层：无视 30% 防御、穿透 20% 法抗，500 防→350 防、30 抗→24 抗。
  const physical = Math.max(785 * 2.2 - 350, 785 * 2.2 * 0.05);
  const arts = 785 * 2.2 * (1 - 24 / 100);
  close(primary.singleDamage, physical);
  close(organ.singleDamage, arts);
  close(m.totalDamage, (physical + arts) * 38);

  const noNotes = run(setTalentInput(state, notesKey, 0));
  const noNotesPrimary = noNotes.executions.find(row => row.id === 'primary');
  const noNotesOrgan = noNotes.executions.find(row => row.id === 'sakiko3-organ-arts');
  assert.ok(noNotesPrimary && noNotesOrgan);
  // 关闭层数后：500 防、30 抗，主段 1227、法段 1208.9。
  const noNotesPhysical = Math.max(785 * 2.2 - 500, 785 * 2.2 * 0.05);
  const noNotesArts = 785 * 2.2 * (1 - 30 / 100);
  close(noNotesPrimary.singleDamage, noNotesPhysical);
  close(noNotesOrgan.singleDamage, noNotesArts);
  close(noNotes.summary.totalDamage, (noNotesPhysical + noNotesArts) * 38);

  const onePiano = setTalentInput(setTalentInput(base, SAKIKO_S3_PIANO_HITS.key, 1), SAKIKO_S3_ORGAN_HITS.key, 0);
  const onlyPrimary = run(onePiano);
  assert.deepEqual(onlyPrimary.executions.map(row => [row.id, row.expectedCount]), [['primary', 19]]);
  close(onlyPrimary.summary.totalDamage, 785 * 2.2 * 19);
  const restored = decodeState(encodeState(onePiano));
  assert.equal(restored.talentInputs[SAKIKO_S3_PIANO_HITS.key], 1);
  assert.equal(restored.talentInputs[SAKIKO_S3_ORGAN_HITS.key], 0);
  close(run(restored).summary.totalDamage, 785 * 2.2 * 19);

  const noPiano = run(setTalentInput(setTalentInput(base, SAKIKO_S3_PIANO_HITS.key, 0), SAKIKO_S3_ORGAN_HITS.key, 2));
  assert.equal(noPiano.executions.find(row => row.id === 'primary').total, 0);
  close(noPiano.summary.totalDamage, 785 * 2.2 * 38);
});

test('薇薇安娜 S1 hint 已标明条件模组 AFT-Δ 可计入，不再列为不计', () => {
  const operator = getOperatorById('char_4098_vvana');
  const state = setup('char_4098_vvana', 'sk1');
  const input = describeSkillAssumptions(operator, getSkill(operator, 'sk1'), state)
    .find(item => item.key === 'char_4098_vvana:skill:sk1:charged');
  assert.ok(input);
  assert.match(input.hint, /AFT-Δ/);
  assert.doesNotMatch(input.hint, /条件模组效果/);
});
