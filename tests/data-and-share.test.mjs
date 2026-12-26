import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createInitialState, normalizeState, setOperatorSelection, setSkillSelection,
  setSkillLevelSelection, setPotentialSelection, setModuleSelection, setModuleStageSelection,
  setModeSelection,
} from '../src/runtime/state/defaults.js';
import { weishuAdapter } from '../src/runtime/adapters/weishu.js';
import { ADAPTER_LIST } from '../src/runtime/adapters/index.js';
import { encodeState, decodeState } from '../src/runtime/application/share.js';
import { FORMULAS, FORMULA_CATEGORIES, STATUS_META, formulaStats } from '../src/runtime/data/formulas.js';
import { EFFECT_SCHEMA, normalizeEffectArray } from '../src/runtime/engine/effect-schema.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { REPLACEABLE_MODULES, parseModuleReplacement } from '../src/runtime/engine/module-overrides.js';
import {
  PRTS_OPERATORS, PRTS_SNAPSHOT, getOperatorById, getOperatorByPage, getSkill, getSkillLevel,
  computeOperatorPanel, defaultSkillFor, maxPotentialOf,
} from '../src/runtime/data/prts-dataset.js';
import { extractSkillFields } from '../src/tools/parsers/skill-extract.mjs';
import { compiledSkillFields, compatSkillHints, SKILL_HINT_REASONS } from '../src/runtime/mechanics/skill-fields.js';
import { renderControls, renderOperatorOptions } from '../src/runtime/ui/controls.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import * as engineApi from '../src/runtime/engine/index.js';
import { SHARE_VERSION } from '../src/runtime/data/versions.js';

test(`分享链接 base64url：完整 v${SHARE_VERSION} 状态可往返，非法输入返回 null`, () => {
  const state = createInitialState();
  state.mode = 'weishu';
  const operator = getOperatorById(state.operator.id);
  state.operator = { id: operator.id, potential: 4, moduleId: operator.modules.find((module) => module.type === 'MAR-X').id, moduleStage: 3 };
  state.skill = { ...state.skill, level: 8, windowDuration: 20, selfAtkPct: 12 };
  state.modeState.weishu = { ...weishuAdapter.defaultState, covenant: 'yan', count: 3, layers: 100 };
  state.settings.fps = 20;
  state.offense.effects = [{ id: 'fx-test', enabled: true, label: '测试 · 攻击力 +50%', type: 'atkPct', value: 50 }];
  state.moduleOverrides.enemy = parseModuleReplacement('enemy', [{ type: 'defense', mode: 'base', value: 1000 }]);

  const token = encodeState(state);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  const decoded = decodeState(token);
  assert.deepEqual(decoded, normalizeState(state));
  assert.equal(
    calculate(decoded, { adapter: weishuAdapter }).summary.finalDamage,
    calculate(state, { adapter: weishuAdapter }).summary.finalDamage,
  );
  assert.equal(decodeState('%%%not-valid%%%'), null);
});

test('normalizeState 空对象与旧 v1 状态回退初始；非法选择回退合法值', () => {
  for (const raw of [null, 42, 'oops', [], {}, { version: 1, attacker: { baseAtk: 1 } }]) {
    const state = normalizeState(raw);
    assert.equal(state.version, SHARE_VERSION);
    assert.equal(state.mode, 'standard');
    assert.equal(state.operator.id, 'char_103_angel');
    assert.ok(Number.isFinite(state.skill.attackScale));
    assert.ok(state.settings.fps >= 1 && state.settings.fps <= 240);
    assert.equal('operator' in state.moduleOverrides, false);
    for (const adapter of ADAPTER_LIST) assert.ok(state.modeState[adapter.id]);
  }
  const raw = createInitialState();
  raw.operator = { id: 'nope', potential: 99, moduleId: 'bad', moduleStage: 0 };
  raw.skill = { ...raw.skill, id: 'nope', level: 0 };
  const fallback = normalizeState(raw);
  assert.equal(fallback.operator.id, 'char_103_angel');
  assert.equal(fallback.operator.potential, 6);
  assert.equal(fallback.operator.moduleId, 'none');
  assert.equal(fallback.skill.id, 'sk3');
  assert.equal(fallback.skill.level, 10);
});

