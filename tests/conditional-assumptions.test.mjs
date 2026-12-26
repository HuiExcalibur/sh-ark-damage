import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById, getSkill, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { resolveIntrinsics, describeModuleAssumptions, describeTalents } from '../src/runtime/mechanics/passives.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { encodeState, readStoredState } from '../src/runtime/application/share.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { renderOperatorCard, renderSkillCard } from '../src/runtime/ui/controls.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { describeSkillAssumptions } from '../src/runtime/mechanics/skill-assumptions.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setPotentialSelection, setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const decode = state => JSON.parse(Buffer.from(encodeState(state), 'base64url').toString('utf8'));

function selected(operatorId, { moduleType, stage = 3, skill = 'normal', level = 10 } = {}) {
  let state = setOperatorSelection(createInitialState(), operatorId);
  if (moduleType) {
    const operator = getOperatorById(operatorId);
    const module = operator.modules.find(item => item.type === moduleType);
    assert.ok(module, `${operator.name} ${moduleType}`);
    state = setModuleStageSelection(setModuleSelection(state, module.id), stage);
  }
  return setSkillLevelSelection(setSkillSelection(state, skill), level);
}

test('SOC-X / FOR-X / CRU-Y 的阻挡条件默认按满收益计入，关闭后只保留特性倍率差额', () => {
  const cases = [
    ['SOC-X', 'summonBlocked', '目标被自身召唤物阻挡', 'attackScale', 1.15,
      ['char_4152_morphs', 'char_450_necras']],
    ['FOR-X', 'blockedTarget', '攻击目标被阻挡', 'attackScale', 1.1,
      ['char_431_ashlok', 'char_493_firwhl', 'char_4039_horn']],
    ['CRU-Y', 'blockedTarget', '伤害目标被阻挡', 'damageScale', 1.1,
      ['char_4088_hodrer', 'char_4145_ulpia']],
  ];
  for (const [moduleType, field, label, type, value, operatorIds] of cases) {
    for (const operatorId of operatorIds) {
      const operator = getOperatorById(operatorId);
      let state = selected(operatorId, { moduleType, stage: 1 });
      const key = `${operatorId}:module:${moduleType.toLowerCase().replaceAll('-', '')}:${field}`;
      const panel = computeOperatorPanel(operator, state.operator);
      const inputs = describeModuleAssumptions(operatorId, panel, { talentInputs: {}, skillId: state.skill.id });
      assert.deepEqual(inputs.map(input => [input.key, input.label, input.checked]), [[key, label, true]]);
      assert.match(inputs[0].hint, /关闭不假设条件满足/);

      const offState = setTalentInput(state, key, false);
      const offIntrinsic = resolveIntrinsics(operatorId, panel, { talentInputs: offState.talentInputs, skillId: state.skill.id });
      assert.ok(!offIntrinsic.effects.some(effect => effect.source?.startsWith('模组') && effect.type === type));
      assert.ok(offIntrinsic.missing.some(note => note.includes(`未勾选「${label}」`)));

      const onState = state;
      const onIntrinsic = resolveIntrinsics(operatorId, panel, { talentInputs: onState.talentInputs, skillId: state.skill.id });
      const matches = onIntrinsic.effects.filter(effect =>
        effect.type === type && effect.mode === 'mult' && effect.value === value && effect.source.startsWith('模组'));
      assert.equal(matches.length, 1, `${operator.name} ${moduleType}`);
      assert.ok(!onIntrinsic.missing.some(note => note.includes(`未勾选「${label}」`)));

      const off = calculate(offState, { adapter: standardAdapter });
      const on = calculate(onState, { adapter: standardAdapter });
      near(on.summary.finalDamage / off.summary.finalDamage, value);
      assert.ok(off.coverage.missing.some(note => note.includes(`未勾选「${label}」`)), operator.name);
      assert.ok(!on.coverage.missing.some(note => note.includes(`未勾选「${label}」`)), operator.name);
      const required = decode(onState).requiredFeatures;
      assert.ok(required.includes('module-conditions-v1'));

      if (operatorId === 'char_4152_morphs') {
        const offHtml = renderOperatorCard(offState, {});
        const onHtml = renderOperatorCard(onState, {});
        assert.match(offHtml, new RegExp(`data-talent-input="${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
        assert.match(onHtml, new RegExp(`data-talent-input="${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*checked`));
        assert.match(offHtml, /模组条件假设/);
      }
    }
  }
});

test('SWO-X 对五名干员都把技能伤害倍率做成开关，不与固定穿透等常驻模组混用', () => {
  const operatorIds = ['char_010_chen', 'char_252_bibeak', 'char_459_tachak', 'char_4009_irene', 'char_4116_blkkgt'];
  for (const operatorId of operatorIds) {
    const operator = getOperatorById(operatorId);
    const state = selected(operatorId, { moduleType: 'SWO-X', skill: 'sk1' });
    const key = `${operatorId}:module:swox:skillDamage`;
    const panel = computeOperatorPanel(operator, state.operator);
    const offState = setTalentInput(state, key, false);
    const off = calculate(offState, { adapter: standardAdapter });
    const on = calculate(state, { adapter: standardAdapter });
    near(on.summary.finalDamage / off.summary.finalDamage, 1.1);
    assert.ok(off.coverage.missing.some(note => note.includes('按技能期间造成的伤害计入')), operator.name);
    assert.ok(!on.coverage.missing.some(note => note.includes('按技能期间造成的伤害计入')), operator.name);
    const effect = resolveIntrinsics(operatorId, panel, { talentInputs: { [key]: true } })
      .effects.find(item => item.source?.startsWith('模组') && item.type === 'damageScale');
    assert.deepEqual([effect.mode, effect.value], ['mult', 1.1]);
  }
});

test('六个叠层技能默认按满层，关闭后回到零层或内置首层', () => {
  const cases = [
    {
      id: 'char_1032_excu2', skill: 'sk3', label: '按满 20 层弹药攻击力叠层计入',
      check: ({ off, on }) => {
        near(off.summary.finalAtk, 777 * 2.8);
        near(on.summary.finalAtk, 777 * 4);
      },
    },
    {
      id: 'char_1043_leizi2', skill: 'sk2', label: '按满 25 层落雷攻击力叠层计入',
      check: ({ off, on }) => {
        near(off.summary.finalAtk, 390 * 3);
        near(on.summary.finalAtk, 390 * 5.5);
        near(on.summary.attackScale, 1.5 * 1.07);
      },
    },
    {
      id: 'char_4226_veen', skill: 'sk2', label: '按满 9 层攻击力、攻速叠层计入',
      check: ({ off, on }) => {
        near(off.summary.finalAtk, 1510 * 1.1);
        near(off.summary.aspd, 100);
        near(on.summary.finalAtk, 1510 * 2.45);
        near(on.summary.aspd, 172);
      },
    },
    {
      id: 'char_4082_qiubai', skill: 'sk3', label: '按满 8 层攻击速度叠层计入',
      check: ({ off, on }) => {
        near(off.summary.aspd, 100);
        near(on.summary.aspd, 204);
        near(off.summary.finalAtk, 768 * 1.55);
        near(on.summary.finalAtk, off.summary.finalAtk);
      },
    },
    {
      id: 'char_4247_oxi', skill: 'sk2', label: '按满 5 层攻击力叠层计入',
      check: ({ off, on }) => {
        near(off.summary.finalAtk, 965 * 1.6);
        near(on.summary.finalAtk, 965 * 4);
      },
    },
    {
      id: 'char_4152_morphs', skill: 'sk1', label: '按满 5 层技能倍率增益计入',
      check: ({ off, on }) => {
        near(off.summary.attackScale, 6);
        near(on.summary.attackScale, 10.5);
        near(on.summary.finalDamage / off.summary.finalDamage, 1.75);
      },
    },
  ];
  for (const { id, skill, label, check } of cases) {
    const operator = getOperatorById(id);
    const state = setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), id), skill), 10);
    if (id === 'char_4082_qiubai') state.skill.measure = 'hit';
    const key = `${id}:skill:${skill}:maxStacks`;
    const html = renderSkillCard(state);
    assert.match(html, new RegExp(`data-talent-input="${key}"`));
    assert.match(html, new RegExp(`data-talent-input="${key}"[^>]*checked`));
    assert.match(html, new RegExp(label));

    const offState = setTalentInput(state, key, false);
    assert.doesNotMatch(renderSkillCard(offState), new RegExp(`data-talent-input="${key}"[^>]*checked`));
    const off = calculate(offState, { adapter: standardAdapter });
    const on = calculate(state, { adapter: standardAdapter });
    check({ off, on });
    assert.ok(off.coverage.missing.some(note => note.includes(`未勾选「${label}」`)), operator.name);
    assert.ok(!on.coverage.missing.some(note => note.includes(`未勾选「${label}」`)), operator.name);
    assert.ok(decode(state).requiredFeatures.includes('skill-assumptions-v1'));
  }
});

