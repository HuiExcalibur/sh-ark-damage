import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById, getSkill, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { describeTalents } from '../src/runtime/mechanics/passives.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), `${label}${actual} != ${expected}`);
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);

const ANGEL2_S2_SCALE = [2,2.1,2.2,2.3,2.4,2.5,2.7,2.8,2.9,3];
const BGS_S2_SCALE = [1.6,1.65,1.7,1.8,1.85,1.9,2,2.1,2.2,2.3];
const MCNIST_S2_ATK = [0.6,0.7,0.8,0.9,1,1.1,1.2,1.3,1.4,1.5];
const MCNIST_S2_TRIGGER = [5,5,5,6,6,6,7,7,7,8];

test('新约能天使 S2：成功档攻速 +70、失败未偷速，整匣发数与总伤不变', () => {
  const id = 'char_1041_angel2';
  const key = `${id}:skill:sk2:stolenSpeed`;
  const interval = getOperatorById(id).maxStats.interval;
  for (let index = 0; index < 10; index++) {
    let state = setup(id, 'sk2', index + 1);
    state.enemy = { ...state.enemy, defense: 0, resistance: 0 };
    const success = run(state);
    const sm = success.summary;
    const scale = ANGEL2_S2_SCALE[index];
    assert.equal(sm.measure, 'hit');
    assert.equal(sm.singleCast, true);
    assert.equal(sm.castRounds, 40);
    assert.equal(sm.aspd, 170);
    assert.equal(sm.frames, Math.max(1, Math.round((interval - 0.7) * 30 * (1 + 4 * Number.EPSILON) * 100 / 170)));
    close(sm.finalAtk, 918.04, `Lv.${index + 1} 攻击力 `);
    close(sm.attackScale, scale, `Lv.${index + 1} 倍率 `);
    const perShot = sm.finalAtk * scale + sm.finalAtk * 1.5 * 0.25;
    close(sm.roundDamage, perShot, `Lv.${index + 1} 单轮 `);
    close(sm.castDamage, perShot * 40, `Lv.${index + 1} 整匣 `);
    assert.ok(success.effects.some(effect => effect.type === 'aspd' && effect.mode === 'add' && effect.value === 70));
    assert.match(success.coverage.reason, /40 发/);
    assert.match(success.coverage.reason, /\+70/);
    const failure = run(setTalentInput(state, key, false));
    const fm = failure.summary;
    assert.equal(fm.castRounds, 35);
    assert.equal(fm.aspd, 100);
    assert.equal(fm.frames, 18);
    close(fm.castDamage, perShot * 35, `Lv.${index + 1} 失败整匣 `);
    assert.ok(!failure.effects.some(effect => effect.type === 'aspd' && effect.value === 70));
    assert.match(failure.coverage.reason, /35 发/);
    assert.match(failure.coverage.reason, /失败未偷速/);
  }
});

test('鸿雪 S2：三段单位改为一次释放，伤害与逐段扣防不变', () => {
  const id = 'char_4055_bgsnow';
  for (let index = 0; index < 10; index++) {
    let state = setup(id, 'sk2', index + 1);
    state.enemy = { ...state.enemy, defense: 0, resistance: 0 };
    const result = run(state);
    const m = result.summary;
    const scale = BGS_S2_SCALE[index];
    assert.equal(m.measure, 'hit');
    assert.equal(m.singleCast, true);
    assert.equal(m.castRounds, 1);
    assert.equal(m.hitsPerAttack, 3);
    assert.equal(m.skillHits, 3);
    assert.equal(m.primary.label, '一次释放合计');
    close(m.finalAtk, 946, `Lv.${index + 1} 攻击力 `);
    close(m.finalDamage, 946 * scale, `Lv.${index + 1} 单段 `);
    close(m.roundDamage, 946 * scale * 3, `Lv.${index + 1} 轮伤 `);
    close(m.castDamage, 946 * scale * 3, `Lv.${index + 1} 释放合计 `);
    assert.match(result.coverage.reason, /一次释放/);
    assert.doesNotMatch(result.coverage.reason, /指定主伤段|选定/);
    assert.match(result.coverage.missing.join(' '), /打字机/);
  }
  const state = setup(id, 'sk2', 10);
  state.enemy = { ...state.enemy, defense: 500, resistance: 0 };
  close(run(state).summary.castDamage, 3 * (946 * 2.3 - 500 * 0.82), '防御 500 ');
});

test('机械师 S2：黑流树海开关维持满收益默认，关闭后不计 30 跳法伤', () => {
  const id = 'char_4230_mcnist';
  const blockedKey = 'char_4230_mcnist:talent:8:blockedTarget';
  const countKey = 'char_4230_mcnist:skill:sk2:explicitCount';
  const operator = getOperatorById(id);
  const skill = getSkill(operator, 'sk2');
  const base = setup(id, 'sk2', 10);
  const talentDetail = state => describeTalents(id, computeOperatorPanel(operator, state.operator), {
    talentInputs: state.talentInputs ?? {}, skillId: state.skill.id, skillLevel: state.skill.level,
    skillRule: skillRule(operator, skill, state.skill.level),
  }).find(item => item.name === '战斗精通Ⅱ');
  const blocked = talentDetail(base)?.inputs.find(item => item.key === blockedKey);
  assert.ok(blocked, '缺少黑流树海开关');
  assert.equal(blocked.checked, true, '满收益默认应勾选黑流树海开关');
  const offBlocked = talentDetail(setTalentInput(base, blockedKey, false))?.inputs.find(item => item.key === blockedKey);
  assert.equal(offBlocked?.checked, false, '关闭后黑流树海开关应取消勾选');
  for (let index = 0; index < 10; index++) {
    const state = setup(id, 'sk2', index + 1);
    const result = run(state);
    const m = result.summary;
    const finalAtk = 573 * (1 + MCNIST_S2_ATK[index]);
    assert.deepEqual(result.executions.map(row => [row.id, row.expectedCount]),
      [['primary', 1], ['mcnist-combat-ii', 30], ['mcnist-barrier-break', 1]]);
    close(m.finalAtk, finalAtk, `Lv.${index + 1} 攻击力 `);
    close(m.scenarioDamage, 18 * finalAtk, `Lv.${index + 1} 场景合计 `);
    close(m.roundDamage, finalAtk, `Lv.${index + 1} 每轮 `);
    assert.equal(result.skillOutput.type, 'permanent');
    close(result.skillOutput.dps, finalAtk / m.actualInterval + 0.5 * finalAtk, `Lv.${index + 1} 稳定 DPS `);
    close(result.skillOutput.triggerDamage.value, 2 * finalAtk, `Lv.${index + 1} 破盾总伤 `);
    const capped = run(setTalentInput(state, countKey, 99));
    assert.equal(capped.executions.at(-1).expectedCount, MCNIST_S2_TRIGGER[index]);
    const off = run(setTalentInput(state, blockedKey, false));
    assert.deepEqual(off.executions.map(row => row.id), ['primary', 'mcnist-barrier-break']);
    close(off.summary.scenarioDamage, 3 * finalAtk, `Lv.${index + 1} 关闭开关 `);
    close(off.skillOutput.dps, finalAtk / off.summary.actualInterval, `Lv.${index + 1} 关闭开关 DPS `);
    assert.match(off.coverage.missing.join(''), /未勾选「目标被机械师本体阻挡（黑流树海）」/);
  }
});