test('外部 URL 替换入口和网络读取接口已暂停', () => {
  const state = setModeSelection(createInitialState(), 'standard');
  const html = renderControls(state, standardAdapter, {});
  assert.ok(!html.includes('用 URL 返回值替换本模块'));
  assert.ok(!html.includes('data-action="load-module-url"'));
  assert.ok(!html.includes('data-action="load-module-example"'));
  assert.equal('fetchModuleReplacement' in engineApi, false);
  assert.equal('fetchModuleReplacementExample' in engineApi, false);
});

test('卫戍适配器：选盟约时填充演示初值，选回 none 时清空计数', () => {
  const base = { ...weishuAdapter.defaultState };
  const yan = weishuAdapter.afterFieldChange(base, 'covenant', 'yan');
  assert.equal(yan.covenant, 'yan');
  assert.equal(yan.count, 3);
  assert.equal(yan.layers, 100);
  const victoria = weishuAdapter.afterFieldChange(base, 'covenant', 'victoria');
  assert.equal(victoria.count, 3);
  assert.equal(victoria.normalEquip, 1);
  assert.equal(victoria.advancedEquip, 0);
  const solo = weishuAdapter.afterFieldChange(base, 'covenant', 'solo');
  assert.equal(solo.count, 1);
  assert.equal(solo.layers, 0);
  const kjerag = weishuAdapter.afterFieldChange(base, 'covenant', 'kjerag');
  assert.equal(kjerag.count, 3);
  assert.equal(kjerag.layers, 100);
  assert.equal('targetCold' in kjerag, false);
  const cleared = weishuAdapter.afterFieldChange(yan, 'covenant', 'none');
  assert.equal(cleared.covenant, 'none');
  assert.equal(cleared.count, 0);
  assert.equal(cleared.layers, 0);
});

test('PRTS 数据快照：443 干员 / 978 技能 / 515 模组，结构完整且来源可追溯', () => {
  assert.equal(PRTS_OPERATORS.length, 443);
  assert.equal(PRTS_SNAPSHOT.operatorCount, 443);
  assert.equal(PRTS_OPERATORS.length, PRTS_SNAPSHOT.operatorCount);
  assert.equal(PRTS_SNAPSHOT.skillCount, 978);
  assert.equal(PRTS_SNAPSHOT.moduleCount, 515);
  assert.match(PRTS_SNAPSHOT.fetchedAt, /^\d{4}-\d{2}-\d{2}$/);

  const ids = new Set();
  let skills = 0;
  let modules = 0;
  for (const operator of PRTS_OPERATORS) {
    assert.ok(!ids.has(operator.id));
    ids.add(operator.id);
    assert.ok(operator.name && operator.page);
    assert.ok(operator.stars >= 1 && operator.stars <= 6);
    assert.ok(operator.maxStats.atk >= 0 && operator.maxStats.interval > 0);
    assert.equal(operator.trust && Object.keys(operator.trust).length, 3);
    assert.ok(operator.skills.length >= 1);
    assert.ok(operator.potential.length <= 5);
    assert.ok(operator.source && operator.source.revid > 0);
    for (const skill of operator.skills) {
      if (skill.id !== 'normal') skills += 1;
      assert.ok(skill.levels.length >= 1);
      for (const level of skill.levels) {
        assert.ok(level.desc && level.desc.trim().length > 0);
        assert.ok(level.level >= 1 && level.level <= 10);
      }
    }
    for (const module of operator.modules) {
      modules += 1;
      assert.equal(module.stages.length, 3);
      for (const stage of module.stages) {
        assert.ok(Number.isFinite(stage.atk) && Number.isFinite(stage.hp) && Number.isFinite(stage.aspd));
      }
    }
  }
  assert.equal(skills, PRTS_SNAPSHOT.skillCount);
  assert.equal(modules, PRTS_SNAPSHOT.moduleCount);
});

