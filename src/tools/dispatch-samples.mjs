import assert from 'node:assert/strict';
import { loadDataPackageSync, readDataPackageSync } from './node-data.mjs';
import { getActiveDatasetVersion, installDataPackage } from '../runtime/data/active-data.js';
import { DATASET_VERSION } from '../runtime/data/versions.js';
import {
  PRTS_OPERATORS, getOperatorById, getSkill, selectableSkills,
} from '../runtime/data/prts-dataset.js';
import { calculate } from '../runtime/application/calculate.js';
import { encodeState, decodeState } from '../runtime/application/share.js';
import { getAdapter } from '../runtime/adapters/index.js';
import { weishuAdapter } from '../runtime/adapters/weishu.js';
import {
  createInitialState, normalizeState, setOperatorSelection, setSkillSelection,
  setSkillLevelSelection, setModuleSelection, setModuleStageSelection,
  setPotentialSelection, setTalentInput, setModeSelection,
} from '../runtime/state/defaults.js';
import { getConditionDefaultMode, setConditionDefaultMode } from '../runtime/mechanics/condition-inputs.js';

const SIMULATED_NON_CURRENT_VERSION = 'simulated-non-current';
const MAIN_ENEMIES = Object.freeze([
  { defense: 0, resistance: 0 },
  { defense: 500, resistance: 30 },
]);
const SKILL_OUTPUT_TYPES = ['single', 'permanent', 'duration', 'ammo'];
const SUMMARY_FIELDS = [
  'damageType', 'damageTypeLabel', 'measure', 'firstHit', 'fps', 'baseAttack', 'finalAtk',
  'atkDirectPct', 'attackScale', 'flatDamage', 'basicDamage', 'aspd', 'intervalAdd',
  'intervalBeforeSpeed', 'rawInterval', 'frames', 'actualInterval', 'windowDuration',
  'hitsPerAttack', 'attackRounds', 'hitCount', 'defAfterReduce', 'defFlatPen', 'defPctPen',
  'effectiveDefense', 'resAfterReduce', 'resFlatPen', 'resPctPen', 'effectiveRes',
  'effectiveElemRes', 'effectiveDirectElemRes', 'mitigatedDamage', 'isMinimum', 'damageScale',
  'damageIncreaseFactor', 'fragileFactor', 'damageReductionFactor', 'damageReduction',
  'damageBeforeHooks', 'finalDamage', 'hookApplied', 'proc', 'parts', 'stages',
  'independentOnly', 'hitDamage', 'roundDamage', 'skillDamage', 'skillHits', 'scenarioDamage',
  'castRounds', 'castDamage', 'totalDamage', 'dps', 'singleCast', 'tickOnly', 'primary',
];

function plainClone(value) {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(plainClone);
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) out[key] = plainClone(item);
  }
  return out;
}

function makeInput(state, datasetVersion, conditionMode) {
  const input = plainClone(state);
  input.datasetVersion = datasetVersion;
  input.conditionDefaultMode = conditionMode;
  if (typeof input.mode !== 'string') input.mode = 'standard';
  assertFiniteTree(input, 'input');
  return input;
}

