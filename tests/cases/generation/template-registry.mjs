import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SKILL_RULES, ZERO_RULES } from '../../../src/runtime/data/skill-rules.generated.js';
import { TALENT_RULES, TALENT_TEMPLATES, ATTACK_PROCS } from '../../../src/runtime/data/passives.generated.js';
import { MODULE_RULES, MODULE_TEMPLATES } from '../../../src/runtime/data/mechanics.generated.js';
import { PRTS_OPERATORS, getOperatorById, getModule, getSkill } from '../../../src/runtime/data/prts-dataset.js';
import { SKILL_TEMPLATE, SKILL_TEMPLATE_BY_KIND } from '../../../src/public/skill-templates.js';
import {
  operatorTemplates, skillTemplates, talentTemplates, moduleTemplates,
} from '../../../src/runtime/mechanics/template-registry.js';
import { createTemplateRegistry } from '../../../src/runtime/mechanics/factories/template-registry.js';
import {
  SKILL_SPECIAL_CASES, SKILL_SPECIAL_RULES, SPECIAL_MODULE_RULES, SPECIAL_TALENT_RULES,
  SKILL_COVERAGE_DATA,
} from '../../../src/runtime/mechanics/special-cases.js';
import { OPERATOR_TEMPLATE } from '../../../src/runtime/mechanics/operator.js';
import { resolveSkillFields, skillRule } from '../../../src/runtime/mechanics/skills.js';
import { SKILL_FEATURE, specificSkillShareFeature } from '../../../src/runtime/mechanics/share-features.js';

test('技能规则全部绑定已注册的运行时模板，零伤也使用零伤模板', () => {
  assert.equal(SKILL_RULES.size + ZERO_RULES.size, 978);
  assert.equal([...SKILL_RULES.values()].flatMap(rule => rule.levels).length
    + [...ZERO_RULES.values()].reduce((sum, rule) => sum + rule.levels, 0), 9729);
  for (const [id, rule] of SKILL_RULES) {
    assert.equal(rule.handler, SKILL_TEMPLATE_BY_KIND[rule.kind], id);
    assert.ok(skillTemplates.has(rule.handler), `${id} 的模板 ${rule.handler} 未注册`);
    assert.ok(skillTemplates.get(rule.handler).apply || rule.handler === SKILL_TEMPLATE.normalDouble, id);
  }
  for (const [id, rule] of ZERO_RULES) {
    assert.equal(rule.handler, SKILL_TEMPLATE.zero, id);
    assert.ok(skillTemplates.has(rule.handler));
  }
  assert.equal(typeof skillTemplates.get(SKILL_TEMPLATE.zero).coverage, 'function');
  for (const template of Object.values(SKILL_TEMPLATE)) assert.ok(skillTemplates.has(template), template);
});

test('运行表逐技能解析的模板和 UI 能力来自注册表，特例按稳定键登记', () => {
  for (const [id, rule] of SKILL_RULES) {
    const [operatorId, skillId] = id.split(':');
    const operator = getOperatorById(operatorId);
    const skill = getSkill(operator, skillId);
    const level = skill.levels.at(-1);
    const resolved = resolveSkillFields(operator, skill, level);
    assert.equal(resolved.template, rule.handler, id);
    assert.equal(Boolean(resolved.ui?.singleCast), Boolean(skillTemplates.get(rule.handler).ui?.singleCast), id);
  }
  const kormr = getOperatorById('char_4220_kormr');
  const normal = getSkill(kormr, 'normal');
  assert.equal(skillRule(kormr, normal, 1).handler, SKILL_TEMPLATE.normalDouble);
  for (const [id, special] of SKILL_SPECIAL_CASES) {
    const [operatorId, skillId] = id.split(':');
    const operator = getOperatorById(operatorId);
    assert.ok(operator && getSkill(operator, skillId), `${id} 特例指向不存在的技能`);
    if (special.coverage) assert.equal(typeof special.coverage, 'function');
  }
  for (const [id, special] of SKILL_SPECIAL_RULES) {
    assert.ok(skillTemplates.has(special.template), id);
  }
  for (const [status, row] of SKILL_COVERAGE_DATA.normal) {
    assert.ok(PRTS_OPERATORS.some(operator => operator.id === status), row.reason);
  }
});

