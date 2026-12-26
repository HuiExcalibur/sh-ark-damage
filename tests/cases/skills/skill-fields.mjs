import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PRTS_OPERATORS } from '../../../src/runtime/data/prts-operators.js';
import { SKILL_FIELDS, SKILL_FIELDS_META } from '../../../src/runtime/data/skill-fields.generated.js';
import { compiledSkillFields, SKILL_FIELDS_MISSING } from '../../../src/runtime/mechanics/skill-fields.js';
import { EMPTY_SKILL_FIELDS } from '../../../src/public/skill-fields.js';
import {
  buildSkillFieldsSource, compileSkillFields, SKILL_FIELDS_SCHEMA,
} from '../../../src/tools/build-skill-fields.mjs';
import { extractSkillFields } from '../../../src/tools/parsers/skill-extract.mjs';
import { skillSignals } from '../../../src/tools/parsers/skill-signals.mjs';

test('技能字段运行表覆盖全部技能与等级，并与构建侧解析器一致', async () => {
  const generated = (await readFile(new URL('../../../src/runtime/data/skill-fields.generated.js', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(generated, await buildSkillFieldsSource());
  const built = compileSkillFields(PRTS_OPERATORS);
  assert.deepEqual(SKILL_FIELDS_META, built.meta);
  assert.equal(SKILL_FIELDS_META.schema, SKILL_FIELDS_SCHEMA);
  assert.deepEqual({
    operators: SKILL_FIELDS_META.operatorCount,
    skills: SKILL_FIELDS_META.skillCount,
    normal: SKILL_FIELDS_META.normalPseudoSkillCount,
    levels: SKILL_FIELDS_META.levelCount,
  }, { operators: 443, skills: 995, normal: 17, levels: 9746 });
  assert.equal(SKILL_FIELDS.size, 995);
  for (const operator of PRTS_OPERATORS) {
    for (const skill of operator.skills) {
      const row = SKILL_FIELDS.get(`${operator.id}:${skill.id}`);
      assert.ok(row, `${operator.id}:${skill.id} 缺少冻结字段`);
      assert.equal(row.revision, operator.source.revid);
      assert.equal(row.name, skill.name);
      assert.equal(row.levels.length, skill.levels.length);
      for (const [index, level] of skill.levels.entries()) {
        const slot = row.levels[index];
        const parsed = extractSkillFields(operator, skill, level);
        assert.deepEqual(slot.fields, parsed.fields, `${operator.id}:${skill.id}:${level.level} 字段不一致`);
        assert.deepEqual(slot.hints, parsed.hints);
        assert.equal(slot.durationInfinite, skillSignals(level).durationInfinite);
        assert.deepEqual(slot.signals, skillSignals(level).signals);
      }
    }
  }
});

test('运行时只读冻结字段；缺失或修订失配时显式标记', () => {
  const op = PRTS_OPERATORS.find(operator => operator.skills.some(skill => skill.id !== 'normal'));
  const skill = op.skills.find(item => item.id !== 'normal');
  const level = skill.levels.at(-1);
  const current = compiledSkillFields(op, skill, level);
  assert.equal(current.missingFields, false);
  assert.deepEqual(current.fields, extractSkillFields(op, skill, level).fields);
  assert.equal(current.signals.hasText, true);

  current.fields.damageType = 'mutated';
  assert.notEqual(compiledSkillFields(op, skill, level).fields.damageType, 'mutated');
  const stale = compiledSkillFields({ ...op, source: { ...op.source, revid: -1 } }, skill, level);
  assert.equal(stale.missingFields, true);
  assert.deepEqual(stale.hints, [SKILL_FIELDS_MISSING]);
  assert.deepEqual(stale.fields, { ...EMPTY_SKILL_FIELDS });
  assert.equal(stale.signals.hasText, false);
  const missing = compiledSkillFields(op, skill, { level: 999 });
  assert.equal(missing.missingFields, true);
});
