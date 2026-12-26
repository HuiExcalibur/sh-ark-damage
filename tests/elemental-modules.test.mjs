import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setModuleSelection,
  setModuleStageSelection, setTalentInput, setSkillLevelSelection } from '../src/runtime/state/defaults.js';
import { encodeState, decodeState } from '../src/runtime/application/share.js';
import { automaticCounts } from '../src/runtime/mechanics/condition-inputs.js';
import { renderOperatorCard } from '../src/runtime/ui/controls.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import { shareCardData } from '../src/runtime/ui/share-image.js';

setConditionDefaultMode('full');
const selected = (id, skill, stage) => {
  const state = setModuleStageSelection(setModuleSelection(setOperatorSelection(createInitialState(), id), 'mod2'), stage);
  return setSkillLevelSelection(setSkillSelection(state, skill), 10);
};
const run = state => calculate(state, { adapter: standardAdapter, withCurve: true });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('薇薇安娜 AFT-Δ：灼燃爆发每段追加元素伤害，不吃法术加成、不递归、不加损伤积累', () => {
  const key = 'char_4098_vvana:module:aftdelta:burning';
  const chargedKey = 'char_4098_vvana:skill:sk1:charged';
  for (const stage of [1, 2, 3]) {
    for (const [skill, hits, totalHits] of [['sk1', 3, 3], ['sk2', 1, 38], ['sk3', 2, 16]]) {
      const base = selected('char_4098_vvana', skill, stage);
      const state = { ...base, enemy: { ...base.enemy, resistance: 50, elementalResistance: 20 } };
      const result = run(state);
      const off = run(decodeState(encodeState(setTalentInput(state, key, false))));
      const extra = result.executions?.find(row => row.id === 'aftdelta-burning');
      assert.equal(extra?.expectedCount, totalHits);
      close(extra.singleDamage, result.summary.finalAtk * 0.15 * 0.8);
      close(result.summary.roundDamage - off.summary.roundDamage, extra.singleDamage * hits);
      if (skill === 'sk3') {
        assert.equal(result.summary.windowDuration, 15);
        assert.equal(result.summary.attackRounds, 8);
        assert.equal(result.summary.hitCount, 16);
        close(result.summary.totalDamage - off.summary.totalDamage, extra.singleDamage * totalHits);
      }
      if (skill === 'sk2') {
        assert.equal(result.summary.windowDuration, 35);
        assert.equal(result.summary.attackRounds, 38);
        assert.equal(result.summary.hitCount, 38);
        close(result.summary.totalDamage - off.summary.totalDamage, extra.singleDamage * totalHits);
      }
      close(result.summary.finalDamage, off.summary.finalDamage);
      assert.match(result.coverage.reason, /灼燃.*15%/);
      assert.doesNotMatch(result.warnings.join(''), /不计.*条件.*附伤|不计.*条件模组/);
      assert.equal(run(setModuleSelection(state, 'mod1')).executions?.some(row => row.id === extra.id) ?? false, false);
    }
    const base = selected('char_4098_vvana', 'sk1', stage);
    const state = { ...base, enemy: { ...base.enemy, resistance: 50, elementalResistance: 20 } };
    const off = run(decodeState(encodeState(setTalentInput(setTalentInput(state, chargedKey, false), key, false))));
    const uncharged = run(setTalentInput(state, chargedKey, false));
    const extra = uncharged.executions?.find(row => row.id === 'aftdelta-burning');
    assert.equal(uncharged.summary.hitsPerAttack, 2);
    assert.equal(extra?.expectedCount, 2);
    close(extra.singleDamage, uncharged.summary.finalAtk * 0.15 * 0.8);
    close(uncharged.summary.roundDamage - off.summary.roundDamage, extra.singleDamage * 2);
    close(uncharged.summary.finalDamage, off.summary.finalDamage);
    assert.match(uncharged.coverage.reason, /灼燃.*15%/);
    assert.doesNotMatch(uncharged.warnings.join(''), /不计.*条件.*附伤|不计.*条件模组/);
  }
});

