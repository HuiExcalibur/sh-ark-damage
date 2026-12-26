import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { resistanceMetric, DEFAULT_CURVE_LIMITS } from '../src/runtime/application/resistance-curve.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
} from '../src/runtime/state/defaults.js';
import { renderQuickCard, renderEnemyCard } from '../src/runtime/ui/controls.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import { renderDockMarkup } from '../src/runtime/ui/result-dock.js';

const near = (a, b, message = '') => assert.ok(Math.abs(a - b) < 1e-7, `${message}${a} != ${b}`);

function degenbrecherState() {
  let state = setOperatorSelection(createInitialState(), 'char_4116_blkkgt');
  state = setSkillSelection(state, 'sk1');
  return setSkillLevelSelection(state, 7);
}

const setupState = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);

test('物理伤害曲线：默认 3000 防御上限、0 防 0 抗基准与当前点取本次伤害', () => {
  const state = degenbrecherState();
  state.enemy.defense = 1000;
  const result = calculate(state, { adapter: standardAdapter, withCurve: true });
  const curve = result.resistanceCurve;
  assert.equal(result.skillOutput.type, 'single');
  assert.equal(curve.damageType, 'physical');
  assert.equal(curve.axisKey, 'defense');
  assert.equal(curve.maxX, 3000);
  assert.equal(curve.points.length, 41);
  assert.equal(curve.points[0].x, 0);
  assert.equal(curve.points.at(-1).x, 3000);
  assert.equal(curve.currentX, 1000);
  assert.equal(curve.currentInRange, true);
  near(curve.currentY, result.skillOutput.totalDamage);
  const zero = structuredClone(state);
  zero.enemy.defense = 0;
  zero.enemy.resistance = 0;
  const zeroResult = calculate(zero, { adapter: standardAdapter });
  near(curve.baselineY, zeroResult.skillOutput.totalDamage);
  near(curve.points[0].y, curve.baselineY);
  const sampleState = structuredClone(state);
  sampleState.enemy.defense = 1500;
  const sample = calculate(sampleState, { adapter: standardAdapter });
  near(curve.points.find(item => item.x === 1500).y, sample.skillOutput.totalDamage);
  for (let index = 1; index < curve.points.length; index += 1) {
    assert.ok(curve.points[index].y <= curve.points[index - 1].y + 1e-9);
  }
  assert.equal(curve.metricLabel, '本次伤害');
  assert.equal(curve.currentY, result.skillOutput.totalDamage);
});

test('法术曲线跟随法抗；上限可改，默认 50', () => {
  let state = setOperatorSelection(createInitialState(), 'char_173_slchan');
  state = setSkillSelection(state, 'sk1');
  state = setSkillLevelSelection(state, 10);
  state.enemy.resistance = 30;
  const defaults = calculate(state, { adapter: standardAdapter, withCurve: true });
  assert.equal(defaults.summary.damageType, 'arts');
  assert.equal(defaults.resistanceCurve.maxX, 50);
  assert.equal(defaults.resistanceCurve.axisKey, 'resistance');
  const custom = calculate(state, {
    adapter: standardAdapter,
    withCurve: true,
    curveLimits: { defense: 3000, resistance: 80, elementalResistance: 100 },
  });
  assert.equal(custom.resistanceCurve.maxX, 80);
  assert.equal(custom.resistanceCurve.points.at(-1).x, 80);
  assert.equal(custom.resistanceCurve.currentX, 30);
  near(custom.resistanceCurve.currentY, custom.summary.roundDamage);
});

test('真实伤害不生成曲线；关闭敌方模块或主结果失败时也不生成', () => {
  const state = degenbrecherState();
  state.skill.damageType = 'true';
  const truth = calculate(state, { adapter: standardAdapter, withCurve: true });
  assert.equal(truth.summary.damageType, 'true');
  assert.equal(truth.resistanceCurve, undefined);
  assert.ok(!renderResultPanel(truth, state, standardAdapter).includes('resistance-curve-card'));

  const physical = degenbrecherState();
  physical.enemy.enabled = false;
  assert.equal(calculate(physical, { adapter: standardAdapter, withCurve: true }).resistanceCurve, undefined);
  physical.enemy.enabled = true;
  physical.moduleOverrides.enemy = { effects: [] };
  assert.equal(calculate(physical, { adapter: standardAdapter, withCurve: true }).resistanceCurve, undefined);
});

test('当前抗性超过横轴上限时标记超出范围，但当前值仍取主结果', () => {
  const state = degenbrecherState();
  state.enemy.defense = 1000;
  const result = calculate(state, {
    adapter: standardAdapter, withCurve: true,
    curveLimits: { defense: 500, resistance: 50, elementalResistance: 100 },
  });
  assert.equal(result.resistanceCurve.currentInRange, false);
  near(result.resistanceCurve.currentY, result.skillOutput.totalDamage);
  const html = renderResultPanel(result, state, standardAdapter);
  assert.match(html, /超出曲线上限/);
  assert.match(html, /data-action="curve-limit-current"/);
  assert.match(html, /将上限设为当前值/);
});

