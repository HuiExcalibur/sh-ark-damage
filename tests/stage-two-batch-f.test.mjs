import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { describeTalents } from '../src/runtime/mechanics/passives.js';
import { describeSkillAssumptions } from '../src/runtime/mechanics/skill-assumptions.js';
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

test('假日威龙陈节约风气：弹药窗口整次释放按期望攻击次数放大，概率档位与蓄力 20 发', () => {
  const id = 'char_1013_chen2';
  const sk1 = setup(id, 'sk1');
  const s1 = run(sk1).summary;
  close(s1.finalAtk, 853 * 2);
  close(s1.castRounds, 4 / (1 - 0.2), '4 发弹药按 20% 节弹期望 5 次攻击');
  close(s1.roundDamage, 1706 * 1.5);
  close(s1.castDamage, 1706 * 1.5 * (4 / (1 - 0.2)));
  close(s1.skillHits, 4 / (1 - 0.2));
  assert.equal(s1.measure, 'hit');
  // 逐次命中独立扣防。
  const guarded = run(target(sk1, 300, 0)).summary;
  close(guarded.roundDamage, 1706 * 1.5 - 300);
  close(guarded.castDamage, (1706 * 1.5 - 300) * (4 / (1 - 0.2)));
  // 三技能：32 发弹药每击耗 2 发共 16 次攻击，每次两段；20% 节弹期望 16/0.8=20 次攻击。
  const sk3 = setup(id, 'sk3');
  const s3 = run(sk3).summary;
  close(s3.finalAtk, 853 * 2);
  close(s3.castRounds, 16 / (1 - 0.2));
  close(s3.roundDamage, 1706 * 1.5 * 2);
  close(s3.castDamage, 1706 * 1.5 * 2 * (16 / (1 - 0.2)));
  close(s3.skillHits, 2 * 16 / (1 - 0.2));
  const floored = run(target(sk3, 3000, 0)).summary;
  close(floored.roundDamage, 1706 * 1.5 * 0.05 * 2);
  close(floored.castDamage, 1706 * 1.5 * 0.05 * 2 * (16 / (1 - 0.2)));
  // 潜能 4 加 33 攻击；潜能 5 基础节弹概率为 22%（不是 20%）。
  const p4 = run(setPotentialSelection(sk1, 4)).summary;
  close(p4.finalAtk, 886 * 2);
  close(p4.castRounds, 4 / (1 - 0.2));
  close(p4.castDamage, 886 * 2 * 1.5 * (4 / (1 - 0.2)));
  const p5 = run(setPotentialSelection(sk1, 5)).summary;
  close(p5.finalAtk, 886 * 2);
  close(p5.castRounds, 4 / (1 - 0.22));
  close(p5.castDamage, 886 * 2 * 1.5 * (4 / (1 - 0.22)));
  // RPR-X 二、三级：自身概率 23%/25%、潜能 5 为 25%/27%，散射特性 160%。
  const x2 = run(withModule(sk1, id, 'RPR-X', 2, 1)).summary;
  close(x2.finalAtk, 898 * 2);
  close(x2.castRounds, 4 / (1 - 0.23));
  close(x2.castDamage, 898 * 2 * 1.6 * (4 / (1 - 0.23)));
  const x2p5 = run(withModule(sk1, id, 'RPR-X', 2, 5)).summary;
  close(x2p5.finalAtk, 931 * 2);
  close(x2p5.castRounds, 4 / (1 - 0.25));
  close(x2p5.castDamage, 931 * 2 * 1.6 * (4 / (1 - 0.25)));
  const x3 = run(withModule(sk1, id, 'RPR-X', 3, 1)).summary;
  close(x3.finalAtk, 913 * 2);
  close(x3.castRounds, 4 / (1 - 0.25));
  close(x3.castDamage, 913 * 2 * 1.6 * (4 / (1 - 0.25)));
  const x3p5 = run(withModule(sk1, id, 'RPR-X', 3, 5)).summary;
  close(x3p5.finalAtk, 946 * 2);
  close(x3p5.castRounds, 4 / (1 - 0.27));
  close(x3p5.castDamage, 946 * 2 * 1.6 * (4 / (1 - 0.27)));
  // 二技能：蓄力档默认 20 发弹药，20/0.8=25 次攻击；关闭蓄力按基础 8 发（10 次攻击）。
  const sk2 = setup(id, 'sk2');
  const s2 = run(sk2).summary;
  close(s2.finalAtk, 853 * 1.8);
  close(s2.castRounds, 20 / (1 - 0.2));
  close(s2.roundDamage, 1535.4);
  close(s2.castDamage, 1535.4 * (20 / (1 - 0.2)));
  const uncharged = run(setTalentInput(sk2, 'char_1013_chen2:skill:sk2:charged', false));
  close(uncharged.summary.castRounds, 8 / (1 - 0.2));
  close(uncharged.summary.castDamage, 1535.4 * (8 / (1 - 0.2)));
  assert.match(uncharged.coverage.missing.join(''), /未勾选「按蓄力后 20 发弹药计入」/);
  // RPR-Y：假日余韵已计入攻击力，散射特性 150%，自身节弹概率仍 20%。
  const y2 = run(withModule(sk1, id, 'RPR-Y', 2, 1)).summary;
  close(y2.finalAtk, 933 * 2.10);
  close(y2.castRounds, 4 / (1 - 0.2));
  close(y2.castDamage, 933 * 2.10 * 1.5 * (4 / (1 - 0.2)));
  const y3 = run(withModule(setup(id, 'sk3'), id, 'RPR-Y', 3, 1)).summary;
  close(y3.finalAtk, 953 * 2.28);
  close(y3.castRounds, 16 / (1 - 0.2));
  close(y3.castDamage, 953 * 2.28 * 1.5 * 2 * (16 / (1 - 0.2)));
});

