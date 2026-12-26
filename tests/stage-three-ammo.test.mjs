import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { encodeState, decodeState } from '../src/runtime/application/share.js';
import { renderSkillCard } from '../src/runtime/ui/controls.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), skill === 'normal' ? 1 : 10);
const withModule = (state, type, stage) => {
  const module = getOperatorById(state.operator.id).modules.find(item => item.type === type);
  return setModuleStageSelection(setModuleSelection(state, module.id), stage);
};
const bonus = (state, name) => run(state).effects.find(effect => effect.source?.startsWith(name))?.value;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const armored = state => ({ ...state, enemy: { ...state.enemy, defense: 500 } });

test('信仰搅拌机：二技能按各等级弹量，三技能只计指定次数反击，快速默认满30', () => {
  const id = 'char_4194_rmixer';
  const key = `${id}:skill:sk3:explicitCount`;
  const s2 = setup(id, 'sk2');
  for (const [index, rounds] of [40, 40, 40, 42, 42, 42, 45, 47, 47, 50].entries()) {
    assert.equal(run(setSkillLevelSelection(s2, index + 1)).summary.castRounds, rounds);
  }
  close(run(s2).summary.castDamage, 70500);
  const s3 = armored(setup(id, 'sk3'));
  for (const [raw, count] of [[undefined, 30], [0, 0], [-1, 0], [3.5, 3], [30, 30], [99, 30]]) {
    const state = setTalentInput(s3, key, raw);
    const { summary, executions, coverage } = run(state);
    assert.equal(summary.castRounds, count);
    close(summary.castDamage, 1304.8 * count);
    close(summary.primary.value, 1304.8 * count);
    assert.equal(executions[0].expectedCount, count);
    assert.match(coverage.reason, new RegExp(`反击 ${count} 次`));
    assert.doesNotMatch(coverage.reason, /不提前停止/);
  }
  const custom = decodeState(encodeState(setTalentInput(s3, key, 12)));
  const zero = calculate(setTalentInput(s3, key, 0), { adapter: standardAdapter, withCurve: true });
  assert.equal(zero.resistanceCurve, undefined, '沿用全零曲线不展示的规则');
  const repeated = run(custom);
  close(repeated.summary.primary.value, 12 * 1304.8);
  assert.equal(repeated.skillOutput.totalDamage, null);
  const referenceCurve = calculate(custom, { adapter: standardAdapter, withCurve: true }).resistanceCurve;
  assert.ok(referenceCurve, '所选次数反击参考曲线存在');
  assert.equal(referenceCurve.damageType, 'physical');
  assert.equal(referenceCurve.axisKey, 'defense');
  assert.equal(referenceCurve.metricLabel, '所选次数伤害（仅参考）');
  assert.equal(referenceCurve.isReference, true);
  assert.equal(referenceCurve.currentX, 500);
  close(referenceCurve.currentY, 12 * 1304.8);
  close(referenceCurve.currentY, repeated.summary.castDamage);
  const full = calculate(s3, { adapter: standardAdapter, withCurve: true });
  close(full.resistanceCurve.currentY, 30 * 1304.8);
  assert.equal(full.resistanceCurve.metricLabel, '整匣总伤');
  assert.notEqual(full.resistanceCurve.isReference, true, '整匣完整曲线不是参考曲线');
  assert.equal(zero.summary.steps.at(-1).value, 0);
  assert.match(renderSkillCard(custom, {}), /data-talent-number="char_4194_rmixer:skill:sk3:explicitCount" value="12" step="1" min="0" max="30"/);
  const quick = automaticCounts(custom);
  assert.match(renderResultPanel(run(quick), quick, standardAdapter), /反击 30 次/);
  assert.equal(run(quick).summary.castRounds, 30);
  assert.equal(run(custom).summary.castRounds, 12);
  assert.equal(run(setSkillSelection(custom, 'sk2')).summary.castRounds, 50);
});

