import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { describeTalents } from '../src/runtime/mechanics/passives.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { renderTalentCard } from '../src/runtime/ui/controls.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const close = (actual, expected, message = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-5, `${message} ${actual} != ${expected}`);
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level,
);
const withModule = (state, id, type, stage, potential = 1) => {
  const module = getOperatorById(id).modules.find(item => item.type === type);
  assert.ok(module, `${id} ${type}`);
  return setModuleStageSelection(setModuleSelection(setPotentialSelection(state, potential), module.id), stage);
};
const target = (state, defense = 0, resistance = 0, extra = {}) =>
  ({ ...state, enemy: { ...state.enemy, defense, resistance, ...extra } });
const detail = (state, id, name) => {
  const operator = getOperatorById(id);
  const skill = operator.skills.find(item => item.id === state.skill.id);
  return describeTalents(id, computeOperatorPanel(operator, state.operator), {
    talentInputs: state.talentInputs ?? {}, skillId: state.skill.id, skillLevel: state.skill.level,
    skillRule: skillRule(operator, skill, state.skill.level),
  }).find(item => item.name === name);
};

test('耀骑士临光不畏苦暗：部署真伤 80%×2 段，卡西米尔与周围条件、DRE-Y 增伤与击倒次数', () => {
  const id = 'char_1014_nearl2';
  const countKey = 'char_1014_nearl2:talent:1:explicitCount';
  const surroundKey = 'char_1014_nearl2:talent:1:inSurrounding';
  const kazimierzKey = 'char_1014_nearl2:talent:1:prevKazimierz';
  const state = setup(id, 'sk1');
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 1149 * 1.7);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 29], ['nearl2-valor', 'true', 'explicitCount', 2]]);
  close(fullRows[1].singleDamage, 1953.3 * 0.8);
  close(fullRows[1].total, 1953.3 * 0.8 * 2);
  close(full.roundDamage, 1953.3, '部署真伤不计入每轮');
  close(full.totalDamage, 56645.7 + 1953.3 * 0.8 * 2, '窗口总伤含部署两段');
  // 三技能窗口不重复计算先前部署的真伤。
  const sk3 = setup(id, 'sk3');
  const { summary: single, executions: singleRows } = run(target(sk3, 500, 50));
  close(single.finalAtk, 1149 * 2.4);
  assert.equal(singleRows.length, 1);
  close(singleRows[0].singleDamage, 2757.6);
  close(single.totalDamage, 2757.6 * 16);
  // 关闭卡西米尔：每次触发 1 段，并给出缺项。
  const noKaz = run(setTalentInput(state, kazimierzKey, false));
  close(noKaz.executions[1].expectedCount, 1);
  close(noKaz.summary.totalDamage, 56645.7 + 1953.3 * 0.8);
  assert.match(noKaz.coverage.missing.join(''), /未勾选「上一名部署干员势力为【卡西米尔】」/);
  // 触发次数 0、目标不在周围：不计并给出缺项。
  const zero = run(setTalentInput(state, countKey, 0));
  assert.equal(zero.executions.length, 1);
  assert.equal(zero.summary.scenarioDamage, undefined);
  close(zero.summary.roundDamage, 1953.3);
  assert.match(zero.coverage.missing.join(''), /不畏苦暗触发次数为 0/);
  const outside = run(setTalentInput(state, surroundKey, false));
  assert.equal(outside.executions.length, 1);
  assert.match(outside.coverage.missing.join(''), /未勾选「目标位于周围四格」/);
  // 潜能 4 只加 35 攻击，不改变 80% 倍率。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(state, 4));
  close(p4.finalAtk, 1184 * 1.7);
  close(p4Rows[1].singleDamage, 1184 * 1.7 * 0.8);
  // DRE-Y 二级：80%、部署时及首次被击倒时可两次触发，默认 1 次，调 2 次后 2×2 段。
  const y2State = withModule(state, id, 'DRE-Y', 2, 1);
  const y2Input = detail(y2State, id, '不畏苦暗').inputs.find(input => input.key === countKey);
  assert.equal(y2Input.max, 2);
  assert.equal(y2Input.value, 1);
  const { summary: y2, executions: y2Rows } = run(y2State);
  close(y2.finalAtk, 1228 * 1.7);
  assert.equal(y2Rows[1].expectedCount, 2);
  close(y2Rows[1].singleDamage, 1228 * 1.7 * 0.8);
  const { summary: y2twice, executions: y2twiceRows } = run(setTalentInput(y2State, countKey, 2));
  assert.equal(y2twiceRows[1].expectedCount, 4);
  close(y2twice.totalDamage, y2twiceRows[0].total + 1228 * 1.7 * 0.8 * 4);
  // DRE-Y 三级：100% 倍率。
  const y3State = withModule(state, id, 'DRE-Y', 3, 1);
  const { summary: y3, executions: y3Rows } = run(y3State);
  close(y3.finalAtk, 1239 * 1.7);
  assert.equal(y3Rows[1].expectedCount, 2);
  close(y3Rows[1].singleDamage, 1239 * 1.7);
  const y3twiceRows = run(setTalentInput(y3State, countKey, 2)).executions;
  assert.equal(y3twiceRows[1].expectedCount, 4);
  // DRE-X 三级：不改变部署真伤倍率，模组 115% 攻击倍率只放大主击。
  const x3State = withModule(state, id, 'DRE-X', 3, 1);
  assert.equal(detail(x3State, id, '不畏苦暗').inputs.find(input => input.key === countKey).max, 1);
  const { summary: x3, executions: x3Rows } = run(x3State);
  close(x3.finalAtk, 1254 * 1.7);
  close(x3Rows[0].singleDamage, 1254 * 1.7 * 1.15);
  assert.equal(x3Rows[1].expectedCount, 2);
  close(x3Rows[1].singleDamage, 1254 * 1.7 * 0.8, '真实伤害不吃阻挡攻击倍率');
});