test('焰尾前锋剑术：本次攻击闪避后追加一次普通物理二连击，SOL-Y 提高该段倍率', () => {
  const id = 'char_420_flamtl';
  const comboKey = 'char_420_flamtl:talent:1:evadedNextAttack';
  const sk3 = setup(id, 'sk3');
  const { summary: full, executions: fullRows } = run(sk3);
  close(full.finalAtk, 611 * 1.9);
  assert.equal(full.measure, 'window');
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount, row.probability]),
    [['primary', 'physical', 'onHit', 10, 1], ['flamtl-combo', 'physical', 'explicitCount', 1, 1]]);
  close(full.roundDamage, 1160.9);
  close(fullRows[1].singleDamage, 1160.9);
  close(fullRows[1].total, 1160.9);
  close(full.totalDamage, 1160.9 * 11);
  // 追加段独立扣防与 5% 保底。
  const { summary: guarded, executions: guardedRows } = run(target(sk3, 500, 0));
  close(guardedRows[0].singleDamage, 1160.9 - 500);
  close(guardedRows[1].singleDamage, 1160.9 - 500);
  close(guarded.totalDamage, (1160.9 - 500) * 11);
  const { summary: floored, executions: flooredRows } = run(target(sk3, 1200, 0));
  close(flooredRows[0].singleDamage, 1160.9 * 0.05);
  close(flooredRows[1].singleDamage, 1160.9 * 0.05);
  close(floored.totalDamage, 1160.9 * 0.05 * 11);
  // 关闭开关不计。
  const off = run(setTalentInput(sk3, comboKey, false));
  assert.equal(off.executions.length, 1);
  close(off.summary.totalDamage, 11609);
  assert.match(off.coverage.missing.join(''), /未勾选「本次攻击已因闪避变为二连击」/);
  // 二技能为技能爆发，不消耗“下次攻击”二连击。
  const sk2 = run(setup(id, 'sk2'));
  assert.equal(sk2.executions.length, 1);
  assert.match(sk2.coverage.missing.join(''), /“红松林”为技能爆发伤害/);
  close(sk2.summary.roundDamage, 611 * 2.4 * 2);
  // 潜能 4 加 25 攻击；潜能 5 只改第二天赋闪避，不改变追加倍率。
  const p4 = run(setPotentialSelection(sk3, 4)).summary;
  close(p4.finalAtk, 636 * 1.9);
  close(p4.totalDamage, 636 * 1.9 * 11);
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(sk3, 5));
  close(p5.finalAtk, 636 * 1.9);
  close(p5Rows[1].singleDamage, 636 * 1.9);
  // SOL-Y 二/三级：追加段攻击力提升至 115%/120%，主击保持技能倍率。
  const { summary: y2, executions: y2Rows } = run(withModule(sk3, id, 'SOL-Y', 2, 1));
  close(y2.finalAtk, 651 * 1.9);
  close(y2Rows[1].singleDamage, 651 * 1.9 * 1.15);
  close(y2.totalDamage, 651 * 1.9 * 10 + 651 * 1.9 * 1.15);
  const { summary: y3, executions: y3Rows } = run(withModule(sk3, id, 'SOL-Y', 3, 1));
  close(y3.finalAtk, 656 * 1.9);
  close(y3Rows[1].singleDamage, 656 * 1.9 * 1.2);
  close(y3.totalDamage, 656 * 1.9 * 10 + 656 * 1.9 * 1.2);
  // SOL-X 三级不改变追加段倍率，只通过面板与阻挡加攻影响攻击力。
  const { summary: x3, executions: x3Rows } = run(withModule(sk3, id, 'SOL-X', 3, 1));
  close(x3.finalAtk, 681 * 1.98);
  close(x3Rows[1].singleDamage, 681 * 1.98);
});

