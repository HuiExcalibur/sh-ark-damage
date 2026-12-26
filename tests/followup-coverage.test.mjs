import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRTS_OPERATORS, computeOperatorPanel, getOperatorById, getSkill,
} from '../src/runtime/data/prts-dataset.js';
import {
  describeModuleAssumptions, describeTalents, resolveIntrinsics,
} from '../src/runtime/mechanics/passives.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
import { revisionOnlyOperatorIds } from '../src/tools/rebase-skill-reviews.mjs';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

function selected(operatorId, { moduleType, stage = 1, skill, level = 10 } = {}) {
  const operator = getOperatorById(operatorId);
  let state = setOperatorSelection(createInitialState(), operatorId);
  if (moduleType) {
    const module = operator.modules.find(item => item.type === moduleType);
    assert.ok(module, `${operator.name} ${moduleType}`);
    state = setModuleStageSelection(setModuleSelection(state, module.id), stage);
  }
  if (skill) state = setSkillLevelSelection(setSkillSelection(state, skill), level);
  return state;
}

const moduleCases = [
  ['AFT-X', 'notBlocking', '未阻挡敌人', 'aspd', 'add', 8],
  ['ARC-Y', 'frontTarget', '目标处于正前方', 'attackScale', 'mult', 1.05],
  ['ART-X', 'blockedTarget', '攻击目标被阻挡', 'attackScale', 'mult', 1.1],
  ['BLA-X', 'farTarget', '目标处于 4 格及以上距离', 'damageScale', 'mult', 1.1],
  ['CEN-X', 'blockedTarget', '攻击目标被阻挡', 'attackScale', 'mult', 1.1],
  ['CHG-Y', 'lowHpTarget', '目标生命值低于 40%', 'attackScale', 'mult', 1.15],
  ['DRE-X', 'blockedTarget', '攻击目标被阻挡', 'attackScale', 'mult', 1.15],
  ['EXE-Y', 'noAdjacentAlly', '周围四格没有友方干员', 'attack', 'directPct', 0.1],
  ['HAM-X', 'threeTargets', '溅射范围内至少 3 名敌人', 'attackScale', 'mult', 1.15],
  ['HES-Y', 'blockingEnemy', '阻挡敌人', 'attack', 'directPct', 0.15],
  ['INS-X', 'unblockedTarget', '目标未被自身阻挡', 'attackScale', 'mult', 1.3],
  ['LPS-X', 'adjacentTarget', '目标处于周围 8 格内', 'attackScale', 'mult', 1.1],
  ['MSC-Y', 'hasStoredEnergy', '拥有已储存的攻击能量', 'aspd', 'add', 30],
  ['PLX-Y', 'fiveEnemies', '攻击范围内至少 5 名敌人', 'damageScale', 'mult', 1.15],
  ['PRI-X', 'elementalBurstTarget', '目标处于元素损伤爆发期间', 'damageScale', 'mult', 1.1],
  ['RAN-X', 'allySkillActive', '攻击范围内有干员处于技能持续期间', 'attack', 'directPct', 0.08],
  ['REA-Y', 'twoEnemies', '攻击范围内至少 2 名敌人', 'aspd', 'add', 12],
  ['SIE-X', 'heavyTarget', '目标重量等级大于等于 3', 'attackScale', 'mult', 1.15],
  ['SOL-X', 'blockingEnemy', '阻挡敌人', 'attack', 'directPct', 0.08],
  ['UNY-Y', 'noSurroundingAlly', '周围 8 格没有友方干员', 'attack', 'directPct', 0.08],
];

test('已审核的条件模组特性都有默认满收益开关，关闭后不再计入且保留缺项', () => {
  let instances = 0;
  for (const [moduleType, field, label, effectType, mode, value] of moduleCases) {
    const operators = PRTS_OPERATORS.filter(operator => operator.modules.some(module => module.type === moduleType));
    assert.ok(operators.length > 0, moduleType);
    for (const operator of operators) {
      const state = selected(operator.id, { moduleType, skill: operator.id === 'char_1014_nearl2' ? 'sk1' : undefined });
      const panel = computeOperatorPanel(operator, state.operator);
      const key = `${operator.id}:module:${moduleType.toLowerCase().replaceAll('-', '')}:${field}`;
      const inputs = describeModuleAssumptions(operator.id, panel, {
        talentInputs: {}, skillId: state.skill.id,
      });
      assert.equal(inputs.length, 1, `${operator.name} ${moduleType}`);
      assert.deepEqual([inputs[0].key, inputs[0].label, inputs[0].checked], [key, label, true]);

      const on = resolveIntrinsics(operator.id, panel, { talentInputs: {}, skillId: state.skill.id });
      const matching = on.effects.filter(effect =>
        effect.type === effectType && effect.mode === mode && effect.value === value
        && effect.source.startsWith('模组'));
      assert.equal(matching.length, 1, `${operator.name} ${moduleType}`);

      const offState = setTalentInput(state, key, false);
      const off = resolveIntrinsics(operator.id, panel, {
        talentInputs: offState.talentInputs, skillId: state.skill.id,
      });
      assert.ok(!off.effects.some(effect =>
        effect.type === effectType && effect.value === value && effect.source.startsWith('模组')),
      `${operator.name} ${moduleType}`);
      assert.ok(off.missing.some(note => note.includes(`未勾选「${label}」`)), `${operator.name} ${moduleType}`);
      instances += 1;
    }
  }
  assert.equal(instances, 79);
});