test('玛恩纳无动于衷：本体受击真伤 15%/18%，按次数结算且不被游侠倍率放大', () => {
  const id = 'char_4064_mlynar';
  const reflectKey = 'char_4064_mlynar:talent:2:selfReflect';
  const countKey = 'char_4064_mlynar:talent:2:explicitCount';
  const state = setup(id, 'sk1');
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 1155);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 24], ['mlynar-reflect', 'true', 'explicitCount', 1]]);
  close(fullRows[0].singleDamage, 2656.5);
  close(fullRows[1].singleDamage, 1155 * 0.15, '反伤以最终攻击力为基数，不吃游侠 115% 主击倍率');
  close(fullRows[1].total, 1155 * 0.15);
  close(full.roundDamage, 2656.5);
  close(full.totalDamage, 2656.5 * 24 + 1155 * 0.15);
  // 真实伤害无视防御与法抗。
  const guardedRows = run(target(state, 2000, 100)).executions;
  close(guardedRows[1].singleDamage, 1155 * 0.15);
  // 次数可调；0 次或关闭本体受击条件均不计并给出缺项。
  const { summary: three, executions: threeRows } = run(setTalentInput(state, countKey, 3));
  assert.equal(threeRows[1].expectedCount, 3);
  close(three.totalDamage, 2656.5 * 24 + 1155 * 0.15 * 3);
  const zero = run(setTalentInput(state, countKey, 0));
  assert.equal(zero.executions.length, 1);
  assert.equal(zero.summary.scenarioDamage, undefined);
  close(zero.summary.totalDamage, 2656.5 * 24);
  assert.match(zero.coverage.missing.join(''), /无动于衷受击反伤次数为 0/);
  const off = run(setTalentInput(state, reflectKey, false));
  assert.equal(off.executions.length, 1);
  assert.match(off.coverage.missing.join(''), /未勾选「本次反伤仅取本体受击」/);
  // 潜能 4 加 25 攻击；潜能 5 将反伤倍率提升至 18%。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(state, 4));
  close(p4.finalAtk, 410 * 3);
  close(p4Rows[1].singleDamage, 410 * 3 * 0.15);
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(state, 5));
  close(p5.finalAtk, 410 * 3);
  close(p5Rows[1].singleDamage, 410 * 3 * 0.18);
  // LIB-X 三级提升面板攻击、攻速与游侠主击倍率，不改变反伤 15%。
  const { summary: x3, executions: x3Rows } = run(withModule(state, id, 'LIB-X', 3, 1));
  close(x3.finalAtk, 420 * 3);
  close(x3Rows[0].singleDamage, 420 * 3 * 2 * 1.25);
  close(x3Rows[1].singleDamage, 420 * 3 * 0.15);
  assert.equal(x3.attackRounds, 26);
  close(x3.totalDamage, 3150 * 26 + 420 * 3 * 0.15);
});

