import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { prepareExecution } from '../src/runtime/mechanics/execution-bindings.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const close = (actual, expected, label = '') =>
  assert.ok(Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), label + actual + ' != ' + expected);
const metric = summary => summary.totalDamage ?? summary.castDamage ?? summary.scenarioDamage ?? summary.roundDamage;
const find = (result, id) => result.executions.find(row => row.id === id);
const single = (summary, scale, damageType) => {
  const raw = summary.finalAtk * scale;
  if (damageType === 'physical') return Math.max(raw - summary.effectiveDefense, raw * 0.05);
  if (damageType === 'arts') return Math.max(raw * (100 - summary.effectiveRes) / 100, raw * 0.05);
  return raw;
};

test('B8 维伊 S3 “用赤铁铭记”：初击与额外弹射按有效次数另计，战争技艺跳数独立', () => {
  const id = 'char_4226_veen';
  const initialKey = 'char_4226_veen:skill:sk3:initialHits';
  const bounceKey = 'char_4226_veen:skill:sk3:extraBounces';
  const bounceScales = [1.1, 1.1, 1.2, 1.3, 1.3, 1.3, 1.4, 1.5, 1.5, 1.65];
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk3', i + 1);
    Object.assign(base.enemy, { defense: 500, resistance: 30 });
    const zeroState = setTalentInput(setTalentInput(base, initialKey, 0), bounceKey, 0);
    const zero = run(zeroState);
    assert.equal(find(zero, 'veen-initial-hit'), undefined, 'Lv.' + (i + 1) + ' 初击 0');
    assert.equal(find(zero, 'veen-extra-bounce'), undefined, 'Lv.' + (i + 1) + ' 弹射 0');
    const warZero = find(zero, 'veen-war-craft');
    assert.ok(warZero, 'Lv.' + (i + 1) + ' 战争技艺行');
    assert.equal(warZero.trigger, 'explicitCount');
    assert.equal(warZero.expectedCount, 5);
    const dflt = run(base);
    const initRow = find(dflt, 'veen-initial-hit');
    const bounceRow = find(dflt, 'veen-extra-bounce');
    const warDef = find(dflt, 'veen-war-craft');
    assert.ok(initRow && bounceRow && warDef, 'Lv.' + (i + 1) + ' 默认附伤行');
    assert.equal(initRow.trigger, 'explicitCount');
    assert.equal(initRow.expectedCount, 1);
    assert.equal(bounceRow.trigger, 'explicitCount');
    assert.equal(bounceRow.expectedCount, 2);
    const initHit = single(zero.summary, 1, 'arts');
    const bounceHit = single(zero.summary, bounceScales[i], 'arts');
    close(initRow.singleDamage, initHit, 'Lv.' + (i + 1) + ' 初击单次 ');
    close(bounceRow.singleDamage, bounceHit, 'Lv.' + (i + 1) + ' 弹射单次 ');
    close(metric(dflt.summary) - metric(zero.summary), initHit + bounceHit * 2, 'Lv.' + (i + 1) + ' 默认附伤合计 ');
    close(warDef.total, warZero.total, 'Lv.' + (i + 1) + ' 战争技艺不随次数重复乘 ');
    const p0 = find(zero, 'primary');
    const pd = find(dflt, 'primary');
    close(pd.singleDamage, p0.singleDamage, 'Lv.' + (i + 1) + ' 主击不重复乘 ');
    assert.equal(pd.expectedCount, 1);
    const capped = run(setTalentInput(setTalentInput(base, initialKey, 99), bounceKey, 99));
    assert.equal(find(capped, 'veen-initial-hit').expectedCount, 1);
    assert.equal(find(capped, 'veen-extra-bounce').expectedCount, 2);
    close(metric(capped.summary), metric(dflt.summary), 'Lv.' + (i + 1) + ' 上限封顶 ');
    const oneBounce = run(setTalentInput(setTalentInput(base, initialKey, 0), bounceKey, 1));
    close(metric(oneBounce.summary) - metric(zero.summary), bounceHit, 'Lv.' + (i + 1) + ' 1 次额外弹射 ');
    const oneInit = run(setTalentInput(setTalentInput(base, initialKey, 1), bounceKey, 0));
    close(metric(oneInit.summary) - metric(zero.summary), initHit, 'Lv.' + (i + 1) + ' 1 次初击 ');
  }
  const r = run(setup(id, 'sk3', 10));
  assert.match(r.coverage.reason, /一次弹射/);
  assert.doesNotMatch(r.coverage.missing.join(''), /未计初击|未计.*战争技艺/);
});