function assertFiniteTree(value, label) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${label} 含非有限数值`);
    return;
  }
  assert.ok(value !== undefined && typeof value === 'object', `${label} 含不可序列化值`);
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertFiniteTree(item, `${label}[${index}]`));
    return;
  }
  for (const [key, item] of Object.entries(value)) assertFiniteTree(item, `${label}.${key}`);
}

function compactCoverage(coverage) {
  if (!coverage) return null;
  return {
    status: coverage.status ?? null,
    label: coverage.label ?? null,
    manual: coverage.manual ?? null,
    invalid: coverage.invalid ?? null,
    independentOnly: coverage.independentOnly ?? null,
    reason: coverage.reason ?? null,
    missing: Array.isArray(coverage.missing) ? [...coverage.missing] : [],
    evidenceIds: Array.isArray(coverage.evidenceIds) ? [...coverage.evidenceIds] : null,
  };
}

function compactSummary(summary) {
  if (!summary) return null;
  const out = {};
  for (const field of SUMMARY_FIELDS) out[field] = plainClone(summary[field] === undefined ? null : summary[field]);
  return out;
}

function compactExecution(row) {
  const out = {
    id: row.id ?? null,
    name: row.name ?? null,
    kind: row.kind ?? null,
    damageType: row.damageType ?? null,
    trigger: typeof row.trigger === 'string' ? row.trigger : plainClone(row.trigger ?? null),
    partId: row.partId ?? null,
    hits: row.hits ?? null,
    expectedCount: row.expectedCount ?? null,
    triggerCount: row.triggerCount ?? null,
    probability: row.probability ?? null,
    activeRounds: row.activeRounds ?? null,
    singleDamage: row.singleDamage ?? null,
    total: row.total ?? null,
    perRound: row.perRound ?? null,
    isMinimum: row.isMinimum ?? null,
    basicDamage: row.basicDamage ?? null,
    mitigatedDamage: row.mitigatedDamage ?? null,
    fragileFactor: row.fragileFactor ?? null,
    damageBeforeHooks: row.damageBeforeHooks ?? null,
  };
  if (row.base !== undefined) out.base = plainClone(row.base);
  if (Array.isArray(row.stages?.spans)) {
    out.spans = row.stages.spans.map(span => ({
      first: span.first ?? null,
      rounds: span.rounds ?? null,
      singleDamage: span.singleDamage ?? null,
      expectedCount: span.expectedCount ?? null,
    }));
  }
  return out;
}

function compactSkillOutput(skillOutput) {
  if (!skillOutput) return null;
  assert.ok(SKILL_OUTPUT_TYPES.includes(skillOutput.type), `未知四类输出：${skillOutput.type}`);
  return {
    type: skillOutput.type ?? null,
    label: skillOutput.label ?? null,
    totalDamage: skillOutput.totalDamage ?? null,
    dps: skillOutput.dps ?? null,
    dpsLabel: skillOutput.dpsLabel ?? null,
    seconds: skillOutput.seconds ?? null,
    normalRounds: skillOutput.normalRounds ?? null,
    normalDamage: skillOutput.normalDamage ?? null,
    note: skillOutput.note ?? null,
    inputs: Array.isArray(skillOutput.inputs)
      ? skillOutput.inputs.map(input => ({
        key: input.key ?? null, label: input.label ?? null, value: input.value ?? null,
        min: input.min ?? null, max: input.max ?? null, step: input.step ?? null,
        unit: input.unit ?? null, hint: input.hint ?? null,
      }))
      : [],
  };
}

function compactCurve(curve) {
  const points = Array.isArray(curve.points)
    ? curve.points.map(point => ({ x: point.x ?? null, y: point.y ?? null }))
    : [];
  return {
    damageType: curve.damageType ?? null,
    axisKey: curve.axisKey ?? null,
    metricLabel: curve.metricLabel ?? null,
    maxX: curve.maxX ?? null,
    maxAllowed: curve.maxAllowed ?? null,
    currentX: curve.currentX ?? null,
    currentY: curve.currentY ?? null,
    currentInRange: curve.currentInRange ?? null,
    currentPoint: points.find(point => point.x === curve.currentX) ?? null,
    baselineY: curve.baselineY ?? null,
    maxY: curve.maxY ?? null,
    pointCount: points.length,
    points,
  };
}

function compactOutput(raw) {
  const output = {
    ok: raw.ok ?? null,
    coverage: compactCoverage(raw.coverage),
    errors: Array.isArray(raw.errors) ? [...raw.errors] : [],
    warnings: Array.isArray(raw.warnings) ? [...raw.warnings] : [],
    notes: Array.isArray(raw.notes) ? [...raw.notes] : [],
    summary: compactSummary(raw.summary),
    executions: Array.isArray(raw.executions) ? raw.executions.map(compactExecution) : [],
    skillOutput: compactSkillOutput(raw.skillOutput),
  };
  if (raw.resistanceCurve) output.resistanceCurve = compactCurve(raw.resistanceCurve);
  return output;
}

function buildSample(state, {
  key, kind, stars, datasetVersion, conditionMode, options = {}, validate,
}) {
  assert.ok(typeof key === 'string' && key.length > 0, '样本键不能为空');
  assert.ok(Number.isInteger(stars) && stars >= 1 && stars <= 6, `无效星级：${stars}`);
  assert.ok(typeof kind === 'string' && kind.length > 0, '样本类型不能为空');
  assert.ok(conditionMode === 'full' || conditionMode === 'conservative', `未知条件模式：${conditionMode}`);
  assert.equal(getConditionDefaultMode(), conditionMode, `${key} 条件默认模式不一致`);
  const input = makeInput(state, datasetVersion, conditionMode);
  const raw = calculate(input, {
    adapter: getAdapter(input.mode),
    trace: false,
    withBreakdown: false,
    ...options,
  });
  if (validate) validate(raw, input);
  const output = compactOutput(raw);
  assertFiniteTree(output, key);
  return { key, stars, kind, input, output };
}

function selectState(operatorId, skillId, level) {
  const operator = getOperatorById(operatorId);
  assert.ok(operator, `找不到干员：${operatorId}`);
  const skill = getSkill(operator, skillId);
  assert.ok(skill, `找不到技能：${operatorId}:${skillId}`);
  const levelData = skill.levels.find(item => item.level === level);
  assert.ok(levelData, `找不到技能等级：${operatorId}:${skillId}:${level}`);
  let state = setOperatorSelection(createInitialState(), operatorId);
  state = setModeSelection(state, 'standard', { resetModeState: true });
  state = setSkillSelection(state, skillId);
  state = setSkillLevelSelection(state, level);
  assert.equal(state.operator.id, operatorId);
  assert.equal(state.skill?.id, skillId);
  assert.equal(state.skill?.level, levelData.level);
  assert.equal(state.skill?.firstHit, 'after');
  assert.equal(state.operator.potential, 1);
  assert.equal(state.operator.moduleId, 'none');
  assert.equal(state.mode, 'standard');
  assert.equal(state.settings.fps, 30);
  return { state, operator, skill, levelData };
}

function withEnemy(state, defense, resistance) {
  return { ...state, enemy: { ...state.enemy, defense, resistance } };
}

/**
 * 仅采集 R0 等价基线样本，不做比较、CLI 或断言入口。
 * 调用方须先 loadDataPackageSync() 加载默认当前数据包。
 * 每次 yield { key, stars, kind, input, output }；主矩阵 kind 仅 normal / skill。
 */
export function* dispatchSamples() {
  const defaultVersion = getActiveDatasetVersion();
  assert.ok(defaultVersion, '调用方需先 loadDataPackageSync 加载默认数据包');
  assert.equal(defaultVersion, DATASET_VERSION, `默认数据包应为 ${DATASET_VERSION}，当前为 ${defaultVersion}`);
  const previousConditionMode = getConditionDefaultMode();
  const seenKeys = new Set();
  const mainByStar = new Map();
  const expectedByStar = new Map();
  const mainStatuses = new Set();
  let mainStateCount = 0;
  let mainPairCount = 0;
  let expectedStateCount = 0;

  const register = (item) => {
    assert.ok(item && typeof item.key === 'string' && item.key.length > 0);
    assert.ok(!seenKeys.has(item.key), `样本键重复：${item.key}`);
    seenKeys.add(item.key);
    return item;
  };
  const computeWithMode = (mode, fn) => {
    setConditionDefaultMode(mode);
    try {
      return fn();
    } finally {
      setConditionDefaultMode(previousConditionMode);
    }
  };

  try {
    setConditionDefaultMode('full');
    const mainPlan = [];
    for (const operator of PRTS_OPERATORS) {
      const skills = selectableSkills(operator);
      assert.ok(skills.length > 0, `干员没有可选技能：${operator.id}`);
      const ids = skills.map(skill => skill.id);
      assert.equal(new Set(ids).size, ids.length, `可选技能标识重复：${operator.id}`);
      assert.ok(skills.filter(skill => skill.id === 'normal').length <= 1, `普通攻击重复：${operator.id}`);
      const levelsBySkill = new Map();
      for (const skill of skills) {
        assert.ok(Array.isArray(skill.levels) && skill.levels.length > 0, `技能没有可选等级：${operator.id}:${skill.id}`);
        const levelIds = skill.levels.map(level => level.level);
        assert.equal(new Set(levelIds).size, levelIds.length, `技能等级重复：${operator.id}:${skill.id}`);
        levelsBySkill.set(skill.id, skill.levels);
        expectedStateCount += skill.levels.length;
        expectedByStar.set(operator.stars, (expectedByStar.get(operator.stars) ?? 0) + skill.levels.length);
      }
      mainPlan.push({ operator, skills, levelsBySkill });
    }
    for (const star of [1, 2, 3, 4, 5, 6]) {
      assert.ok((expectedByStar.get(star) ?? 0) > 0, `缺少 ${star} 星可选样本`);
    }

    for (const { operator, skills, levelsBySkill } of mainPlan) {
      const baseState = setModeSelection(
        setOperatorSelection(createInitialState(), operator.id), 'standard', { resetModeState: true },
      );
      assert.equal(baseState.operator.id, operator.id);
      assert.equal(baseState.mode, 'standard');
      assert.equal(baseState.settings.fps, 30);
      assert.equal(baseState.operator.potential, 1);
      assert.equal(baseState.operator.moduleId, 'none');
      for (const skill of skills) {
        const selected = setSkillSelection(baseState, skill.id);
        assert.equal(selected.operator.id, operator.id);
        assert.equal(selected.skill?.id, skill.id, `技能选择被重定向：${operator.id}:${skill.id}`);
        const levels = levelsBySkill.get(skill.id);
        for (const levelData of levels) {
          const leveled = setSkillLevelSelection(selected, levelData.level);
          assert.equal(leveled.operator.id, operator.id, `干员选择被重定向：${operator.id}`);
          assert.equal(leveled.skill?.id, skill.id, `技能等级选择被重定向：${operator.id}:${skill.id}`);
          assert.equal(leveled.skill?.level, levelData.level, `技能等级被重定向：${operator.id}:${skill.id}:${levelData.level}`);
          assert.equal(leveled.skill?.firstHit, 'after', `首击设置被改变：${operator.id}:${skill.id}:${levelData.level}`);
          const actualSkill = getSkill(operator, leveled.skill.id);
          assert.equal(actualSkill?.id, skill.id);
          assert.ok(actualSkill.levels.some(item => item.level === levelData.level), `实际技能缺少等级：${operator.id}:${skill.id}:${levelData.level}`);
          for (const enemy of MAIN_ENEMIES) {
            const state = withEnemy({
              ...leveled,
              settings: { ...leveled.settings, fps: 30 },
              operator: { ...leveled.operator, potential: 1, moduleId: 'none', moduleStage: 3 },
              offense: { ...leveled.offense, enabled: true, effects: [] },
              skill: { ...leveled.skill, firstHit: 'after' },
            }, enemy.defense, enemy.resistance);
            assert.equal(state.mode, 'standard');
            assert.equal(state.settings.fps, 30);
            assert.equal(state.operator.potential, 1);
            assert.equal(state.operator.moduleId, 'none');
            assert.equal(state.skill.firstHit, 'after');
            const kind = skill.id === 'normal' ? 'normal' : 'skill';
            const key = `${operator.id}/${skill.id}/L${levelData.level}/main/def${enemy.defense}-res${enemy.resistance}`;
            const item = computeWithMode('full', () => buildSample(state, {
              key,
              kind,
              stars: operator.stars,
              datasetVersion: defaultVersion,
              conditionMode: 'full',
              validate(raw) {
                assert.equal(raw.facts?.operatorId, operator.id, `${key} 干员事实不符`);
                assert.equal(raw.facts?.skillId, skill.id, `${key} 技能事实不符`);
                assert.equal(raw.facts?.skillLevel, levelData.label, `${key} 等级事实不符`);
                assert.ok(!raw.coverage?.invalid, `${key} 覆盖判定为无效选择`);
                assert.equal(raw.coverage?.manual, false, `${key} 默认设置不应产生手填参数`);
                assert.ok(['partial', 'estimate', 'verified', 'zero', 'input', 'unsupported'].includes(raw.coverage?.status), `${key} 未知覆盖状态`);
                mainStatuses.add(raw.coverage.status);
                const expectedOk = !['unsupported', 'zero', 'input'].includes(raw.coverage.status);
                assert.equal(raw.ok, expectedOk, `${key} ok 与覆盖状态不一致`);
                assert.equal(raw.summary != null, raw.ok, `${key} summary 与 ok 不一致`);
                if (!raw.ok) {
                  assert.equal(raw.summary, null, `${key} 非 ok 不应有 summary`);
                  assert.equal(raw.skillOutput, null, `${key} 非 ok 不应有四类输出`);
                  assert.deepEqual(raw.executions, [], `${key} 非 ok 不应有 executions`);
                  assert.ok(Array.isArray(raw.errors) && raw.errors.length > 0, `${key} 非 ok 缺少诊断错误`);
                }
                if (operator.stars !== 6 || skill.id === 'normal') {
                  assert.equal(raw.skillOutput, null, `${key} 非六星或普攻不应有四类输出`);
                }
                if (raw.skillOutput) {
                  assert.ok(SKILL_OUTPUT_TYPES.includes(raw.skillOutput.type), `${key} 未知四类输出类型`);
                  assert.ok(Array.isArray(raw.skillOutput.inputs), `${key} 四类输出 inputs 非数组`);
                }
                if (Array.isArray(raw.executions)) {
                  assert.ok(raw.executions.every(row => typeof row.id === 'string' && row.id.length > 0), `${key} execution 缺少可定位标识`);
                }
              },
            }));
            assert.equal(item.key, key);
            assert.equal(item.stars, operator.stars);
            assert.equal(item.kind, kind);
            yield register(item);
            mainPairCount += 1;
            mainByStar.set(operator.stars, (mainByStar.get(operator.stars) ?? 0) + 1);
          }
          mainStateCount += 1;
        }
      }
    }
    assert.equal(mainStateCount, expectedStateCount, '主矩阵状态总数与数据包枚举不一致');
    assert.equal(mainPairCount, expectedStateCount * 2, '主矩阵样本总数与两档敌人不一致');
    for (const star of [1, 2, 3, 4, 5, 6]) {
      assert.equal(mainByStar.get(star), (expectedByStar.get(star) ?? 0) * 2, `${star} 星主矩阵样本数不一致`);
    }
    assert.ok(mainStatuses.has('zero'), '主矩阵缺少零伤样本');
    assert.ok(mainStatuses.has('input'), '主矩阵缺少待填样本');

    // 模组：能天使 S1 装备 MAR-X 三级，对比无模组面板与伤害。
    {
      const { state: base, operator } = selectState('char_103_angel', 'sk1', 10);
      const baselineState = withEnemy(base, 500, 30);
      const baselineRaw = computeWithMode('full', () => calculate(
        makeInput(baselineState, defaultVersion, 'full'),
        { adapter: getAdapter('standard'), trace: false, withBreakdown: false },
      ));
      const module = operator.modules.find(item => item.type === 'MAR-X');
      assert.ok(module, '能天使缺少 MAR-X 模组');
      let state = setModuleSelection(baselineState, module.id);
      state = setModuleStageSelection(state, 3);
      assert.equal(state.operator.moduleId, module.id);
      assert.equal(state.operator.moduleStage, 3);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk1/L10/module/${module.type}-S3/def500-res30`,
        kind: 'module', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.equal(raw.ok, true, '模组样本应可计算');
          assert.ok(raw.summary.finalAtk > baselineRaw.summary.finalAtk, '模组应改变面板攻击力');
          assert.equal(raw.facts.operatorId, operator.id);
          assert.equal(raw.facts.skillId, 'sk1');
        },
      })));
    }

    // 潜能：能天使 S1 潜能 4 对比潜能 1 攻击力。
    {
      const { state: base, operator } = selectState('char_103_angel', 'sk1', 10);
      const baselineState = withEnemy(base, 500, 30);
      const baselineRaw = computeWithMode('full', () => calculate(
        makeInput(baselineState, defaultVersion, 'full'),
        { adapter: getAdapter('standard'), trace: false, withBreakdown: false },
      ));
      let state = setPotentialSelection(baselineState, 4);
      assert.equal(state.operator.potential, 4);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk1/L10/potential/4/def500-res30`,
        kind: 'potential', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.equal(raw.ok, true, '潜能样本应可计算');
          assert.ok(raw.summary.baseAttack > baselineRaw.summary.baseAttack, '潜能应改变基础攻击力');
          assert.ok(raw.summary.finalAtk > baselineRaw.summary.finalAtk, '潜能应改变最终攻击力');
          assert.equal(raw.facts.operatorId, operator.id);
        },
      })));
    }

    // 保守档：棘刺 S3 由满收益二开永续切回首开 30 秒持续技能，且默认毒伤为 0。
    {
      const { state: base, operator } = selectState('char_293_thorns', 'sk3', 10);
      const state = withEnemy(base, 500, 30);
      const fullRaw = computeWithMode('full', () => calculate(
        makeInput(state, defaultVersion, 'full'),
        { adapter: getAdapter('standard'), trace: false, withBreakdown: false },
      ));
      assert.equal(fullRaw.skillOutput?.type, 'permanent', '满收益下棘刺 S3 应为永续输出');
      yield register(computeWithMode('conservative', () => buildSample(state, {
        key: `${operator.id}/sk3/L10/conservative/def500-res30`,
        kind: 'conservative', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'conservative',
        validate(raw) {
          assert.equal(raw.ok, true, '保守档样本应可计算');
          assert.equal(raw.skillOutput?.type, 'duration', '保守档棘刺 S3 应为持续技能');
          assert.equal(raw.skillOutput.seconds, 30, '保守档棘刺 S3 应为首次 30 秒');
          assert.ok(Number.isFinite(raw.skillOutput.totalDamage), '保守档应有完整总伤');
          assert.ok(Math.abs(raw.skillOutput.totalDamage - raw.summary.totalDamage) <= 1e-9, '保守档总伤应与 summary 一致');
          assert.equal(raw.executions.some(row => row.id === 'thorns-neurotoxin'), false, '保守档默认不应计入神经腐蚀');
          assert.notEqual(raw.skillOutput.type, fullRaw.skillOutput.type, '保守档应切换四类输出口径');
        },
      })));
    }

    // 提前关闭：斩业星熊 S3 窗口 32 秒、关闭时点 8 秒，关闭前 8 秒与关闭后 11 秒分段。
    {
      const { state: base, operator } = selectState('char_1044_hsgma2', 'sk3', 10);
      const closeKey = 'char_1044_hsgma2:skill:sk3:closeAt';
      const state = withEnemy(setTalentInput(base, closeKey, 8), 500, 30);
      assert.equal(state.talentInputs?.[closeKey], 8);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk3/L10/earlyClose/8/def500-res30`,
        kind: 'earlyClose', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.equal(raw.ok, true, '提前关闭样本应可计算');
          assert.equal(raw.facts.closeAt, 8, '提前关闭时点应进入事实');
          assert.equal(raw.facts.composition?.type, 'fixed', '提前关闭应走固定分段');
          assert.equal(raw.summary.measure, 'window');
          assert.equal(raw.summary.windowDuration, 19, '关闭前 8 秒加关闭后 11 秒');
          assert.deepEqual(raw.summary.parts?.map(part => part.id), ['window', 'after']);
          assert.equal(raw.summary.parts?.[0]?.duration, 8);
          assert.equal(raw.summary.parts?.[1]?.duration, 11);
          assert.ok(raw.executions.some(row => row.partId === 'window' && String(row.id).startsWith('window-')));
          assert.ok(raw.executions.some(row => row.partId === 'after' && String(row.id).startsWith('after-')));
          assert.ok(raw.executions.every(row => row.partId === 'window' || row.partId === 'after'));
        },
      })));
    }

    // 卫戍模式：炎 3 人 100 层注入攻击力加成，使用模式默认 20 帧。
    {
      const { state: base, operator } = selectState('char_103_angel', 'sk3', 10);
      const standardState = withEnemy(base, 0, 0);
      const standardRaw = computeWithMode('full', () => calculate(
        makeInput(standardState, defaultVersion, 'full'),
        { adapter: getAdapter('standard'), trace: false, withBreakdown: false },
      ));
      let state = setModeSelection(standardState, 'weishu');
      const config = weishuAdapter.afterFieldChange(weishuAdapter.defaultState, 'covenant', 'yan');
      assert.equal(config.covenant, 'yan');
      assert.equal(config.count, 3);
      assert.equal(config.layers, 100);
      state = { ...state, modeState: { ...state.modeState, weishu: config } };
      assert.equal(state.mode, 'weishu');
      assert.equal(state.settings.fps, 20);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk3/L10/weishu/yan/def0-res0`,
        kind: 'weishu', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.equal(raw.ok, true, '卫戍模式样本应可计算');
          assert.equal(raw.summary.fps, 20, '卫戍模式默认 20 帧');
          assert.ok(raw.summary.finalAtk > standardRaw.summary.finalAtk, '炎盟约应提高攻击力');
          assert.equal(raw.facts.operatorId, operator.id);
        },
      })));
    }

    // 当前分享往返：仇白 S2 固定分段 + 潜能 4，编码后还原并验证输出一致。
    {
      const { state: base, operator } = selectState('char_4082_qiubai', 'sk2', 10);
      let original = withEnemy(base, 500, 30);
      original = setPotentialSelection(original, 4);
      assert.equal(original.operator.potential, 4);
      const roundtrip = computeWithMode('full', () => {
        const expectedNormalized = normalizeState(original);
        const token = encodeState(original);
        assert.match(token, /^[A-Za-z0-9_-]+$/, '分享令牌应为 base64url');
        const restored = decodeState(token);
        assert.ok(restored, '当前分享应可解码');
        assert.deepEqual(restored, expectedNormalized, '分享往返应保留完整选择');
        const directInput = makeInput(original, defaultVersion, 'full');
        const directRaw = calculate(directInput, {
          adapter: getAdapter(directInput.mode), trace: false, withBreakdown: false,
        });
        return { restored, directRaw };
      });
      yield register(computeWithMode('full', () => buildSample(roundtrip.restored, {
        key: `${operator.id}/sk2/L10/share/roundtrip/def500-res30`,
        kind: 'share', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.deepEqual(compactOutput(raw), compactOutput(roundtrip.directRaw), '分享往返结果应与原状态一致');
          assert.equal(raw.facts.operatorId, operator.id);
          assert.equal(raw.summary.measure, 'window');
          assert.equal(raw.facts.skillId, 'sk2');
        },
      })));
    }

    // 曲线当前点：锏 S1 七级、防御 1000，保留物理曲线当前点与基准。
    {
      const { state: base, operator } = selectState('char_4116_blkkgt', 'sk1', 7);
      const state = withEnemy(base, 1000, 0);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk1/L7/curve/currentPoint/def1000-res0`,
        kind: 'curve', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        options: { withCurve: true },
        validate(raw) {
          assert.equal(raw.ok, true, '曲线样本应可计算');
          const curve = raw.resistanceCurve;
          assert.ok(curve, '曲线样本应生成 resistanceCurve');
          assert.equal(curve.damageType, 'physical');
          assert.equal(curve.axisKey, 'defense');
          assert.equal(curve.currentX, 1000);
          assert.equal(curve.currentInRange, true);
          assert.equal(curve.points.length, 41);
          assert.equal(curve.metricLabel, raw.summary.primary.label);
          assert.ok(Math.abs(curve.currentY - raw.summary.primary.value) <= 1e-9, '曲线当前值应等于主指标');
        },
      })));
    }

    // 过载连续计时：号角 S3 普通/过载两段。
    {
      const { state: base, operator } = selectState('char_4039_horn', 'sk3', 10);
      const state = withEnemy(base, 500, 30);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk3/L10/overload/continuous/def500-res30`,
        kind: 'overload', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.equal(raw.ok, true, '过载连续样本应可计算');
          assert.equal(raw.facts.composition?.type, 'overload');
          assert.equal(raw.facts.composition?.timing, 'continuous');
          assert.equal(raw.summary.measure, 'window');
          assert.deepEqual(raw.summary.parts?.map(part => part.id), ['normal', 'overload']);
          assert.ok(raw.executions.some(row => row.partId === 'normal'));
          assert.ok(raw.executions.some(row => row.partId === 'overload'));
        },
      })));
    }

    // 过载波次：塔露拉 S3 普通/过载波次与同波追加基准。
    {
      const { state: base, operator } = selectState('char_4247_oxi', 'sk3', 10);
      const state = withEnemy(base, 500, 30);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk3/L10/overload/waves/def500-res30`,
        kind: 'overload', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.equal(raw.ok, true, '过载波次样本应可计算');
          assert.equal(raw.facts.composition?.type, 'overload');
          assert.equal(raw.facts.composition?.timing, 'waves');
          assert.equal(raw.facts.waveCounts?.normal, 6);
          assert.equal(raw.facts.waveCounts?.overload, 8);
          assert.deepEqual(raw.summary.parts?.map(part => part.id), ['normal', 'overload']);
        },
      })));
    }

    // 逐轮推进：麒麟R夜刀 S1 命中循环逐段汇总。
    {
      const { state: base, operator } = selectState('char_1029_yato2', 'sk1', 10);
      const state = withEnemy(base, 500, 30);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk1/L10/progression/cycle/def500-res30`,
        kind: 'progression', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.equal(raw.ok, true, '推进样本应可计算');
          assert.ok(Array.isArray(raw.summary.stages) && raw.summary.stages.length > 0, '推进样本应保留逐段');
          assert.ok(raw.summary.stages.some(stage => stage.cycle === 4), '夜刀 S1 应为 4 段循环');
          assert.ok(raw.executions.some(row => Array.isArray(row.stages?.spans)), '推进样本应保留段内跨度');
        },
      })));
    }

    // 无主击独立伤害：塑心 S3 装备模组后只计精神逆构。
    {
      const { state: base, operator } = selectState('char_245_cello', 'sk3', 10);
      let state = withEnemy(base, 0, 0);
      state = setModuleSelection(state, 'mod2');
      state = setModuleStageSelection(state, 3);
      assert.equal(state.operator.moduleId, 'mod2');
      assert.equal(state.operator.moduleStage, 3);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk3/L10/independent/def0-res0`,
        kind: 'independent', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.equal(raw.ok, true, '独立伤害样本应可计算');
          assert.equal(raw.coverage.independentOnly, true);
          assert.equal(raw.summary.independentOnly, true);
          assert.equal(raw.summary.hitCount, 0);
          assert.equal(raw.summary.attackRounds, 0);
          assert.deepEqual(raw.executions.map(row => row.id), ['rity-apoptosis']);
          assert.ok(Number.isFinite(raw.summary.scenarioDamage));
        },
      })));
    }

    // 概率分支：灰喉 S2 主击按天赋概率取期望。
    {
      const { state: base, operator } = selectState('char_367_swllow', 'sk2', 10);
      const state = withEnemy(base, 800, 30);
      yield register(computeWithMode('full', () => buildSample(state, {
        key: `${operator.id}/sk2/L10/probability/proc/def800-res30`,
        kind: 'probability', stars: operator.stars, datasetVersion: defaultVersion, conditionMode: 'full',
        validate(raw) {
          assert.equal(raw.ok, true, '概率样本应可计算');
          assert.ok(raw.summary.proc, '概率样本应保留分支');
          assert.equal(raw.summary.proc.chance, 0.15);
          assert.equal(raw.summary.proc.scale, 1.5);
          assert.ok(raw.summary.proc.normal && raw.summary.proc.active);
          assert.ok(Number.isFinite(raw.summary.proc.positiveRate));
          assert.ok(Number.isFinite(raw.summary.proc.normal.damage));
          assert.ok(Number.isFinite(raw.summary.proc.active.damage));
          assert.ok(raw.executions.every(row => Number.isFinite(row.probability)));
        },
      })));
    }

    // 模拟非当前包：仅用当前数据在内存临时注入模拟版本标识，验证四类输出只对当前数据包激活，不加载历史目录。
    {
      const loaded = readDataPackageSync();
      assert.equal(loaded.version, defaultVersion, '读取的数据包应为当前默认包');
      assert.notEqual(SIMULATED_NON_CURRENT_VERSION, DATASET_VERSION, '模拟版本标识不能与当前版本相同');
      let simulatedItem;
      try {
        installDataPackage(loaded.data, { ...loaded.manifest, datasetVersion: SIMULATED_NON_CURRENT_VERSION });
        assert.equal(getActiveDatasetVersion(), SIMULATED_NON_CURRENT_VERSION);
        simulatedItem = computeWithMode('full', () => {
          const { state: base, operator } = selectState('char_103_angel', 'sk3', 10);
          const state = withEnemy(base, 0, 0);
          return buildSample(state, {
            key: `${operator.id}/sk3/L10/simulated-non-current/${SIMULATED_NON_CURRENT_VERSION}/def0-res0`,
            kind: 'simulatedNonCurrent', stars: operator.stars, datasetVersion: SIMULATED_NON_CURRENT_VERSION,
            conditionMode: 'full',
            validate(raw) {
              assert.equal(raw.facts.operatorId, operator.id);
              assert.equal(raw.facts.skillId, 'sk3');
              assert.equal(raw.ok, true, '模拟非当前版本样本应可计算');
              assert.equal(raw.skillOutput, null, '四类输出仅当前数据包激活，模拟非当前版本不应生成');
            },
          });
        });
      } finally {
        installDataPackage(loaded.data, loaded.manifest);
        assert.equal(getActiveDatasetVersion(), defaultVersion, '模拟非当前版本后未恢复默认数据包');
      }
      yield register(simulatedItem);
    }
  } finally {
    setConditionDefaultMode(previousConditionMode);
    if (getActiveDatasetVersion() !== defaultVersion) loadDataPackageSync(defaultVersion);
  }
}
