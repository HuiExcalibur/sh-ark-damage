import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput } from '../src/runtime/state/defaults.js';
setConditionDefaultMode('full');
const close = (actual, expected, label = '') =>
  assert.ok(Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), `${label}${actual} != ${expected}`);
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const withSkill = (state, patch) => ({ ...state, skill: { ...state.skill, ...patch } });
const withEffects = (state, effects) => ({ ...state, offense: { ...state.offense, effects: [...(state.offense.effects ?? []), ...effects] } });
const withEnemy = (state, enemy) => ({ ...state, enemy: { ...state.enemy, ...enemy } });
const setInputs = (state, inputs) => Object.entries(inputs).reduce((next, [key, value]) => setTalentInput(next, key, value), state);
const OX = 'char_4247_oxi:skill:sk3:';
const oxi = () => setInputs(setup('char_4247_oxi', 'sk3'), {
  'char_4247_oxi:talent:1:idleRamp': false, 'char_4247_oxi:talent:2:ticks': 0,
});
const WIS = setup('char_1035_wisdel', 'sk2');
const rawOf = state => JSON.parse(Buffer.from(encodeState(state), 'base64url').toString('utf8'));

test('维什戴尔 S2 四发全中、余震残影次数、单段减防与 378 帧边界', () => {
  const result = run(WIS); const m = result.summary;
  assert.deepEqual(result.facts.composition, {
    type: 'overload', splitRatio: 0.5, timing: 'continuous', duration: 25,
    parts: [{ id: 'normal', name: '普通阶段', atk: 35, scale: 1, hits: 1 },
      { id: 'overload', name: '过载阶段', atk: 35, scale: 0.8, hits: 4 }],
  });
  assert.equal(m.frames, 42); assert.equal(m.attackRounds, 17); assert.equal(m.hitCount, 44);
  assert.deepEqual(m.parts.map(part => [part.id, part.duration, part.attackRounds, part.hitCount]),
    [['normal', 12.5, 8, 8], ['overload', 12.5, 9, 36]]);
  const atk = 777 * 1.35;
  const normalRound = atk * (1.15 + 0.575 + 0.15 * 1.5);
  const overloadHit = atk * (0.8 * 1.15 + 0.575 + 0.15 * 1.5);
  close(m.finalAtk, atk); close(m.roundDamage, normalRound);
  close(m.parts[0].totalDamage, 8 * normalRound); close(m.parts[1].totalDamage, 36 * overloadHit);
  close(m.totalDamage, m.parts[0].totalDamage + m.parts[1].totalDamage);
  const hit = scale => Math.max(atk * scale - 500, atk * scale * 0.05);
  const armored = run(withEnemy(WIS, { defense: 500 }));
  close(armored.summary.parts[0].totalDamage, 8 * (hit(1.15) + hit(0.575) + 0.15 * hit(1.5)));
  close(armored.summary.parts[1].totalDamage, 36 * (hit(0.8 * 1.15) + hit(0.575) + 0.15 * hit(1.5)));
  assert.equal(armored.executions.length, 6);
  const row = (stage, id) => armored.executions.find(item => item.id === `${stage}-${id}`);
  assert.equal(row('normal', 'wisdel-aftershock').expectedCount, 8); assert.equal(row('overload', 'wisdel-aftershock').expectedCount, 36);
  close(row('normal', 'wisdel-bomb').expectedCount, 1.2); close(row('overload', 'wisdel-bomb').expectedCount, 5.4);
  close(row('normal', 'wisdel-aftershock').singleDamage, hit(0.575)); close(row('overload', 'wisdel-aftershock').singleDamage, hit(0.575));
  close(row('overload', 'primary').singleDamage, hit(0.8 * 1.15));
  assert.ok(armored.executions.every(item => /普通阶段|过载阶段/.test(item.name)));
  const edge = run(withSkill(WIS, { windowDuration: 378 / 30 }));
  close(edge.summary.windowDuration, 12.6);
  assert.deepEqual(edge.summary.parts.map(part => part.attackRounds), [8, 0]);
  assert.equal(edge.summary.hitCount, 8); close(edge.summary.totalDamage, 8 * normalRound);
  const after = run(withSkill(WIS, { windowDuration: 12.7 }));
  assert.deepEqual(after.summary.parts.map(part => part.attackRounds), [8, 1]); assert.equal(after.summary.hitCount, 12);
});