test('塑心三技能：无主击，仅结算精神逆构，零跳与未装备分开', () => {
  const key = 'char_245_cello:module:rity:explicitCount';
  const first = selected('char_245_cello', 'sk3', 1);
  assert.equal(run(first).coverage.status, 'zero');
  for (const [stage, damage] of [[2, 248.5], [3, 373.5]]) {
    const base = selected('char_245_cello', 'sk3', stage);
    const state = setTalentInput(base, 'char_245_cello:module:rity:inRange', false);
    assert.equal(run(setModuleSelection(state, 'none')).coverage.status, 'zero');
    const zero = decodeState(encodeState(setTalentInput(state, key, 0)));
    const zeroResult = run(zero);
    close(zeroResult.summary.scenarioDamage, 0);
    assert.equal(zeroResult.resistanceCurve, undefined, '零跳不生成参考曲线');
    const result = run(automaticCounts(zero));
    assert.equal(result.coverage.status, 'partial');
    assert.doesNotMatch(result.coverage.missing.join(''), /强化.*待核实/);
    assert.ok(result.coverage.reason.includes(String(damage)));
    close(result.summary.scenarioDamage, damage * 15);
    assert.equal(result.summary.hitsPerAttack, 0);
    assert.equal(result.summary.samples, null);
    assert.deepEqual(result.executions.map(row => row.id), ['rity-apoptosis']);
    assert.equal(result.skillOutput.totalDamage, null);
    const curve = result.resistanceCurve;
    assert.ok(curve, '所选次数参考曲线存在');
    assert.equal(curve.damageType, 'elemental');
    assert.equal(curve.axisKey, 'elementalResistance');
    assert.equal(curve.metricLabel, '所选次数伤害（仅参考）');
    assert.equal(curve.isReference, true);
    close(curve.currentY, damage * 15);
    close(curve.currentY, result.summary.scenarioDamage);
    close(curve.baselineY, damage * 15);
    assert.equal(curve.points.length, 41);
    assert.ok(curve.points.at(-1).y < curve.baselineY, '元素抗性轴影响参考曲线');
    const custom = setTalentInput({ ...base, enemy: { ...base.enemy, elementalResistance: 20 } }, key, 3);
    const customResult = run(custom);
    close(customResult.summary.scenarioDamage, damage * 0.8 * 1.1 * 3);
    const customCurve = customResult.resistanceCurve;
    assert.ok(customCurve, '所选次数参考曲线存在');
    assert.equal(customCurve.metricLabel, '所选次数伤害（仅参考）');
    assert.equal(customCurve.isReference, true);
    close(customCurve.currentY, customResult.summary.scenarioDamage);
    const card = shareCardData({ state, result, adapter: standardAdapter, versions: {} });
    assert.deepEqual(card.stats[2], ['有效跳数', '15 跳']);
    const html = renderResultPanel(result, state, standardAdapter);
    for (const text of [JSON.stringify(card), html]) {
      assert.match(text, /15 跳/);
      assert.doesNotMatch(text, /技能反伤|主伤单段|每轮主伤|主击 0|主攻击/);
    }
    assert.match(html, /所选次数伤害（仅参考）/);
    assert.match(html, /当前曲线只反映所选次数伤害，与上方主结果的计算范围不同/);
  }
});

test('塑心三技能：十档强化只改变单跳基数，切回二技能恢复原值', () => {
  for (const [stage, first, step, normal] of [[2, 159.4, 9.9, 100], [3, 239.4, 14.9, 150]]) {
    const state = selected('char_245_cello', 'sk3', stage);
    for (let level = 1; level <= 10; level++) {
      const result = run(setSkillLevelSelection(state, level));
      close(result.summary.basicDamage, first + (level - 1) * step);
      close(result.summary.scenarioDamage, (first + (level - 1) * step) * 1.1 * 15);
    }
    close(run(setSkillSelection(state, 'sk2')).executions.at(-1).basicDamage, normal);
  }
});