test('条件假设随分享往返；缺少能力的新链接被拒绝', () => {
  const morphs = setModuleStageSelection(
    setModuleSelection(setOperatorSelection(createInitialState(), 'char_4152_morphs'), 'mod1'), 1,
  );
  const moduleKey = 'char_4152_morphs:module:socx:summonBlocked';
  const moduleOn = setTalentInput(morphs, moduleKey, true);
  const moduleRaw = decode(moduleOn);
  assert.ok(moduleRaw.requiredFeatures.includes('module-conditions-v1'));
  assert.deepEqual(moduleRaw.talentInputs, { [moduleKey]: true });
  assert.deepEqual(readStoredState(moduleRaw).state.talentInputs, { [moduleKey]: true });
  const moduleTampered = structuredClone(moduleRaw);
  moduleTampered.requiredFeatures = moduleTampered.requiredFeatures.filter(item => item !== 'module-conditions-v1');
  assert.equal(readStoredState(moduleTampered).state, null);

  let veen = setSkillLevelSelection(
    setSkillSelection(setOperatorSelection(createInitialState(), 'char_4226_veen'), 'sk2'), 10,
  );
  const skillKey = 'char_4226_veen:skill:sk2:maxStacks';
  const skillOn = setTalentInput(veen, skillKey, true);
  const skillRaw = decode(skillOn);
  assert.ok(skillRaw.requiredFeatures.includes('skill-assumptions-v1'));
  assert.deepEqual(readStoredState(skillRaw).state.talentInputs, { [skillKey]: true });
  const skillTampered = structuredClone(skillRaw);
  skillTampered.requiredFeatures = skillTampered.requiredFeatures.filter(item => item !== 'skill-assumptions-v1');
  assert.equal(readStoredState(skillTampered).state, null);

});