test('PRTS 干员与模组/潜能选择：能天使面板合成与模组列表', () => {
  const op = getOperatorByPage('能天使');
  assert.equal(op.maxStats.atk, 540);
  assert.equal(op.maxStats.interval, 1);
  assert.equal(op.trust.atk, 90);
  assert.equal(op.skills.length, 3);
  assert.deepEqual(op.skills.map((skill) => skill.name), ['冲锋模式', '扫射模式', '过载模式']);
  assert.equal(op.potential[2].label, '攻击力+27');
  assert.equal(op.potential[2].type, 'atk');
  assert.equal(op.potential[0].type, 'cost');
  assert.equal(op.modules.length, 2);
  assert.ok(op.modules.some((module) => module.type === 'MAR-X' && module.name === '能天使的杰作'));

  const base = computeOperatorPanel(op, { potential: 1, moduleId: 'none', moduleStage: 3 });
  assert.equal(base.baseAtk, 630);
  const pot4 = computeOperatorPanel(op, { potential: 4, moduleId: 'none', moduleStage: 3 });
  assert.equal(pot4.baseAtk, 657);
  const module = op.modules.find((item) => item.type === 'MAR-X');
  const full = computeOperatorPanel(op, { potential: 4, moduleId: module.id, moduleStage: 3 });
  assert.equal(full.baseAtk, 698);
  assert.equal(full.moduleAtk, 41);
  assert.equal(full.aspdBonus, 0);

  const noSkill = getOperatorByPage('巡林者');
  assert.equal(noSkill.skills[0].id, 'normal');
  assert.equal(noSkill.modules.length, 0);
  assert.equal(noSkill.potential[1].type, 'interval');
  const pot3 = computeOperatorPanel(noSkill, { potential: 3, moduleId: 'none', moduleStage: 3 });
  assert.equal(pot3.baseAtk, noSkill.maxStats.atk + noSkill.trust.atk);
  assert.equal(pot3.aspdBonus, 6);
  assert.equal(maxPotentialOf(noSkill), 6);
});

test('PRTS 技能描述提取：能天使 S3 / 史尔特尔 S3 / 银灰 S3 / 阿米娅 S2 / 艾雅法拉 S3', () => {
  const exusiai = getOperatorByPage('能天使');
  const exS3 = exusiai.skills.find((skill) => skill.name === '过载模式');
  const exLv10 = getSkillLevel(exS3, 10);
  const exFields = extractSkillFields(exusiai, exS3, exLv10);
  assert.equal(exFields.hints.length, 0);
  assert.equal(exFields.fields.damageType, 'physical');
  assert.equal(exFields.fields.selfAtkPct, 0);
  assert.equal(exFields.fields.attackScale, 1.1);
  assert.equal(exFields.fields.hitsPerAttack, 5);
  assert.equal(exFields.fields.intervalAdd, -0.22);
  assert.equal(exFields.fields.windowDuration, 15);
  assert.equal(exFields.fields.measure, 'window');

  // 一技能是瞬发，默认单次命中口径
  const exS1 = exusiai.skills.find((skill) => skill.name === '冲锋模式');
  const exS1Fields = extractSkillFields(exusiai, exS1, getSkillLevel(exS1, 10));
  assert.equal(exS1Fields.fields.attackScale, 1.45);
  assert.equal(exS1Fields.fields.hitsPerAttack, 3);
  assert.equal(exS1Fields.fields.measure, 'hit');

  const surtr = getOperatorByPage('史尔特尔');
  const surtrS3 = surtr.skills.find((skill) => skill.name === '黄昏');
  const surtrFields = extractSkillFields(surtr, surtrS3, getSkillLevel(surtrS3, 10));
  assert.equal(surtrFields.fields.damageType, 'arts');
  assert.equal(surtrFields.fields.selfAtkPct, 330);
  assert.equal(surtrFields.fields.windowDuration, 30);
  assert.equal(surtrFields.fields.measure, 'window');
  assert.ok(surtrFields.hints.some((hint) => hint.includes('无限')));

  const silverash = getOperatorByPage('银灰');
  const saS3 = silverash.skills.find((skill) => skill.name === '真银斩');
  const saFields = extractSkillFields(silverash, saS3, getSkillLevel(saS3, 10));
  assert.equal(saFields.fields.selfAtkPct, 200);
  assert.equal(saFields.fields.windowDuration, 30);
  assert.equal(saFields.fields.damageType, 'physical');

  const amiya = getOperatorByPage('阿米娅');
  const amiyaS2 = amiya.skills.find((skill) => skill.name === '精神爆发');
  const amiyaFields = extractSkillFields(amiya, amiyaS2, getSkillLevel(amiyaS2, 10));
  assert.equal(amiyaFields.fields.damageType, 'arts');
  assert.equal(amiyaFields.fields.attackScale, 0.6);
  assert.equal(amiyaFields.fields.hitsPerAttack, 8);
  assert.equal(amiyaFields.fields.windowDuration, 25);

  const eyja = getOperatorByPage('艾雅法拉');
  const eyjaS3 = eyja.skills.find((skill) => skill.name === '火山');
  const eyjaFields = extractSkillFields(eyja, eyjaS3, getSkillLevel(eyjaS3, 10));
  assert.equal(eyjaFields.fields.selfAtkPct, 130);
  assert.equal(eyjaFields.fields.intervalAdd, -1.1);
  assert.equal(eyjaFields.fields.windowDuration, 15);
  assert.equal(eyjaFields.fields.damageType, 'arts');
});