test('塑心 RIT-Y：一次爆发独立跳数，范围脆弱仅影响元素伤害，快速重置但保留高级零跳', () => {
  const key = 'char_245_cello:module:rity:explicitCount';
  for (const skill of ['sk1']) {
    const first = selected('char_245_cello', skill, 1);
    assert.equal(run(first).summary.scenarioDamage, undefined);
    assert.doesNotMatch(renderOperatorCard(first, {}), /rity:explicitCount/);
    for (const [stage, damage] of [[2, 100], [3, 150]]) {
      const base = selected('char_245_cello', skill, stage);
      const state = { ...base, enemy: { ...base.enemy, resistance: 50, elementalResistance: 20 } };
      const zero = decodeState(encodeState(setTalentInput(state, key, 0)));
      const quick = automaticCounts(zero);
      const result = run(quick);
      const main = result.summary.finalAtk * (skill === 'sk1' ? 3 : 1) * 0.5;
      const zeroResult = run(zero);
      close(zeroResult.summary.scenarioDamage, main);
      assert.equal(zeroResult.resistanceCurve, undefined, '零跳不生成参考曲线');
      close(result.summary.scenarioDamage, main + damage * 0.8 * 1.1 * 15);
      assert.equal(result.skillOutput.totalDamage, null, '本次伤害待补');
      const curve = result.resistanceCurve;
      assert.ok(curve, '所选次数参考曲线存在');
      assert.equal(curve.damageType, 'arts');
      assert.equal(curve.axisKey, 'resistance');
      assert.equal(curve.metricLabel, '所选次数伤害（仅参考）');
      assert.equal(curve.isReference, true);
      close(curve.currentY, result.summary.scenarioDamage);
      close(curve.currentY, main + damage * 0.8 * 1.1 * 15);
      close(curve.baselineY, main * 2 + damage * 1.1 * 15);
      close(curve.points.find(point => point.x === 30).y, main * 1.4 + damage * 0.8 * 1.1 * 15);
      const outside = setTalentInput(setTalentInput(state, key, 3), 'char_245_cello:module:rity:inRange', false);
      close(run(outside).summary.scenarioDamage, main + damage * 0.8 * 3);
      assert.equal(zero.talentInputs[key], 0);
      const html = renderResultPanel(result, quick, standardAdapter);
      assert.match(html, /凋亡爆发 15 跳/);
      assert.doesNotMatch(html, /受击|data-talent-number/);
    }
  }
});

