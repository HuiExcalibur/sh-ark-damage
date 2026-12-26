import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileSkillTemplate, compileSkillTemplates, SKILL_TEMPLATES, SKILL_TEMPLATE_INDEX } from '../../../src/tools/skill-templates.mjs';
import { renderTemplateReport, summarizeTemplates } from '../../../src/tools/build-skill-templates.mjs';
import { buildPrimaryTriage, renderPrimaryTriage } from '../../../src/tools/build-primary-triage.mjs';
import { SKILL_RULES } from '../../../src/runtime/data/skill-rules.generated.js';
import { PRTS_OPERATORS } from '../../../src/runtime/data/prts-operators.js';

const read = async path => JSON.parse(await readFile(new URL('../../../' + path, import.meta.url), 'utf8'));
const inventory = (await read('src/tools/source/skill-inventory.json')).rows;
const audits = (await read('reports/skill-effects.json')).rows;
const approvals = await read('src/tools/skill-approvals.json');
const byId = new Map(inventory.map(row => [row.id, row]));
const specById = new Map(approvals.map(([id, , , , , spec]) => [id, spec]));

test('技能模板报告与生成表一致，模板和例外分开计数', async () => {
  const data = summarizeTemplates();
  assert.deepEqual(data.totals, {
    totalSkills: 978,
    totalLevels: 9729,
    damageRuleSkills: 804,
    damageRuleLevels: 8004,
    templateSkills: 675,
    templateLevels: 6714,
    exceptionSkills: 129,
    exceptionLevels: 1290,
    zeroSkills: 174,
    zeroLevels: 1725,
  });
  assert.equal(new Set(SKILL_TEMPLATES.map(template => template.id)).size, SKILL_TEMPLATES.length);
  assert.equal(data.templates.length, 28);
  for (const template of data.templates) {
    assert.ok(template.skills.length > 0, template.id);
    for (const key of ['summary', 'boundary']) assert.ok(template[key].length > 10, template.id);
    assert.ok(template.slots.length > 0, template.id);
  }
  assert.equal(await readFile(new URL('../../../reports/skill-templates.json', import.meta.url), 'utf8'), JSON.stringify(data, null, 2) + '\n');
  assert.equal((await readFile(new URL('../../../reports/skill-templates.md', import.meta.url), 'utf8')).replaceAll('\r\n', '\n'), renderTemplateReport(data));
});

test('模板生成与运行表逐技能逐等级一致，未命中的规则仍是显式例外', () => {
  let checked = 0;
  for (const [id, rule] of SKILL_RULES) {
    const [operatorId, skillId] = id.split(':');
    const operator = PRTS_OPERATORS.find(item => item.id === operatorId);
    const skill = operator.skills.find(item => item.id === skillId);
    if (!rule.template) continue;
    const candidates = compileSkillTemplates({ id, row: byId.get(id), skill, operator, kind: rule.kind, audit: audits.find(row => row.id === id), spec: specById.get(id) });
    const compiled = candidates.find(candidate => candidate.id === rule.template);
    assert.ok(compiled, id);
    if (Array.isArray(compiled.levels[0]) || typeof compiled.levels[0] === 'number') {
      assert.deepEqual(compiled.levels, rule.levels, id);
    } else {
      for (const [level, generated] of compiled.levels.entries()) {
        for (const [slot, value] of Object.entries(generated)) assert.deepEqual(rule.levels[level][slot], value, `${id} Lv.${level + 1} ${slot}`);
      }
    }
    checked++;
  }
  assert.equal(checked, 675);
  assert.equal(SKILL_RULES.get('char_102_texas:sk2').template, 'single-release-percent');
  assert.equal(SKILL_RULES.get('char_136_hsguma:sk1').template, 'pure-stat-window');
  assert.equal(SKILL_RULES.get('char_1037_amiya3:sk1').template, 'extracted-stat-window');
  assert.equal(SKILL_RULES.get('char_185_frncat:sk2').template, 'compound-stat-window');
  assert.equal(SKILL_RULES.get('char_264_f12yin:sk1').template, 'next-hit-field-parser');
  assert.equal(SKILL_RULES.get('char_426_billro:sk1').template, 'extracted-steady-window');
  assert.equal(SKILL_RULES.get('char_180_amgoat:sk3').template, 'extracted-steady-window');
  assert.equal(SKILL_RULES.get('char_127_estell:sk2').template, 'extracted-stat-window');
  assert.match(SKILL_RULES.get('char_127_estell:sk2').levels[0].omission, /仅算一个阻挡目标/);
  assert.equal(SKILL_RULES.get('char_363_toddi:sk2').template, 'fixed-ammo-profile');
  assert.equal(SKILL_RULES.get('char_478_kirara:sk1').template, 'next-hit-follow-damage');
  assert.equal(SKILL_RULES.get('char_1021_kroos2:sk2').template, 'hit-threshold-progression');
  assert.equal(SKILL_RULES.get('char_010_chen:sk2').template, 'multi-kind-sequence');
  assert.equal(SKILL_RULES.get('char_279_excu:sk1').template, 'scatter-trait-window');
  assert.equal(SKILL_RULES.get('char_4011_lessng:sk3').template, undefined);
  assert.equal(SKILL_RULES.get('char_4011_lessng:sk3').kind, 'steady');
  assert.equal(SKILL_RULES.get('char_4182_oblvns:sk3').template, undefined);
  assert.equal(SKILL_RULES.get('char_4182_oblvns:sk3').kind, 'steady');
  assert.equal(SKILL_RULES.get('char_1048_orchd2:sk3').template, 'contextual-primary-hit');
});