test('叠层开关按所选技能等级取每层数值与上限，不沿用专三档', () => {
  const cases = [
    {
      id: 'char_1032_excu2', skill: 'sk3', label: '按满 20 层弹药攻击力叠层计入',
      check: ({ baseAtk, off, on }) => {
        near(off.summary.finalAtk, baseAtk * 1.9);
        near(on.summary.finalAtk, baseAtk * 2.5);
      },
    },
    {
      id: 'char_1043_leizi2', skill: 'sk2', label: '按满 25 层落雷攻击力叠层计入',
      check: ({ baseAtk, off, on }) => {
        near(off.summary.finalAtk, baseAtk * 3);
        near(on.summary.finalAtk, baseAtk * 5.5);
        assert.equal(on.summary.attackScale, 1.07);
      },
    },
    {
      id: 'char_4226_veen', skill: 'sk2', label: '按满 7 层攻击力、攻速叠层计入',
      check: ({ baseAtk, off, on }) => {
        near(off.summary.finalAtk, baseAtk * 1.1);
        near(on.summary.finalAtk, baseAtk * 1.52);
        near(off.summary.aspd, 100);
        near(on.summary.aspd, 135);
      },
    },
    {
      id: 'char_4082_qiubai', skill: 'sk3', label: '按满 4 层攻击速度叠层计入',
      check: ({ off, on }) => {
        near(off.summary.aspd, 100);
        near(on.summary.aspd, 132);
      },
    },
    {
      id: 'char_4247_oxi', skill: 'sk2', label: '按满 5 层攻击力叠层计入',
      check: ({ baseAtk, off, on }) => {
        near(off.summary.finalAtk, baseAtk * 1.3);
        near(on.summary.finalAtk, baseAtk * 2.5);
      },
    },
    {
      id: 'char_4152_morphs', skill: 'sk1', label: '按满 5 层技能倍率增益计入',
      check: ({ off, on }) => {
        near(off.summary.attackScale, 3);
        near(on.summary.attackScale, 5.25);
      },
    },
  ];
  for (const { id, skill, label, check } of cases) {
    const state = selected(id, { skill, level: 1 });
    if (id === 'char_4082_qiubai') state.skill.measure = 'hit';
    const operator = getOperatorById(id);
    const baseAtk = computeOperatorPanel(operator, state.operator).baseAtk;
    const key = `${id}:skill:${skill}:maxStacks`;
    const offState = setTalentInput(state, key, false);
    const onState = state;
    assert.match(renderSkillCard(state), new RegExp(label));
    const off = calculate(offState, { adapter: standardAdapter });
    const on = calculate(onState, { adapter: standardAdapter });
    check({ baseAtk, off, on });
  }
});

