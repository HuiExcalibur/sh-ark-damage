import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRTS_INTRINSICS } from '../../../src/tools/source/prts-intrinsics.js';
import { getOperatorById, computeOperatorPanel } from '../../../src/runtime/data/prts-dataset.js';
import { createInitialState, setOperatorSelection, setSkillSelection } from '../../../src/runtime/state/defaults.js';
import { hasPassives, passiveEffects } from '../../../src/runtime/mechanics/passives.js';
import { evaluatePlan } from '../../../src/runtime/engine/calculator.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import { encodeState, readStoredState } from '../../../src/runtime/application/share.js';

test('常驻效果对照 PRTS：最高阶段、每个潜能、每个模组等级只取一个版本', () => {
  const selected = PRTS_INTRINSICS.filter(o => hasPassives(o.id));
  assert.equal(selected.length, 39);
  const legacy = new Set(['香草','翎羽','玫兰莎','安德切尔','史都华德','梓兰','杰西卡','能天使','泡普卡','陈','坚雷','梅','布丁','但书','石英','小满']);
  assert.equal(selected.filter(o => legacy.has(o.name)).length, 16);
  for (const op of selected.filter(o => legacy.has(o.name))) {
    const data = getOperatorById(op.id);
    const builds = [{}, ...data.modules.flatMap(m => [1,2,3].map(moduleStage => ({ moduleId: m.id, moduleStage })))];
    for (const build of builds) for (let potential = 1; potential <= 6; potential++) {
      const panel = computeOperatorPanel(data, { ...build, potential });
      const expected = [];
      for (const talent of op.talents) {
        const row = talent.variants.findLast(({ requirements: r }) => !r.moduleType ||
          (panel.module?.type.endsWith(`-${r.moduleType}`) && panel.moduleStage === r.moduleStage));
        const version = talent.potentialEnhanceAt && potential >= talent.potentialEnhanceAt ? row.enhanced : row;
        const own = version.text.split(/[。；]/)[0];
        const atk = own.match(/攻击力\+(\d+)%/);
        const aspd = own.match(/攻击速度\+(\d+)/);
        const interval = own.match(/攻击间隔[^，。]*?[（(]([+-]?[\d.]+)s?[）)]/);
        if (atk) expected.push(['attack','directPct',Number(atk[1])/100]);
        if (aspd) expected.push(['aspd','add',Number(aspd[1])]);
        if (interval) expected.push(['interval','add',Number(interval[1])]);
      }
      const effects = passiveEffects(op.id, panel).map(e => [e.type,e.mode,e.value]);
      assert.deepEqual(effects, expected, `${op.name} P${potential} ${panel.module?.type} ${panel.moduleStage}`);
    }
  }
  for (const name of ['诗怀雅', '远山', '巡林者']) {
    assert.equal(hasPassives(PRTS_INTRINSICS.find(o => o.name === name).id), false);
  }
});

test('第二批常驻：坚雷只取一个强化档，未加入法术附伤', () => {
  const op = PRTS_INTRINSICS.find(o => o.name === '坚雷');
  const state = setSkillSelection(setOperatorSelection(createInitialState(), op.id), 'sk1');
  for (const stage of [0,1,2,3]) {
    Object.assign(state.operator, { moduleId: stage ? 'mod1' : 'none', moduleStage: stage || 1 });
    const panel = computeOperatorPanel(getOperatorById(op.id), state.operator);
    const result = calculate(state);
    assert.ok(Math.abs(result.summary.finalAtk - panel.baseAtk * (1.8 + [7,7,10,12][stage]/100)) < 1e-8);
    assert.equal(result.coverage.missing.join('').includes('模组法术附伤'), Boolean(stage));
  }
  const raw = JSON.parse(Buffer.from(encodeState(state), 'base64url'));
  assert.deepEqual(raw.requiredFeatures, ['damage-semantics-v2','full-benefit-defaults-v1','passives-v2']);
  assert.equal(readStoredState(raw).notice, '');
  raw.requiredFeatures = [];
  assert.equal(readStoredState(raw).state, null);
});

test('史都华德强力击：常驻加攻与技能倍率分别计算，不重复计入', () => {
  const state = setOperatorSelection(createInitialState(), 'char_210_stward');
  const { summary: metrics, coverage } = calculate(state);
  assert.equal(metrics.damageType, 'arts');
  assert.equal(metrics.attackScale, 1.9);
  assert.equal(metrics.finalDamage, metrics.baseAttack * 1.06 * 1.9);
  assert.equal(coverage.status, 'partial');
  state.skill.measure = 'window';
  assert.equal(calculate(state).summary, null);
});

test('分享声明天赋版本能力', () => {
  const payload = JSON.parse(Buffer.from(encodeState(createInitialState()), 'base64url'));
  assert.ok(payload.requiredFeatures.includes('passives-v1'));
  assert.equal(readStoredState(payload).notice, '');
  payload.requiredFeatures = [];
  assert.equal(readStoredState(payload).state, null);
});