const singleShot = skill => setTalentInput(setup('char_1032_excu2', skill), `char_1032_excu2:skill:${skill}:magazine`, false);

test('圣约送葬人受选之人：单发模式概率额外一击按最终攻击力物理独立结算，耗弹叠概率与 REA-X 档位', () => {
  const id = 'char_1032_excu2';
  const extraKey = 'char_1032_excu2:talent:1:extraAttack';
  const ammoKey = 'char_1032_excu2:talent:1:ammoConsumed';
  const sk1 = singleShot('sk1');
  const { summary: full, executions: fullRows } = run(sk1);
  close(full.finalAtk, 777 * 1.5);
  assert.deepEqual(fullRows.map(row => [row.id, row.damageType, row.trigger, row.expectedCount, row.probability]),
    [['primary', 'physical', 'onHit', 1, 1], ['excu2-chosen-extra', 'physical', 'onHit', 0.6, 0.6]]);
  close(fullRows[1].singleDamage, 1165.5);
  close(fullRows[1].total, 1165.5 * 0.6);
  close(full.roundDamage, 1165.5 * 1.6);
  close(full.hitDamage, 1165.5 * 1.6);
  // 300 防：一技能主击无视 400 防，额外一击按 100% 最终攻击力独立扣防（未继承技能主击穿防）。
  const { summary: guarded, executions: guardedRows } = run(target(sk1, 300, 0));
  close(guardedRows[0].singleDamage, 1165.5);
  close(guardedRows[1].singleDamage, 1165.5 - 300);
  close(guarded.roundDamage, 1165.5 + (1165.5 - 300) * 0.6);
  // 2000 防：主击与额外一击各自进入 5% 保底。
  const { summary: floored, executions: flooredRows } = run(target(sk1, 2000, 0));
  close(flooredRows[0].singleDamage, 1165.5 * 0.05);
  close(flooredRows[1].singleDamage, 1165.5 * 0.05);
  close(floored.roundDamage, 1165.5 * 0.05 * 1.6);
  // 弹药消耗数：0/4/超过当前技能上限截断到 8（一技能）。
  const { summary: zero, executions: zeroRows } = run(setTalentInput(sk1, ammoKey, 0));
  close(zeroRows[1].probability, 0.2);
  close(zero.roundDamage, 1165.5 * 1.2);
  const { summary: four, executions: fourRows } = run(setTalentInput(sk1, ammoKey, 4));
  close(fourRows[1].probability, 0.4);
  close(four.roundDamage, 1165.5 * 1.4);
  const clampRows = run(setTalentInput(sk1, ammoKey, 16)).executions;
  close(clampRows[1].probability, 0.6);
  // 二技能 12 发上限：默认 20%+60%=80%。
  const { summary: s2, executions: s2Rows } = run(singleShot('sk2'));
  close(s2.finalAtk, 777 * 1.8);
  close(s2Rows[1].probability, 0.8);
  close(s2.roundDamage, 1398.6 * 1.8);
  // 三技能 16 发上限且默认满 20 层叠攻：20%+80% 封顶 100%。
  const { summary: s3, executions: s3Rows } = run(setup(id, 'sk3'));
  close(s3.finalAtk, 3108);
  close(s3Rows[1].probability, 1);
  close(s3.roundDamage, 3108 * 2);
  // 关闭开关不计。
  const off = run(setTalentInput(sk1, extraKey, false));
  assert.equal(off.executions.length, 1);
  close(off.summary.roundDamage, 1165.5);
  assert.match(off.coverage.missing.join(''), /未勾选「按受选之人额外攻击计入」/);
  // 潜能 4 加 26 攻击；潜能 5 基础概率 23%。
  const { summary: p4, executions: p4Rows } = run(setPotentialSelection(sk1, 4));
  close(p4.finalAtk, 803 * 1.5);
  close(p4Rows[1].probability, 0.6);
  close(p4.roundDamage, 803 * 1.5 * 1.6);
  const { summary: p5, executions: p5Rows } = run(setPotentialSelection(sk1, 5));
  close(p5.finalAtk, 803 * 1.5);
  close(p5Rows[1].probability, 0.63);
  close(p5.roundDamage, 803 * 1.5 * 1.63);
  const x2 = run(withModule(sk1, id, 'REA-X', 2, 1));
  close(x2.summary.finalAtk, 827 * 1.5);
  close(x2.executions[1].probability, 0.7);
  close(x2.summary.roundDamage, 827 * 1.5 * 1.7);
  assert.doesNotMatch(x2.coverage.missing.join(''), /REA-X.*防御未计入/);
  for (const [stage, penetration] of [[1, 0], [2, 150], [3, 300]]) {
    const equipped = target(withModule(sk1, id, 'REA-X', stage, 1), 500);
    const { executions, summary } = run(equipped);
    close(executions[0].singleDamage, summary.finalAtk - 100);
    close(executions[1].singleDamage, summary.finalAtk - 500 + penetration);
    assert.equal(run(setTalentInput(equipped, extraKey, false)).executions.length, 1);
    close(run(target(equipped, 9999)).executions[1].singleDamage, summary.finalAtk * 0.05);
  }
  const x3 = run(withModule(singleShot('sk2'), id, 'REA-X', 3, 1));
  close(x3.summary.finalAtk, 837 * 1.8);
  close(x3.executions[1].probability, 0.95);
  close(x3.summary.roundDamage, 837 * 1.8 * 1.95);
  const { summary: x2p5, executions: x2p5Rows } = run(withModule(sk1, id, 'REA-X', 2, 5));
  close(x2p5.finalAtk, 853 * 1.5);
  close(x2p5Rows[1].probability, 0.73);
  close(x2p5.roundDamage, 853 * 1.5 * 1.73);
});