test('天赋注册表覆盖全部天赋块，已建模规则与特例都指向已注册模板', () => {
  assert.ok(TALENT_TEMPLATES.size >= 629);
  for (const [key, list] of TALENT_TEMPLATES) {
    assert.ok(list.length > 0, key);
    for (const template of list) assert.ok(talentTemplates.has(template), `${key} 的模板 ${template} 未注册`);
  }
  for (const [id, rules] of TALENT_RULES) {
    assert.ok(getOperatorById(id), id);
    for (const rule of rules) {
      assert.ok(talentTemplates.has(rule.template), `${id} ${rule.name}`);
      assert.ok(TALENT_TEMPLATES.get(`${id}:${rule.name}`).includes(rule.template), `${id} ${rule.name}`);
    }
  }
  assert.equal(ATTACK_PROCS.size, 9);
  assert.ok(talentTemplates.has('talent.conditional-penetration'));
  assert.ok(talentTemplates.has('talent.conditional-effects'));
  assert.deepEqual(TALENT_RULES.get('char_4116_blkkgt').map(rule => rule.template),
    ['talent.attack-proc', 'talent.self-stat', 'talent.conditional-penetration']);
  for (const [id, rules] of SPECIAL_TALENT_RULES) {
    assert.ok(getOperatorById(id), id);
    for (const rule of rules) {
      assert.ok(talentTemplates.has(rule.template), `${id} ${rule.name}`);
      assert.ok(TALENT_TEMPLATES.get(`${id}:${rule.name}`).includes(rule.template), `${id} ${rule.name}`);
    }
  }
});

test('模组类型、特例与干员通用数值模板均有注册，不保留按干员分支的机制表', () => {
  assert.equal(MODULE_TEMPLATES.size, 140);
  for (const [type, template] of MODULE_TEMPLATES) {
    assert.ok(moduleTemplates.has(template), `${type} 的模板 ${template} 未注册`);
  }
  for (const [type, rule] of MODULE_RULES) {
    assert.equal(MODULE_TEMPLATES.get(type), rule.template, type);
    assert.ok(moduleTemplates.has(rule.template), type);
  }
  for (const special of SPECIAL_MODULE_RULES) {
    const operator = getOperatorById(special.operatorId);
    assert.ok(operator, special.operatorId);
    assert.ok(operator.modules.some(module => module.type === special.moduleType), `${special.operatorId}:${special.moduleType}`);
    assert.ok(moduleTemplates.has(special.template), special.template);
  }
  assert.deepEqual(operatorTemplates.ids(), [OPERATOR_TEMPLATE]);
  assert.ok(operatorTemplates.get(OPERATOR_TEMPLATE).build);
  for (const operator of PRTS_OPERATORS) {
    for (const module of operator.modules) {
      assert.ok(getModule(operator, module.id), module.id);
      assert.ok(MODULE_TEMPLATES.has(module.type), `${operator.id} 的模组类型 ${module.type} 未登记`);
    }
  }
});