test('死芒《复燃》仅随 SOC-X2/X3 出现开关，《回光黯淡》按潜能使用 140%/145% 档', () => {
  const id = 'char_450_necras';
  const operator = getOperatorById(id);
  const detail = (state, name) => describeTalents(id, computeOperatorPanel(operator, state.operator), {
    operator, skillRule: null, talentInputs: state.talentInputs ?? {},
  }).find(item => item.name === name);

  const x1 = selected(id, { moduleType: 'SOC-X', stage: 1, skill: 'sk1' });
  assert.deepEqual(detail(x1, '复燃').inputs, []);
  for (const [stage, percent] of [[2, 15], [3, 25]]) {
    const state = selected(id, { moduleType: 'SOC-X', stage, skill: 'sk1' });
    const key = 'char_450_necras:talent:1:killBuffActive';
    const offState = setTalentInput(state, key, false);
    const off = detail(offState, '复燃');
    assert.equal(off.status, 'conditional');
    assert.deepEqual(off.inputs.map(input => [input.key, input.type, input.label]), [
      [key, 'checkbox', '按击杀后 10 秒加攻已生效计入'],
    ]);
    const on = detail(state, '复燃');
    assert.equal(on.status, 'partial');
    assert.deepEqual(on.effects.map(effect => [effect.type, effect.mode, effect.value]), [['attack', 'directPct', percent / 100]]);
    assert.match(on.missing.join(''), /击杀后 10 秒加攻/);
    assert.doesNotMatch(on.missing.join(''), /未勾选/);
    const offResult = calculate(offState, { adapter: standardAdapter });
    const onResult = calculate(state, { adapter: standardAdapter });
    assert.ok(onResult.summary.finalAtk > offResult.summary.finalAtk);
  }

  const key = 'char_450_necras:talent:2:lowHpTarget';
  for (const [potential, scale] of [[1, 1.4], [2, 1.45]]) {
    let state = selected(id, { skill: 'sk1' });
    state = setPotentialSelection(state, potential);
    const offState = setTalentInput(state, key, false);
    const off = detail(offState, '回光黯淡');
    assert.equal(off.status, 'conditional');
    assert.deepEqual(off.inputs.map(input => [input.key, input.type]), [[key, 'checkbox']]);
    assert.ok(off.missing.some(note => note.includes('未勾选「按目标生命低于阈值计入」')));
    const onState = state;
    const on = detail(onState, '回光黯淡');
    assert.equal(on.status, 'partial');
    assert.deepEqual(on.effects.map(effect => [effect.type, effect.mode, effect.value]), [['damageScale', 'mult', scale]]);
    const offResult = calculate(offState, { adapter: standardAdapter });
    const onResult = calculate(onState, { adapter: standardAdapter });
    near(onResult.summary.finalDamage / offResult.summary.finalDamage, scale);
    assert.ok(!onResult.coverage.missing.some(note => note.includes('未勾选')));
  }
});