test('焰狐龙梓兰强击瓶专家：首次开技后 50 次攻击内攻击力提升至 115%/120%，默认满收益', () => {
  const id = 'char_1048_orchd2';
  const firstKey = 'char_1048_orchd2:talent:1:firstSkill';
  const remainKey = 'char_1048_orchd2:talent:1:remainingAttacks';
  const sk1 = setup(id, 'sk1');
  const full = run(sk1).summary;
  close(full.finalAtk, 1083.3);
  close(full.attackScale, 1.6 * 1.15);
  close(full.roundDamage, 1083.3 * 1.6 * 1.15);
  const s3 = run(setup(id, 'sk3')).summary;
  close(s3.attackScale, 3.6 * 1.15);
  close(s3.roundDamage, 1083.3 * 3.6 * 1.15 + 1083.3 * 0.6);
  close(run(target(setup(id, 'sk3'), 500, 0)).summary.roundDamage, 1083.3 * 3.6 * 1.15 - 500 + 1083.3 * 0.6);
  // 剩余次数 0 与未勾选：不计天赋倍率。
  const zero = run(setTalentInput(sk1, remainKey, 0));
  assert.equal(zero.executions.length, 1);
  close(zero.summary.roundDamage, 1083.3 * 1.6);
  assert.match(zero.coverage.missing.join(''), /强击瓶专家剩余强化攻击次数为 0/);
  const off = run(setTalentInput(sk1, firstKey, false));
  assert.equal(off.executions.length, 1);
  close(off.summary.roundDamage, 1083.3 * 1.6);
  assert.match(off.coverage.missing.join(''), /未勾选「已首次开启技能」/);
  // 潜能 4 加 30 攻击；潜能 5 将倍率提升至 120%。
  const p4 = run(setPotentialSelection(sk1, 4)).summary;
  close(p4.finalAtk, 1117.8);
  close(p4.attackScale, 1.6 * 1.15);
  close(p4.roundDamage, 1117.8 * 1.6 * 1.15);
  const p5 = run(setPotentialSelection(sk1, 5)).summary;
  close(p5.finalAtk, 1117.8);
  close(p5.attackScale, 1.6 * 1.20);
  close(p5.roundDamage, 1117.8 * 1.6 * 1.20);
  // ARC-X 三级只改第二天赋与面板；强击瓶专家仍为 115%。
  const x3 = run(withModule(sk1, id, 'ARC-X', 3, 1)).summary;
  close(x3.finalAtk, 1274.4);
  close(x3.roundDamage, 1274.4 * 1.6 * 1.15);
});