test('蕾缪安：三技能每弹一次轰炸，默认中心，可切到外圈，逐发扣防', () => {
  const id = 'char_4193_lemuen';
  const center = `${id}:skill:sk3:blastCenter`;
  const s3 = armored(setup(id, 'sk3'));
  for (const [index, scale] of [3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.1, 4.3, 4.5].entries()) {
    const state = setSkillLevelSelection(s3, index + 1);
    const { summary, executions, coverage } = run(state);
    assert.equal(summary.castRounds, 6);
    assert.equal(executions[0].expectedCount, 6);
    close(summary.castDamage, 6 * (1431.1 * scale - 500) * 1.15);
    assert.match(coverage.reason, /中心/);
    const outer = run(setTalentInput(state, center, false));
    close(outer.summary.castDamage, 6 * (1431.1 * (2.1 + index / 10) - 500) * 1.15);
    assert.match(outer.coverage.reason, /外圈/);
  }
  close(run(withModule(s3, 'DEA-Y', 3)).summary.castDamage, 7 * (1676.78 * 4.5 - 500) * 1.15);
  const early = setTalentInput(s3, `${id}:talent:2:onFieldSeconds`, false);
  close(run(early).summary.castDamage, 5 * (1301 * 4.5 - 500) * 1.15);
});

test('蕾缪安：在场开关同时影响加攻与弹量，通缉决定二技能是否耗弹并瞄准', () => {
  const id = 'char_4193_lemuen';
  const field = `${id}:talent:2:onFieldSeconds`;
  const wanted = `${id}:talent:1:targetWanted`;
  const s1 = setup(id, 'sk1');
  const s2 = setup(id, 'sk2');
  for (const [level, r1, r2, scale] of [
    [1, 6, 6, 3.2], [3, 6, 6, 3.2], [4, 6, 7, 3.55], [7, 6, 7, 3.9],
    [8, 6, 7, 3.9], [9, 7, 8, 3.9], [10, 7, 8, 4.25],
  ]) {
    assert.equal(run(setSkillLevelSelection(s1, level)).summary.castRounds, r1);
    const { summary } = run(setSkillLevelSelection(s2, level));
    assert.equal(summary.castRounds, r2);
    close(summary.attackScale, scale);
  }
  close(run(s1).summary.castDamage, 7 * 1301 * 1.1 * 2.1 * 1.15);
  close(run(armored(s2)).summary.castDamage, 8 * (1301 * 1.8 * 4.25 - 500) * 1.15);
  for (const [stage, rounds] of [[1, 7], [2, 8], [3, 8]]) {
    const equipped = withModule(s1, 'DEA-Y', stage);
    assert.equal(run(equipped).summary.castRounds, rounds);
    assert.equal(run(setTalentInput(equipped, field, false)).summary.castRounds, 6);
  }
  const off = run(setTalentInput(s2, wanted, false));
  assert.equal(off.summary.castRounds, undefined);
  close(off.summary.roundDamage, 1301 * 1.8);
  assert.match(off.coverage.reason, /不耗弹/);
  assert.equal(run(setModuleSelection(withModule(s2, 'DEA-Y', 3), 'none')).summary.castRounds, 8);
});

test('提丰：首击默认关闭，普攻和多击窗口不接受整段首击倍率', () => {
  const id = 'char_2012_typhon';
  const first = state => setTalentInput(state, `${id}:talent:2:alwaysActive`, true);
  for (const skill of ['normal', 'sk1', 'sk2', 'sk3']) {
    const state = setup(id, skill);
    assert.equal(bonus(state, '重如沼泥'), undefined);
    if (skill !== 'normal') assert.match(run(state).coverage.missing.join(''), /重如沼泥/);
    assert.equal(bonus(first(state), '重如沼泥'), skill === 'sk2' ? 1.6 : undefined);
  }
  const shot = setup(id, 'sk3');
  assert.equal(run(shot).summary.finalDamage, 1155 * 1.75);
  close(run(first(shot)).summary.castDamage, 1155 * 1.75 * (49 + 1.6));
  for (const [stage, scale] of [[2, 2], [3, 2.2]]) {
    assert.equal(run(first(withModule(shot, 'SIE-Y', stage))).summary.proc.scale, scale);
  }
});