test('技能分享能力位由模板/规则元数据提供，不再由 UI 维护 kind 对照表', () => {
  assert.equal(SKILL_FEATURE, 'skill-rules-v1');
  assert.equal(skillTemplates.get(SKILL_TEMPLATE.steady).shareFeature, 'steady-v1');
  assert.equal(skillTemplates.get(SKILL_TEMPLATE.droneScenarios).shareFeature, 'drone-preview-v1');
  assert.equal(skillTemplates.get(SKILL_TEMPLATE.ammo).shareFeature, 'ammo-v1');
  assert.equal(skillTemplates.get(SKILL_TEMPLATE.healingStrike).shareFeature, 'fixed-window-v1');
  assert.equal(specificSkillShareFeature({ kind: 'steady', handler: SKILL_TEMPLATE.steady }), 'steady-v1');
  assert.equal(specificSkillShareFeature({ kind: 'primary', handler: SKILL_TEMPLATE.primary, basis: 'attack' }), 'basis-v1');
  assert.equal(specificSkillShareFeature({ kind: 'primary', handler: SKILL_TEMPLATE.primary, subject: 'unit' }), 'subject-v1');
  assert.equal(specificSkillShareFeature({
    kind: 'primary', handler: SKILL_TEMPLATE.primary, data: { defPen: 10 },
  }), 'primary-profile-v1');
  assert.equal(specificSkillShareFeature({
    kind: 'sequence', handler: SKILL_TEMPLATE.sequence, data: [{ hits: 2 }],
  }), 'grouped-cast-v1');
  assert.equal(specificSkillShareFeature({ kind: 'stats', handler: SKILL_TEMPLATE.stats }), null);
  for (const [id, rule] of SKILL_RULES) {
    const feature = specificSkillShareFeature(rule);
    if (feature) assert.equal(typeof feature, 'string', id);
  }
});

test('生产模板注册表冻结只读，初始化后拒绝写入且不暴露底层 Map', () => {
  for (const registry of [operatorTemplates, skillTemplates, talentTemplates, moduleTemplates]) {
    assert.equal(typeof registry.domain, 'string');
    assert.ok(Object.isFrozen(registry));
    assert.ok(!(registry instanceof Map));
    assert.equal(typeof registry.set, 'undefined');
    assert.equal(typeof registry.delete, 'undefined');
    for (const value of Object.values(registry)) {
      assert.ok(!(value instanceof Map));
    }
    const ids = registry.ids();
    const entries = registry.entries();
    assert.ok(Object.isFrozen(ids));
    assert.ok(Object.isFrozen(entries));
    for (const [, template] of entries) assert.ok(Object.isFrozen(template));
    const id = `${registry.domain}.locked-probe`;
    const first = ids[0];
    assert.throws(() => registry.register(id, {}), /已锁定/);
    assert.throws(() => registry.register(first, {}), /已锁定/);
    assert.throws(() => registry.decorate(first, { lockedProbe: true }), /已锁定/);
    assert.equal(registry.has(id), false);
    assert.deepEqual(registry.ids(), ids);
    assert.deepEqual(registry.entries(), entries);
    assert.equal(registry.size, ids.length);
  }
});

test('工厂实例相互隔离，保留链式同步注册、装饰与查询语义', () => {
  const leaked = [];
  const a = createTemplateRegistry('skill', (builder) => {
    assert.equal(builder.register('skill.base', { label: '基础' }), builder);
    assert.equal(builder.decorate('skill.base', { label: '覆盖', flag: true }), builder);
    assert.equal(builder.register('skill.other', { label: '其它' }), builder);
    assert.equal(builder.decorate('skill.other', { decorated: true }), builder);
    leaked.push(builder);
  });
  const b = createTemplateRegistry('skill', (builder) => {
    builder.register('skill.base', { label: '隔离' });
  });
  assert.notEqual(a, b);
  assert.equal(a.domain, 'skill');
  assert.equal(a.size, 2);
  assert.equal(b.size, 1);
  assert.deepEqual(a.ids(), ['skill.base', 'skill.other']);
  assert.deepEqual(b.ids(), ['skill.base']);
  assert.ok(a.has('skill.other'));
  assert.equal(b.has('skill.other'), false);
  assert.equal(a.get('skill.missing'), null);
  assert.equal(a.require('skill.base').id, 'skill.base');
  assert.equal(a.require('skill.base').label, '覆盖');
  assert.equal(a.require('skill.base').flag, true);
  assert.equal(b.require('skill.base').label, '隔离');
  assert.ok(Object.isFrozen(a.require('skill.base')));
  assert.ok(Object.isFrozen(a.entries()));
  assert.throws(() => a.require('skill.missing'), /未注册的 skill 模板/);

  for (const builder of leaked) {
    assert.ok(Object.isFrozen(builder));
    assert.throws(() => builder.register('skill.late', {}), /已锁定/);
    assert.throws(() => builder.decorate('skill.base', { label: '篡改' }), /已锁定/);
  }
  assert.equal(a.size, 2);
  assert.equal(a.require('skill.base').label, '覆盖');
});