test('批 F 界面与分享：条件默认、输入控件与分享往返一致', () => {
  const chen = setup('char_1013_chen2', 'sk2');
  const chenTalent = detail(chen, 'char_1013_chen2', '节约风气');
  assert.equal(chenTalent.status, 'partial');
  assert.match(chenTalent.notes.join(''), /20% 概率不消耗弹药：整次释放期望攻击次数 ×1\.25/);
  const charged = describeSkillAssumptions(getOperatorById('char_1013_chen2'), getOperatorById('char_1013_chen2').skills.find(item => item.id === 'sk2'), chen)
    .find(item => item.key === 'char_1013_chen2:skill:sk2:charged');
  assert.equal(charged.checked, true);
  const chenCard = renderTalentCard(setTalentInput(chen, 'char_1013_chen2:skill:sk2:charged', false));
  assert.match(chenCard, /节约风气/);
  const restoredChen = decodeState(encodeState(setTalentInput(chen, 'char_1013_chen2:skill:sk2:charged', false)));
  assert.equal(restoredChen.talentInputs['char_1013_chen2:skill:sk2:charged'], false);
  close(run(restoredChen).summary.castRounds, 8 / (1 - 0.2));

  const flamtl = setTalentInput(setup('char_420_flamtl', 'sk3'), 'char_420_flamtl:talent:1:evadedNextAttack', false);
  const restoredFlamtl = decodeState(encodeState(flamtl));
  assert.equal(restoredFlamtl.talentInputs['char_420_flamtl:talent:1:evadedNextAttack'], false);
  close(run(restoredFlamtl).summary.totalDamage, 11609);
  assert.match(renderTalentCard(setup('char_420_flamtl', 'sk3')),
    /data-talent-input="char_420_flamtl:talent:1:evadedNextAttack"[^>]*checked/);

  const excu = setTalentInput(singleShot('sk1'), 'char_1032_excu2:talent:1:ammoConsumed', 4);
  const restoredExcu = decodeState(encodeState(excu));
  assert.equal(restoredExcu.talentInputs['char_1032_excu2:talent:1:ammoConsumed'], 4);
  close(run(restoredExcu).executions[1].probability, 0.4);
  const excuCard = renderTalentCard(excu);
  assert.match(excuCard, /data-talent-input="char_1032_excu2:talent:1:extraAttack"[^>]*checked/);
  assert.match(excuCard, /data-talent-number="char_1032_excu2:talent:1:ammoConsumed"[^>]*value="4"[^>]*max="16"/);

  const orchid = setTalentInput(setup('char_1048_orchd2', 'sk1'), 'char_1048_orchd2:talent:1:remainingAttacks', 10);
  const restoredOrchid = decodeState(encodeState(orchid));
  assert.equal(restoredOrchid.talentInputs['char_1048_orchd2:talent:1:remainingAttacks'], 10);
  close(run(restoredOrchid).summary.attackScale, 1.6 * 1.15);
  const orchidCard = renderTalentCard(orchid);
  assert.match(orchidCard, /data-talent-input="char_1048_orchd2:talent:1:firstSkill"[^>]*checked/);
  assert.match(orchidCard, /data-talent-number="char_1048_orchd2:talent:1:remainingAttacks"[^>]*value="10"[^>]*max="50"/);
});