test('缄默德克萨斯：传统加攻只计入技能', () => {
  const id = 'char_1028_texas2';
  assert.equal(run(setup(id, 'normal')).summary.finalAtk, 659);
  assert.equal(bonus(setup(id, 'sk1'), '德克萨斯传统'), 0.2);
  assert.equal(bonus(setPotentialSelection(setup(id, 'normal'), 6), '德克萨斯传统'), undefined);
});

test('圣约送葬人：REA-Y 加攻不进入普攻，受选之人仍按基础概率', () => {
  const equipped = skill => withModule(setup('char_1032_excu2', skill), 'REA-Y', 3);
  assert.equal(bonus(equipped('normal'), '铳弹共感'), undefined);
  assert.equal(run(equipped('normal')).executions.find(row => row.id === 'excu2-chosen-extra').probability, 0.2);
  assert.equal(bonus(equipped('sk1'), '铳弹共感'), 0.12);
});

test('新约能天使：整匣按实际耗弹逐发判定轰炸，每击各自扣防', () => {
  const id = 'char_1041_angel2';
  for (const [skill, rounds, shots, atk, scale] of [
    ['sk1', 8, 1, 918.04, 2.5], ['sk2', 40, 1, 918.04, 3], ['sk3', 10, 5, 1151.44, 1.6],
  ]) {
    const state = armored(setup(id, skill));
    for (const input of [state, setTalentInput(state, `${id}:talent:1:shots`, 5)]) {
      const { summary, executions } = run(input);
      assert.equal(summary.castRounds, rounds);
      const perShot = atk * scale - 500 + (atk * 1.5 - 500) * 0.25;
      close(summary.roundDamage, perShot * shots);
      close(summary.castDamage, perShot * shots * rounds);
      assert.equal(summary.dps, null);
      assert.equal(executions.find(row => row.id === 'angel2-radio-bombard').expectedCount, rounds * shots * 0.25);
    }
  }
  const base = run(setTalentInput(setup(id, 'sk2'), `${id}:skill:sk2:stolenSpeed`, false));
  assert.equal(base.summary.castRounds, 35);
  close(base.summary.castDamage, 35 * 3098.385);
  const s3 = run(setTalentInput(setup(id, 'sk3'), `${id}:talent:1:shots`, 2));
  assert.equal(s3.executions[1].expectedCount, 5);
  assert.match(s3.coverage.reason, /50 发.*每轮消耗 5 发/);
  assert.match(s3.coverage.missing.join(''), /投递/);
});

test('菲亚梅塔：宣告终局区分技能内外和 ART-Y 阶位', () => {
  const state = skill => setup('char_300_phenxi', skill);
  assert.equal(bonus(state('normal'), '宣告终局'), 27);
  for (const skill of ['sk1', 'sk2', 'sk3']) {
    assert.equal(bonus(state(skill), '宣告终局'), undefined);
    for (const [stage, speed] of [[1, undefined], [2, 5], [3, 10]]) {
      assert.equal(bonus(withModule(state(skill), 'ART-Y', stage), '宣告终局'), speed);
    }
  }
});

test('号角：暴风号令十发分别扣防，只有指定的过载发数附加法伤', () => {
  const s = armored(setup('char_4039_horn', 'sk2'));
  s.enemy.resistance = 30;
  const key = 'char_4039_horn:skill:sk2:explicitCount';
  const { summary, executions, coverage } = run(s);
  assert.equal(summary.castRounds, 10);
  close(summary.roundDamage, 2397.28);
  close(summary.castDamage, 26507.92);
  assert.equal(executions[1].expectedCount, 5);
  close(executions[1].singleDamage, 507.024);
  assert.match(coverage.reason, /过载.*5 发/);
  assert.match(coverage.missing.join(''), /倾泻/);
  for (const [raw, count] of [[0, 0], [2.9, 2], [12, 10]]) {
    const input = decodeState(encodeState(setTalentInput(s, key, raw)));
    close(run(input).summary.castDamage, 23972.8 + 507.024 * count);
    close(run(automaticCounts(input)).summary.castDamage, 26507.92);
  }
  for (const [i, scale] of [0.3,0.3,0.3,0.35,0.35,0.35,0.4,0.5,0.5,0.6].entries()) {
    const hit = run(setSkillLevelSelection(s, i+1)).executions[1];
    close(hit.singleDamage, 1207.2 * scale * 0.7);
  }
});