test('技能提示兼容层：前缀替换保留原文后缀，按原因过滤且不丢数值', () => {
  const rawHints = [
    '未计入额外法术伤害',
    '未计入额外法术伤害与治疗',
    '描述提到攻击间隔变化，但没有括号中的具体数值（或为百分比形式）；请手动填写「攻击间隔变化」，否则按 0 处理。',
    '技能描述检测到多个攻击力倍率候选（×2.1 / ×0.6），已先填第一个 ×2.1，请核对是否为单目标主伤害。',
    '被动技能的持续时间不固定；默认取 15 秒观察窗口，可在下方修改。',
    '未知提示保持不变',
  ];
  assert.deepEqual(compatSkillHints(rawHints), [
    '未计入额外法术伤害',
    '未计入额外法术伤害与治疗',
    '技能会改变攻击间隔，但没有括号中的具体数值（或为百分比形式）；请手动填写「攻击间隔变化」，否则按 0 处理。',
    '技能有多个攻击力倍率（×2.1 / ×0.6），已先填第一个 ×2.1，请核对是否为单目标主伤害。',
    '被动技能持续时间不固定；默认取 15 秒观察窗口，可在下方修改。',
    '未知提示保持不变',
  ]);
  assert.deepEqual(compatSkillHints(rawHints, [
    SKILL_HINT_REASONS.extraArtsDamage,
    SKILL_HINT_REASONS.intervalChange,
  ]), [
    '技能有多个攻击力倍率（×2.1 / ×0.6），已先填第一个 ×2.1，请核对是否为单目标主伤害。',
    '被动技能持续时间不固定；默认取 15 秒观察窗口，可在下方修改。',
    '未知提示保持不变',
  ]);

  const gravel = getOperatorById('char_237_gravel');
  const raw = compiledSkillFields(gravel, getSkill(gravel, 'sk1'), getSkillLevel(getSkill(gravel, 'sk1'), 1));
  assert.deepEqual(raw.hints, ['被动技能的持续时间不固定；默认取 15 秒观察窗口，可在下方修改。']);
});

test('选择动作：换干员/技能/等级/潜能/模组/模组等级，切换后会重置对应面板', () => {
  let state = createInitialState();
  const surtr = getOperatorByPage('史尔特尔');
  state = setOperatorSelection(state, surtr.id);
  assert.equal(state.operator.id, surtr.id);
  assert.equal(state.operator.potential, 1);
  assert.equal(state.operator.moduleId, 'none');
  assert.equal(state.skill.id, surtr.skills.at(-1).id);
  assert.equal(state.skill.id, 'sk3');
  assert.equal(state.skill.selfAtkPct, 330);
  assert.equal(state.skill.windowDuration, 30);

  state = setSkillSelection(state, 'sk1');
  assert.equal(state.skill.id, 'sk1');
  assert.equal(state.skill.attackScale, 3.1);
  const lv7Fields = extractSkillFields(surtr, getSkill(surtr, 'sk1'), getSkillLevel(getSkill(surtr, 'sk1'), 7)).fields;
  state = setSkillLevelSelection(state, 7);
  assert.equal(state.skill.level, 7);
  assert.equal(state.skill.attackScale, lv7Fields.attackScale);

  state = setPotentialSelection(state, 4);
  assert.equal(state.operator.potential, 4);
  state = setPotentialSelection(state, 99);
  assert.equal(state.operator.potential, 6);

  const module = surtr.modules[0];
  state = setModuleSelection(state, module.id);
  assert.equal(state.operator.moduleId, module.id);
  assert.equal(state.operator.moduleStage, 3);
  state = setModuleStageSelection(state, 2);
  assert.equal(state.operator.moduleStage, 2);
  state = setModuleSelection(state, 'none');
  assert.equal(state.operator.moduleId, 'none');
  assert.equal(state.operator.moduleStage, 3);

  state = setOperatorSelection(state, 'nope');
  assert.equal(state.operator.id, surtr.id);
  state = setSkillSelection(state, 'nope');
  assert.equal(state.skill.id, 'sk1');
});

