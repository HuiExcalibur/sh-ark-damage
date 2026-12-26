import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRTS_OPERATORS, getSkill } from '../src/runtime/data/prts-dataset.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setModuleSelection, setModuleStageSelection, setTalentInput } from '../src/runtime/state/defaults.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { encodeState, decodeState } from '../src/runtime/application/share.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { renderQuickCard, renderSkillCard } from '../src/runtime/ui/controls.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import { shareCardData } from '../src/runtime/ui/share-image.js';

setConditionDefaultMode('full');

const roster = PRTS_OPERATORS.filter(operator => operator.stars === 6);
const select = operator => setSkillSelection(setOperatorSelection(createInitialState(), operator.id), 'normal');
const normal = name => select(roster.find(operator => operator.name === name));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('六星普攻全部模组阶位分享往返不改变伤害或选择', () => {
  let checked = 0;
  for (const operator of roster) {
    const base = select(operator);
    for (const module of [null, ...operator.modules]) {
      for (let stage = 1; stage <= (module?.stages.length ?? 1); stage++) {
        const state = module ? setModuleStageSelection(setModuleSelection(base, module.id), stage) : base;
        const restored = decodeState(encodeState(state));
        assert.equal(restored?.skill.id, 'normal', operator.name);
        assert.deepEqual(restored.operator, state.operator);
        assert.equal(calculate(restored).summary?.roundDamage, calculate(state).summary?.roundDamage, operator.name);
        checked++;
      }
    }
  }
  assert.equal(checked, 913);
});

test('快速和高级选择、分享卡按剑豪一轮合计，不提示切到不存在的普攻窗口', () => {
  const state = normal('陈');
  const result = calculate(state, { adapter: standardAdapter });
  const quick = renderQuickCard(state, standardAdapter, result);
  const advanced = renderSkillCard(state, {});
  for (const html of [quick, advanced]) assert.match(html, /value="normal" selected>普通攻击/);
  assert.doesNotMatch(quick, /id="quick-output"/);
  assert.doesNotMatch(quick, /hero-number/);
  const panel = renderResultPanel(result, state, standardAdapter);
  assert.match(panel, /<span class="hero-label">一次普攻合计<\/span>/);
  const heroNumber = panel.match(/<div class="hero-number">([^<]*)<span class="hero-unit">伤害<\/span><\/div>/);
  assert.ok(heroNumber, '共用结果面板应显示主数值');
  assert.equal(Number(heroNumber[1].replaceAll(',', '')), result.summary.roundDamage);
  assert.doesNotMatch(panel, /切回「技能窗口 DPS」/);
  const card = shareCardData({ state, result, adapter: standardAdapter, versions: {} });
  assert.equal(card.label, '一次普攻合计');
  assert.equal(Number(card.value.replaceAll(',', '')), result.summary.roundDamage);
});

test('六星普攻与 426 个技能分离，治疗与不攻击均无对敌主击', () => {
  assert.equal(roster.length, 142);
  for (const operator of roster) {
    assert.equal(operator.skills.length, 3);
    const state = select(operator);
    assert.equal(state.skill.id, 'normal', operator.name);
    const result = calculate(state);
    const kind = getSkill(operator, 'normal').normal.kind;
    if (kind === 'damage') {
      assert.ok(result.summary?.roundDamage > 0, `${operator.name}: ${result.coverage.reason}`);
      assert.equal(result.summary.castRounds, undefined);
      assert.equal(result.summary.measure, 'hit');
    } else {
      assert.equal(result.coverage.status, 'zero', operator.name);
      assert.equal(result.summary, null);
    }
  }
  for (const name of ['闪灵', '凯尔希', 'Mon3tr']) assert.match(calculate(normal(name)).coverage.reason, /治疗/);
  for (const name of ['林', '玛恩纳', '浊心斯卡蒂']) assert.match(calculate(normal(name)).coverage.reason, /不攻击/);
});

test('切换普攻清除技能强化，剑豪两次扣防，术战者与咒愈师用法术', () => {
  const state = normal('陈');
  assert.equal(state.skill.hitsPerAttack, 2);
  const { summary: metrics } = calculate({ ...state, enemy: { ...state.enemy, defense: 100 } });
  close(metrics.roundDamage, (metrics.finalAtk - 100) * 2);
  for (const name of ['史尔特尔', '焰影苇草', '淬羽赫默']) assert.equal(normal(name).skill.damageType, 'arts');
  assert.equal(normal('斩业星熊').skill.damageType, 'physical');
  assert.ok(calculate(normal('风笛')).summary.proc);
  assert.ok(!calculate(normal('新约能天使')).executions?.some(item => item.id === 'angel2-radio-bombard'));
  const base = normal('维什戴尔');
  assert.equal(base.skill.selfAtkPct, 0);
  assert.equal(base.skill.attackScale, 1);
  const result = calculate(base);
  assert.equal(result.executions[1].expectedCount, 1);
  close(result.executions[2].expectedCount, 0.15);
  assert.equal(calculate(setModuleSelection(base, 'mod1')).executions[1].expectedCount, 2);
  assert.equal(setSkillSelection(base, 'sk3').skill.level, 10);
  assert.equal(decodeState(encodeState(base)).skill.id, 'normal');
});

test('散射手前排开关与模组替换，非技能倍率不残留', () => {
  const base = normal('假日威龙陈');
  const off = setTalentInput(base, `${base.operator.id}:skill:normal:trait`, false);
  const ratio = state => {
    const { summary: metrics } = calculate({ ...state, enemy: { ...state.enemy, defense: 0 } });
    return metrics.finalDamage / metrics.finalAtk;
  };
  close(ratio(base), 1.5);
  close(ratio(off), 1);
  close(ratio(setModuleSelection(base, 'mod1')), 1.6);
});