test('提丰：弹量与每轮命中箭数分开，首击只占整匣前一箭或两箭', () => {
  const s = armored(setup('char_2012_typhon', 'sk3'));
  const first = state => setTalentInput(state, 'char_2012_typhon:talent:2:alwaysActive', true);
  const arrows = (state, n) => setTalentInput(state, 'char_2012_typhon:skill:sk3:arrowHits', n);
  for (const [i, rounds] of [6,6,6,7,7,7,8,8,9,10].entries()) {
    const level = setSkillLevelSelection(s, i+1);
    const max = i < 7 ? 4 : 5;
    const hit = 1155 * (1.3 + i * 0.05) - 250;
    for (const state of [level, arrows(level, 99)]) {
      const { summary } = run(state);
      assert.equal(summary.castRounds, rounds);
      close(summary.roundDamage, max * hit);
      close(summary.castDamage, rounds * max * hit);
    }
    close(run(arrows(level, 1)).summary.castDamage, hit * rounds);
  }
  close(run(first(s)).summary.castDamage, 49 * 1771.25 + 2984);
  const upgraded = withModule(first(s), 'SIE-Y', 3);
  close(run(upgraded).summary.castDamage, 48 * 1935.75 + 2 * (1249 * 1.75 * 2.2 - 250));
  const single = decodeState(encodeState(arrows(upgraded, 1)));
  close(run(single).summary.castDamage, 8 * 1935.75 + 2 * (1249 * 1.75 * 2.2 - 250));
  const high = first({ ...s, enemy: { ...s.enemy, defense: 5000 } });
  close(run(high).summary.castDamage, 49 * 101.0625 + 734);
  assert.match(run(upgraded).coverage.reason, /前 2 箭/);
});

test('灰烬：31/30 发可切换，按实际晕眩发数分支扣防，限时增伤单列', () => {
  const s = armored(setup('char_456_ash', 'sk2'));
  const stunned = (state, shots) => setTalentInput(state, 'char_456_ash:skill:sk2:stunnedShots', shots);
  const empty = setTalentInput(s, 'char_456_ash:skill:sk2:fullMagazine', false);
  assert.equal(run(s).summary.castRounds, 31);
  close(run(s).summary.castDamage, 32860);
  close(run(stunned(empty, 99)).summary.castDamage, 31800);
  close(run(stunned(s, 0)).summary.castDamage, 3844);
  const mixed = decodeState(encodeState(stunned(empty, 20)));
  close(run(mixed).summary.castDamage, 22440);
  assert.match(run(mixed).coverage.reason, /晕眩.*20 发/);
  assert.equal(run(s).summary.frames, 6);
  const high = { ...mixed, enemy: { ...s.enemy, defense: 1000 } };
  close(calculate(high, { adapter: standardAdapter, withCurve: true }).resistanceCurve.currentY, 11512);
  for (const [i, scale] of [1.5,1.6,1.7,1.8,1.9,2,2.1,2.2,2.3,2.5].entries()) {
    close(run(stunned(setSkillLevelSelection(s, i+1), 1)).summary.castDamage, 30 * 124 + 624 * scale - 500);
  }
  for (const [stage, atk] of [[1, 638], [2, 643], [3, 646]]) {
    const r = run(withModule(mixed, 'MAR-X', stage));
    close(r.summary.castDamage, 20 * (atk * 2.5 - 500) + 10 * (atk - 500));
    assert.equal(r.coverage.missing.join('').includes('限时物伤'), stage >= 2);
  }
});

