import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRTS_OPERATORS, computeOperatorPanel, getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { describeTalents, resolveIntrinsics } from '../src/runtime/mechanics/passives.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { encodeState } from '../src/runtime/application/share.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const operator = name => PRTS_OPERATORS.find(item => item.name === name);
const features = state => JSON.parse(Buffer.from(encodeState(state), 'base64url').toString('utf8')).requiredFeatures;

function selected(operatorId, { moduleType, stage = 3, skill = 'sk1', level = 10 } = {}) {
  let state = setOperatorSelection(createInitialState(), operatorId);
  if (moduleType) {
    const op = getOperatorById(operatorId);
    const module = op.modules.find(item => item.type === moduleType);
    assert.ok(module, `${op.name} ${moduleType}`);
    state = setModuleStageSelection(setModuleSelection(state, module.id), stage);
  }
  return setSkillLevelSelection(setSkillSelection(state, skill), level);
}

function talentDetail(state, talentName, inputs = {}) {
  const op = getOperatorById(state.operator.id);
  const panel = computeOperatorPanel(op, state.operator);
  return describeTalents(op.id, panel, { operator: op, skillRule: null, talentInputs: inputs })
    .find(item => item.name === talentName);
}

test('维什戴尔《好礼》直接计入主目标攻击倍率，随模组替换，技能另算残影', () => {
  const states = [
    [selected('char_1035_wisdel'), 1.15, 393.55, 777],
    [selected('char_1035_wisdel', { moduleType: 'BOM-X', stage: 2 }), 1.2, null, null],
    [selected('char_1035_wisdel', { moduleType: 'BOM-X', stage: 3 }), 1.25, 552.5, 842],
  ];
  for (const [state, scale, finalDamage, finalAtk] of states) {
    const detail = talentDetail(state, '好礼');
    assert.equal(detail.status, 'partial');
    assert.deepEqual(detail.inputs, []);
    assert.ok(detail.included);
    assert.deepEqual(
      detail.effects.map(effect => [effect.type, effect.mode, effect.value, effect.primaryOnly]),
      [['attackScale', 'mult', scale, true]],
    );
    assert.match(detail.missing.join(''), /残影附着、爆炸与晕眩未计入/);
    if (finalDamage !== null) {
      const result = calculate({ ...state, enemy: { ...state.enemy, defense: 500 } }, { adapter: standardAdapter });
      assert.equal(result.summary.finalAtk, finalAtk);
      assert.equal(result.summary.attackScale, scale);
      near(result.summary.finalDamage, finalDamage);
      assert.doesNotMatch(result.coverage.missing.join(''), /不计主目标天赋倍率/);
      assert.match(result.coverage.reason, /残影爆炸/);
    }
  }
});

test('赫德雷《及锋而试》默认计常态档，开关开启后以控制档替换，模组 Y 档逐级生效', () => {
  const key = 'char_4088_hodrer:talent:1:controlledTarget';
  const baseState = selected('char_4088_hodrer', { skill: 'sk2' });
  const base = talentDetail(baseState, '及锋而试');
  assert.equal(base.status, 'partial');
  assert.equal(base.included, true);
  assert.deepEqual(base.inputs.map(input => [input.key, input.type]), [[key, 'checkbox']]);
  assert.deepEqual(base.effects.map(effect => effect.value), [1.1]);
  assert.match(base.missing.join(''), /按基础档计入/);

  const baseOn = talentDetail(baseState, '及锋而试', { [key]: true });
  assert.equal(baseOn.status, 'modeled');
  assert.deepEqual(baseOn.effects.map(effect => effect.value), [1.4]);
  const offResult = calculate(baseState, { adapter: standardAdapter });
  const onResult = calculate(setTalentInput(baseState, key, true), { adapter: standardAdapter });
  near(offResult.summary.attackScale, 1.1);
  near(onResult.summary.attackScale, 1.4);
  near(onResult.summary.finalDamage / offResult.summary.finalDamage, 1.4 / 1.1);
  assert.match(offResult.coverage.missing.join(''), /按基础档计入/);
  assert.doesNotMatch(onResult.coverage.missing.join(''), /按基础档计入/);

  for (const [stage, normal, controlled] of [[2, 1.2, 1.5], [3, 1.3, 1.6]]) {
    const state = selected('char_4088_hodrer', { moduleType: 'CRU-Y', stage, skill: 'sk2' });
    const off = talentDetail(state, '及锋而试');
    const on = talentDetail(state, '及锋而试', { [key]: true });
    assert.deepEqual(off.effects.map(effect => effect.value), [normal]);
    assert.deepEqual(on.effects.map(effect => effect.value), [controlled]);
    assert.match(on.missing.join(''), /首次伤害附加的晕眩未计入/);
  }
});