test('旧版无天赋模型保留为纯公式对照，不是当前默认输出', () => {
  const result = calculate(createInitialState());
  const pure = evaluatePlan({ facts: result.facts, effects: result.modules.find(m => m.id === 'skill').effects });
  assert.equal(pure.summary.dps, 4389);
  assert.equal(pure.summary.totalDamage, 65835);
});

test('过载专三：潜能和模组强化不叠加，对空、地面条件和叠层不默认触发', () => {
  for (const [potential, type, hit, rounds, total] of [
    [1, null, 734.58, 21, 77130.90], [3, null, 734.58, 22, 80803.80],
    [4, null, 766.062, 22, 84266.82], [6, null, 780.516, 22, 85856.76],
    [6, 'MAR-X', 844.58, 22, 92903.80], [6, 'MAR-Y', 831.6, 22, 91476],
  ]) {
    const state = createInitialState();
    const modules = getOperatorById(state.operator.id).modules;
    const moduleId = type ? modules.find(m => m.type === type).id : 'none';
    Object.assign(state.operator, { potential, moduleId, moduleStage: 3 });
    const { summary: metrics, coverage } = calculate(state);
    assert.ok(Math.abs(metrics.finalDamage - hit) < 1e-8);
    assert.equal(metrics.attackRounds, rounds);
    assert.ok(Math.abs(metrics.totalDamage - total) < 1e-8);
    if (type === 'MAR-X') assert.match(coverage.missing.join(''), /对空/);
    if (type === 'MAR-Y') assert.match(coverage.missing.join(''), /地面.*防御无视/);
  }
});

test('新接入自身常驻：重型手里剑、掩护打击与探知者', () => {
  const snow = getOperatorById('char_118_yuki');
  const snowPanel = computeOperatorPanel(snow, { potential: 1, moduleId: 'none', moduleStage: 3 });
  assert.deepEqual(passiveEffects(snow.id, snowPanel).map(e => [e.type, e.mode, e.value]), [
    ['attack', 'directPct', 0.2], ['interval', 'add', 0.2],
  ]);
  const snowSkill = setSkillSelection(setOperatorSelection(createInitialState(), snow.id), 'sk1');
  const snowResult = calculate(snowSkill);
  assert.equal(snowResult.summary.finalAtk, 867 * 1.2);
  assert.equal(snowResult.summary.intervalBeforeSpeed, 3);
  assert.equal(snowResult.summary.frames, 90);
  assert.equal(snowResult.summary.attackRounds, 8);
  assert.equal(snowResult.summary.totalDamage, 867 * 1.2 * 8);
  const snowRaw = JSON.parse(Buffer.from(encodeState(snowSkill), 'base64url'));
  assert.ok(snowRaw.requiredFeatures.includes('passives-v2'));

  const frost = getOperatorById('char_193_frostl');
  const frostSkill = setSkillSelection(setOperatorSelection(createInitialState(), frost.id), 'sk2');
  const frostResult = calculate(frostSkill);
  assert.equal(frostResult.summary.intervalBeforeSpeed, 1.3 + 0.15);
  assert.ok(Math.abs(frostResult.summary.rawInterval - 0.9666666666666667) < 1e-12);
  assert.equal(frostResult.summary.frames, 29);
  frostSkill.operator.potential = 4;
  assert.equal(calculate(frostSkill).summary.frames, 28);

  const truth = getOperatorById('char_195_glassb');
  const truthSkill = setSkillSelection(setOperatorSelection(createInitialState(), truth.id), 'sk1');
  const basePanel = computeOperatorPanel(truth, truthSkill.operator);
  assert.deepEqual(passiveEffects(truth.id, basePanel).map(e => [e.type, e.value]), [['aspd', 18]]);
  assert.equal(calculate(truthSkill).summary.aspd, 100 + basePanel.aspdBonus + 18);
  truthSkill.operator.potential = 5;
  const potentialPanel = computeOperatorPanel(truth, truthSkill.operator);
  assert.deepEqual(passiveEffects(truth.id, potentialPanel).map(e => [e.type, e.value]), [['aspd', 21]]);
  const dec = truth.modules.find(module => module.type === 'DEC-Y');
  Object.assign(truthSkill.operator, { moduleId: dec.id, moduleStage: 3 });
  const modulePanel = computeOperatorPanel(truth, truthSkill.operator);
  assert.deepEqual(passiveEffects(truth.id, modulePanel).map(e => [e.type, e.value]), [['aspd', 24]]);
  const truthResult = calculate(truthSkill);
  assert.equal(truthResult.summary.aspd, 100 + modulePanel.aspdBonus + 24);
  assert.match(truthResult.coverage.missing.join(''), /仅计常驻攻速.*额外 \+5\/\+10/);
});