test('切换技能保留目标技能可用的当前等级，缺档时回退最高档', () => {
  let state = setOperatorSelection(createInitialState(), getOperatorByPage('能天使').id);
  state = setSkillSelection(state, 'sk3');
  state = setSkillLevelSelection(state, 7);
  state = setSkillSelection(state, 'sk2');
  assert.equal(state.skill.id, 'sk2');
  assert.equal(state.skill.level, 7);
  state = setSkillLevelSelection(state, 10);
  state = setSkillSelection(state, 'sk1');
  assert.equal(state.skill.level, 10);

  const varying = PRTS_OPERATORS.find(op => op.skills.some(skill => skill.id !== 'normal')
    && new Set(op.skills.filter(skill => skill.id !== 'normal').map(skill => skill.levels.length)).size > 1);
  if (varying) {
    const skills = varying.skills.filter(skill => skill.id !== 'normal');
    const high = skills.reduce((a, b) => a.levels.length >= b.levels.length ? a : b);
    const low = skills.reduce((a, b) => a.levels.length <= b.levels.length ? a : b);
    let next = setOperatorSelection(createInitialState(), varying.id);
    next = setSkillSelection(next, high.id);
    next = setSkillLevelSelection(next, high.levels.at(-1).level);
    next = setSkillSelection(next, low.id);
    assert.equal(next.skill.level, low.levels.at(-1).level);
  }
});

test('模式选择：快速计算取模式默认参数与默认帧率，高级配置可沿用已填参数', () => {
  let state = createInitialState();
  state.modeState.weishu = { ...weishuAdapter.defaultState, covenant: 'yan', count: 3, layers: 100 };
  state.settings = { fps: 99 };

  state = setModeSelection(state, 'weishu', { resetModeState: true });
  assert.equal(state.mode, 'weishu');
  assert.deepEqual(state.modeState.weishu, weishuAdapter.defaultState);
  assert.equal(state.settings.fps, 20);

  state.modeState.weishu = { ...weishuAdapter.defaultState, covenant: 'yan', count: 3, layers: 100 };
  state.settings = { fps: 99 };
  state = setModeSelection(state, 'weishu');
  assert.equal(state.modeState.weishu.covenant, 'yan');
  assert.equal(state.modeState.weishu.layers, 100);
  assert.equal(state.settings.fps, 20);
  assert.equal(setModeSelection(state, 'missing').mode, state.mode);
});

test('默认初始状态：能天使 + 过载模式，PRTS 自动提取结果接入引擎', () => {
  const state = createInitialState();
  assert.equal(state.version, SHARE_VERSION);
  assert.equal(state.operator.id, 'char_103_angel');
  assert.equal(state.operator.potential, 1);
  assert.equal(state.operator.moduleId, 'none');
  assert.equal(state.skill.id, 'sk3');
  assert.equal(state.skill.level, 10);
  assert.equal(state.skill.intervalAdd, -0.22);
  assert.equal(state.skill.attackScale, 1.1);
  assert.equal(state.skill.hitsPerAttack, 5);
  assert.equal(state.offense.effects.length, 0);
  assert.equal(state.enemy.defense, 0);
  const result = calculate(state, { adapter: null });
  assert.equal(result.summary.frames, 21);
  assert.equal(result.summary.attackRounds, 21);
  assert.equal(result.summary.hitCount, 105);
  assert.ok(Math.abs(result.summary.totalDamage - 77130.9) < 1e-8);
  assert.ok(Math.abs(result.summary.dps - 5142.06) < 1e-8);
});