test('工厂校验 domain、模板类型、重复注册与未知装饰', () => {
  assert.throws(() => createTemplateRegistry('', () => {}), /模板域无效/);
  assert.throws(() => createTemplateRegistry(null, () => {}), /模板域无效/);
  assert.throws(() => createTemplateRegistry('bad domain', () => {}), /模板域无效/);
  assert.throws(() => createTemplateRegistry('skill'), /安装函数/);

  let leaked;
  const registry = createTemplateRegistry('skill', (builder) => {
    leaked = builder;
    builder.register('skill.ok', { label: 'ok' });
    assert.throws(() => builder.register('other.id', {}), /skill 模板 id 无效/);
    assert.throws(() => builder.register(42, {}), /skill 模板 id 无效/);
    assert.throws(() => builder.register('skill.null', null), /skill 模板缺少定义/);
    assert.throws(() => builder.register('skill.undefined'), /skill 模板缺少定义/);
    assert.throws(() => builder.register('skill.string', '文本'), /skill 模板缺少定义/);
    assert.throws(() => builder.register('skill.ok', {}), /skill 模板重复注册/);
    assert.throws(() => builder.decorate('skill.missing', {}), /无法扩展未注册的 skill 模板/);
  });
  assert.equal(registry.size, 1);
  assert.equal(registry.require('skill.ok').label, 'ok');
  assert.throws(() => leaked.register('skill.late', {}), /已锁定/);
  assert.throws(() => leaked.decorate('skill.ok', { label: '篡改' }), /已锁定/);
  assert.equal(registry.size, 1);
  assert.equal(registry.require('skill.ok').label, 'ok');
});

test('工厂拒绝数组、非法 patch、空名 id、篡改 id 与异步安装器', () => {
  let leaked;
  const registry = createTemplateRegistry('skill', (builder) => {
    leaked = builder;
    builder.register('skill.safe', { label: 'safe', ui: { singleCast: true } });
    assert.throws(() => builder.register('skill.', {}), /skill 模板 id 无效/);
    assert.throws(() => builder.register('skill.   ', {}), /skill 模板 id 无效/);
    assert.throws(() => builder.register('skill.arr', []), /数组/);
    assert.throws(() => builder.register('skill.tamper', { id: 'skill.evil', label: 'x' }), /不可篡改/);
    assert.throws(() => builder.register('skill.fn', () => {}), /缺少定义/);
    assert.throws(() => builder.decorate('skill.safe', []), /数组/);
    assert.throws(() => builder.decorate('skill.safe', null), /非法 patch/);
    assert.throws(() => builder.decorate('skill.safe', 'patch'), /非法 patch/);
    assert.throws(() => builder.decorate('skill.safe', undefined), /非法 patch/);
    assert.throws(() => builder.decorate('skill.safe', { id: 'skill.evil' }), /不可篡改/);
    assert.throws(() => builder.decorate('skill.', {}), /skill 模板 id 无效/);
  });
  assert.equal(registry.size, 1);
  assert.equal(registry.require('skill.safe').id, 'skill.safe');
  assert.equal(registry.require('skill.safe').label, 'safe');
  assert.equal(registry.has('skill.evil'), false);
  assert.throws(() => leaked.decorate('skill.safe', { label: '篡改' }), /已锁定/);

  let failed;
  assert.throws(() => createTemplateRegistry('skill', (builder) => {
    failed = builder;
    builder.register('skill.before', { label: 'before' });
    throw new Error('安装失败');
  }), /安装失败/);
  assert.throws(() => failed.register('skill.after', {}), /已锁定/);
  assert.throws(() => failed.decorate('skill.before', {}), /已锁定/);

  let asyncLeaked;
  assert.throws(() => createTemplateRegistry('skill', async (builder) => {
    asyncLeaked = builder;
    await Promise.resolve();
    builder.register('skill.late', {});
  }), /拒绝异步安装器/);
  assert.throws(() => asyncLeaked.register('skill.late', {}), /已锁定/);

  let promised;
  assert.throws(() => createTemplateRegistry('skill', (builder) => {
    promised = builder;
    return Promise.resolve();
  }), /拒绝异步安装器/);
  assert.throws(() => promised.decorate('skill.any', {}), /已锁定/);
});

