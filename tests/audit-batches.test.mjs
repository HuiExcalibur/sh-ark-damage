import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRTS_OPERATORS, computeOperatorPanel, getOperatorById, getSkill,
} from '../src/runtime/data/prts-dataset.js';
import { TALENT_RULES } from '../src/runtime/data/passives.generated.js';
import {
  describeModuleAssumptions, describeTalents, resolveIntrinsics,
} from '../src/runtime/mechanics/passives.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setPotentialSelection, setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const byName = name => {
  const operator = PRTS_OPERATORS.find(item => item.name === name);
  assert.ok(operator, name);
  return operator;
};

function selected(operatorId, { moduleType, stage = 1, potential, skill = 'sk1' } = {}) {
  const operator = getOperatorById(operatorId);
  let state = setOperatorSelection(createInitialState(), operatorId);
  if (moduleType) {
    const module = operator.modules.find(item => item.type === moduleType);
    assert.ok(module, `${operator.name} ${moduleType}`);
    state = setModuleStageSelection(setModuleSelection(state, module.id), stage);
  }
  if (potential) state = setPotentialSelection(state, potential);
  if (skill) state = setSkillLevelSelection(setSkillSelection(state, skill), 10);
  return state;
}

const talent = (state, operator, name) => describeTalents(operator.id, computeOperatorPanel(operator, state.operator), {
  talentInputs: state.talentInputs, skillId: state.skill.id,
  skillRule: skillRule(operator, getSkill(operator, state.skill.id), state.skill.level),
}).find(item => item.name === name);

test('批1：15 个现有模板天赋均已注册，默认满收益并可按条件关闭', () => {
  const cases = [
    ['孑', '解剖高手', 'attackScale', 'mult', 1.45],
    ['瑕光', '仁慈', 'attackScale', 'mult', 1.4],
    ['闪击', '持盾射击', 'attackScale', 'mult', 1.6],
    ['羽毛笔', '渐入佳境', 'aspd', 'add', 36],
    ['令', '随付笺咏醉屠苏', 'attack', 'directPct', 0.15],
    ['星源', '科研热忱', 'aspd', 'add', 20],
    ['晓歌', '万全', 'attack', 'directPct', 0.12],
    ['缄默德克萨斯', '德克萨斯剑术', 'aspd', 'add', 8],
    ['谜图', '序列', 'attackScale', 'mult', 1.2],
    ['琳琅诗怀雅', '大买家', 'attack', 'directPct', 0.32],
    ['阿罗玛', '起泡性能测试', 'attackScale', 'mult', 1.1],
    ['维娜·维多利亚', '诸王的叹息', 'attack', 'directPct', 0.4],
    ['云迹', '低空乱流', 'attackScale', 'mult', 1.1],
  ];
  for (const [name, talentName, type, mode, value] of cases) {
    const operator = byName(name);
    const state = selected(operator.id);
    const detail = talent(state, operator, talentName);
    assert.ok(detail, `${name} ${talentName}`);
    const effect = detail.effects.find(item => item.type === type && item.mode === mode);
    assert.ok(effect, `${name} ${talentName}`);
    assert.ok(Math.abs(effect.value - value) < 1e-9, `${name} ${talentName}`);
  }

  const shuangye = byName('晓歌');
  const on = selected(shuangye.id);
  assert.equal(talent(on, shuangye, '万全').effects.some(item => item.type === 'attack'), true);
  const off = setTalentInput(on, 'char_497_ctable:talent:1:blocking', false);
  const offDetail = talent(off, shuangye, '万全');
  assert.equal(offDetail.effects.some(item => item.type === 'attack'), false);
  assert.equal(offDetail.effects.find(item => item.type === 'aspd')?.value, 12);

  const feather = selected(byName('羽毛笔').id);
  assert.equal(talent(feather, byName('羽毛笔'), '渐入佳境').effects[0].value, 36);
  const zero = talent(setTalentInput(feather, 'char_421_crow:talent:1:layers', 0), byName('羽毛笔'), '渐入佳境');
  assert.equal(zero.effects.length, 0);
  assert.ok(zero.missing.some(note => note.includes('为 0')));
});

test('批1：阿的伤害分支按概率期望接入技能 1，槐琥只在 X 模组生效', () => {
  const a = byName('阿');
  const ar = TALENT_RULES.get(a.id).find(rule => rule.name === '混合药物射击');
  assert.equal(ar.template, 'talent.attack-proc');
  assert.deepEqual(ar.base, [[0.25, 1.5]]);
  assert.deepEqual(ar['GEE-X:2'], [[0.4, 1.6]]);
  assert.deepEqual(ar['GEE-X:3'], [[0.475, 1.65]]);
  const result = calculate(selected(a.id), { adapter: standardAdapter });
  assert.ok(Math.abs(result.summary.proc.chance - 0.25) < 1e-9);
  assert.ok(Math.abs(result.summary.proc.scale - 1.5) < 1e-9);

  const waai = byName('槐琥');
  const noModule = selected(waai.id);
  assert.equal(talent(noModule, waai, '除害杂役').effects.length, 0);
  const withModule = selected(waai.id, { moduleType: 'EXE-X', stage: 3 });
  const effect = talent(withModule, waai, '除害杂役').effects.find(item => item.type === 'damageScale');
  assert.deepEqual([effect.mode, effect.skillDamageType], ['mult', 'physical']);
  assert.ok(Math.abs(effect.value - 1.14) < 1e-9);
});