test('B8 提丰 S2 冰原秩序：额外箭矢按有效次数独立扣防，当前包默认额外一箭', () => {
  const id = 'char_2012_typhon';
  const key = 'char_2012_typhon:skill:sk2:explicitCount';
  for (let i = 0; i < 10; i++) {
    const base = setup(id, 'sk2', i + 1);
    Object.assign(base.enemy, { defense: 500, resistance: 30 });
    const zero = run(setTalentInput(base, key, 0));
    const one = run(setTalentInput(base, key, 1));
    const capped = run(setTalentInput(base, key, 99));
    const dflt = run(base);
    assert.equal(find(zero, 'typhon2-extra-arrow'), undefined, 'Lv.' + (i + 1) + ' 0 支');
    const defaultRow = find(dflt, 'typhon2-extra-arrow');
    assert.ok(defaultRow, 'Lv.' + (i + 1) + ' 默认 1 支');
    assert.equal(defaultRow.trigger, 'explicitCount');
    assert.equal(defaultRow.expectedCount, 1);
    const oneRow = find(one, 'typhon2-extra-arrow');
    const capRow = find(capped, 'typhon2-extra-arrow');
    assert.ok(oneRow && capRow, 'Lv.' + (i + 1) + ' 额外箭矢行');
    assert.equal(oneRow.trigger, 'explicitCount');
    assert.equal(oneRow.expectedCount, 1);
    assert.equal(capRow.expectedCount, 1);
    const hit = single(zero.summary, 1, 'physical');
    close(defaultRow.singleDamage, hit, 'Lv.' + (i + 1) + ' 默认单支箭 ');
    close(oneRow.singleDamage, hit, 'Lv.' + (i + 1) + ' 单支箭 ');
    close(metric(one.summary) - metric(zero.summary), hit, 'Lv.' + (i + 1) + ' 额外一箭增量 ');
    close(metric(dflt.summary), metric(one.summary), 'Lv.' + (i + 1) + ' 默认与 1 支一致 ');
    close(one.summary.roundDamage, zero.summary.roundDamage, 'Lv.' + (i + 1) + ' 主击不重复 ');
    const p0 = find(zero, 'primary');
    const pd = find(one, 'primary');
    close(pd.singleDamage, p0.singleDamage, 'Lv.' + (i + 1) + ' 主击伤害 ');
    assert.equal(pd.expectedCount, 1);
  }
  const base = setup(id, 'sk2', 10);
  const manual = setTalentInput(base, key, 1);
  const restored = decodeState(encodeState(manual));
  assert.equal(restored.talentInputs[key], 1);
  close(metric(run(restored).summary), metric(run(manual).summary), '分享往返 ');
  close(metric(run(automaticCounts(manual)).summary), metric(run(base).summary), '快速默认 ');
});

test('B8 保留缺口：温蒂位移真伤、歌蕾蒂娅 HOK-X、龙之箭重复命中不重复补段', () => {
  const weedy = run(setup('char_400_weedy', 'sk3'));
  assert.match(weedy.coverage.missing.join(''), /位移真实伤害/);
  assert.ok(weedy.executions.every(row => row.damageType === 'arts'), '温蒂仅保留主炮法伤');
  const glady = run(setup('char_474_glady', 'sk3'));
  assert.equal(glady.summary.castRounds, 6);
  assert.equal(glady.executions.length, 1);
  const gladyOperator = getOperatorById('char_474_glady');
  const hokModule = gladyOperator.modules.find(item => item.type === 'HOK-X');
  assert.ok(hokModule, '歌蕾蒂娅缺少 HOK-X');
  const hokState = setModuleStageSelection(
    setModuleSelection(setup('char_474_glady', 'sk3'), hokModule.id), 3);
  assert.match(run(hokState).coverage.missing.join(''), /HOK-X/);
  const orchid = run(setup('char_1048_orchd2', 'sk3'));
  assert.equal(orchid.executions.filter(row => row.damageType === 'physical').length, 1);
  assert.equal(orchid.executions.filter(row => row.damageType === 'arts').length, 1);
  assert.match(orchid.coverage.missing.join(''), /重复命中/);
});