test('斥罪荆棘环身：自身屏障受击反伤 50% 法伤，P5 与 UNY-Y 档位、屏障开关与法抗结算', () => {
  const id = 'char_4065_judge';
  const barrierKey = 'char_4065_judge:talent:2:hasBarrier';
  const countKey = 'char_4065_judge:talent:2:explicitCount';
  const state = setup(id, 'sk3');
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 916 * 5);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'physical', 'onHit', 11], ['judge-thorns', 'arts', 'explicitCount', 1]]);
  close(fullRows[1].singleDamage, 4580 * 0.5);
  close(fullRows[1].total, 4580 * 0.5);
  close(full.roundDamage, 4580);
  close(full.totalDamage, 50380 + 4580 * 0.5);
  // 法抗 30：反伤独立走法抗与 5% 保底；物理主击不受法抗影响。
  const { summary: resisted, executions: resistedRows } = run(target(state, 0, 30));
  close(resistedRows[1].singleDamage, 4580 * 0.5 * 0.7);
  close(resisted.totalDamage, 50380 + 4580 * 0.5 * 0.7);
  close(run(target(state, 0, 100)).executions[1].singleDamage, 4580 * 0.5 * 0.05, '100 法抗进入 5% 保底');
  // 次数可调；0 次或关闭屏障均不计并给出缺项。
  const { summary: three, executions: threeRows } = run(setTalentInput(state, countKey, 3));
  assert.equal(threeRows[1].expectedCount, 3);
  close(three.totalDamage, 50380 + 4580 * 0.5 * 3);
  const zero = run(setTalentInput(state, countKey, 0));
  assert.equal(zero.executions.length, 1);
  close(zero.summary.totalDamage, 50380);
  assert.match(zero.coverage.missing.join(''), /荆棘环身受击反伤次数为 0/);
  const noBarrier = run(setTalentInput(state, barrierKey, false));
  assert.equal(noBarrier.executions.length, 1);
  close(noBarrier.summary.totalDamage, 50380);
  assert.match(noBarrier.coverage.missing.join(''), /未勾选「拥有来源于自身的屏障」/);
  // 潜能 4 加 28 攻击；潜能 5 将倍率提升至 53%。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(state, 4));
  close(p4.finalAtk, 944 * 5);
  close(p4Rows[1].singleDamage, 944 * 5 * 0.5);
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(state, 5));
  close(p5.finalAtk, 944 * 5);
  close(p5Rows[1].singleDamage, 944 * 5 * 0.53);
  // UNY-Y 二、三级改倍率 55%/58%，周围 8 格无友方加攻默认开启；P5 +3%。
  const { summary: y2, executions: y2Rows } = run(withModule(state, id, 'UNY-Y', 2, 1));
  close(y2.finalAtk, 991 * 5.08);
  close(y2Rows[1].singleDamage, 991 * 5.08 * 0.55);
  const { summary: y3, executions: y3Rows } = run(withModule(state, id, 'UNY-Y', 3, 1));
  close(y3.finalAtk, 1001 * 5.08);
  close(y3Rows[1].singleDamage, 1001 * 5.08 * 0.58);
  const { summary: y2p5, executions: y2p5Rows } = run(withModule(state, id, 'UNY-Y', 2, 5));
  close(y2p5.finalAtk, (991 + 28) * 5.08);
  close(y2p5Rows[1].singleDamage, (991 + 28) * 5.08 * 0.58);
  // UNY-X 三级只改第一天赋，荆棘环身仍为 50%。
  const { summary: x3, executions: x3Rows } = run(withModule(state, id, 'UNY-X', 3, 1));
  close(x3.finalAtk, 966 * 5);
  close(x3Rows[1].singleDamage, 966 * 5 * 0.5);
  // 停攻期间地面伤害固定 20 跳，反伤按自身受击次数独立汇总。
  const { summary: sk2, executions: sk2Rows } = run(setup(id, 'sk2'));
  assert.equal(sk2.tickOnly, true);
  assert.deepEqual(sk2Rows.map(r => r.expectedCount), [20, 1]);
  close(sk2.castDamage, 916 * (1.4 * 20 + 0.5));
  const pulse = setup(id, 'sk2');
  for (const [i, scale] of [0.7,0.75,0.8,0.9,0.95,1,1.1,1.2,1.3,1.4].entries()) {
    const s = setSkillLevelSelection(pulse, i + 1);
    close(run(setTalentInput(s, barrierKey, false)).summary.castDamage, 916 * scale * 20);
    close(run(target(setTalentInput(s, countKey, 3), 0, 100)).summary.castDamage, 916 * (scale * 20 + 1.5) * 0.05);
  }
  close(run(withModule(pulse, id, 'UNY-Y', 3, 1)).summary.castDamage, 1001 * 1.08 * (28 + 0.58));
});