test('塔露拉 S3 停攻波数、分段、同波后续倍率与足迹只计一次', () => {
  const base = oxi(); const result = run(base); const m = result.summary;
  assert.deepEqual(result.facts.composition, {
    type: 'overload', splitRatio: 0.5, timing: 'waves', duration: 36, repeatScale: 0.15,
    parts: [{ id: 'normal', name: '普通阶段', atk: 140, scale: 2.5, hits: 1, intervalFrames: 80 },
      { id: 'overload', name: '过载阶段', atk: 140, scale: 2.5, hits: 1, intervalFrames: 60 }],
  });
  assert.deepEqual(result.facts.waveCounts, { normal: 6, overload: 8, normalExtra: 0, overloadExtra: 0 });
  assert.equal(m.damageType, 'arts');
  assert.deepEqual(m.parts.map(part => [part.id, part.duration, part.attackRounds, part.hitCount, part.finalAtk]),
    [['normal', 18, 6, 6, 2316], ['overload', 18, 8, 8, 2316]]);
  close(m.parts[0].totalDamage, 6 * 2316 * 2.5); close(m.parts[1].totalDamage, 8 * 2316 * 2.5);
  close(m.totalDamage, 14 * 2316 * 2.5); close(m.dps, m.totalDamage / 36);
  assert.ok(result.executions.some(item => item.name.includes('普通阶段')) && result.executions.some(item => item.name.includes('过载阶段')));
  close(result.executions.reduce((sum, item) => sum + item.total, 0), m.totalDamage);
  const immediate = run(withSkill(base, { firstHit: 'immediate' }));
  assert.deepEqual(immediate.facts.waveCounts, { normal: 7, overload: 9, normalExtra: 0, overloadExtra: 0 });
  assert.deepEqual(immediate.summary.parts.map(part => part.attackRounds), [7, 9]); close(immediate.summary.totalDamage, 16 * 2316 * 2.5);
  const extra = run(withEnemy(setInputs(base, { [OX + 'normalExtra']: 2, [OX + 'overloadExtra']: 1 }), { resistance: 30 }));
  const dm = extra.summary; const hit = scale => 2316 * scale * 0.7;
  assert.deepEqual(extra.facts.waveCounts, { normal: 6, overload: 8, normalExtra: 2, overloadExtra: 1 });
  close(dm.parts[0].totalDamage, 6 * hit(2.5) + 2 * hit(2.5 * 0.15));
  close(dm.parts[1].totalDamage, 8 * hit(2.5) + 1 * hit(2.5 * 0.15));
  close(dm.totalDamage, dm.parts[0].totalDamage + dm.parts[1].totalDamage);
  const footprint = setTalentInput(base, 'char_4247_oxi:talent:2:ticks', 2);
  const stopped = run(withEffects(footprint, [{ id: 'extra', label: '随击测试', enabled: true, type: 'extra_true_onAttack_fixed', value: 1000 }]));
  close(stopped.summary.totalDamage, 14 * 2316 * 2.5 + 2 * 2316 * 0.12);
  const rows = stopped.executions.filter(item => item.name.includes('我即火焰'));
  assert.equal(rows.length, 1); assert.equal(rows[0].expectedCount, 2); close(rows[0].singleDamage, 2316 * 0.12);
  assert.ok(stopped.executions.every(item => !item.name.includes('随击测试')));
});