test('技能条件输入仅刷新声明字段，保留手调字段、跨技能键与撤销前旧状态', () => {
  const withManual = (state, patch) => ({ ...state, skill: { ...state.skill, ...patch } });
  const assertKept = (skill, fields) => {
    for (const [field, value] of Object.entries(fields)) assert.equal(skill[field], value, field);
  };

  const nearl = selected('char_1014_nearl2', { skill: 'sk3' });
  const nearlManual = { selfAtkPct: 37, attackScale: 1.75, hitsPerAttack: 2, windowDuration: 19, firstHit: 'immediate' };
  const nearlInput = withManual(nearl, nearlManual);
  const nearlBefore = structuredClone(nearlInput);
  const nearlOff = setTalentInput(nearlInput, 'char_1014_nearl2:skill:sk3:blockedBySelf', false);
  assert.equal(nearlOff.skill.damageType, 'physical');
  assertKept(nearlOff.skill, nearlManual);
  const nearlCross = setTalentInput(nearlInput, 'char_1014_nearl2:skill:sk2:blockedBySelf', false);
  assert.deepEqual(nearlCross.skill, nearlInput.skill);
  assert.deepEqual(nearlInput, nearlBefore);

  const s2 = selected('char_4182_oblvns', { skill: 'sk2' });
  const s2Manual = { attackScale: 1.23, flatDamage: 77, intervalAdd: 0.15, windowDuration: 14, selfDamageScale: 1.2, firstHit: 'immediate' };
  const s2Input = withManual(s2, { ...s2Manual, damageType: 'true', selfAtkPct: 99, selfAspd: 5, hitsPerAttack: 7 });
  const s2Before = structuredClone(s2Input);
  const s2Organ = setTalentInput(s2Input, 'char_4182_oblvns:skill:sk2:organ', true);
  assert.equal(s2Organ.skill.damageType, 'arts');
  assert.equal(s2Organ.skill.selfAtkPct, 0);
  assert.equal(s2Organ.skill.selfAspd, 140);
  assert.equal(s2Organ.skill.hitsPerAttack, 2);
  assertKept(s2Organ.skill, s2Manual);
  const s2Cross = setTalentInput(s2Input, 'char_4182_oblvns:skill:sk3:pianoHits', 1);
  assert.deepEqual(s2Cross.skill, s2Input.skill);
  assert.deepEqual(s2Input, s2Before);

  const s3 = selected('char_4182_oblvns', { skill: 'sk3' });
  const s3Manual = { damageType: 'elemental', selfAtkPct: 33, selfAspd: 22, intervalAdd: 0.4, windowDuration: 17, flatDamage: 55, firstHit: 'immediate' };
  const s3Input = withManual(s3, { ...s3Manual, hitsPerAttack: 6, attackScale: 1.55 });
  const s3Before = structuredClone(s3Input);
  const s3ZeroPiano = setTalentInput(s3Input, 'char_4182_oblvns:skill:sk3:pianoHits', 0);
  assert.deepEqual([s3ZeroPiano.skill.hitsPerAttack, s3ZeroPiano.skill.attackScale], [1, 0]);
  assertKept(s3ZeroPiano.skill, s3Manual);
  const s3Cross = setTalentInput(s3Input, 'char_4182_oblvns:skill:sk2:organ', true);
  assert.deepEqual(s3Cross.skill, s3Input.skill);
  assert.deepEqual(s3Input, s3Before);

  const oxi = selected('char_4247_oxi', { skill: 'sk3' });
  const oxiManual = { selfAtkPct: 37, selfAspd: 12, attackScale: 1.6, hitsPerAttack: 2, windowDuration: 30, flatDamage: 9, firstHit: 'immediate' };
  const oxiInput = withManual(oxi, oxiManual);
  const oxiBefore = structuredClone(oxiInput);
  const oxiBurst = setTalentInput(oxiInput, 'char_4247_oxi:skill:sk3:burningBurst', true);
  assert.equal(oxiBurst.skill.damageType, 'elemental');
  assertKept(oxiBurst.skill, oxiManual);
  const oxiCross = setTalentInput(oxiInput, 'char_4247_oxi:skill:sk2:maxStacks', false);
  assert.deepEqual(oxiCross.skill, oxiInput.skill);
  assert.deepEqual(oxiInput, oxiBefore);
});