test('林计出万全：琉璃璧破碎法伤 100%/110%，P5 与 PLX-Y 档位、次数输入与条件', () => {
  const id = 'char_4080_lin';
  const countKey = 'char_4080_lin:talent:1:explicitCount';
  const surroundKey = 'char_4080_lin:talent:1:inSurrounding';
  const state = setup(id, 'sk3');
  const { summary: full, executions: fullRows } = run(state);
  close(full.finalAtk, 919 * 3);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
    [['primary', 'arts', 'onHit', 14], ['lin-jade', 'arts', 'explicitCount', 1]]);
  close(fullRows[1].singleDamage, 2757);
  close(fullRows[1].total, 2757);
  close(full.roundDamage, 2757);
  close(full.totalDamage, 38598 + 2757);
  // 法抗 30 与 100：主击与破碎法伤各自独立结算法抗与 5% 保底。
  const { summary: resisted, executions: resistedRows } = run(target(state, 0, 30));
  close(resistedRows[1].singleDamage, 2757 * 0.7);
  close(resisted.totalDamage, 38598 * 0.7 + 2757 * 0.7);
  close(run(target(state, 0, 100)).executions[1].singleDamage, 2757 * 0.05);
  // 破碎次数可调；0 次或目标不在周围均不计并给出缺项。
  const { summary: two, executions: twoRows } = run(setTalentInput(state, countKey, 2));
  assert.equal(twoRows[1].expectedCount, 2);
  close(two.totalDamage, 38598 + 2757 * 2);
  const zero = run(setTalentInput(state, countKey, 0));
  assert.equal(zero.executions.length, 1);
  close(zero.summary.totalDamage, 38598);
  assert.match(zero.coverage.missing.join(''), /计出万全琉璃璧破碎次数为 0/);
  const outside = run(setTalentInput(state, surroundKey, false));
  assert.equal(outside.executions.length, 1);
  close(outside.summary.totalDamage, 38598);
  assert.match(outside.coverage.missing.join(''), /未勾选「目标位于周围」/);
  // 潜能 4 加 34 攻击；潜能 5 将倍率提升至 110%。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(state, 4));
  close(p4.finalAtk, 953 * 3);
  close(p4Rows[1].singleDamage, 953 * 3);
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(state, 5));
  close(p5.finalAtk, 953 * 3);
  close(p5Rows[1].singleDamage, 953 * 3 * 1.1);
  // PLX-Y 二级/三级：倍率 105%/110%，模组伤害 +15% 同时放大附伤；次数可在高级配置调整。
  const y2State = setTalentInput(withModule(state, id, 'PLX-Y', 2, 1), countKey, 5);
  const { summary: y2, executions: y2Rows } = run(y2State);
  close(y2.finalAtk, 981 * 3);
  assert.equal(y2Rows[1].expectedCount, 5);
  close(y2Rows[1].singleDamage, 981 * 3 * 1.05 * 1.15);
  const { summary: y3, executions: y3Rows } = run(withModule(state, id, 'PLX-Y', 3, 1));
  close(y3.finalAtk, 992 * 3);
  assert.equal(y3Rows[1].expectedCount, 1);
  close(y3Rows[1].singleDamage, 992 * 3 * 1.10 * 1.15);
  const { summary: y2p5, executions: y2p5Rows } = run(withModule(state, id, 'PLX-Y', 2, 5));
  close(y2p5.finalAtk, (981 + 34) * 3);
  close(y2p5Rows[1].singleDamage, (981 + 34) * 3 * 1.15 * 1.15);
  // PLX-X 三级只改第二天赋与特性，破碎倍率仍 100%。
  const { summary: x3, executions: x3Rows } = run(withModule(state, id, 'PLX-X', 3, 1));
  close(x3.finalAtk, 996 * 3);
  close(x3Rows[1].singleDamage, 996 * 3);
});