test('结果卡显示 0 防 0 抗基准、SVG 曲线和上限输入；底栏摘要不重复基准或分享按钮', () => {
  const state = degenbrecherState();
  state.enemy.defense = 1000;
  const result = calculate(state, { adapter: standardAdapter, withCurve: true });
  const html = renderResultPanel(result, state, standardAdapter);
  assert.match(html, /id="resistance-curve-card"/);
  assert.match(html, /0 防 0 抗基准/);
  assert.match(html, /<svg class="resistance-svg"/);
  assert.match(html, /data-curve-limit="defense"/);
  assert.match(html, /value="3000"/);
  assert.match(html, /当前目标 · 防御 1,000/);
  const dock = renderDockMarkup(result, state);
  assert.match(dock, /class="ux-dock"/);
  assert.match(dock, /data-action="ux-details"/);
  assert.match(dock, /<small>本次伤害<\/small><strong>[^<]+<\/strong>/);
  assert.doesNotMatch(dock, /0 防 0 抗基准|分享图片/);
});

test('默认轴上限与输出口径：持续技能使用技能 DPS，无 skillOutput 沿用 primary', () => {
  const state = createInitialState();
  state.enemy.defense = 500;
  const result = calculate(state, { adapter: standardAdapter, withCurve: true });
  assert.equal(result.skillOutput.type, 'duration');
  assert.equal(result.resistanceCurve.metricLabel, '技能 DPS');
  near(result.resistanceCurve.currentY, result.skillOutput.dps);
  near(result.resistanceCurve.currentY, result.summary.dps);
  assert.equal(resistanceMetric({ primary: { label: '每轮合计', value: 123 } }).value, 123);
  assert.equal(resistanceMetric({ primary: { label: '每轮合计', value: 123 } }).label, '每轮合计');
  assert.equal(DEFAULT_CURVE_LIMITS.defense, 3000);
  assert.equal(DEFAULT_CURVE_LIMITS.resistance, 50);
});

test('曲线沿用统一主指标：弹药整匣总伤与永续稳定 DPS，缺主值不生成曲线', () => {
  const typhonState = setupState('char_2012_typhon', 'sk3');
  typhonState.enemy.defense = 500;
  const typhon = calculate(typhonState, { adapter: standardAdapter, withCurve: true });
  assert.equal(typhon.skillOutput.type, 'ammo');
  assert.equal(typhon.resistanceCurve.metricLabel, '整匣总伤');
  near(typhon.resistanceCurve.currentY, typhon.skillOutput.totalDamage);
  const zeroTyphon = structuredClone(typhonState);
  zeroTyphon.enemy.defense = 0;
  zeroTyphon.enemy.resistance = 0;
  near(typhon.resistanceCurve.baselineY,
    calculate(zeroTyphon, { adapter: standardAdapter }).skillOutput.totalDamage);

  const huangState = setupState('char_017_huang', 'sk2');
  const huang = calculate(huangState, { adapter: standardAdapter, withCurve: true });
  assert.equal(huang.skillOutput.type, 'permanent');
  assert.equal(huang.resistanceCurve.metricLabel, '稳定 DPS');
  near(huang.resistanceCurve.currentY, huang.skillOutput.dps);

  const veenState = setupState('char_4226_veen', 'sk3');
  const veen = calculate(veenState, { adapter: standardAdapter, withCurve: true });
  assert.equal(veen.skillOutput.totalDamage, null);
  assert.equal(veen.resistanceCurve, undefined);
});

test('默认过载模式：单段 5% 保底在约 698 防触发，1500 防曲线点与主结果一致', () => {
  const base = createInitialState();
  const at = (defense) => {
    const state = structuredClone(base);
    state.enemy.defense = defense;
    return calculate(state, { adapter: standardAdapter, withCurve: true });
  };
  const edge = at(697);
  const floor = at(698);
  const high = at(1500);
  assert.equal(edge.summary.isMinimum, false);
  assert.equal(floor.summary.isMinimum, true);
  assert.equal(high.summary.isMinimum, true);
  near(high.summary.basicDamage, 734.58, 1e-7);
  near(high.summary.finalDamage, 36.729);
  near(high.summary.dps, floor.summary.dps);
  const point = high.resistanceCurve.points.find(item => item.x === 1500);
  assert.ok(point);
  near(point.y, high.summary.dps);
});

test('快速卡保留目标字段，高级敌方卡提供快速预设', () => {
  const state = degenbrecherState();
  const result = calculate(state, { adapter: standardAdapter, withCurve: true });
  const quick = renderQuickCard(state, standardAdapter, result);
  const enemyState = degenbrecherState();
  enemyState.offense.effects = [{ id: 'test-arts', label: '测试法术附伤', enabled: true, type: 'extra_arts_onHit_fixed', value: 100 }];
  const enemy = renderEnemyCard(enemyState, {});
  for (const label of ['目标防御力', '目标法术抗性']) {
    assert.match(quick, new RegExp(label));
    assert.match(enemy, new RegExp(label));
  }
  for (const label of ['0 / 0 木桩', '500 防 · 20 抗', '4000 防 · 90 抗']) {
    assert.doesNotMatch(quick, new RegExp(label));
    assert.match(enemy, new RegExp(label));
  }
  assert.doesNotMatch(quick, /快速填入目标|data-action="enemy-preset"/);
  assert.match(enemy, /快速填入目标/);
  assert.match(quick, /留空按 0 结算/);
  assert.doesNotMatch(quick, /<span class="field-label">法术抗性<\/span>/);
  assert.doesNotMatch(quick, /quick-baseline/);
});
