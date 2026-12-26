import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setPotentialSelection, setModuleSelection, setModuleStageSelection,
} from '../runtime/state/defaults.js';
import { getOperatorById } from '../runtime/data/prts-dataset.js';
import { calculate } from '../runtime/application/calculate.js';
import { DATASET_VERSION, ENGINE_VERSION } from '../runtime/data/versions.js';
import { loadDataPackageSync } from './node-data.mjs';
import { getConditionDefaultMode, setConditionDefaultMode } from '../runtime/mechanics/condition-inputs.js';

const fixture = JSON.parse(readFileSync(new URL('./calculator-crosschecks.json', import.meta.url), 'utf8'));

function localResult(check, enemy, metric = check.metric ?? 'finalDamage') {
  // Third-party forecasts were captured with all optional conditions off.
  const previousMode = getConditionDefaultMode();
  setConditionDefaultMode('conservative');
  try {
  let state = setOperatorSelection(createInitialState(), check.operatorId);
  state = setSkillSelection(state, check.skillId);
  state = setSkillLevelSelection(state, check.level ?? 10);
  state = setPotentialSelection(state, check.potential ?? 1);
  state = setModuleSelection(state, check.moduleId);
  state = setModuleStageSelection(state, check.moduleStage);
  Object.assign(state.enemy, enemy);
  state.settings.fps = 30;
  if (check.firstHit) state.skill.firstHit = check.firstHit;
  const result = calculate(state);
  assert.ok(result.ok && result.summary, `${check.label} 未返回可比较的单段结果`);
  assert.equal(result.coverage.status, 'partial', `${check.label} 不是部分估算口径`);
  assert.ok(Number.isFinite(result.summary[metric]), `${check.label} 缺少 ${metric}`);
  const type = getOperatorById(check.operatorId)?.modules.find(module => module.id === check.moduleId)?.type;
  assert.ok(type?.endsWith(`-${check.moduleLetter ?? check.module}`), `${check.label} 的模组 ${check.moduleId} 与页面字母不对应`);
  return result.summary[metric];
  } finally {
    setConditionDefaultMode(previousMode);
  }
}

export function verifyCalculatorCrosschecks(doc = fixture) {
  assert.equal(doc.schemaVersion, 1);
  assert.equal(doc.kind, 'third-party-calculator-crosscheck');
  assert.equal(doc.notGameEvidence, true);
  assert.equal(doc.calculator.name, 'ArkDPS');
  assert.equal(doc.reviewedWith.datasetVersion, DATASET_VERSION, '第三方对账的数据版本需要复核');
  assert.equal(doc.reviewedWith.engineVersion, ENGINE_VERSION, '第三方对账的引擎版本需要复核');
  assert.equal(doc.checks.length, 11);
  assert.equal(doc.reviewed.length, 20);
  const seen = new Set();
  let observations = 0;
  const results = [];
  for (const check of doc.checks) {
    assert.ok(!seen.has(check.id), `重复的对照编号：${check.id}`);
    seen.add(check.id);
    for (const observation of check.observations) {
      if (observation.comparison === 'single') assert.equal(observation.branches.length, 1, `${check.label} 的分支数量不一致`);
      else if (observation.comparison === 'sumBranches') assert.ok(observation.branches.length >= 2, `${check.label} 缺少多分量`);
      else assert.equal(observation.branches.length, 2, `${check.label} 的分支数量不一致`);
      let expected;
      if (check.metric === 'totalDamage') expected = Number(observation.arkDpsTotal.replace(/,/g, ''));
      else if (observation.comparison === 'sumBranches') expected = observation.branches.reduce((sum, value) => sum + value, 0);
      else if (observation.comparison === 'single') expected = observation.branches[0];
      else if (observation.comparison === 'lowerBranch') expected = Math.min(...observation.branches);
      else if (observation.comparison === 'weightedExpectation') {
        assert.ok(observation.chance > 0 && observation.chance < 1, `${check.label} 的触发概率无效`);
        expected = observation.branches[0] * observation.chance + observation.branches[1] * (1 - observation.chance);
      } else assert.fail(`${check.label} 的对照方式未知：${observation.comparison}`);
      const actual = localResult(check, observation.enemy);
      const error = Math.abs(actual - expected);
      const tolerance = check.tolerance ?? doc.tolerance;
      assert.ok(error <= tolerance, `${check.label} ${observation.enemy.defense}防/${observation.enemy.resistance}抗：本地 ${actual}，对照 ${expected}，超出容差 ${tolerance}`);
      results.push({ id: check.id, enemy: observation.enemy, expected, actual, error, tolerance });
      observations++;
    }
  }
  assert.equal(observations, 31);
  for (const row of doc.reviewed) {
    assert.equal(row.readings.length, 3, `${row.label} 缺少三档读数`);
    for (const reading of row.readings) {
      const actual = localResult(row, reading.enemy);
      assert.ok(Math.abs(Number(actual.toFixed(6)) - reading.localDph) < 1e-9, `${row.label} 的本地读数已变化，请复核对照报告`);
    }
  }
  return results;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  loadDataPackageSync();
  const results = verifyCalculatorCrosschecks();
  console.log(`第三方计算器对账：${fixture.checks.length} 组 / ${results.length} 个指标观测通过（${fixture.calculator.name}，${fixture.capturedAt}；非游戏实测）。`);
}