test('批 D 界面与分享：条件默认、触发次数与分享往返一致', () => {
  const nearl = setTalentInput(withModule(setup('char_1014_nearl2', 'sk1'), 'char_1014_nearl2', 'DRE-Y', 3, 1),
    'char_1014_nearl2:talent:1:explicitCount', 2);
  const restoredNearl = decodeState(encodeState(nearl));
  assert.equal(restoredNearl.talentInputs['char_1014_nearl2:talent:1:explicitCount'], 2);
  close(run(restoredNearl).executions[1].expectedCount, 4);
  const nearlCard = renderTalentCard(nearl);
  assert.match(nearlCard, /data-talent-number="char_1014_nearl2:talent:1:explicitCount"[^>]*value="2"[^>]*max="2"/);
  assert.match(nearlCard, /data-talent-input="char_1014_nearl2:talent:1:inSurrounding"[^>]*checked/);
  assert.match(nearlCard, /data-talent-input="char_1014_nearl2:talent:1:prevKazimierz"[^>]*checked/);
  const mlynar = setup('char_4064_mlynar', 'sk1');
  const mlynarCard = renderTalentCard(mlynar);
  assert.match(mlynarCard, /data-talent-input="char_4064_mlynar:talent:2:selfReflect"[^>]*checked/);
  assert.match(mlynarCard, /data-talent-number="char_4064_mlynar:talent:2:explicitCount"[^>]*value="1"/);
  const judge = setup('char_4065_judge', 'sk3');
  const judgeCard = renderTalentCard(judge);
  assert.match(judgeCard, /data-talent-input="char_4065_judge:talent:2:hasBarrier"[^>]*checked/);
  assert.match(judgeCard, /data-talent-number="char_4065_judge:talent:2:explicitCount"[^>]*value="1"/);
  const lin = setTalentInput(withModule(setup('char_4080_lin', 'sk3'), 'char_4080_lin', 'PLX-Y', 2, 1),
    'char_4080_lin:talent:1:explicitCount', 2);
  const restoredLin = decodeState(encodeState(lin));
  assert.equal(restoredLin.talentInputs['char_4080_lin:talent:1:explicitCount'], 2);
  close(run(restoredLin).executions[1].expectedCount, 2);
  const linCard = renderTalentCard(lin);
  assert.match(linCard, /data-talent-number="char_4080_lin:talent:1:explicitCount"[^>]*value="2"/);
  assert.match(linCard, /data-talent-input="char_4080_lin:talent:1:inSurrounding"[^>]*checked/);
});
