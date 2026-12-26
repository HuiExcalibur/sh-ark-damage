import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PRTS_OPERATORS, getOperatorById, getSkill, computeOperatorPanel, defaultSkillFor,
} from '../src/runtime/data/prts-dataset.js';
import {
  TALENT_CATALOG, TALENT_RULES,
} from '../src/runtime/data/active-data.js';
import { SPECIAL_TALENT_RULES } from '../src/runtime/mechanics/special-cases.js';
import {
  createInitialState, normalizeState, setOperatorSelection, setSkillSelection,
  setSkillLevelSelection, setModuleSelection, setModuleStageSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
import { describeTalents, resolveIntrinsics, selectCatalogVariant } from '../src/runtime/mechanics/passives.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { renderControls, renderTalentCard } from '../src/runtime/ui/controls.js';
import { decodeState, encodeState, readStoredState } from '../src/runtime/application/share.js';
import { PRTS_INTRINSICS } from '../src/tools/source/prts-intrinsics.js';
import { getConditionDefaultMode, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { TALENT_CATALOG as GENERATED_CATALOG } from '../src/runtime/data/passives.generated.js';
import { buildTalentCoverage } from '../src/tools/build-talent-coverage.mjs';

const near = (a, b, label = '') => assert.ok(Math.abs(a - b) < 1e-9, `${label}${a} != ${b}`);
const KjeragInput = 'char_4116_blkkgt:talent:2:targetTrembling';

function kjeragState(potential = 1) {
  let state = setOperatorSelection(createInitialState(), 'char_4116_blkkgt');
  state = setSkillSelection(state, 'sk1');
  state = setSkillLevelSelection(state, 10);
  state.operator.potential = potential;
  return state;
}

test('全部 629 个天赋块进入冻结目录与运行时分状态，未接入项绝不静默消失', () => {
  assert.equal([...TALENT_CATALOG.values()].flat().length, 629);
  assert.equal([...GENERATED_CATALOG.values()].flat().length, 629);
  const counts = { modeled: 0, partial: 0, conditional: 0, unmodeled: 0 };
  for (const operator of PRTS_OPERATORS) {
    const blocks = TALENT_CATALOG.get(operator.id) ?? [];
    assert.ok(blocks.length >= 1, operator.name);
    const skill = defaultSkillFor(operator);
    const level = skill.levels.at(-1);
    const panel = computeOperatorPanel(operator, { id: operator.id, potential: 1, moduleId: 'none', moduleStage: 1 });
    const details = describeTalents(operator.id, panel, {
      operator, skillRule: skillRule(operator, skill, level.level), talentInputs: {},
    });
    assert.equal(details.length, blocks.length, operator.name);
    for (const item of details) {
      assert.ok(item.name && item.text && item.label, operator.name);
      assert.ok(Object.hasOwn(counts, item.status), `${operator.name} ${item.name} ${item.status}`);
      counts[item.status] += 1;
      if (item.status === 'unmodeled') {
        assert.ok(item.missing.some(text => text.includes('仅供查阅')), `${operator.name} ${item.name}`);
      }
    }
  }
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 629);
  assert.ok(counts.modeled >= 63);
  assert.ok(counts.unmodeled < 629);
});

test('天赋覆盖报告逐块登记状态，已接入与未接入均可追溯', () => {
  const reviews = JSON.parse(readFileSync(new URL('../src/tools/talent-reviews.json', import.meta.url), 'utf8'));
  const report = buildTalentCoverage(TALENT_CATALOG, TALENT_RULES, SPECIAL_TALENT_RULES, PRTS_INTRINSICS, reviews);
  assert.equal(report.total.blocks, 629);
  assert.equal(report.total.modeled + report.total.input + report.total.unmodeled, 629);
  assert.equal(report.total.operators, 443);
  assert.equal(report.total.modeled, 72);
  assert.equal(report.total.input, 190);
  assert.equal(report.total.unmodeled, 367);
  assert.equal(report.rows.length, 629);
  assert.ok(report.rows.every(row => row.reason && row.status && row.operatorId && row.name));
  assert.ok(report.rows.some(row => row.operator === '锏' && row.status === 'input'));
  assert.ok(report.rows.some(row => row.operator === '塞雷娅' && row.status === 'input'));
  const flatRules = [...TALENT_RULES.values()].flat();
  assert.ok(flatRules.every(rule => !Object.hasOwn(rule, 'inputKey')));
  assert.ok(flatRules.some(rule => rule.input?.type === 'number' && rule.input.key.endsWith(':layers')));
});

test('目录选版在相同精英等级下优先最高潜能版本，模组与潜能同时生效时不被基础版本盖过', () => {
  const medic = getOperatorById('char_285_medic2');
  const block = TALENT_CATALOG.get(medic.id)[0];
  const chosen = selectCatalogVariant(block, {
    selectedPotential: 6, module: null, moduleStage: 1,
  });
  assert.equal(chosen.name, '救援喷雾·VI');

  let affectedBlocks = 0;
  for (const blocks of TALENT_CATALOG.values()) for (const entry of blocks) {
    const base = entry.variants.filter(variant => !variant.moduleType && !variant.moduleStage);
    const topRank = Math.max(...base.map(variant => (variant.elite ?? 0) * 1000 + (variant.level ?? 0)));
    const topVariants = base.filter(variant => (variant.elite ?? 0) * 1000 + (variant.level ?? 0) === topRank);
    const potentials = new Set(topVariants.map(variant => variant.potentialMin ?? 1));
    if (potentials.size < 2) continue;
    affectedBlocks += 1;
    for (let potential = 1; potential <= 6; potential += 1) {
      const eligible = topVariants.filter(variant => (variant.potentialMin ?? 1) <= potential);
      const expected = eligible.sort((a, b) => (b.potentialMin ?? 1) - (a.potentialMin ?? 1))[0];
      const actual = selectCatalogVariant(entry, { selectedPotential: potential, module: null, moduleStage: 1 });
      assert.equal(actual.name, expected.name);
    }
  }
  assert.equal(affectedBlocks, 12);

  const variant = (name, potentialMin, moduleType = null) => ({
    name, potentialMin, elite: 2, level: 90, moduleType, moduleStage: moduleType ? 3 : null,
    text: name, requirements: name,
  });
  const synthetic = {
    baseName: '基础一潜', variants: [
      variant('基础一潜', 1), variant('基础五潜', 5),
      variant('模组一潜', 1, 'X'), variant('模组五潜', 5, 'X'),
    ],
  };
  assert.equal(selectCatalogVariant(synthetic, {
    selectedPotential: 1, module: { type: 'X' }, moduleStage: 3,
  }).name, '模组一潜');
  assert.equal(selectCatalogVariant(synthetic, {
    selectedPotential: 5, module: { type: 'X' }, moduleStage: 3,
  }).name, '模组五潜');
  assert.equal(selectCatalogVariant(synthetic, {
    selectedPotential: 5, module: { type: 'Y' }, moduleStage: 3,
  }).name, '基础五潜');
});

test('部分计入的天赋已有可计入效果时，页面与顶部数量都按“已计入”统计', () => {
  const operator = getOperatorById('char_147_shining');
  const module = operator.modules.find(item => item.type === 'PHY-X');
  assert.ok(module);
  let state = setOperatorSelection(createInitialState(), operator.id);
  state = setModuleSelection(state, module.id);
  const panel = computeOperatorPanel(operator, state.operator);
  const detail = describeTalents(operator.id, panel, {
    operator, skillRule: null, talentInputs: {},
  }).find(item => item.name === '法典');
  assert.equal(detail.status, 'partial');
  assert.ok(detail.effects.length > 0);
  assert.equal(detail.included, true);
  assert.match(renderTalentCard(state), /1\/2 已计入/);
});

test('通用条件/层数天赋注册：增伤、减抗、脆弱、穿透与数值输入都参与计算', () => {
  const byName = name => PRTS_OPERATORS.find(operator => operator.name === name);
  const build = (name, { potential = 1, moduleType = null, moduleStage = 3, inputs = {} } = {}) => {
    const op = byName(name);
    assert.ok(op, name);
    const selection = { id: op.id, potential, moduleId: 'none', moduleStage };
    if (moduleType) {
      const module = op.modules.find(item => item.type === moduleType);
      assert.ok(module, `${name} ${moduleType}`);
      selection.moduleId = module.id;
    }
    return { op, selection, panel: computeOperatorPanel(op, selection), inputs };
  };
  const effectsOf = (name, options) => {
    const { op, panel, inputs } = build(name, options);
    return resolveIntrinsics(op.id, panel, { talentInputs: inputs }).effects;
  };
  const inputKey = (name, key) => {
    const { op, panel } = build(name);
    const inputs = describeTalents(op.id, panel, { operator: op, skillRule: null, talentInputs: {} })
      .flatMap(entry => entry.inputs);
    const input = inputs.find(entry => entry.key.endsWith(`:${key}`));
    assert.ok(input, `${name} 缺少输入 ${key}`);
    return input.key;
  };

  const sariaKey = inputKey('塞雷娅', 'layers');
  assert.deepEqual(effectsOf('塞雷娅'), []);
  const saria3 = effectsOf('塞雷娅', { inputs: { [sariaKey]: 3 } });
  assert.equal(saria3.length, 1);
  assert.equal(saria3[0].type, 'attack');
  near(saria3[0].value, 0.15);
  const sariaTooMany = effectsOf('塞雷娅', { inputs: { [sariaKey]: 99 } });
  near(sariaTooMany[0].value, 0.25);

  const kuaiKey = inputKey('苦艾', 'lowHpTarget');
  const kuai = effectsOf('苦艾', { inputs: { [kuaiKey]: true } });
  assert.deepEqual(kuai.map(effect => [effect.type, effect.mode, effect.value]), [['damageScale', 'mult', 1.24]]);

  const pramanixKey = inputKey('初雪', 'lowHpTarget');
  const pram = effectsOf('初雪', { inputs: { [pramanixKey]: true } });
  assert.deepEqual(pram.map(effect => [effect.type, effect.mode, effect.value, effect.scope]),
    [['fragile', 'namedMax', 0.3, 'all']]);

  const duskKey = inputKey('暮落', 'procTriggered');
  const dusk = effectsOf('暮落', { inputs: { [duskKey]: true } });
  assert.deepEqual(dusk.map(effect => [effect.type, effect.mode, effect.value]),
    [['resistance', 'pctReduce', 0.25]]);
  const duskX3 = effectsOf('暮落', { moduleType: 'AST-X', inputs: { [duskKey]: true } });
  near(duskX3.find(effect => effect.type === 'resistance').value, 0.3);

  const blackKey = inputKey('黑', 'procTriggered');
  const black = effectsOf('黑', { inputs: { [blackKey]: true } }).find(effect => effect.type === 'defense');
  assert.deepEqual([black.mode, black.value], ['pctReduce', 0.2]);

  const zumamaKey = inputKey('森蚺', 'aboveHalfHp');
  const zumama = effectsOf('森蚺', { inputs: { [zumamaKey]: true } });
  assert.deepEqual(zumama.map(effect => [effect.type, effect.mode, effect.value]), [['attackScale', 'mult', 1.15]]);

  const typhonKey = inputKey('提丰', 'layers');
  near(effectsOf('提丰', { inputs: { [typhonKey]: 3 } })[0].value, 0.3);
  assert.equal(effectsOf('提丰', { inputs: { [typhonKey]: 3 } })[0].type, 'defPen');

  const ulpianKey = inputKey('乌尔比安', 'layers');
  const ulpian = effectsOf('乌尔比安', { inputs: { [ulpianKey]: 2 } })[0];
  assert.deepEqual([ulpian.type, ulpian.mode, ulpian.value], ['attack', 'directAdd', 60]);

  const sariaState = setOperatorSelection(createInitialState(), byName('塞雷娅').id);
  const withLayers = setTalentInput(sariaState, sariaKey, 3);
  const panel = computeOperatorPanel(byName('塞雷娅'), withLayers.operator);
  const detail = describeTalents(byName('塞雷娅').id, panel, {
    operator: byName('塞雷娅'), skillRule: null, talentInputs: withLayers.talentInputs,
  }).find(item => item.name === '莱茵充能护服');
  assert.equal(detail.status, 'modeled');
  assert.equal(detail.inputs[0].type, 'number');
  assert.equal(detail.inputs[0].value, 3);
  assert.equal(detail.inputs[0].max, 5);
  const html = renderTalentCard(withLayers);
  assert.match(html, /data-talent-number="char_202_demkni:talent:1:layers"/);
  assert.match(html, /data-talent-number="char_202_demkni:talent:1:layers"[^>]*value="3"/);
  const token = encodeState(withLayers);
  assert.deepEqual(decodeState(token).talentInputs, { [sariaKey]: 3 });
});

test('模组专属天赋在未装备模组时不冒充生效；装备对应模组后显示正确版本', () => {
  const snow = PRTS_OPERATORS.find(operator => operator.name === '白雪');
  const noModule = computeOperatorPanel(snow, { id: snow.id, potential: 1, moduleId: 'none', moduleStage: 3 });
  const inactive = describeTalents(snow.id, noModule, { operator: snow, skillRule: null, talentInputs: {} })
    .find(item => item.name === '风旭');
  assert.ok(inactive);
  assert.equal(inactive.status, 'conditional');
  assert.match(inactive.text, /未装备对应模组/);
  assert.match(inactive.missing.join(''), /未装备对应模组/);
  const module = snow.modules.find(item => item.type.endsWith('-Y'));
  const activePanel = computeOperatorPanel(snow, { id: snow.id, potential: 1, moduleId: module.id, moduleStage: 3 });
  const active = describeTalents(snow.id, activePanel, { operator: snow, skillRule: null, talentInputs: {} })
    .find(item => item.name === '风旭');
  assert.match(active.text, /技力回复速度/);
  assert.doesNotMatch(active.text, /未装备对应模组/);
});

test('锏两项天赋：概率主击期望与战栗目标条件穿透都进入结果与网页天赋组', () => {
  let state = kjeragState();
  const op = getOperatorById('char_4116_blkkgt');
  const skill = getSkill(op, 'sk1');
  const panel = computeOperatorPanel(op, state.operator);
  let details = describeTalents(op.id, panel, {
    operator: op, skillRule: skillRule(op, skill, 10), talentInputs: {},
  });
  assert.equal(details.length, 2);
  assert.equal(details[0].status, 'modeled');
  assert.match(details[0].text, /10%的几率攻击力提升至160%/);
  assert.match(details[0].notes.join(''), /10% 概率 ×1\.6/);
  assert.equal(details[1].status, 'conditional');
  assert.match(details[1].missing.join(''), /未勾选「目标处于战栗状态」/);
  assert.equal(details[1].inputs[0].key, KjeragInput);

  let result = calculate(state);
  assert.equal(result.summary.finalAtk, 685);
  assert.equal(result.summary.proc.chance, 0.1);
  assert.equal(result.summary.proc.scale, 1.6);
  near(result.summary.finalDamage, 685 * 2.2 * 1.06);
  near(result.summary.roundDamage, 685 * 2.2 * 2 * 1.06);
  assert.match(result.coverage.missing.join(''), /未勾选「目标处于战栗状态」/);

  state.enemy.defense = 1000;
  const without = calculate(state);
  assert.equal(without.summary.defPctPen, 0);
  assert.equal(without.summary.effectiveDefense, 1000);
  near(without.summary.finalDamage, 597.4200000000003);

  state = setTalentInput(state, KjeragInput, true);
  const withInput = calculate(state);
  assert.equal(withInput.summary.defPctPen, 0.25);
  assert.equal(withInput.summary.effectiveDefense, 750);
  near(withInput.summary.finalDamage, 847.4200000000002);
  assert.doesNotMatch(withInput.coverage.missing.join(''), /未勾选/);
  details = describeTalents(op.id, panel, {
    operator: op, skillRule: skillRule(op, skill, 10), talentInputs: state.talentInputs,
  });
  assert.equal(details[1].status, 'modeled');
  assert.match(details[1].effects[0].source, /无视防御 25%/);

  const html = renderTalentCard(state);
  assert.match(html, /id="module-talents"/);
  assert.match(html, /data-talent-id="char_4116_blkkgt:talent:1"/);
  assert.match(html, /data-talent-id="char_4116_blkkgt:talent:2"/);
  assert.match(html, /data-talent-input="char_4116_blkkgt:talent:2:targetTrembling"[^>]*checked/);
  assert.match(html, /2\/2 已计入/);
  assert.match(html, /目标处于战栗时无视防御 25%/);
  const controls = renderControls(state, standardAdapter, {});
  assert.match(controls, /干员天赋/);
  assert.match(controls, /data-talent-input="char_4116_blkkgt:talent:2:targetTrembling"[^>]*checked/);

  const uncheckedHtml = renderTalentCard(kjeragState());
  assert.match(uncheckedHtml, /生效条件/);
  assert.match(uncheckedHtml, /未勾选「目标处于战栗状态」/);
  assert.ok(!/data-talent-input="char_4116_blkkgt:talent:2:targetTrembling"[^>]*checked/.test(uncheckedHtml));
});

test('锏潜能与模组切换替换天赋版本：Y 模组加攻与战栗穿透、X 模组提高概率倍率', () => {
  const op = getOperatorById('char_4116_blkkgt');
  const skill = getSkill(op, 'sk1');
  let state = kjeragState(5);
  const panel = computeOperatorPanel(op, state.operator);
  let result = calculate(setTalentInput({ ...state, enemy: { ...state.enemy, defense: 1000 } }, KjeragInput, true));
  assert.equal(result.summary.proc.scale, 1.65);
  assert.equal(result.summary.defPctPen, 0.3);
  let details = describeTalents(op.id, panel, {
    operator: op, skillRule: skillRule(op, skill, 10), talentInputs: { [KjeragInput]: true },
  });
  assert.match(details[1].effects[0].source, /无视防御 30%/);
  details = describeTalents(op.id, panel, {
    operator: op, skillRule: skillRule(op, skill, 10), talentInputs: {},
  });
  assert.match(details[1].missing.join(''), /无视防御 30%/);

  state = kjeragState(5);
  const y3 = op.modules.find(module => module.type === 'SWO-Y');
  state.operator.moduleId = y3.id;
  state.operator.moduleStage = 3;
  state.enemy.defense = 1000;
  state = setTalentInput(state, KjeragInput, true);
  result = calculate(state);
  near(result.summary.finalAtk, 851.04);
  assert.equal(result.summary.defPctPen, 0.38);
  near(result.summary.effectiveDefense, 576.6);
  const yPanel = computeOperatorPanel(op, state.operator);
  details = describeTalents(op.id, yPanel, {
    operator: op, skillRule: skillRule(op, skill, 10), talentInputs: state.talentInputs,
  });
  assert.match(details[1].text, /攻击力\+8%/);
  assert.deepEqual(details[1].effects.map(effect => [effect.type, effect.mode, effect.value]), [
    ['attack', 'directPct', 0.08], ['defPen', 'pct', 0.38],
  ]);

  state = kjeragState(3);
  const x3 = op.modules.find(module => module.type === 'SWO-X');
  state.operator.moduleId = x3.id;
  state.operator.moduleStage = 3;
  result = calculate(state);
  assert.equal(result.summary.proc.scale, 1.75);
});

test('天赋条件输入与数据能力进入分享：缺少能力的新链接被拒绝', () => {
  let state = kjeragState(5);
  state = setTalentInput(state, KjeragInput, true);
  const token = encodeState(state);
  const raw = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  assert.ok(raw.requiredFeatures.includes('talents-v1'));
  assert.deepEqual(raw.talentInputs, { [KjeragInput]: true });
  const replay = decodeState(token);
  assert.deepEqual(replay, normalizeState(state));
  assert.deepEqual(replay.talentInputs, { [KjeragInput]: true });

  const tampered = structuredClone(raw);
  tampered.requiredFeatures = tampered.requiredFeatures.filter(feature => feature !== 'talents-v1');
  assert.equal(readStoredState(tampered).state, null);

});

test('天赋是否常驻生效：未勾选只展示，勾选后按可分离效果计入增伤、附伤、减抗与穿透', () => {
  const byName = name => {
    const op = PRTS_OPERATORS.find(operator => operator.name === name);
    assert.ok(op, name);
    return op;
  };
  const setup = name => {
    const op = byName(name);
    const panel = computeOperatorPanel(op, { id: op.id, potential: 1, moduleId: 'none', moduleStage: 3 });
    const details = describeTalents(op.id, panel, { operator: op, skillRule: null, talentInputs: {} });
    const input = details.flatMap(item => item.inputs).find(entry => entry.label === '天赋是否常驻生效');
    assert.ok(input, `${name} 缺少常驻生效开关`);
    return { op, panel, key: input.key };
  };
  const output = (name, on) => {
    const { op, panel, key } = setup(name);
    return {
      ...resolveIntrinsics(op.id, panel, { talentInputs: on ? { [key]: true } : {} }),
      op, panel, key,
    };
  };

  const stream = output('流星', false);
  assert.ok(!stream.effects.some(effect => effect.type === 'attackScale'));
  const streamOn = output('流星', true);
  assert.deepEqual(streamOn.effects.filter(effect => effect.type === 'attackScale').map(effect => effect.value), [1.35]);
  const willow = output('祐天寺若麦', true);
  assert.deepEqual(willow.effects.filter(effect => effect.type === 'attack').map(effect => effect.value), [0.08]);
  const chuxun = output('初旬', true);
  assert.deepEqual(chuxun.effects.filter(effect => effect.type === 'damageScale').map(effect => effect.value), [1.12]);
  const dusk = output('夜烟', true);
  assert.deepEqual(dusk.effects.filter(effect => effect.type === 'resistance').map(effect => [effect.mode, effect.value]), [['pctReduce', 0.2]]);
  const irene = output('艾丽妮', true);
  assert.deepEqual(irene.effects.filter(effect => effect.type === 'defPen').map(effect => [effect.mode, effect.value]), [['pct', 0.5]]);
  const mui = output('谬因', true);
  assert.deepEqual(mui.effects.filter(effect => effect.type === 'resPen').map(effect => [effect.mode, effect.value]), [['flat', 10]]);
  const kirin = output('麒麟R夜刀', true);
  const kirinOff = output('麒麟R夜刀', false);
  const extra = kirin.damageComponents.find(component => component.id === 'talent-always-shuang');
  assert.ok(extra);
  assert.deepEqual([extra.damageType, extra.trigger.type, extra.base.scale], ['arts', 'onHit', 0.2]);
  assert.equal(kirinOff.damageComponents.some(component => component.id === 'talent-always-shuang'), false);
  const before = describeTalents(kirin.op.id, kirin.panel, { operator: kirin.op, skillRule: null, talentInputs: {} })
    .find(item => item.name === '双雷剑麒麟');
  assert.equal(before.status, 'conditional');
  assert.match(before.missing.join(''), /未勾选「天赋是否常驻生效」/);
  const after = describeTalents(kirin.op.id, kirin.panel, {
    operator: kirin.op, skillRule: null, talentInputs: { [kirin.key]: true },
  }).find(item => item.name === '双雷剑麒麟');
  assert.equal(after.status, 'modeled');
  assert.equal(after.inputs[0].checked, true);
  assert.equal(after.components.length, 1);

  let state = setSkillSelection(setOperatorSelection(createInitialState(), kirin.op.id), 'sk1');
  const offResult = calculate(state);
  let html = renderTalentCard(state);
  assert.match(html, /data-talent-id="char_1029_yato2:talent:1"/);
  assert.match(html, /data-talent-input="char_1029_yato2:talent:1:alwaysActive"/);
  assert.match(html, /天赋是否常驻生效/);
  assert.match(html, /攻击额外造成攻击力20%的法术伤害/);
  assert.match(html, /生效条件/);
  assert.match(html, /未勾选「天赋是否常驻生效」/);
  state = setTalentInput(state, 'char_1029_yato2:talent:1:alwaysActive', true);
  const onResult = calculate(state);
  assert.ok(onResult.executions?.some(component => component.id === 'talent-always-shuang'));
  assert.ok(onResult.summary.roundDamage > offResult.summary.roundDamage);
  html = renderTalentCard(state);
  assert.match(html, /data-talent-input="char_1029_yato2:talent:1:alwaysActive"[^>]*checked/);
  assert.match(html, /已计入/);
  const token = encodeState(state);
  const raw = JSON.parse(Buffer.from(token, 'base64url').toString());
  assert.ok(raw.requiredFeatures.includes('talents-v1'));
  assert.deepEqual(decodeState(token).talentInputs, { 'char_1029_yato2:talent:1:alwaysActive': true });
});

test('39 个天赋块注册常驻生效开关，游侠改用周围敌人数量条件', () => {
  let switches = 0;
  const names = [];
  for (const op of PRTS_OPERATORS) {
    const panel = computeOperatorPanel(op, { id: op.id, potential: 1, moduleId: 'none', moduleStage: 3 });
    const baseInputs = {};
    const baseline = resolveIntrinsics(op.id, panel, { talentInputs: baseInputs });
    const details = describeTalents(op.id, panel, { operator: op, skillRule: null, talentInputs: {} });
    for (const item of details) {
      const input = item.inputs.find(entry => entry.label === '天赋是否常驻生效');
      if (!input) continue;
      switches += 1;
      names.push(`${op.name} · ${item.name}`);
      const on = resolveIntrinsics(op.id, panel, { talentInputs: { [input.key]: true } });
      const changed = JSON.stringify({ effects: on.effects, components: on.damageComponents })
        !== JSON.stringify({ effects: baseline.effects, components: baseline.damageComponents });
      assert.ok(changed, `${op.name} ${item.name} 开启后没有贡献`);
      const checked = describeTalents(op.id, panel, {
        operator: op, skillRule: null, talentInputs: { [input.key]: true },
      }).find(entry => entry.id === item.id);
      assert.ok(['modeled', 'partial'].includes(checked.status), `${op.name} ${item.name} ${checked.status}`);
      assert.equal(checked.inputs.find(entry => entry.key === input.key).checked, true);
    }
  }
  assert.equal(switches, 39, `开关数量变化：${switches}`);
  assert.ok(!names.includes('玛恩纳 · 游侠'));
  assert.ok(names.some(name => name.includes('艾丽妮')) && names.some(name => name.includes('麒麟R夜刀')));
  assert.ok(!names.some(name => name.includes('艾拉')), '艾拉正中靶心改为主击概率替换，不再使用常驻附伤开关');
});

test('未接入计算的天赋仍在页面上显示原文与计入说明', () => {
  const op = PRTS_OPERATORS.find(operator => operator.name === '卡缇');
  assert.ok(op);
  const state = setOperatorSelection(createInitialState(), op.id);
  const html = renderTalentCard(state);
  assert.match(html, /data-talent-id="char_209_ardign:talent:1"/);
  assert.match(html, /class="talent-item talent-unmodeled"/);
  assert.match(html, /生命上限\+12%/);
  assert.match(html, /这项天赋仅供查阅。/);
  assert.match(html, /全部天赋原文 · 生效版本 \/ 计入状态 \/ 条件输入 \/ 计入说明/);
});

test('杜宾新人教官不计自身，INS-Y 实训义务按开关与二三级生效并保留分享', (t) => {
  const previousConditionMode = getConditionDefaultMode();
  setConditionDefaultMode('full');
  t.after(() => setConditionDefaultMode(previousConditionMode));
  const id = 'char_130_doberm';
  const inputKey = `${id}:talent:2:threeStarOnField`;
  const op = getOperatorById(id);
  assert.equal(op.stars, 4);
  const build = (moduleId = 'none', stage = 3, value) => {
    let state = setOperatorSelection(createInitialState(), id);
    state = setSkillSelection(state, 'sk2');
    state = setSkillLevelSelection(state, 10);
    if (moduleId !== 'none') {
      state = setModuleStageSelection(setModuleSelection(state, moduleId), stage);
    }
    if (value !== undefined) state = setTalentInput(state, inputKey, value);
    return state;
  };
  const detailsOf = state => describeTalents(id, computeOperatorPanel(op, state.operator), {
    operator: op, skillRule: skillRule(op, getSkill(op, 'sk2'), 10),
    talentInputs: state.talentInputs ?? {},
  });

  const state = build();
  let details = detailsOf(state);
  const instructor = details.find(item => item.id === `${id}:talent:1`);
  assert.equal(instructor.status, 'unmodeled');
  assert.match(instructor.text, /所有三星干员/);
  assert.equal(instructor.effects.length, 0);
  assert.equal(instructor.included, false);
  let duty = details.find(item => item.id === `${id}:talent:2`);
  assert.equal(duty.status, 'conditional');
  assert.equal(duty.inputs.length, 0);
  assert.equal(duty.effects.length, 0);
  assert.equal(calculate(state).summary.aspd, 100);
  assert.doesNotMatch(renderTalentCard(state), /threeStarOnField/);

  const stage1 = build('mod1', 1);
  assert.equal(computeOperatorPanel(op, stage1.operator).aspdBonus, 5);
  assert.equal(calculate(stage1).summary.aspd, 105);
  assert.equal(calculate(setTalentInput(stage1, inputKey, true)).summary.aspd, 105);
  assert.equal(calculate(setTalentInput(stage1, inputKey, false)).summary.aspd, 105);
  duty = detailsOf(stage1).find(item => item.id === `${id}:talent:2`);
  assert.equal(duty.status, 'conditional');
  assert.equal(duty.inputs.length, 0);
  assert.doesNotMatch(renderTalentCard(stage1), /threeStarOnField/);

  const stage2 = build('mod1', 2);
  assert.equal(computeOperatorPanel(op, stage2.operator).aspdBonus, 5);
  assert.equal(calculate(stage2).summary.aspd, 115);
  assert.equal(calculate(setTalentInput(stage2, inputKey, true)).summary.aspd, 115);
  duty = detailsOf(stage2).find(item => item.id === `${id}:talent:2`);
  assert.equal(duty.status, 'modeled');
  assert.equal(duty.included, true);
  assert.deepEqual(duty.inputs.map(input => [input.key, input.checked]), [[inputKey, true]]);
  assert.match(duty.effects[0].source, /实训义务 · 攻击速度 \+10/);
  assert.match(renderTalentCard(stage2), /data-talent-input="char_130_doberm:talent:2:threeStarOnField"[^>]*checked/);

  const off2 = setTalentInput(stage2, inputKey, false);
  assert.equal(calculate(off2).summary.aspd, 105);
  duty = detailsOf(off2).find(item => item.id === `${id}:talent:2`);
  assert.equal(duty.status, 'conditional');
  assert.equal(duty.included, false);
  assert.equal(duty.inputs[0].checked, false);
  assert.match(duty.missing.join(''), /未勾选「场上有三星干员」/);
  assert.doesNotMatch(renderTalentCard(off2), /data-talent-input="char_130_doberm:talent:2:threeStarOnField"[^>]*checked/);

  const stage3 = build('mod1', 3);
  assert.equal(calculate(stage3).summary.aspd, 120);
  assert.equal(calculate(setTalentInput(stage3, inputKey, true)).summary.aspd, 120);
  assert.equal(calculate(setTalentInput(stage3, inputKey, false)).summary.aspd, 105);
  duty = detailsOf(stage3).find(item => item.id === `${id}:talent:2`);
  assert.match(duty.effects[0].source, /实训义务 · 攻击速度 \+15/);

  const saved = setTalentInput(stage3, inputKey, false);
  const token = encodeState(saved);
  const raw = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  assert.ok(raw.requiredFeatures.includes('talents-v1'));
  assert.ok(!raw.requiredFeatures.includes('passives-v2'));
  assert.equal(raw.talentInputs[inputKey], false);
  const restored = decodeState(token);
  assert.equal(restored.operator.id, id);
  assert.deepEqual(restored.talentInputs, { [inputKey]: false });
  assert.equal(calculate(restored).summary.aspd, 105);
});