test('B8 提丰 S2 SIE-X 重目标：主箭与额外箭同享 115%，独立扣防，稳定 DPS 排除首击增伤', () => {
  const id = 'char_2012_typhon';
  const modules = getOperatorById(id).modules;
  const siex = modules.find(item => item.type === 'SIE-X');
  const siey = modules.find(item => item.type === 'SIE-Y');
  assert.ok(siex && siey, '提丰 SIE 模组缺失');
  const heavyKey = 'char_2012_typhon:module:siex:heavyTarget';
  const arrowKey = 'char_2012_typhon:skill:sk2:explicitCount';
  const firstKey = 'char_2012_typhon:talent:2:alwaysActive';
  const armored = state => ({ ...state, enemy: { ...state.enemy, defense: 500, resistance: 30 } });
  const base = setModuleStageSelection(setModuleSelection(setup(id, 'sk2'), siex.id), 2);
  const make = (heavy, arrows) => armored(setTalentInput(
    setTalentInput(base, heavyKey, heavy), arrowKey, arrows));
  const on = run(make(true, 1));
  const off = run(make(false, 1));
  for (const [label, result, scale] of [['开启', on, 1.15], ['关闭', off, 1]]) {
    const m = result.summary;
    const hit = single(m, scale, 'physical');
    const main = find(result, 'primary');
    const extra = find(result, 'typhon2-extra-arrow');
    assert.ok(main && extra, label + ' 附伤行');
    close(main.singleDamage, hit, label + ' 主箭 ');
    close(extra.singleDamage, hit, label + ' 额外箭 ');
    close(extra.singleDamage, main.singleDamage, label + ' 两箭独立扣防 ');
    close(result.skillOutput.dps, (main.singleDamage + extra.singleDamage) / m.actualInterval, label + ' 稳定 DPS ');
  }
  const zero = run(make(true, 0));
  assert.equal(find(zero, 'typhon2-extra-arrow'), undefined, '额外箭 0');
  close(zero.skillOutput.dps, find(zero, 'primary').singleDamage / zero.summary.actualInterval, '单箭稳定 DPS ');
  const firstOn = run(armored(setTalentInput(make(true, 1), firstKey, true)));
  close(firstOn.skillOutput.dps, on.skillOutput.dps, '排除首击增伤 ');
  const other = run(armored(setTalentInput(setTalentInput(
    setModuleStageSelection(setModuleSelection(setup(id, 'sk2'), siey.id), 2), heavyKey, true), arrowKey, 1)));
  const otherHit = single(other.summary, 1, 'physical');
  close(find(other, 'primary').singleDamage, otherHit, 'SIE-Y 主箭 ');
  close(find(other, 'typhon2-extra-arrow').singleDamage, otherHit, 'SIE-Y 额外箭 ');
});

test('B8 忍冬 S2 追凶：当前包放行独立法伤，SOL-X 换阶、非零法抗与保底分别结算', () => {
  const id = 'char_4026_vulpis';
  const talentKey = 'char_4026_vulpis:talent:1:alwaysActive';
  const base = setup(id, 'sk2');
  const on = run(base);
  close(on.summary.roundDamage, 2052.6, '专三默认 ');
  close(on.skillOutput.totalDamage, 2052.6, '专三本次释放 ');
  const off = run(setTalentInput(base, talentKey, false));
  close(off.summary.roundDamage, 1866, '关闭追凶 ');
  assert.equal(find(off, 'talent-always-zhuixiong'), undefined, '关闭后无追凶行');
  assert.equal(find(on, 'talent-always-zhuixiong').damageType, 'arts', '追凶为法术伤害');
  const resisted = run({ ...base, enemy: { ...base.enemy, resistance: 30 } });
  close(find(resisted, 'primary').singleDamage, single(resisted.summary, 3, 'arts'), '非零抗主击 ');
  close(find(resisted, 'talent-always-zhuixiong').singleDamage,
    single(resisted.summary, 0.3, 'arts'), '非零抗追凶 ');
  const floored = run({ ...base, enemy: { ...base.enemy, resistance: 100 } });
  close(find(floored, 'primary').singleDamage, single(floored.summary, 3, 'arts'), '保底主击 ');
  close(find(floored, 'talent-always-zhuixiong').singleDamage,
    single(floored.summary, 0.3, 'arts'), '保底追凶 ');
  const solx = getOperatorById(id).modules.find(item => item.type === 'SOL-X');
  assert.ok(solx, '忍冬 SOL-X 模组缺失');
  let stage2Talent = null;
  for (const [stage, scale] of [[2, 0.35], [3, 0.4]]) {
    const state = {
      ...setModuleStageSelection(setModuleSelection(base, solx.id), stage),
      enemy: { ...base.enemy, resistance: 30 },
    };
    const result = run(state);
    const m = result.summary;
    const main = find(result, 'primary');
    const talent = find(result, 'talent-always-zhuixiong');
    assert.ok(talent, `SOL-X ${stage} 级追凶行`);
    close(main.singleDamage, single(m, 3, 'arts'), `SOL-X ${stage} 级主击 `);
    close(talent.singleDamage, single(m, scale, 'arts'), `SOL-X ${stage} 级追凶 `);
    close(m.roundDamage, main.singleDamage + talent.singleDamage, `SOL-X ${stage} 级合计 `);
    if (stage === 2) stage2Talent = talent.singleDamage;
    else assert.ok(talent.singleDamage > stage2Talent, 'SOL-X 换阶追凶提高');
  }
  const planFor = () => ({
    facts: { primaryUnit: 'impact' },
    damageComponents: [
      { id: 'talent-always-zhuixiong', trigger: { type: 'onHit' } },
      { id: 'other', trigger: { type: 'onHit' } },
    ],
  });
  const bind = skill => ({ operator: { id }, skill: { id: skill } });
  assert.deepEqual(prepareExecution(planFor(), bind('sk2')).damageComponents.map(item => item.id),
    ['talent-always-zhuixiong'], 'sk2 仅放行追凶');
  assert.deepEqual(prepareExecution(planFor(), bind('sk1')).damageComponents, [], 'sk1 清空 onHit');
});