test('批2：坚忍天赋按已损失生命线性计算并封顶，0 和保守默认不计收益', () => {
  const helage = byName('赫拉格');
  const key = 'char_188_helage:talent:1:lostHpPercent';
  const state = selected(helage.id);
  const valueAt = input => talent(input, helage, '月盈星亏').effects[0]?.value ?? 0;
  assert.equal(valueAt(state), 100);
  assert.equal(valueAt(setTalentInput(state, key, 0)), 0);
  assert.equal(valueAt(setTalentInput(state, key, 35)), 50);
  assert.equal(valueAt(setTalentInput(state, key, 70)), 100);
  assert.equal(valueAt(setTalentInput(state, key, 100)), 100);
  assert.equal(valueAt(setTalentInput(state, key, false)), 0);
});

test('批2：坚忍模板覆盖潜能和模组档位，星熊满层额外加攻只按门槛生效', () => {
  const helage = byName('赫拉格');
  const x2 = selected(helage.id, { moduleType: 'SBL-X', stage: 2 });
  const x3 = selected(helage.id, { moduleType: 'SBL-X', stage: 3 });
  const key = 'char_188_helage:talent:1:lostHpPercent';
  assert.equal(talent(setTalentInput(x2, key, 60), helage, '月盈星亏').effects[0].value, 120);
  assert.equal(talent(setTalentInput(x3, key, 50), helage, '月盈星亏').effects[0].value, 130);

  const morgan = byName('摩根');
  const base = talent(selected(morgan.id), morgan, '沸血先锋').effects[0];
  assert.deepEqual([base.type, base.mode, base.value], ['attack', 'directPct', 0.5]);
  const p5x3 = talent(selected(morgan.id, { potential: 5, moduleType: 'DRE-X', stage: 3 }), morgan, '沸血先锋').effects[0];
  assert.equal(p5x3.value, 0.6);

  const hsgma = byName('斩业星熊');
  const starKey = 'char_1044_hsgma2:talent:2:lostHpPercent';
  const ast2 = selected(hsgma.id, { moduleType: 'AST-X', stage: 2 });
  const starAtThreshold = talent(setTalentInput(ast2, starKey, 60), hsgma, '鬼之架势').effects[0];
  assert.ok(Math.abs(starAtThreshold.value - 0.45) < 1e-9);
  const under = talent(setTalentInput(ast2, starKey, 59), hsgma, '鬼之架势').effects[0];
  assert.ok(Math.abs(under.value - 0.35 * 59 / 60) < 1e-9);
});

test('批4：四类模组共 12 个实例默认满收益，关闭后移除对应效果', () => {
  const cases = [
    ['AFT-Y', 'arts', 'char_274_astesi', 'char_333_sidero', 'char_350_surtr', 'char_4098_vvana'],
    ['AFT-Y', 'all', 'char_1019_siege2'],
    ['LOR-Y', 'aspd', 'char_194_leto', 'char_271_spikes', 'char_4067_lolxh', 'char_4082_qiubai', 'char_4182_oblvns'],
    ['INC-Y', 'damageScale', 'char_1020_reed2'],
    ['RIT-Y', 'elemental', 'char_245_cello'],
  ];
  let count = 0;
  for (const [moduleType, kind, ...ids] of cases) {
    for (const id of ids) {
      const operator = getOperatorById(id);
      const state = selected(id, { moduleType });
      const panel = computeOperatorPanel(operator, state.operator);
      const inputs = describeModuleAssumptions(id, panel, { talentInputs: {}, skillId: state.skill.id });
      assert.equal(inputs.length, 1, `${operator.name} ${moduleType}`);
      assert.equal(inputs[0].checked, true);
      const on = resolveIntrinsics(id, panel, { talentInputs: {}, skillId: state.skill.id });
      assert.ok(on.effects.some(effect => effect.source.startsWith('模组')
        && (kind === 'arts' || kind === 'elemental' || kind === 'all'
          ? effect.type === 'fragile' && effect.scope === kind
          : kind === 'aspd' ? effect.type === 'aspd' && effect.value === 12 : effect.type === 'damageScale' && effect.value === 1.1)));
      const offState = setTalentInput(state, inputs[0].key, false);
      const off = resolveIntrinsics(id, panel, { talentInputs: offState.talentInputs, skillId: state.skill.id });
      const effectType = ['arts', 'elemental', 'all'].includes(kind) ? 'fragile' : kind;
      assert.equal(off.effects.some(effect => effect.source.startsWith('模组') && effect.type === effectType), false);
      assert.ok(off.missing.some(note => note.includes(`未勾选「${inputs[0].label}」`)), operator.name);
      count += 1;
    }
  }
  assert.equal(count, 12);
  const vite = selected('char_1019_siege2', { moduleType: 'AFT-Y' });
  const vitePanel = computeOperatorPanel(getOperatorById('char_1019_siege2'), vite.operator);
  const viteEffect = resolveIntrinsics('char_1019_siege2', vitePanel, { talentInputs: {} })
    .effects.find(effect => effect.type === 'fragile' && effect.source.startsWith('模组'));
  assert.deepEqual([viteEffect.scope, viteEffect.value], ['all', 0.1]);
});
