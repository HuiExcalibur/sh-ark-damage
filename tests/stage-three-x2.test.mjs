import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { SKILL_COVERAGE_DATA } from '../src/runtime/mechanics/special-cases.js';
import { renderQuickCard, renderSkillCard } from '../src/runtime/ui/controls.js';
import { SKILL_RULES, ZERO_RULES } from '../src/runtime/data/active-data.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const targets = [
  ["char_113_cqbw", "sk2", "W", "惊吓盒子"],
  ["char_4048_doroth", "sk1", "多萝西", "危险目标清除"],
  ["char_4048_doroth", "sk2", "多萝西", "流沙区域生成"],
  ["char_4048_doroth", "sk3", "多萝西", "高速共振排障"],
  ["char_4046_ebnhlz", "sk2", "黑键", "荒芜回响"],
];
const pick = (operatorId, skillId) => setSkillSelection(setOperatorSelection(createInitialState(), operatorId), skillId);
const run = (state) => calculate(state, { adapter: standardAdapter });

test('X2 指定技能为零直接伤害并移除独立实体面板输入', () => {
  const reason = SKILL_COVERAGE_DATA.zeroReasons.nonBody;
  assert.equal(typeof reason, 'string');
  assert.match(reason, /非本体/);
  for (const [operatorId, skillId, operatorName, skillName] of targets) {
    const key = operatorId + ':' + skillId;
    const label = operatorName + ' ' + skillName + ' (' + key + ')';
    assert.equal(SKILL_RULES.has(key), false, label + ' 不应保留伤害规则');
    const zero = ZERO_RULES.get(key);
    assert.ok(zero, label + ' 缺少零伤规则');
    assert.equal(zero.kind, 'nonBody', label);
    assert.equal(zero.name, skillName, label);
    const initial = pick(operatorId, skillId);
    assert.equal(Object.hasOwn(initial.skill, 'subjectAttack'), false, label + ' 不应生成面板输入');
    for (let level = 1; level <= zero.levels; level++) {
      const state = setSkillLevelSelection(initial, level);
      assert.equal(Object.hasOwn(state.skill, 'subjectAttack'), false, label + ' Lv' + level);
      assert.doesNotMatch(renderSkillCard(state, {}), /skill\.subjectAttack/, label + ' Lv' + level);
      const result = run(state);
      assert.equal(result.ok, false, label + ' Lv' + level);
      assert.equal(result.coverage.status, 'zero', label + ' Lv' + level);
      assert.equal(result.coverage.label, '直接伤害 0', label + ' Lv' + level);
      assert.equal(result.summary, null, label + ' Lv' + level);
      assert.deepEqual(result.executions, [], label + ' Lv' + level);
      assert.equal(result.coverage.reason, reason, label + ' Lv' + level);
      const evidence = 'prts:' + zero.revision + ':' + key + ':' + level + ':nonBody';
      assert.ok(result.coverage.evidenceIds.includes(evidence), label + ' Lv' + level + ' 缺少零伤依据');
    }
    const initialResult = run(initial);
    assert.doesNotMatch(renderQuickCard(initial, standardAdapter, initialResult), /skill\.subjectAttack/, label);
  }
});