test('嵌套普通对象与数组使用递归只读快照，不冻结函数和外部对象', () => {
  const externalUi = { singleCast: true, nested: { flags: [{ enabled: true }] } };
  const externalList = [{ hits: 2 }];
  const apply = () => {};
  const externalTemplate = { label: '基础', ui: externalUi, segments: externalList, apply };
  let builder;
  const registry = createTemplateRegistry('skill', (api) => {
    builder = api;
    api.register('skill.deep', externalTemplate);
  });
  assert.notEqual(registry, builder);

  const stored = registry.require('skill.deep');
  assert.equal(stored.apply, apply);
  assert.equal(Object.isFrozen(apply), false);
  assert.notEqual(stored.ui, externalUi);
  assert.notEqual(stored.ui.nested, externalUi.nested);
  assert.ok(Object.isFrozen(stored.ui));
  assert.ok(Object.isFrozen(stored.ui.nested));
  assert.ok(Object.isFrozen(stored.ui.nested.flags));
  assert.ok(Object.isFrozen(stored.ui.nested.flags[0]));
  assert.ok(Object.isFrozen(stored.segments));
  assert.ok(Object.isFrozen(stored.segments[0]));
  assert.equal(Object.isFrozen(externalTemplate), false);
  assert.equal(Object.isFrozen(externalUi), false);
  assert.equal(Object.isFrozen(externalUi.nested.flags), false);
  assert.equal(Object.isFrozen(externalList), false);
  assert.throws(() => { stored.ui.singleCast = false; }, TypeError);
  assert.throws(() => { stored.ui.nested.flags[0].enabled = false; }, TypeError);
  assert.throws(() => { stored.segments[0].hits = 99; }, TypeError);
  assert.equal(registry.require('skill.deep').ui.singleCast, true);
  assert.equal(registry.require('skill.deep').ui.nested.flags[0].enabled, true);
  assert.equal(registry.require('skill.deep').segments[0].hits, 2);
  assert.equal(externalUi.singleCast, true);
  assert.equal(externalList[0].hits, 2);
  assert.equal(registry.get('skill.missing'), null);
});

test('装饰时同样快照嵌套 patch，生产技能 ui 不可写回', () => {
  const patchUi = { singleCast: false, list: [{ key: 'x' }] };
  const registry = createTemplateRegistry('skill', (builder) => {
    builder.register('skill.patch', { label: '原值', ui: { singleCast: true } })
      .decorate('skill.patch', { ui: patchUi, label: '覆盖' });
  });
  const stored = registry.require('skill.patch');
  assert.equal(stored.label, '覆盖');
  assert.equal(stored.ui.singleCast, false);
  assert.notEqual(stored.ui, patchUi);
  assert.ok(Object.isFrozen(stored.ui));
  assert.ok(Object.isFrozen(stored.ui.list));
  assert.ok(Object.isFrozen(stored.ui.list[0]));
  assert.equal(Object.isFrozen(patchUi), false);
  assert.equal(Object.isFrozen(patchUi.list), false);
  assert.equal(Object.isFrozen(patchUi.list[0]), false);
  assert.throws(() => { stored.ui.singleCast = true; }, TypeError);
  assert.throws(() => { stored.ui.list[0].key = 'changed'; }, TypeError);
  const productionUi = skillTemplates.get(SKILL_TEMPLATE.shock).ui;
  assert.ok(Object.isFrozen(productionUi));
  assert.equal(productionUi.singleCast, true);
  assert.throws(() => { productionUi.singleCast = false; }, TypeError);
  assert.equal(skillTemplates.get(SKILL_TEMPLATE.shock).ui.singleCast, true);
});