test('机械师：一次本体主击加实际破盾次数，最高次数随弹量变化', () => {
  const key = 'char_4230_mcnist:skill:sk2:explicitCount';
  const s = setTalentInput(armored(setup('char_4230_mcnist', 'sk2')), 'char_4230_mcnist:talent:8:blockedTarget', false);
  s.enemy.resistance = 50;
  const { summary, skillOutput } = run(s);
  close(summary.scenarioDamage, 2365);
  close(summary.roundDamage, 932.5);
  assert.equal(summary.castRounds, undefined);
  assert.equal(skillOutput.type, 'permanent');
  assert.equal(skillOutput.dpsLabel, '稳定 DPS');
  assert.equal(skillOutput.totalDamage, null);
  close(skillOutput.dps, 932.5 / 1.2);
  assert.deepEqual(skillOutput.triggerDamage, { label: '破盾总伤', value: 1432.5, count: 1, unit: '次' });
  for (const [i, max] of [5,5,5,6,6,6,7,7,7,8].entries()) {
    const state = setSkillLevelSelection(setTalentInput(s, key, 99), i+1);
    const result = run(state);
    assert.equal(result.executions[0].expectedCount, 1);
    assert.equal(result.executions.at(-1).expectedCount, max);
    close(result.executions.at(-1).singleDamage, 573 * (1.6 + i/10));
  }
  close(run(setTalentInput(s, key, 0)).summary.primary.value, 932.5);
  close(run(automaticCounts(setTalentInput(s, key, 8))).summary.primary.value, 2365);
  const blocked = armored(setup('char_4230_mcnist', 'sk2'));
  blocked.enemy.resistance = 50;
  const full = run(blocked);
  close(full.summary.roundDamage, 932.5);
  close(full.summary.scenarioDamage, 932.5 + 1432.5 + 30 * 358.125);
  const combat = full.executions.find(row => row.id === 'mcnist-combat-ii');
  assert.equal(combat.trigger, 'explicitCount');
  assert.equal(combat.expectedCount, 30);
  assert.equal(combat.perRound, 0);
  close(combat.singleDamage, 358.125);
  close(combat.total, 10743.75);
  close(full.skillOutput.dps, 932.5 / 1.2 + 358.125);
  assert.deepEqual(full.skillOutput.triggerDamage, { label: '破盾总伤', value: 1432.5, count: 1, unit: '次' });
});

test('克莱门莎：默认10发30跳、显式3跳仍一发，轰炸逐段扣防与元素抗性并独立列出', () => {
  const s = armored(setup('char_4231_clemnt', 'sk3'));
  s.enemy.elementalResistance = 20;
  const key = 'char_4231_clemnt:skill:sk3:explicitCount';
  const r = run(s);
  assert.equal(r.summary.castRounds, undefined);
  assert.equal(r.executions[0].expectedCount, 1);
  close(r.summary.roundDamage, 2344.0875);
  assert.equal(r.skillOutput.type, 'permanent');
  assert.equal(r.skillOutput.dpsLabel, '稳定 DPS');
  assert.equal(r.skillOutput.totalDamage, null);
  close(r.skillOutput.dps, 2344.0875 / 1.2);
  assert.deepEqual(r.skillOutput.triggerDamage, { label: '轰炸总伤', value: 30 * (3130.75 + 2060), count: 30, unit: '跳' });
  for (const [raw, hits] of [[undefined, 30], [0, 0], [1, 1], [3, 3], [5, 5], [99, 30]]) {
    const result = run(setTalentInput(s, key, raw));
    assert.equal(result.summary.castRounds, undefined);
    assert.equal(result.executions[0].expectedCount, 1);
    close(result.summary.primary.value, 2344.0875 + hits * (3130.75 + 2060));
    assert.deepEqual(result.executions.slice(1).map(x => [x.damageType, x.expectedCount]), [['physical', hits], ['elemental', hits]]);
    const { value: triggerValue, ...triggerFields } = result.skillOutput.triggerDamage;
    assert.deepEqual(triggerFields, { label: '轰炸总伤', count: hits, unit: '跳' });
    close(triggerValue, hits * (3130.75 + 2060));
    close(result.skillOutput.dps, 2344.0875 / 1.2);
  }
  const low = run(setSkillLevelSelection(s, 1));
  close(low.executions[1].singleDamage, 2060 * 1.175 - 500);
  close(low.executions[2].singleDamage, 1236);
  assert.doesNotMatch(r.coverage.missing.join(''), /未计.*(?:生死定夺|轰炸物理)/);
});