test('灰毫《炮术研习》常态档不再漏算，地形开关用替换档而非叠加', () => {
  const key = 'char_431_ashlok:talent:1:terrainMet';
  const cases = [
    [undefined, 3, 0.08, 0.16],
    ['FOR-X', 2, 0.1, 0.16],
    ['FOR-X', 3, 0.1, 0.2],
  ];
  for (const [moduleType, stage, normal, terrain] of cases) {
    const state = selected('char_431_ashlok', { moduleType, stage });
    const off = talentDetail(state, '炮术研习');
    const on = talentDetail(state, '炮术研习', { [key]: true });
    assert.equal(off.status, 'partial');
    assert.equal(off.included, true);
    assert.deepEqual(off.effects.map(effect => [effect.type, effect.mode, effect.value]), [['attack', 'directPct', normal]]);
    assert.deepEqual(on.effects.map(effect => [effect.type, effect.mode, effect.value]), [['attack', 'directPct', terrain]]);
    assert.match(off.missing.join(''), /按基础档计入/);
    assert.doesNotMatch(on.missing.join(''), /按基础档计入/);
    const offResult = calculate(state, { adapter: standardAdapter });
    const onResult = calculate(setTalentInput(state, key, true), { adapter: standardAdapter });
    assert.ok(offResult.summary.finalAtk > 0);
    assert.ok(onResult.summary.finalAtk > offResult.summary.finalAtk);
    assert.doesNotMatch(onResult.coverage.missing.join(''), /按基础档计入/);
  }
});

test('LOR-X 模组附加 10% 攻击力法伤补全其余五人，银灰不重复', () => {
  const names = ['霜叶', '拉普兰德', '银灰', '断崖', '棘刺', '仇白'];
  for (const name of names) {
    const op = operator(name);
    const state = selected(op.id, { moduleType: 'LOR-X', stage: 3 });
    const intrinsic = resolveIntrinsics(op.id, computeOperatorPanel(op, state.operator), {});
    assert.deepEqual(
      intrinsic.damageComponents.map(component => [component.id, component.kind, component.damageType, component.base.ref, component.base.scale, component.trigger.type, component.hits]),
      [['module-lor-x-arts', 'additional', 'arts', 'finalAtk', 0.1, 'onAttack', 1]],
      name,
    );
    assert.ok(features(state).includes('module-extra-arts-v1'));
  }
  const leaf = calculate(selected('char_193_frostl', { moduleType: 'LOR-X', stage: 3 }), { adapter: standardAdapter });
  assert.ok(leaf.executions.some(component => component.id === 'module-lor-x-arts'));
});

test('CCR-X / ART-Y / SWO-Y 审定的固定穿透在主击上常驻生效', () => {
  const groups = [
    ['CCR-X', 'resPen', 10, ['char_141_nights', 'char_180_amgoat', 'char_2013_cerber', 'char_4027_heyak', 'char_405_absin']],
    ['ART-Y', 'defPen', 100, ['char_113_cqbw', 'char_118_yuki', 'char_219_meteo', 'char_300_phenxi', 'char_4078_bdhkgt']],
    ['SWO-Y', 'defPen', 70, ['char_010_chen', 'char_301_cutter', 'char_4009_irene', 'char_4116_blkkgt']],
  ];
  for (const [moduleType, type, value, ids] of groups) {
    for (const id of ids) {
      const op = getOperatorById(id);
      const state = selected(id, { moduleType, stage: 3 });
      const intrinsic = resolveIntrinsics(id, computeOperatorPanel(op, state.operator), {});
      const matches = intrinsic.effects.filter(effect =>
        effect.type === type && effect.mode === 'flat' && effect.value === value && effect.source.startsWith('模组'));
      assert.equal(matches.length, 1, `${op.name} ${moduleType}`);
      assert.ok(features(state).includes('module-penetration-v1'), op.name);
    }
  }
  const cerber = calculate(selected('char_2013_cerber', { moduleType: 'CCR-X', stage: 3 }), { adapter: standardAdapter });
  assert.equal(cerber.summary.resFlatPen, 10);
  const chen = calculate(selected('char_010_chen', { moduleType: 'SWO-Y', stage: 3 }), { adapter: standardAdapter });
  assert.equal(chen.summary.defFlatPen, 70);
});
