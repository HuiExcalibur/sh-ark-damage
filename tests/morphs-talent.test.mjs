import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeOperatorPanel, getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { describeTalents } from '../src/runtime/mechanics/passives.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { renderTalentCard } from '../src/runtime/ui/controls.js';
import {
  createInitialState, setModuleSelection, setModuleStageSelection, setOperatorSelection, setPotentialSelection,
  setSkillLevelSelection, setSkillSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

const id = 'char_4152_morphs';
const key = 'char_4152_morphs:talent:2:maxDanceLayers';
const talentName = '碰碰撞圆舞曲';
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

function morphsState({ potential = 1, module = null, stage = 1 } = {}) {
  let state = setOperatorSelection(createInitialState(), id);
  state = setSkillSelection(state, 'sk3');
  state = setSkillLevelSelection(state, 10);
  state = setPotentialSelection(state, potential);
  if (module) state = setModuleStageSelection(setModuleSelection(state, module.id), stage);
  return { ...state, enemy: { ...state.enemy, resistance: 30 } };
}

test('莫菲丝第二天赋提供满层法穿开关，默认关闭且不计入', () => {
  const op = getOperatorById(id);
  const state = morphsState();
  const panel = computeOperatorPanel(op, state.operator);
  let details = describeTalents(id, panel, { operator: op, skillRule: null, talentInputs: {} });
  assert.equal(details[0].status, 'unmodeled');
  const talent = details[1];
  assert.equal(talent.name, talentName);
  assert.equal(talent.status, 'conditional');
  assert.equal(talent.included, false);
  assert.deepEqual(talent.effects, []);
  assert.deepEqual(talent.inputs.map(input => [input.key, input.type, input.label]), [
    [key, 'checkbox', '按满层【圆舞曲】计入法穿'],
  ]);
  assert.match(talent.missing.join(''), /未勾选「按满层【圆舞曲】计入法穿」/);
  assert.match(talent.missing.join(''), /不含卡尔顿撞击伤害与召唤\/重生循环/);

  const html = renderTalentCard(state);
  assert.match(html, /data-talent-input="char_4152_morphs:talent:2:maxDanceLayers"/);
  assert.doesNotMatch(html, /data-talent-input="char_4152_morphs:talent:2:maxDanceLayers"[^>]*checked/);
  assert.match(html, /生效条件/);
  assert.match(html, /0\/2 已计入 · 其余列明原因/);
  assert.match(html, /未勾选「按满层【圆舞曲】计入法穿」，未计入「碰碰撞圆舞曲」/);

  const enabled = setTalentInput(state, key, true);
  details = describeTalents(id, panel, { operator: op, skillRule: null, talentInputs: enabled.talentInputs });
  assert.equal(details[1].status, 'partial');
  assert.equal(details[1].included, true);
  assert.deepEqual(details[1].effects.map(effect => [effect.type, effect.mode, effect.value]), [['resPen', 'flat', 12]]);
  assert.match(details[1].effects[0].source, /自身满层【圆舞曲】15 层/);
  const enabledHtml = renderTalentCard(enabled);
  assert.match(enabledHtml, /data-talent-input="char_4152_morphs:talent:2:maxDanceLayers"[^>]*checked/);
  assert.match(enabledHtml, /1\/2 已计入/);
});

test('莫菲丝法穿按零层或当前版本满层计算，随潜能与模组档位替换', () => {
  const op = getOperatorById(id);
  const module = op.modules.find(item => item.type === 'SOC-X');
  assert.ok(module);
  const cases = [
    { potential: 1, expected: 12 },
    { potential: 5, expected: 18 },
    { potential: 1, module, stage: 2, expected: 13.5 },
    { potential: 5, module, stage: 2, expected: 19.8 },
    { potential: 1, module, stage: 3, expected: 15 },
    { potential: 5, module, stage: 3, expected: 21.6 },
  ];
  for (const item of cases) {
    const state = morphsState(item);
    const off = calculate(state, { adapter: standardAdapter });
    const enabled = setTalentInput(state, key, true);
    const on = calculate(enabled, { adapter: standardAdapter });
    near(off.summary.resFlatPen ?? 0, 0);
    near(off.summary.effectiveRes, 30);
    near(on.summary.resFlatPen, item.expected);
    near(on.summary.effectiveRes, 30 - item.expected);
    near(on.summary.finalDamage, on.summary.basicDamage * (100 - on.summary.effectiveRes) / 100);
    near(on.summary.finalDamage, on.summary.basicDamage * (100 - 30 + item.expected) / 100);
    assert.match(off.coverage.missing.join(''), /未勾选「按满层【圆舞曲】计入法穿」/);
    const missing = on.coverage.missing.join('');
    assert.doesNotMatch(missing, /未勾选「按满层【圆舞曲】计入法穿」/);
    assert.match(missing, /仅计入满层/);
    assert.match(on.coverage.reason, /碰碰撞圆舞曲/);
    assert.equal(on.coverage.status, 'partial');
  }
});