test('新增天赋按默认满层/满档计入，数值输入回到零层后移除效果', () => {
  const layerCases = [
    ['char_137_brownb', '竞技专注', 'char_137_brownb:talent:1:layers', 0.25, 5],
    ['char_4117_ray', '入神', 'char_4117_ray:talent:2:layers', 0.24, 3],
    ['char_4146_nymph', '窥心钥', 'char_4146_nymph:talent:2:layers', 0.2, 10],
    ['char_394_hadiya', '荒野的后裔', 'char_394_hadiya:talent:1:layers', 0.2, 5],
  ];
  for (const [operatorId, name, key, value, max] of layerCases) {
    const operator = getOperatorById(operatorId);
    const state = selected(operatorId, { skill: 'sk1' });
    const panel = computeOperatorPanel(operator, state.operator);
    const detail = describeTalents(operatorId, panel, {
      talentInputs: {}, skillId: 'sk1', skillRule: skillRule(operator, getSkill(operator, 'sk1'), 10),
    }).find(talent => talent.name === name);
    assert.ok(detail, `${operator.name} ${name}`);
    assert.deepEqual(detail.inputs.map(input => [input.key, input.value, input.max]), [[key, max, max]]);
    assert.ok(detail.effects.some(effect => effect.type === 'attack' && effect.value === value),
      `${operator.name} ${name}`);

    const offState = setTalentInput(state, key, 0);
    const off = describeTalents(operatorId, panel, {
      talentInputs: offState.talentInputs, skillId: 'sk1',
      skillRule: skillRule(operator, getSkill(operator, 'sk1'), 10),
    }).find(talent => talent.name === name);
    assert.ok(!off.effects.some(effect => effect.type === 'attack'), `${operator.name} ${name}`);
    assert.ok(off.missing.some(note => note.includes('为 0')), `${operator.name} ${name}`);
  }
});

test('菲亚梅塔高生命档、伊内丝与娜仁图亚攻击偷取可按开关关闭', () => {
  const cases = [
    ['char_300_phenxi', '陈述苦难', 'char_300_phenxi:talent:1:highHpStamina', 0.5, 0.25],
    ['char_4087_ines', '影织', 'char_4087_ines:talent:1:stolenAttack', 90, 0],
    ['char_4138_narant', '“我见，我得”', 'char_4138_narant:talent:1:maxStolenAttack', 250, 0],
  ];
  for (const [operatorId, name, key, onValue, offValue] of cases) {
    const operator = getOperatorById(operatorId);
    const state = selected(operatorId, { skill: 'sk1' });
    const panel = computeOperatorPanel(operator, state.operator);
    const context = {
      talentInputs: {}, skillId: 'sk1', skillRule: skillRule(operator, getSkill(operator, 'sk1'), 10),
    };
    const on = describeTalents(operatorId, panel, context).find(talent => talent.name === name);
    assert.deepEqual(on.inputs.map(input => [input.key, input.checked]), [[key, true]]);
    assert.equal(on.effects.find(effect => effect.source.startsWith(name)).value, onValue);

    const offState = setTalentInput(state, key, false);
    const off = describeTalents(operatorId, panel, { ...context, talentInputs: offState.talentInputs })
      .find(talent => talent.name === name);
    const effect = off.effects.find(item => item.source.startsWith(name));
    if (offValue) assert.equal(effect.value, offValue);
    else assert.equal(effect, undefined);
  }
});

test('夜魔只随技能 2 获得攻击加成，予愿安洁莉娜的轻量目标额外法伤可关闭', () => {
  const nightmare = getOperatorById('char_164_nightm');
  const normalPanel = computeOperatorPanel(nightmare, selected('char_164_nightm', { skill: 'sk1' }).operator);
  for (const skillId of ['sk1', 'sk2']) {
    const skill = getSkill(nightmare, skillId);
    const talent = describeTalents(nightmare.id, normalPanel, {
      talentInputs: {}, skillId, skillRule: skillRule(nightmare, skill, 10),
    }).find(item => item.name === '表里人格');
    assert.equal(talent.effects.some(effect => effect.type === 'attack' && effect.value === 0.15), skillId === 'sk2');
  }

  const aglna = getOperatorById('char_1015_aglna2');
  const state = selected(aglna.id, { skill: 'sk1' });
  const panel = computeOperatorPanel(aglna, state.operator);
  const key = 'char_1015_aglna2:talent:1:lightTarget';
  const context = {
    talentInputs: {}, skillId: 'sk1', skillRule: skillRule(aglna, getSkill(aglna, 'sk1'), 10),
  };
  const on = describeTalents(aglna.id, panel, context).find(item => item.name === '飘浮大地之上');
  assert.deepEqual(on.inputs.map(input => [input.key, input.checked]), [[key, true]]);
  assert.equal(on.components.find(item => item.id === 'talent-light-target-arts')?.base.scale, 0.35);
  const off = describeTalents(aglna.id, panel, {
    ...context, talentInputs: setTalentInput(state, key, false).talentInputs,
  }).find(item => item.name === '飘浮大地之上');
  assert.equal(off.components.some(item => item.id === 'talent-light-target-arts'), false);
});

test('数据刷新只在仅修订号变化时自动重绑审核摘要，文本变化保留人工复核', () => {
  const before = [{ id: 'op', source: { revid: 1, timestamp: 'old' }, skills: [{ id: 'sk1', levels: [] }] }];
  const revisionOnly = structuredClone(before);
  revisionOnly[0].source = { revid: 2, timestamp: 'new' };
  assert.deepEqual(revisionOnlyOperatorIds(before, revisionOnly), ['op']);

  const textChanged = structuredClone(revisionOnly);
  textChanged[0].skills[0].levels = [{ level: 1, desc: 'changed' }];
  assert.equal(revisionOnlyOperatorIds(before, textChanged), null);
});