test('塔露拉 S3 爆发切换、提前结束、0 输入与攻速/fps 不改变波数', () => {
  const base = oxi(); const target = withEnemy(base, { resistance: 30, elementalResistance: 50 });
  const arts = run(target).summary; const burst = run(setTalentInput(target, OX + 'burningBurst', true)).summary;
  assert.equal(arts.damageType, 'arts'); assert.equal(burst.damageType, 'elemental');
  close(arts.totalDamage, 14 * 2316 * 2.5 * 0.7); close(burst.totalDamage, 14 * 2316 * 2.5 * 0.5);
  const early = run(withSkill(base, { windowDuration: 12 }));
  assert.deepEqual(early.facts.waveCounts, { normal: 4, overload: 0, normalExtra: 0, overloadExtra: 0 });
  assert.deepEqual(early.summary.parts.map(part => [part.duration, part.attackRounds]), [[12, 4], [0, 0]]);
  close(early.summary.totalDamage, 4 * 2316 * 2.5);
  const cut = run(withSkill(base, { windowDuration: 30 }));
  assert.deepEqual(cut.facts.waveCounts, { normal: 6, overload: 5, normalExtra: 0, overloadExtra: 0 });
  assert.deepEqual(cut.summary.parts.map(part => [part.duration, part.attackRounds]), [[18, 6], [12, 5]]);
  close(cut.summary.totalDamage, 11 * 2316 * 2.5);
  const zero = run(setInputs(base, { [OX + 'normalWaves']: 0, [OX + 'overloadWaves']: 0 }));
  assert.deepEqual(zero.facts.waveCounts, { normal: 0, overload: 0, normalExtra: 0, overloadExtra: 0 });
  assert.deepEqual(zero.summary.parts.map(part => part.attackRounds), [0, 0]); close(zero.summary.totalDamage, 0);
  const onlyOverload = run(setTalentInput(base, OX + 'normalWaves', 0));
  assert.deepEqual(onlyOverload.facts.waveCounts, { normal: 0, overload: 8, normalExtra: 0, overloadExtra: 0 });
  close(onlyOverload.summary.totalDamage, 8 * 2316 * 2.5);
  const fast = run({ ...withEffects(base, [{ id: 'spd', label: '攻速 +150', enabled: true, type: 'aspd', value: 150 }]), settings: { fps: 60 } });
  assert.equal(fast.summary.aspd, 250);
  assert.deepEqual(fast.facts.waveCounts, { normal: 6, overload: 8, normalExtra: 0, overloadExtra: 0 });
  assert.deepEqual(fast.summary.parts.map(part => part.attackRounds), [6, 8]); close(fast.summary.totalDamage, 14 * 2316 * 2.5);
});

test('分享回读、原单击保留与限伤', () => {
  const oxiState = withSkill(setInputs(oxi(), {
    [OX + 'normalWaves']: 3, [OX + 'overloadWaves']: 4, [OX + 'normalExtra']: 1, [OX + 'burningBurst']: true,
  }), { windowDuration: 30 });
  assert.ok(rawOf(oxiState).requiredFeatures.includes('overload-v1'));
  const restored = decodeState(encodeState(oxiState)); assert.ok(restored);
  assert.equal(restored.talentInputs[OX + 'normalWaves'], 3);
  assert.equal(restored.talentInputs[OX + 'overloadWaves'], 4);
  assert.equal(restored.talentInputs[OX + 'burningBurst'], true);
  const before = run(oxiState).summary; const after = run(restored).summary;
  assert.equal(after.damageType, 'elemental'); close(after.totalDamage, before.totalDamage);
  assert.ok(rawOf(WIS).requiredFeatures.includes('overload-v1'));
  close(run(decodeState(encodeState(WIS))).summary.totalDamage, run(WIS).summary.totalDamage);
  const hitState = withSkill(oxi(), { measure: 'hit' }); const hitResult = run(hitState);
  assert.equal(hitResult.summary.measure, 'hit'); assert.equal(hitResult.summary.parts, undefined);
  assert.equal(hitResult.summary.totalDamage, null);
  assert.ok(!rawOf(hitState).requiredFeatures.includes('overload-v1'));
  const capAdapter = { ...standardAdapter,
    evaluate: () => ({ effects: [], hooks: { afterFinalDamage: [{ id: 'cap', label: '限伤 100', run: value => Math.min(value, 100) }] } }) };
  const capped = calculate(setInputs(oxi(), { [OX + 'normalWaves']: 3, [OX + 'overloadWaves']: 0 }), { adapter: capAdapter });
  assert.equal(capped.summary.parts[0].attackRounds, 3);
  close(capped.summary.parts[0].totalDamage, 300); close(capped.summary.totalDamage, 300);
});