test('默认满收益也覆盖自动天赋、满蓄力、转置能量和停攻增伤', () => {
  const veil = getOperatorById('char_4145_ulpia');
  let veilState = selected('char_4145_ulpia', { skill: 'sk2' });
  const layersKey = 'char_4145_ulpia:talent:2:layers';
  veilState = setTalentInput(veilState, layersKey, 1);
  const veilPanel = computeOperatorPanel(veil, veilState.operator);
  const veilRule = skillRule(veil, getSkill(veil, 'sk2'), 10);
  const veilTalent = describeTalents(veil.id, veilPanel, {
    operator: veil, skillRule: veilRule, talentInputs: veilState.talentInputs,
  }).find(item => item.name === '血脉的哺养');
  assert.deepEqual(veilTalent.effects.map(effect => [effect.type, effect.mode, effect.value]), [['attack', 'directAdd', 60]]);
  const veilResult = calculate(veilState, { adapter: standardAdapter });
  near(veilResult.summary.finalAtk, (veilPanel.baseAtk + 60) * (1 + veilState.skill.selfAtkPct / 100));

  const leizi = getOperatorById('char_1043_leizi2');
  let leiziState = selected('char_1043_leizi2', { skill: 'sk2' });
  assert.deepEqual(describeSkillAssumptions(leizi, getSkill(leizi, 'sk2'), leiziState)
    .map(input => [input.key, input.checked]), [
    ['char_1043_leizi2:skill:sk2:maxStacks', true],
    ['char_1043_leizi2:skill:sk2:fullCharge', true],
  ]);
  let result = calculate(leiziState, { adapter: standardAdapter });
  near(result.summary.attackScale, 1.5 * 1.07);
  near(result.summary.finalAtk, 2145);
  leiziState = setTalentInput(leiziState, 'char_1043_leizi2:skill:sk2:fullCharge', false);
  result = calculate(leiziState, { adapter: standardAdapter });
  near(result.summary.finalAtk, 1365);
  assert.ok(result.coverage.missing.some(note => note.includes('未勾选「按满蓄力 +200% 计入」')));

  const veen = getOperatorById('char_4226_veen');
  let veenState = selected('char_4226_veen', { skill: 'sk2' });
  const veenPanel = computeOperatorPanel(veen, veenState.operator);
  const veenRule = skillRule(veen, getSkill(veen, 'sk2'), 10);
  let detail = describeTalents(veen.id, veenPanel, {
    operator: veen, skillRule: veenRule, talentInputs: veenState.talentInputs,
  }).find(item => item.name === '“在挥刀之前”');
  assert.deepEqual(detail.effects.map(effect => [effect.type, effect.value]), [['attack', 0.1]]);
  veenState = setTalentInput(veenState, 'char_4226_veen:talent:1:hasEnergy', false);
  detail = describeTalents(veen.id, veenPanel, {
    operator: veen, skillRule: veenRule, talentInputs: veenState.talentInputs,
  }).find(item => item.name === '“在挥刀之前”');
  assert.deepEqual(detail.effects.map(effect => [effect.type, effect.value]), [['aspd', 15]]);

  const oxi = getOperatorById('char_4247_oxi');
  let oxiState = selected('char_4247_oxi', { skill: 'sk2' });
  const oxiPanel = computeOperatorPanel(oxi, oxiState.operator);
  const oxiRule = skillRule(oxi, getSkill(oxi, 'sk2'), 10);
  detail = describeTalents(oxi.id, oxiPanel, {
    operator: oxi, skillRule: oxiRule, talentInputs: oxiState.talentInputs,
  }).find(item => item.name === '绝不妥协');
  assert.deepEqual(detail.effects.map(effect => [effect.type, effect.skillDamageType, effect.value]), [
    ['damageScale', 'arts', 1.15], ['damageScale', 'elemental', 1.15],
  ]);
  oxiState = setTalentInput(oxiState, 'char_4247_oxi:talent:1:idleRamp', false);
  detail = describeTalents(oxi.id, oxiPanel, {
    operator: oxi, skillRule: oxiRule, talentInputs: oxiState.talentInputs,
  }).find(item => item.name === '绝不妥协');
  assert.deepEqual(detail.effects, []);
  assert.match(detail.missing.join(''), /未勾选「按停攻后的满档增伤计入」/);
});