test('公式清单不变量：id 唯一、分类/状态合法、每条都有公式/说明/来源', () => {
  const ids = new Set();
  for (const item of FORMULAS) {
    assert.ok(!ids.has(item.id), `duplicate formula id ${item.id}`);
    ids.add(item.id);
    assert.ok(FORMULA_CATEGORIES.includes(item.category), `bad category for ${item.id}`);
    assert.ok(Object.prototype.hasOwnProperty.call(STATUS_META, item.status), `bad status for ${item.id}`);
    assert.ok(typeof item.formula === 'string' && item.formula.trim().length > 0);
    assert.ok(typeof item.summary === 'string' && item.summary.trim().length > 0);
    assert.ok(Array.isArray(item.notes) && item.notes.length > 0, `missing notes for ${item.id}`);
    assert.ok(Array.isArray(item.sources) && item.sources.length > 0, `missing sources for ${item.id}`);
    for (const source of item.sources) {
      assert.ok(source.label && (source.url === undefined || /^https?:\/\//.test(source.url)));
    }
  }
  const stats = formulaStats();
  assert.equal(stats.total, FORMULAS.length);
  assert.ok(stats.total >= 40);
  assert.ok(stats.implemented >= 25);
  assert.equal(stats.implemented + stats.documented + stats.extension, stats.total);
});

test('效果协议表：每个 type 至少一个 mode；每个 mode 都有 label/unitText', () => {
  for (const [type, def] of Object.entries(EFFECT_SCHEMA)) {
    assert.ok(def.label, `missing label for ${type}`);
    assert.ok(def.summary, `missing summary for ${type}`);
    const modes = Object.entries(def.modes);
    assert.ok(modes.length > 0, `no modes for ${type}`);
    for (const [mode, modeDef] of modes) {
      assert.ok(modeDef.label, `missing label ${type}.${mode}`);
      assert.ok(modeDef.unitText, `missing unitText ${type}.${mode}`);
      assert.ok(modeDef.note, `missing note ${type}.${mode}`);
    }
  }
  const { effects, skipped } = normalizeEffectArray([
    { type: 'attack', mode: 'directPct', value: 0.5, source: 'A' },
    { type: 'nope', mode: 'x', value: 1 },
  ]);
  assert.equal(effects.length, 1);
  assert.equal(skipped.length, 1);
});

test('只有可选模块能替换：文档示例只有 offense / enemy，且都能通过校验', () => {
  assert.deepEqual(REPLACEABLE_MODULES.map((meta) => meta.id), ['offense', 'enemy']);
  const doc = readFileSync(new URL('../docs/module-json.md', import.meta.url), 'utf8');
  for (const meta of REPLACEABLE_MODULES) {
    const heading = `### 替换 \`${meta.id}\` 模块示例`;
    const start = doc.indexOf(heading);
    assert.notEqual(start, -1, `missing doc example heading for ${meta.id}`);
    const afterHeading = doc.slice(start + heading.length);
    const nextHeading = afterHeading.search(/\r?\n#{2,3} /);
    const section = nextHeading === -1 ? afterHeading : afterHeading.slice(0, nextHeading);
    const block = section.match(/```json\r?\n([\s\S]*?)\r?\n```/);
    assert.ok(block, `missing json example for ${meta.id}`);
    const json = JSON.parse(block[1]);
    const override = parseModuleReplacement(meta.id, json);
    assert.ok(override.name && override.name.length > 0);
    assert.ok(Array.isArray(override.effects));
    assert.ok(Array.isArray(override.notes));
    assert.ok(override.effects.length > 0);
    assert.deepEqual(override.effects, json.effects);
    assert.deepEqual(override.warnings, []);
  }
});

test('干员下拉列表：名字、职业、分支、星级与多关键词筛选，未选中的匹配项不会被标成已选', () => {
  const byName = renderOperatorOptions('', '史尔');
  assert.match(byName, /data-operator-id="char_350_surtr"/);
  assert.doesNotMatch(byName, /data-operator-id="char_103_angel"/);
  assert.match(byName, /data-stars="6"/);
  assert.match(renderOperatorOptions('', '术战者'), /data-operator-id="char_350_surtr"/);
  assert.match(renderOperatorOptions('', '6星 狙击'), /data-operator-id="char_103_angel"/);
  assert.match(renderOperatorOptions('', '狙击 6★'), /data-operator-id="char_103_angel"/);
  assert.match(renderOperatorOptions('', '完全不存在'), /没有匹配的干员/);

  const current = renderOperatorOptions('char_103_angel', '能天使');
  assert.match(current, /aria-selected="true"[^>]*data-operator-id="char_103_angel"/);
  const other = renderOperatorOptions('char_103_angel', '史尔');
  assert.match(other, /aria-selected="false"[^>]*data-operator-id="char_350_surtr"/);
});

test('窗口结果不再渲染累计曲线；单次命中模式保留单段伤害路径', () => {
  const state = createInitialState();
  const windowHtml = renderResultPanel(calculate(state, { adapter: null }), state, { name: '测试模式' });
  assert.doesNotMatch(windowHtml, /累计伤害曲线|CUMULATIVE DAMAGE/);
  assert.doesNotMatch(windowHtml, /单段伤害路径/);

  const hitState = { ...state, skill: { ...state.skill, measure: 'hit' } };
  const hitHtml = renderResultPanel(calculate(hitState, { adapter: null }), hitState, { name: '测试模式' });
  assert.match(hitHtml, /单段伤害路径/);
  assert.match(hitHtml, /stage-bars/);
});