test('烛煌：按实际补入弹量打空，灼燃期命中与熔点引爆分别计数', () => {
  const s = setup('char_1040_blaze2', 'sk3');
  const extra = 'char_1040_blaze2:skill:sk3:explicitCount';
  const hits = 'char_1040_blaze2:skill:sk3:burnHits';
  const talent = 'char_1040_blaze2:talent:1:explicitCount';
  const shots = [15,16,17,18,19,20,21,23,25,25];
  for (const [i, n] of shots.entries()) {
    const r = run(setSkillLevelSelection(s, i + 1));
    assert.equal(r.summary.castRounds, n);
    const row = r.executions.find(row => row.id === 'blaze2-burning-hit');
    assert.equal(row.expectedCount, n);
    close(row.singleDamage, 752 * [1.55,1.6,1.65,1.7,1.75,1.8,1.85,1.95,2.05,2.15][i] * [0.5,0.5,0.5,0.6,0.6,0.6,0.7,0.7,0.7,0.8][i]);
  }
  close(run(s).summary.castDamage, 78414.8);
  const partial = setTalentInput(setTalentInput(setTalentInput(s, extra, 3), hits, 6), talent, 2);
  const restored = decodeState(encodeState(partial));
  close(run(restored).summary.castDamage, 1616.8 * (28 + 6 * 0.8 + 2 * 3.5));
  close(run(setTalentInput(setTalentInput(s, hits, 0), talent, 0)).summary.castDamage, 40420);
  close(run(setTalentInput(s, hits, 100)).summary.castDamage, 78414.8);
  assert.equal(run(automaticCounts(partial)).summary.castRounds, 25);
  assert.equal(run(setSkillSelection(partial, 'sk1')).summary.castRounds, 20);
});

test('圣约送葬人：整匣逐发累加追加概率，区分首发假设、补弹和单发模式', () => {
  const id = 'char_1032_excu2';
  const key = skill => id + ':skill:' + skill + ':';
  const s1 = armored(setup(id, 'sk1'));
  const s2 = setup(id, 'sk2');
  const shots = run(s1);
  assert.equal(shots.summary.castRounds, 12);
  close(shots.executions[1].expectedCount, 6.3);
  close(shots.summary.castDamage, 1065.5 * 12 + 665.5 * 6.3);
  assert.match(shots.coverage.reason, /首发/);
  const late = setTalentInput(s1, key('sk1') + 'costFirst', false);
  close(run(late).executions[1].expectedCount, 5.7);
  const base = setTalentInput(s1, key('sk1') + 'laterano', 0);
  close(run(base).executions[1].expectedCount, 3.4);
  assert.equal(run(base).summary.castRounds, 8);
  const off = setTalentInput(s1, id + ':talent:1:extraAttack', false);
  close(run(off).summary.castDamage, 1065.5 * 12);
  assert.equal(run(s2).summary.castRounds, 16);
  close(run(s2).executions[1].expectedCount, 10);
  const refill = setTalentInput(s2, key('sk2') + 'explicitCount', 2);
  close(run(refill).executions[1].expectedCount, 12);
  assert.equal(run(automaticCounts(refill)).summary.castRounds, 16);
  const x3 = withModule(s2, 'REA-X', 3);
  close(run(x3).executions[1].expectedCount, 12.1);
  close(run(setPotentialSelection(x3, 5)).executions[1].expectedCount, 12.46);
  const one = setTalentInput(s1, key('sk1') + 'magazine', false);
  assert.equal(run(one).summary.castRounds, undefined);
  close(run(setTalentInput(one, id + ':talent:1:ammoConsumed', 4)).executions[1].probability, 0.4);
  const s3 = run(setup(id, 'sk3'));
  assert.equal(s3.summary.castRounds, undefined);
  close(s3.summary.roundDamage, 6216);
  assert.equal(s3.skillOutput.type, 'ammo');
  close(s3.skillOutput.totalDamage, 99735.72);
  assert.equal(s3.skillOutput.note, '整匣 20 发（基础 16 发 + 额外 4 发）；逐发叠攻每层 +6%，追加概率按当发已耗弹层数，首发先耗弹后判定；技能结束追加伤害 7770（全消耗 20 层、结束倍率 ×2.5，仅按主击段计一次）；实际耗时按 20 轮 × 实际攻击间隔 1.8 秒计算；按单次整匣完整消耗计算');
});