test('主伤补充句式模板只接管显式百分比与段数，复杂分支仍是例外', () => {
  for (const id of [
    'char_1041_angel2:sk3',
    'char_474_glady:sk3',
    'char_4186_tmoris:sk1',
    'char_301_cutter:sk1',
    'char_129_bluep:sk2',
  ]) {
    assert.equal(SKILL_RULES.get(id).template, 'primary-phrase-variant', id);
  }
  assert.equal(SKILL_RULES.get('char_1032_excu2:sk3').template, undefined);
  assert.equal(SKILL_RULES.get('char_002_amiya:sk2').template, undefined);
});

test('主伤条款选择模板按 PRTS 主伤句接管，特性与备注拆分仍留在例外', () => {
  for (const id of [
    'char_1040_blaze2:sk3',
    'char_4229_aphris:sk3',
    'char_345_folnic:sk2',
    'char_322_lmlee:sk3',
    'char_499_kaitou:sk1',
    'char_499_kaitou:sk2',
    'char_4081_warmy:sk2',
  ]) {
    assert.equal(SKILL_RULES.get(id).template, 'primary-main-clause', id);
  }
  assert.equal(SKILL_RULES.get('char_180_amgoat:sk2').template, undefined);
  assert.equal(SKILL_RULES.get('char_252_bibeak:sk1').template, undefined);
});

test('主伤规则来源覆盖 110 个 primary 技能，A 类与模板表一致', async () => {
  const data = buildPrimaryTriage();
  assert.equal(data.total, 110);
  assert.deepEqual(data.counts, {
    A: { skills: 50, levels: 500 },
    B: { skills: 2, levels: 20 },
    C: { skills: 58, levels: 580 },
  });
  assert.equal(SKILL_RULES.get('char_4236_tmslot:sk2').kind, 'steady');
  assert.equal(await readFile(new URL('../../../reports/primary-triage.json', import.meta.url), 'utf8'), JSON.stringify(data, null, 2) + '\n');
  assert.equal((await readFile(new URL('../../../reports/primary-triage.md', import.meta.url), 'utf8')).replaceAll('\r\n', '\n'), renderPrimaryTriage(data));
});

test('模板只接结构已识别的伤害核心，多出伤害句时原模板退出', () => {
  const burst = byId.get('char_102_texas:sk2');
  const operator = PRTS_OPERATORS.find(item => item.id === 'char_102_texas');
  const skill = operator.skills.find(item => item.id === 'sk2');
  const changed = structuredClone(burst);
  changed.levels[0].source += '并造成相当于攻击力50%的物理伤害';
  assert.equal(compileSkillTemplate({ id: changed.id, row: changed, skill, kind: 'burst' }), null);

  const windowed = structuredClone(byId.get('char_136_hsguma:sk1'));
  const defender = PRTS_OPERATORS.find(item => item.id === 'char_136_hsguma');
  const war = defender.skills.find(item => item.id === 'sk1');
  windowed.levels[0].source += '，并造成相当于攻击力50%的物理伤害';
  assert.equal(SKILL_TEMPLATE_INDEX.get('pure-stat-window').compile({ row: windowed, skill: war }), null);
});
