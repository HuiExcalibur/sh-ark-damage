import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRTS_OPERATORS, computeOperatorPanel, getOperatorById, getModule, getSkill,
} from '../src/runtime/data/prts-dataset.js';
import { describeTalents } from '../src/runtime/mechanics/passives.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
import { renderTalentCard } from '../src/runtime/ui/controls.js';
import {
  createInitialState, normalizeState, setModuleSelection, setModuleStageSelection, setOperatorSelection,
  setPotentialSelection, setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const byName = (name) => {
  const operator = PRTS_OPERATORS.find((item) => item.name === name);
  assert.ok(operator, name);
  return operator;
};

function selected(name, { moduleType, stage = 1, potential, skill = 'sk1' } = {}) {
  const operator = getOperatorById(byName(name).id);
  let state = setSkillLevelSelection(setSkillSelection(setOperatorSelection(createInitialState(), operator.id), skill), 10);
  if (moduleType) {
    const module = operator.modules.find((item) => item.type === moduleType);
    assert.ok(module, `${name} ${moduleType}`);
    state = setModuleStageSelection(setModuleSelection(state, module.id), stage);
  }
  if (potential) state = setPotentialSelection(state, potential);
  return [operator, state];
}

function talent(operator, state, name) {
  const panel = computeOperatorPanel(operator, state.operator);
  return describeTalents(operator.id, panel, {
    talentInputs: state.talentInputs,
    skillId: state.skill.id,
    skillRule: skillRule(operator, getSkill(operator, state.skill.id), state.skill.level),
  }).find((item) => item.name === name);
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('6★ 单目标条件天赋：默认满收益、可关闭，且数值按定义落到正确效果类型', () => {
  const cases = [
    ['迷迭香', '感知稳定', 'attack', 'directPct', 0.08, false, null],
    ['号角', '血战', 'aspd', 'add', 18, false, null],
    ['黑键', '强弱法', 'attackScale', 'mult', 1.35, false, null],
    ['Mon3tr', '战术协同', 'aspd', 'add', 20, false, null],
    ['焰狐龙梓兰', '翔虫机动', 'attack', 'directPct', 0.15, false, null],
    ['缇缇', '勇气的报偿', 'aspd', 'add', 20, false, null],
    ['W', '落井下石', 'fragile', 'namedMax', 0.18, false, null],
    ['可露希尔', '极限调度', 'attack', 'directPct', 0.04, null, null],
    ['新约能天使', '铳弹协约', 'attack', 'directPct', 0.18, false, 0.09],
    ['予愿安洁莉娜', '天穹间的舞步', 'attack', 'directPct', 0.13, false, null],
    ['蕾缪安', '跨境追缉许可', 'fragile', 'namedMax', 0.15, false, null],
    ['缄默德克萨斯', '德克萨斯传统', 'attack', 'directPct', 0.2, null, null],
    ['怒潮凛冬', '万众巨潮', 'attack', 'directPct', 0.28, null, null],
  ];
  for (const [name, talentName, type, mode, value, checkbox, offValue] of cases) {
    const [operator, state] = selected(name);
    const detail = talent(operator, state, talentName);
    assert.ok(detail, `${name} ${talentName}`);
    const effect = detail.effects.find((item) => item.type === type && item.mode === mode);
    assert.ok(effect, `${name} ${talentName}`);
    close(effect.value, value);
    if (checkbox === null) {
      assert.equal(detail.inputs.length, 0);
      continue;
    }
    assert.equal(detail.inputs.length, 1, `${name} ${talentName} input`);
    assert.equal(detail.inputs[0].checked, true);
    const off = setTalentInput(state, detail.inputs[0].key, checkbox);
    const offDetail = talent(operator, off, talentName);
    if (offValue === null) assert.equal(offDetail.effects.length, 0, `${name} off`);
    else close(offDetail.effects.find((item) => item.type === type && item.mode === mode).value, offValue);
  }
});

test('6★ 单目标层数/模组/潜能档位：按当前版本取上限和生效数值', () => {
  const [xiangzi, base] = selected('丰川祥子');
  const at = (state) => talent(xiangzi, state, '颂乐音符');
  const baseDetail = at(base);
  assert.deepEqual(baseDetail.effects.map((item) => [item.type, item.mode, item.value]), [
    ['defPen', 'pct', 0.3],
    ['resPen', 'pct', 0.2],
  ]);
  const key = baseDetail.inputs[0].key;
  assert.equal(at(setTalentInput(base, key, 0)).effects.length, 0);
  const four = at(setTalentInput(base, key, 4));
  close(four.effects[0].value, 0.12);
  close(four.effects[1].value, 0.08);

  const [, y2] = selected('丰川祥子', { moduleType: 'LOR-Y', stage: 2 });
  const y2Detail = at(y2);
  assert.equal(y2Detail.inputs[0].max, 12);
  close(y2Detail.effects[0].value, 0.48);
  close(y2Detail.effects[1].value, 0.24);

  const horn = getOperatorById(byName('号角').id);
  const [, hornY2] = selected('号角', { moduleType: 'FOR-Y', stage: 2 });
  const hornDetail = talent(horn, hornY2, '血战');
  assert.equal(hornDetail.effects[0].value, 20);
  const hornOff = talent(horn, setTalentInput(hornY2, 'char_4039_horn:talent:2:revived', false), '血战');
  assert.equal(hornOff.effects[0].value, 5);

  const [, hornY2Pot5] = selected('号角', { moduleType: 'FOR-Y', stage: 2, potential: 5 });
  close(talent(horn, hornY2Pot5, '血战').effects[0].value, 23);

  const [, blackX3] = selected('黑键', { moduleType: 'MSC-X', stage: 3 });
  close(talent(getOperatorById(byName('黑键').id), blackX3, '强弱法').effects[0].value, 1.43);
  const [, wX3] = selected('W', { moduleType: 'ART-X', stage: 3, potential: 5 });
  close(talent(getOperatorById(byName('W').id), wX3, '落井下石').effects[0].value, 0.27);
  const [, closurX3] = selected('可露希尔', { moduleType: 'TAC-X', stage: 3 });
  close(talent(getOperatorById(byName('可露希尔').id), closurX3, '极限调度').effects[0].value, 0.08);
});

test('6★ 蕾缪安：目标通缉来自拉特兰，按自身 override 与潜能/模组档取值', () => {
  const lemuen = getOperatorById(byName('蕾缪安').id);
  const cases = [
    [undefined, 1, 0.15],
    ['DEA-X', 1, 0.25],
    ['DEA-X', 5, 0.28],
  ];
  for (const [moduleType, potential, expected] of cases) {
    const [, state] = selected('蕾缪安', { moduleType, stage: moduleType ? 2 : undefined, potential });
    close(talent(lemuen, state, '跨境追缉许可').effects[0].value, expected);
  }
  const [, x3p5] = selected('蕾缪安', { moduleType: 'DEA-X', stage: 3, potential: 5 });
  close(talent(lemuen, x3p5, '跨境追缉许可').effects[0].value, 0.35);
  const [, x3] = selected('蕾缪安', { moduleType: 'DEA-X', stage: 3 });
  const detail = talent(lemuen, x3, '跨境追缉许可');
  assert.equal(detail.effects[0].type, 'fragile');
  assert.equal(detail.effects[0].scope, 'all');
  close(detail.effects[0].value, 0.32);
  assert.equal(talent(lemuen, setTalentInput(x3, detail.inputs[0].key, false), '跨境追缉许可').effects.length, 0);
});

test('6★ 互斥状态：深海友方与单敌档按选择替换，不把多档相加', () => {
  const [skadi, base] = selected('浊心斯卡蒂');
  const skadiDetail = talent(skadi, base, '捕食习性');
  assert.deepEqual(skadiDetail.inputs[0].options.map((option) => option.value), ['none', 'ally', 'deepSea']);
  assert.equal(skadiDetail.inputs[0].value, 'deepSea');
  assert.equal(skadiDetail.effects[0].value, 0.15);
  const key = skadiDetail.inputs[0].key;
  assert.equal(talent(skadi, setTalentInput(base, key, 'ally'), '捕食习性').effects[0].value, 0.06);
  assert.equal(talent(skadi, setTalentInput(base, key, 'none'), '捕食习性').effects.length, 0);
  const [, y2p5] = selected('浊心斯卡蒂', { moduleType: 'BAR-Y', stage: 2, potential: 5 });
  assert.equal(talent(skadi, y2p5, '捕食习性').effects[0].value, 0.18);
  assert.equal(talent(skadi, setTalentInput(y2p5, key, 'ally'), '捕食习性').effects[0].value, 0.11);

  const [laoli, laoliState] = selected('老鲤');
  const laoliDetail = talent(laoli, laoliState, '和气生财');
  assert.deepEqual(laoliDetail.inputs[0].options.map((option) => option.value), ['none', 'blocking', 'single']);
  assert.equal(laoliDetail.inputs[0].value, 'single');
  assert.equal(laoliDetail.effects[0].value, 28);
  assert.equal(talent(laoli, setTalentInput(laoliState, laoliDetail.inputs[0].key, 'blocking'), '和气生财').effects[0].value, 14);
  assert.equal(talent(laoli, setTalentInput(laoliState, laoliDetail.inputs[0].key, 'none'), '和气生财').effects.length, 0);
});

test('6★ 灵知坚冰：寒冷/冻结替换档，集成战略模组不伪套标准档', () => {
  const [gnosis, state] = selected('灵知');
  const detail = talent(gnosis, state, '坚冰');
  assert.deepEqual(detail.inputs[0].options.map((option) => option.value), ['none', 'cold', 'frozen']);
  assert.equal(detail.inputs[0].value, 'frozen');
  assert.equal(detail.effects[0].type, 'fragile');
  assert.equal(detail.effects[0].scope, 'all');
  close(detail.effects[0].value, 0.5);
  const key = detail.inputs[0].key;
  close(talent(gnosis, setTalentInput(state, key, 'cold'), '坚冰').effects[0].value, 0.25);
  assert.equal(talent(gnosis, setTalentInput(state, key, 'none'), '坚冰').effects.length, 0);
  const [, x3] = selected('灵知', { moduleType: 'UMD-X', stage: 3 });
  close(talent(gnosis, x3, '坚冰').effects[0].value, 0.6);
  const [, isw] = selected('灵知', { moduleType: 'ISW-α', stage: 3 });
  const iswDetail = talent(gnosis, isw, '坚冰');
  assert.equal(iswDetail.effects.length, 0);
  assert.equal(iswDetail.included, false);
});

test('互斥状态输入可保存、分享，并由网页渲染为下拉框', () => {
  const [skadi, state] = selected('浊心斯卡蒂');
  const key = talent(skadi, state, '捕食习性').inputs[0].key;
  const changed = setTalentInput(state, key, 'ally');
  assert.equal(normalizeState(changed).talentInputs[key], 'ally');
  const html = renderTalentCard(changed);
  assert.match(html, new RegExp(`data-talent-select="${key}"`));
  assert.match(html, /<option value="ally" selected>/);
});

test('6★ 黍：三个队伍条件按组合一次性计算，Y 模组额外攻击只在满足两项以上时计入', () => {
  const [shu, state] = selected('黍');
  const detail = talent(shu, state, '天有四时');
  const key = detail.inputs[0].key;
  assert.equal(detail.inputs[0].value, 'hsf');
  assert.deepEqual(detail.effects.map((effect) => [effect.type, effect.mode, effect.value]), [
    ['aspd', 'add', 12], ['attack', 'directPct', 0.12],
  ]);
  const at = (choice, moduleType, stage = 1) => {
    const [, next] = moduleType ? selected('黍', { moduleType, stage }) : selected('黍');
    return talent(shu, setTalentInput(next, key, choice), '天有四时');
  };
  const same = at('s');
  assert.deepEqual(same.effects.map((effect) => [effect.type, effect.value]), [['aspd', 12]]);
  const four = at('f');
  assert.deepEqual(four.effects.map((effect) => [effect.type, effect.value]), [['attack', 0.12]]);
  assert.equal(at('h').effects.length, 0);
  assert.equal(at('none').effects.length, 0);
  const y2Pair = at('hs', 'GUA-Y', 2);
  assert.deepEqual(y2Pair.effects.map((effect) => [effect.type, effect.value]), [
    ['aspd', 14], ['attack', 0.03],
  ]);
  const y3All = at('hsf', 'GUA-Y', 3);
  assert.deepEqual(y3All.effects.map((effect) => [effect.type, effect.value]), [
    ['aspd', 16], ['attack', 0.16], ['attack', 0.05],
  ]);
});

test('6★ 贝洛内：防御削减按层数、低生命倍率独立开关，按潜能与模组取档', () => {
  const berenice = getOperatorById(byName('贝洛内').id);
  const [, base] = selected('贝洛内');
  const detail = talent(berenice, base, '家族手段');
  assert.equal(detail.inputs.length, 2);
  const stacksKey = detail.inputs.find((input) => input.type === 'number').key;
  const lowKey = detail.inputs.find((input) => input.type === 'checkbox').key;
  const defense = detail.effects.find((effect) => effect.type === 'defense');
  const low = detail.effects.find((effect) => effect.type === 'damageScale');
  close(defense.value, 0.35);
  close(low.value, 1.28);
  assert.equal(talent(berenice, setTalentInput(base, stacksKey, 0), '家族手段').effects.some((effect) => effect.type === 'defense'), false);
  assert.equal(talent(berenice, setTalentInput(base, lowKey, false), '家族手段').effects.some((effect) => effect.type === 'damageScale'), false);
  const [, y3p5] = selected('贝洛内', { moduleType: 'FGT-Y', stage: 3, potential: 5 });
  const strongest = talent(berenice, y3p5, '家族手段');
  close(strongest.effects.find((effect) => effect.type === 'defense').value, 0.4);
  close(strongest.effects.find((effect) => effect.type === 'damageScale').value, 1.5);
});

test('6★ 溯光星源：层数攻速按版本封顶，Y3 满层额外攻击力只在达到上限时计入', () => {
  const [halo, state] = selected('溯光星源');
  const detail = talent(halo, state, '数据建模');
  const key = detail.inputs[0].key;
  assert.equal(detail.inputs[0].type, 'number');
  assert.equal(detail.inputs[0].max, 18);
  assert.deepEqual(detail.effects.map((effect) => [effect.type, effect.value]), [['aspd', 18]]);
  assert.deepEqual(talent(halo, setTalentInput(state, key, 10), '数据建模').effects.map((effect) => [effect.type, effect.value]), [['aspd', 10]]);
  assert.equal(talent(halo, setTalentInput(state, key, 0), '数据建模').effects.length, 0);

  const [, y2] = selected('溯光星源', { moduleType: 'DEC-Y', stage: 2 });
  const y2Detail = talent(halo, y2, '数据建模');
  assert.equal(y2Detail.inputs[0].max, 23);
  assert.deepEqual(y2Detail.effects.map((effect) => [effect.type, effect.value]), [['aspd', 23]]);

  const [, y3] = selected('溯光星源', { moduleType: 'DEC-Y', stage: 3 });
  const y3Detail = talent(halo, y3, '数据建模');
  assert.equal(y3Detail.inputs[0].max, 25);
  assert.deepEqual(y3Detail.effects.map((effect) => [effect.type, effect.value]), [['aspd', 25], ['attack', 0.12]]);
  const below = talent(halo, setTalentInput(y3, key, 24), '数据建模');
  assert.deepEqual(below.effects.map((effect) => [effect.type, effect.value]), [['aspd', 24]]);
  assert.ok(below.missing.some((note) => note.includes('上限')));
});