test('塑心 S2 RIT-Y：20 秒 19 轮主击加一次爆发独立跳数，0/默认/3 跳、曲线、显示、快速与高级分别手算', () => {
  const key = 'char_245_cello:module:rity:explicitCount';
  const first = selected('char_245_cello', 'sk2', 1);
  assert.equal(run(first).summary.scenarioDamage, undefined);
  assert.doesNotMatch(renderOperatorCard(first, {}), /rity:explicitCount/);
  for (const [stage, atk, tickBase, singleText, tickText, burstText, totalText, dpsText] of [
    [2, 555, 100, '277.50', '88.00', '1,320.00', '6,592.50', '329.63'],
    [3, 560, 150, '280.00', '132.00', '1,980.00', '7,300.00', '365.00'],
  ]) {
    const base = selected('char_245_cello', 'sk2', stage);
    const state = { ...base, enemy: { ...base.enemy, resistance: 50, elementalResistance: 20 } };
    const zero = decodeState(encodeState(setTalentInput(state, key, 0)));
    const quick = automaticCounts(zero);
    const result = run(quick);
    const m = result.summary;
    const mainSingle = atk * 0.5;
    const mainTotal = mainSingle * 19;
    const tick = tickBase * 0.8 * 1.1;
    assert.equal(m.measure, 'window');
    assert.equal(m.windowDuration, 20);
    assert.equal(m.frames, 30);
    assert.equal(m.attackRounds, 19);
    assert.equal(m.hitCount, 19);
    close(m.finalAtk, atk);
    close(m.roundDamage, mainSingle);
    close(m.hitDamage, mainSingle);
    assert.equal(m.scenarioDamage, undefined);
    assert.deepEqual(result.executions.map(row => [row.id, row.damageType, row.trigger, row.expectedCount]),
      [['primary', 'arts', 'onHit', 19], ['rity-apoptosis', 'elemental', 'explicitCount', 15]]);
    close(result.executions[0].singleDamage, mainSingle);
    close(result.executions[0].total, mainTotal);
    close(result.executions[1].singleDamage, tick);
    close(result.executions[1].total, tick * 15);
    close(m.totalDamage, mainTotal + tick * 15);
    close(m.dps, (mainTotal + tick * 15) / 20);
    const zeroResult = run(zero);
    close(zeroResult.summary.totalDamage, mainTotal);
    close(zeroResult.summary.dps, mainTotal / 20);
    assert.equal(zeroResult.executions[1].expectedCount, 0);
    assert.equal(zero.talentInputs[key], 0);
    assert.match(renderOperatorCard(zero, {}),
      /data-talent-number="char_245_cello:module:rity:explicitCount" value="0" step="1" min="0" max="15"/);
    assert.ok(renderResultPanel(zeroResult, zero, standardAdapter)
      .includes(`主击 ${singleText} · 凋亡爆发 0 跳 · 模组附伤 0.00`));
    assert.equal(quick.talentInputs?.[key], undefined);
    close(run(state).summary.totalDamage, mainTotal + tick * 15);
    assert.equal(run(state).executions[1].expectedCount, 15);
    const three = decodeState(encodeState(setTalentInput(state, key, 3)));
    const threeResult = run(three);
    close(threeResult.summary.totalDamage, mainTotal + tick * 3);
    close(threeResult.summary.dps, (mainTotal + tick * 3) / 20);
    assert.equal(threeResult.executions[1].expectedCount, 3);
    assert.match(renderOperatorCard(three, {}),
      /data-talent-number="char_245_cello:module:rity:explicitCount" value="3" step="1" min="0" max="15"/);
    const outside = setTalentInput(three, 'char_245_cello:module:rity:inRange', false);
    const outsideResult = run(outside);
    close(outsideResult.executions[1].singleDamage, tickBase * 0.8);
    close(outsideResult.summary.totalDamage, mainTotal + tickBase * 0.8 * 3);
    close(outsideResult.summary.dps, (mainTotal + tickBase * 0.8 * 3) / 20);
    const curve = result.resistanceCurve;
    assert.equal(curve.axisKey, 'resistance');
    assert.equal(curve.metricLabel, '技能 DPS');
    assert.equal(curve.currentX, 50);
    close(curve.currentY, (mainTotal + tick * 15) / 20);
    close(curve.baselineY, (atk * 19 + tickBase * 1.1 * 15) / 20);
    close(curve.points.find(point => point.x === 30).y, (atk * 0.7 * 19 + tick * 15) / 20);
    const panel = renderResultPanel(result, quick, standardAdapter);
    assert.ok(panel.includes(`主击 ${singleText} · 凋亡爆发 15 跳 · 模组附伤 ${burstText}`));
    assert.ok(panel.includes('凋亡爆发模组附伤'));
    assert.ok(panel.includes(`${tickText} × 15 跳`));
    assert.ok(panel.includes(`hero-number">${dpsText}<`));
    assert.ok(panel.includes('kpi-label">窗口总伤</span>'));
    assert.ok(panel.includes(`kpi-value">${totalText}<`));
    assert.doesNotMatch(panel, /受击|data-talent-number/);
  }
});
