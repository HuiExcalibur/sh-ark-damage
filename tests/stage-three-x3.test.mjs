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
  ["char_2027_wang", "sk1", "望", "取势"],
  ["char_2027_wang", "sk2", "望", "连星"],
  ["char_4217_makoto", "sk1", "结城理", "俄耳甫斯的竖琴"],
  ["char_4217_makoto", "sk2", "结城理", "塔纳托斯的囚锁"],
  ["char_4217_makoto", "sk3", "结城理", "开辟明日的剑刃"],
];
const pick = (operatorId, skillId) => setSkillSelection(setOperatorSelection(createInitialState(), operatorId), skillId);
const run = (state) => calculate(state, { adapter: standardAdapter });

test('X3 指定技能为零直接伤害并移除独立实体面板输入', () => {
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

test('X3 望 S3 保留单枚棋子参考伤害', () => {
  const key = 'char_2027_wang:sk3';
  assert.equal(ZERO_RULES.has(key), false);
  assert.ok(SKILL_RULES.has(key));
  assert.equal(SKILL_RULES.get(key).subject, undefined);
  const state = pick('char_2027_wang', 'sk3');
  const result = run(state);
  assert.equal(result.ok, true);
  assert.equal(result.coverage.status, 'partial');
  assert.ok(result.summary && result.summary.roundDamage > 0);
});
