import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { calculationSteps } from '../src/runtime/engine/calculator.js';
import { standardAdapter as adapter } from '../src/runtime/adapters/standard.js';
import { getConditionDefaultMode, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { fmt } from '../src/runtime/engine/format.js';
import { renderDockMarkup } from '../src/runtime/ui/result-dock.js';
import { shareCardData, renderShareCanvas, openShareImage } from '../src/runtime/ui/share-image.js';
import { renderResultPanel, buildJsonPayload } from '../src/runtime/ui/results.js';
import { makePin, renderPin } from '../src/runtime/ui/workbench.js';
import { buildResultViewModel } from '../src/runtime/application/result-view.js';
import { APP_VERSION, DATASET_VERSION, ENGINE_VERSION } from '../src/runtime/data/versions.js';

const shareVersions = { appVersion: APP_VERSION, datasetVersion: DATASET_VERSION, engineVersion: ENGINE_VERSION };
const versionPattern = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function dockCells(html) {
  return [...html.matchAll(/<small>([^<]*)<\/small><strong>([^<]*)<\/strong>/g)]
    .map(([, label, text]) => [label, text]);
}

function fixture() {
  const state = createInitialState();
  state.operator.moduleId = getOperatorById(state.operator.id).modules[0].id;
  state.operator.potential = 4;
  state.enemy.defense = 300;
  const result = calculate(state, { adapter });
  result.coverage = { label: '部分支持', manual: true, reason: '仅计算本体。', missing: ['未自动计入天赋'] };
  return { state, result, adapter, versions: shareVersions };
}

test('分享图包含配置、有效目标、风险与版本，不收录外部来源及备注', () => {
  const input = fixture();
  input.state.moduleOverrides.enemy = { sourceUrl: 'https://private.example/' };
  input.result.warnings = ['private'];
  const data = shareCardData(input);
  assert.match(data.loadout, /潜能 4.*Lv.3/);
  assert.equal(data.label, '持续技能 · 技能 DPS');
  assert.equal(data.value, fmt(input.result.skillOutput.dps).replace(/\.00$/, ''));
  assert.match(data.status, /部分支持.*手动/);
  assert.match(data.risk, /仅计算本体；未自动计入天赋/);
  assert.match(data.version, new RegExp(
    `${versionPattern(APP_VERSION)}.*${versionPattern(DATASET_VERSION)}.*${versionPattern(ENGINE_VERSION)}`,
  ));
  assert.match(JSON.stringify(data.rows), /有效防御 300.*外部目标替换/);
  assert.doesNotMatch(JSON.stringify(data), /private/);
});

test('分享图单次命中展示单段、每轮数值，失败结果不打开弹窗', () => {
  const input = fixture();
  input.result.skillOutput = null;
  Object.assign(input.result.summary, { measure: 'hit', primary: { label: '每轮合计', value: 500 }, roundDamage: 500, finalDamage: 100, hitsPerAttack: 5 });
  const data = shareCardData(input);
  assert.match(data.label, /每轮合计/);
  assert.equal(data.value, '500');
  assert.deepEqual(data.stats[0], ['每轮合计', '500']);
  assert.equal(openShareImage({ result: { ok: false } }), undefined);
  assert.throws(() => renderShareCanvas({ getContext: () => null }, data), /Canvas/);
});

test('分享图在长条件与长风险说明下仍有界，保留非官方页脚', () => {
  const data = shareCardData(fixture());
  data.risk = '长说明'.repeat(500);
  data.rows[0][1] = '模式'.repeat(100);
  const labels = [];
  const noop = () => {};
  const context = {
    scale: noop, save: noop, restore: noop, transform: noop, fillRect: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    measureText: (text) => ({ width: text.length * 17 }),
    fillText: (text, x, y, width) => labels.push({ text, x, y, width }),
  };
  const canvas = renderShareCanvas({ getContext: () => context }, data);
  assert.equal(canvas.width, 1080);
  assert.ok(canvas.height < 2100);
  assert.ok(labels.some(({ text }) => text.endsWith('…')));
  assert.ok(labels.some(({ text }) => text === '鲨戈尔演算台'));
  assert.ok(labels.some(({ text }) => text === 'sh-ark-damage'));
  assert.match(labels.at(-1).text, /非官方.*PRTS/);
  assert.ok(labels.every(({ y, width }) => y * 2 < canvas.height && width > 0));
});

function mixedFixture(rounds = 1, windowed = false) {
  const input = fixture();
  const { result } = input;
  result.skillOutput = null;
  result.damageComponents = [{ id: 'private-component', name: '<private>', trigger: 'onHit' }];
  Object.assign(result.summary, {
    measure: windowed ? 'window' : 'hit', finalDamage: 100, hitDamage: 120, roundDamage: 650,
    hitsPerAttack: 5, hitCount: 5 * rounds, attackRounds: rounds, totalDamage: rounds * 650, dps: rounds * 650 / 15,
    primary: windowed ? { label: '窗口 DPS', value: rounds * 650 / 15 } : { label: '每轮合计', value: 650 },
  });
  result.executions = [
      { id:'primary', name:'主伤', damageType:'physical', singleDamage:100, expectedCount:5 * rounds, total:500 * rounds, perRound:500 },
      { ...result.damageComponents[0], damageType:'arts', singleDamage:20, expectedCount:5 * rounds, total:100 * rounds, perRound:100 },
      { id:'second', name:'私人备注', trigger:'onAttack', damageType:'true', singleDamage:50, expectedCount:rounds, total:50 * rounds, perRound:50 },
  ];
  return input;
}

test('一次命中只含随击附伤，每轮含按轮附伤；固定结果分别比较，导出 v5', () => {
  const input = mixedFixture();
  const { state, result } = input;
  const card = shareCardData(input);
  assert.equal(card.value, '650');
  assert.deepEqual(card.stats[0], ['每轮合计', '650']);
  assert.match(JSON.stringify(card.rows), /DPH 含随该次命中触发的附伤，按轮附伤计入每轮合计.*物理 500.*法术 100.*真实 50/);
  assert.doesNotMatch(JSON.stringify(card), /private|私人备注/);
  const html = renderResultPanel(result, state, adapter);
  assert.match(html, /hero-number">650\.00/);
  assert.match(html, /伤害组成[\s\S]*主伤单段路径/);
  assert.match(html, /&lt;private&gt;/);
  assert.doesNotMatch(html, /<private>/);
  const payload = buildJsonPayload(result, state);
  assert.equal(payload.schema, 'sh-ark-damage.result/v5');
  assert.deepEqual(payload.damageComponents, result.damageComponents);
  assert.deepEqual(payload.executions, result.executions);
  const pin = makePin(state,result,adapter);
  result.summary.hitDamage = 132;
  result.summary.roundDamage = 780;
  assert.match(renderPin(pin,result), /120\.00 DPH[\s\S]*?\+10\.00%[\s\S]*?650\.00 每轮[\s\S]*?\+20\.00%/);
});

test('窗口组成使用整窗贡献，零命中不生成无效占比', () => {
  for (const rounds of [0, 3]) {
    const input = mixedFixture(rounds, true);
    const card = shareCardData(input);
    const html = renderResultPanel(input.result, input.state, adapter);
    assert.match(card.label, /窗口 DPS/);
    assert.equal(card.value, rounds ? '130' : '0');
    assert.deepEqual(card.rows.find(row => row[0] === '随击附伤'), ['随击附伤', `法术 ${100 * rounds}`]);
    assert.doesNotMatch(html, /NaN|Infinity|主伤单段路径/);
    if (rounds) assert.match(html, /窗口合计 1,950\.00/);
  }
});

test('实际增益输入 → 主伤与两类附伤 → 结果、导出及脱敏图片一致', () => {
  const input = fixture();
  const { state } = input;
  state.skill.measure = 'hit';
  state.offense.effects = [
    { id: 'hit', label: '私人甲', enabled: true, type: 'extra_arts_onHit_fixed', value: 120 },
    { id: 'attack', label: '私人乙', enabled: true, type: 'extra_true_onAttack_fixed', value: 60 },
  ];
  const result = calculate(state, { adapter });
  const card = shareCardData({ ...input, result });
  const m = result.summary;
  assert.equal(m.hitDamage, m.finalDamage + 120);
  assert.ok(Math.abs(m.roundDamage - (m.hitDamage * 5 + 60)) < 1e-6);
  assert.match(JSON.stringify(card.rows), /随击附伤.*法术 600.*按轮附伤.*真实 60/);
  assert.doesNotMatch(JSON.stringify(card), /私人/);
  assert.match(renderResultPanel(result, state, adapter), /私人甲[\s\S]*私人乙/);
  assert.equal(buildJsonPayload(result, state).damageComponents.length, 2);
});

const setupState = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const withFullConditions = (fn) => {
  const previous = getConditionDefaultMode();
  setConditionDefaultMode('full');
  try { fn(); } finally { setConditionDefaultMode(previous); }
};

test('缺时长的持续与弹药技能界面显示待输入无待补，填写后显示数值', () => withFullConditions(() => {
  const cases = [
    ['char_4145_ulpia', 'sk3', 'durationSeconds', 20, '有效攻击时间'],
    ['char_4193_lemuen', 'sk2', 'ammoSeconds', 40, '整匣实际耗时'],
    ['char_4082_qiubai', 'sk2', 'durationSeconds', 40.5, '完整时长'],
  ];
  for (const [id, skill, field, seconds, timeLabel] of cases) {
    const label = `${id}:${skill}`;
    const state = setupState(id, skill);
    const result = calculate(state, { adapter });
    const output = result.skillOutput;
    assert.equal(output.dps, null, `${label} 未填 DPS`);
    assert.equal(output.seconds, null, `${label} 未填时长`);
    const dock = renderDockMarkup(result, state);
    const panel = renderResultPanel(result, state, adapter);
    const card = shareCardData({ state, result, adapter, versions: shareVersions });
    assert.match(dock, /待输入/, `${label} 底栏待输入`);
    assert.doesNotMatch(dock, /待补/, `${label} 底栏无待补`);
    assert.match(panel, /待输入/, `${label} 结果待输入`);
    assert.ok(panel.includes(`${timeLabel}</span><strong>待输入</strong>`), `${label} 结果时间待输入`);
    assert.doesNotMatch(panel, /待补/, `${label} 结果无待补`);
    assert.ok(JSON.stringify(card.rows).includes(`${timeLabel} 待输入`), `${label} 分享时间待输入`);
    assert.doesNotMatch(JSON.stringify(card), /待补/, `${label} 分享无待补`);
    if (id === 'char_4145_ulpia') {
      assert.match(output.note, /有效攻击时间/, `${label} 说明`);
      assert.match(panel, /有效攻击时间/, `${label} 结果说明`);
      assert.match(card.risk, /有效攻击时间/, `${label} 分享说明`);
    }
    const key = `${id}:skill:${skill}:${field}`;
    assert.ok(output.inputs.some((input) => input.key === key), `${label} 输入项`);
    const filledState = setTalentInput(state, key, seconds);
    const filled = calculate(filledState, { adapter });
    const filledOutput = filled.skillOutput;
    assert.equal(filledOutput.seconds, seconds, `${label} 填写时长`);
    assert.ok(Number.isFinite(filledOutput.totalDamage) && filledOutput.totalDamage > 0, `${label} 填写总伤`);
    assert.ok(Number.isFinite(filledOutput.dps) && filledOutput.dps > 0, `${label} 填写 DPS`);
    const filledDock = renderDockMarkup(filled, filledState);
    const filledPanel = renderResultPanel(filled, filledState, adapter);
    const filledCard = shareCardData({ state: filledState, result: filled, adapter, versions: shareVersions });
    assert.ok(filledDock.includes(fmt(filledOutput.totalDamage)), `${label} 底栏总伤`);
    assert.ok(filledDock.includes(fmt(filledOutput.dps)), `${label} 底栏 DPS`);
    assert.ok(filledPanel.includes(fmt(filledOutput.totalDamage)), `${label} 结果总伤`);
    assert.ok(filledPanel.includes(fmt(filledOutput.dps)), `${label} 结果 DPS`);
    assert.ok(filledPanel.includes(`${timeLabel}</span><strong>${fmt(seconds)} 秒</strong>`), `${label} 结果时长`);
    for (const [name, text] of [['底栏', filledDock], ['结果', filledPanel], ['分享', JSON.stringify(filledCard)]]) {
      assert.doesNotMatch(text, /待输入|待补/, `${label} 填写${name}无待补`);
    }
  }
}));

test('缺少完整单次释放的温蒂 S3 界面保留位移真实伤害提示', () => withFullConditions(() => {
  const state = setupState('char_400_weedy', 'sk3');
  const result = calculate(state, { adapter });
  const output = result.skillOutput;
  assert.equal(output.type, 'single');
  assert.equal(output.dpsLabel, null);
  assert.equal(output.totalDamage, null);
  const dock = renderDockMarkup(result, state);
  const panel = renderResultPanel(result, state, adapter);
  const card = shareCardData({ state, result, adapter, versions: shareVersions });
  assert.deepEqual(dockCells(dock), [['本次伤害', '待补'], ['单次释放', '查看详情']]);
  assert.doesNotMatch(dock, /位移真实伤害|不含蓄水炮/);
  for (const text of [panel, card.risk]) {
    assert.match(text, /位移真实伤害/, '位移真伤提示');
    assert.match(text, /不含蓄水炮/, '蓄水炮提示');
  }
  assert.match(JSON.stringify(card.rows), /本次伤害 待补/);
}));

test('主图与曲线缺主值：温蒂 S3 与维伊 S3 显示待补，不以片段冒充且无曲线', () => withFullConditions(() => {
  const cases = [
    ['char_400_weedy', 'sk3', '单次释放 · 本次伤害', '本次伤害'],
    ['char_4226_veen', 'sk3', '弹药 · 整匣总伤', '整匣总伤'],
  ];
  for (const [id, skill, label, metricLabel] of cases) {
    const tag = `${id}:${skill}`;
    const state = setupState(id, skill);
    const result = calculate(state, { adapter, withCurve: true });
    const output = result.skillOutput;
    assert.equal(output.totalDamage, null, `${tag} 主值缺失`);
    assert.equal(output.dps, null, `${tag} DPS 缺失`);
    assert.equal(result.resistanceCurve, undefined, `${tag} 缺主值无曲线`);
    assert.ok(result.summary && (Number.isFinite(result.summary.roundDamage) || Number.isFinite(result.summary.scenarioDamage)),
      `${tag} 底层片段仍保留`);
    const card = shareCardData({ state, result, adapter, versions: shareVersions });
    assert.equal(card.label, label, `${tag} 主口径标签`);
    assert.equal(card.value, '待补', `${tag} 主值待补`);
    const note = card.rows.find(([name]) => name === '结果说明');
    assert.ok(note, `${tag} 结果说明`);
    assert.match(note[1], new RegExp(`${metricLabel} 待补`), `${tag} 结果说明标签`);
    assert.match(note[1], /当前列出参考值/, `${tag} 结果说明保留参考`);
    assert.match(note[1], /完整释放以该状态为准/, `${tag} 结果说明不冒充`);
    const rowIndex = (name) => card.rows.findIndex(([label]) => label === name);
    for (const label of ['模式', '目标', '输出方式', '结果说明', '效果']) {
      assert.ok(rowIndex(label) >= 0, `${tag} 分享缺少 ${label}`);
    }
    assert.ok(rowIndex('模式') < rowIndex('目标'), `${tag} 分享行模式在目标前`);
    assert.ok(rowIndex('目标') < rowIndex('输出方式'), `${tag} 分享行目标在输出方式前`);
    assert.ok(rowIndex('输出方式') < rowIndex('结果说明'), `${tag} 分享行输出方式在结果说明前`);
    assert.ok(rowIndex('结果说明') < rowIndex('效果'), `${tag} 分享行结果说明在效果前`);
  }
}));

test('提丰 S3 弹药主图与曲线取整匣总伤而非单发片段', () => withFullConditions(() => {
  const state = setupState('char_2012_typhon', 'sk3');
  state.enemy.defense = 500;
  const result = calculate(state, { adapter, withCurve: true });
  const output = result.skillOutput;
  assert.equal(output.type, 'ammo');
  assert.ok(Number.isFinite(output.totalDamage) && output.totalDamage > 0, '整匣总伤');
  const card = shareCardData({ state, result, adapter, versions: shareVersions });
  assert.equal(card.label, '弹药 · 整匣总伤');
  assert.equal(card.value, fmt(output.totalDamage).replace(/\.00$/, ''));
  assert.equal(result.resistanceCurve.metricLabel, '整匣总伤');
  assert.ok(Math.abs(result.resistanceCurve.currentY - output.totalDamage) < 1e-6, '曲线当前值取整匣总伤');
  const zero = { ...state, enemy: { ...state.enemy, defense: 0, resistance: 0 } };
  const baseline = calculate(zero, { adapter }).skillOutput.totalDamage;
  assert.ok(Math.abs(result.resistanceCurve.baselineY - baseline) < 1e-6, '曲线基线取整匣总伤');
}));

test('斩业星熊 S1 AST-X 三级分别展示稳定 DPS 与反伤参考', () => withFullConditions(() => {
  const id = 'char_1044_hsgma2';
  const module = getOperatorById(id).modules.find((item) => item.type === 'AST-X');
  assert.ok(module, 'AST-X 模组缺失');
  const state = setModuleStageSelection(setModuleSelection(setupState(id, 'sk1'), module.id), 3);
  const result = calculate(state, { adapter });
  const output = result.skillOutput;
  const dps = output.dps;
  const reference = result.summary.scenarioDamage;
  assert.equal(output.type, 'permanent');
  assert.equal(output.dpsLabel, '稳定 DPS');
  assert.ok(Math.abs(dps - 1213.025) < 1e-6, `稳定 DPS ${dps}`);
  assert.ok(Math.abs(reference - 3264.14) < 1e-6, `反伤 ${reference}`);
  const dock = renderDockMarkup(result, state);
  const cells = dockCells(dock);
  assert.deepEqual(cells[0], ['稳定 DPS', `${fmt(dps)} DPS`]);
  assert.equal(cells[1][0], '每轮合计');
  const panel = renderResultPanel(result, state, adapter);
  assert.match(panel, /pill-mode">永续/);
  assert.match(panel, /hero-label">稳定 DPS/);
  assert.ok(panel.includes(`hero-number">${fmt(dps)}`), '结果稳定 DPS');
  assert.ok(panel.includes('原反伤参考'), '结果反伤参考标签');
  assert.ok(panel.includes(fmt(reference)), '结果反伤参考数值');
  assert.match(panel, /反伤按填写的受击次数单独结算/);
  const card = shareCardData({ state, result, adapter, versions: shareVersions });
  assert.equal(card.label, '永续 · 稳定 DPS');
  assert.equal(card.value, fmt(dps).replace(/\.00$/, ''));
  assert.deepEqual(card.stats[0], ['稳定 DPS', fmt(dps).replace(/\.00$/, '')]);
  assert.deepEqual(card.stats[1], ['原反伤参考', fmt(reference).replace(/\.00$/, '')]);
}));

test('澄闪 S3 本体停攻：速算、结果、分享与固定结果的总伤和 DPS 均不适用且不出现待补', () => withFullConditions(() => {
  const state = setupState('char_377_gdglow', 'sk3');
  const result = calculate(state, { adapter });
  const output = result.skillOutput;
  assert.equal(output.type, 'duration');
  assert.equal(output.totalDamage, null);
  assert.equal(output.dps, null);
  const dock = renderDockMarkup(result, state);
  const panel = renderResultPanel(result, state, adapter);
  const card = shareCardData({ state, result, adapter, versions: shareVersions });
  const pinned = renderPin(makePin(state, result, adapter), result);
  for (const [label, text] of [['底栏', dock], ['结果', panel], ['分享', JSON.stringify(card)], ['固定结果', pinned]]) {
    assert.match(text, /不适用/, `${label} 显示不适用`);
    assert.doesNotMatch(text, /待补/, `${label} 不出现待补`);
  }
  assert.deepEqual(dockCells(dock), [['技能 DPS', '不适用'], ['技能总伤', '不适用']]);
  assert.match(panel, /pill-mode">持续技能/);
  assert.match(panel, /总伤<\/span><strong>不适用<\/strong>/);
  assert.match(panel, /技能 DPS<\/span><strong>不适用<\/strong>/);
  assert.match(JSON.stringify(card.rows), /总伤 不适用/);
  assert.match(JSON.stringify(card.rows), /技能 DPS 不适用/);
  assert.match(pinned, /本体总伤 不适用/);
  assert.match(pinned, /本体 DPS 不适用/);
}));

test('维伊 S3 有情景合计时速算仍显示待补与具体原因', () => withFullConditions(() => {
  const cases = [
    ['char_4226_veen', 'sk3', /一次弹射.*储存与转置能量/],
  ];
  for (const [id, skill, reason] of cases) {
    const label = `${id} ${skill}`;
    const state = setupState(id, skill);
    const result = calculate(state, { adapter });
    assert.ok(Number.isFinite(result.summary.scenarioDamage), `${label} 有情景合计`);
    assert.equal(result.skillOutput.totalDamage, null, `${label} 总伤待补`);
    const dock = renderDockMarkup(result, state);
    const panel = renderResultPanel(result, state, adapter);
    assert.deepEqual(dockCells(dock), [['整匣总伤', '待补'], ['整匣 DPS', '待补']]);
    assert.match(panel, /hero-number">待补/, `${label} 结果主值待补`);
    assert.match(panel, reason, `${label} 结果具体原因`);
    const scenario = fmt(result.summary.scenarioDamage);
    const legacyStart = panel.indexOf('其他计算结果');
    assert.ok(legacyStart >= 0, `${label} 其他计算结果标注`);
    const legacyEnd = panel.indexOf('</p>', legacyStart);
    const legacyHtml = panel.slice(legacyStart, legacyEnd > legacyStart ? legacyEnd : undefined);
    assert.ok(legacyHtml.includes(`<strong>${scenario}</strong>`), `${label} 其他计算结果保留情景数值`);
    assert.match(legacyHtml, /仅供对照/, `${label} 其他计算结果并非主值`);
  }
}));

test('克莱门莎 S3 与机械师 S2 速算显示独立触发伤害与稳定 DPS', () => withFullConditions(() => {
  const cases = [
    ['char_4231_clemnt', 'sk3', '轰炸总伤', 186172.5, 30, '跳', 2844.0875 / 1.2],
    ['char_4230_mcnist', 'sk2', '破盾总伤', 2865, 1, '次', 1432.5 / 1.2 + 716.25],
  ];
  for (const [id, skill, label, value, count, unit, dps] of cases) {
    const state = setupState(id, skill);
    const result = calculate(state, { adapter });
    const output = result.skillOutput;
    assert.equal(output.type, 'permanent', `${id} 永续`);
    assert.equal(output.dpsLabel, '稳定 DPS', `${id} 稳定 DPS 标签`);
    assert.equal(output.totalDamage, null, `${id} 不显示总伤`);
    assert.ok(Math.abs(output.dps - dps) < 1e-6, `${id} 稳定 DPS ${output.dps}`);
    assert.deepEqual(output.triggerDamage, { label, value, count, unit }, `${id} 独立触发`);
    const dock = renderDockMarkup(result, state);
    const panel = renderResultPanel(result, state, adapter);
    if (id === 'char_4230_mcnist') {
      const card = shareCardData({ state, result, adapter, versions: shareVersions });
      assert.match(card.risk, /破盾总伤/, `${id} 分享风险保留破盾总伤`);
      assert.doesNotMatch(card.risk, /破盾伤害/, `${id} 分享风险不改写为破盾伤害`);
    }
    assert.deepEqual(dockCells(dock), [
      ['稳定 DPS', `${fmt(dps)} DPS`],
      [label, `${fmt(value)} 伤害`],
    ], `${id} 底栏稳定 DPS 与独立触发`);
    assert.ok(panel.includes(`独立触发 ${fmt(count, 0)} ${unit}`), `${id} 结果独立触发次数`);
    assert.match(panel, /pill-mode">永续/, `${id} 结果永续`);
    assert.doesNotMatch(dock, /待补/, `${id} 底栏不出现待补`);
    assert.doesNotMatch(panel, /待补/, `${id} 结果不出现待补`);
  }
}));

test('克莱门莎 S3 分享卡按实际跳数展示轰炸总段数与物法分段小计', () => withFullConditions(() => {
  const state = setupState('char_4231_clemnt', 'sk3');
  const key = 'char_4231_clemnt:skill:sk3:explicitCount';
  const rowOf = (card, label) => card.rows.find(([name]) => name === label)?.[1] ?? '';
  for (const [raw, trigger, parts] of [
    [undefined, '轰炸总伤 186,172.50（30 跳 · 60 段）', '物理 30 段 108,922.50  ·  元素 30 段 77,250'],
    [0, '轰炸总伤 0（0 跳 · 0 段）', '物理 0 段 0  ·  元素 0 段 0'],
    [3, '轰炸总伤 18,617.25（3 跳 · 6 段）', '物理 3 段 10,892.25  ·  元素 3 段 7,725'],
  ]) {
    const input = raw === undefined ? state : setTalentInput(state, key, raw);
    const result = calculate(input, { adapter });
    const card = shareCardData({ state: input, result, adapter, versions: shareVersions });
    assert.equal(rowOf(card, '独立触发'), trigger);
    assert.equal(rowOf(card, '分段小计'), parts);
  }
}));

test('机械师 S2 与克莱门莎 S3 行与步骤单位按声明识别，改显示名不改变分组', () => withFullConditions(() => {
  const cases = [
    ['char_4230_mcnist', 'sk2', [['mcnist-combat-ii', 'second'], ['mcnist-barrier-break', 'trigger']]],
    ['char_4231_clemnt', 'sk3', [['clemnt-bombard-physical', 'trigger'], ['clemnt-bombard-elemental', 'trigger']]],
  ];
  for (const [id, skill, expected] of cases) {
    const state = setupState(id, skill);
    const result = calculate(state, { adapter });
    for (const [rowId, unit] of expected) {
      const row = result.executions.find(item => item.id === rowId);
      assert.ok(row, `${id} 含声明行 ${rowId}`);
      assert.equal(buildResultViewModel(result, state).rowUnit(row), unit, `${id} ${rowId} 按声明分组`);
      row.name = `改显示名-${rowId}`;
      assert.equal(buildResultViewModel(result, state).rowUnit(row), unit, `${id} ${rowId} 改名后分组不变`);
    }
    const steps = calculationSteps(result);
    for (const [rowId, unit] of expected) {
      const step = steps.find(item => item.id === `extra-${rowId}`);
      assert.ok(step, `${id} 含声明步骤 ${rowId}`);
      assert.equal(buildResultViewModel(result, state).stepUnit(step), unit, `${id} ${rowId} 步骤分组`);
      step.title = `改显示名-${rowId}`;
      assert.equal(buildResultViewModel(result, state).stepUnit(step), unit, `${id} ${rowId} 步骤改名后分组不变`);
    }
  }
}));

test('机械师 S1 与 S3 战斗精通Ⅱ按来源行 ID 识别为按秒，改名后行与步骤分组不变且原面板显示按秒', () => withFullConditions(() => {
  for (const skill of ['sk1', 'sk3']) {
    const label = `char_4230_mcnist:${skill}`;
    const state = setupState('char_4230_mcnist', skill);
    const result = calculate(state, { adapter });
    const row = result.executions.find(item => item.id === 'mcnist-combat-ii');
    assert.ok(row, `${label} 含战斗精通Ⅱ行`);
    const step = calculationSteps(result).find(item => item.id === 'extra-mcnist-combat-ii');
    assert.ok(step, `${label} 含战斗精通Ⅱ步骤`);
    const view = buildResultViewModel(result, state);
    assert.equal(view.rowUnit(row), 'second', `${label} 行按秒`);
    assert.equal(view.stepUnit(step), 'second', `${label} 步骤按秒`);
    const panel = renderResultPanel(result, state, adapter);
    assert.match(panel, /战斗精通Ⅱ · 按秒/, `${label} 原面板显示按秒`);
    row.name = `改显示名-${row.id}`;
    step.title = `改显示名-${step.id}`;
    const renamed = buildResultViewModel(result, state);
    assert.equal(renamed.rowUnit(row), 'second', `${label} 行改名后仍按秒`);
    assert.equal(renamed.stepUnit(step), 'second', `${label} 步骤改名后仍按秒`);
  }
}));

test('克莱门莎 S3 分享分段只取声明行，伪造同名行不入分段，零触发与合计保留', () => withFullConditions(() => {
  const state = setupState('char_4231_clemnt', 'sk3');
  const key = 'char_4231_clemnt:skill:sk3:explicitCount';
  const rowOf = (card, label) => card.rows.find(([name]) => name === label)?.[1] ?? '';
  const base = calculate(state, { adapter });
  const baseView = buildResultViewModel(base, state);
  assert.ok(baseView.triggerSegments, '默认触发保留分段');
  const baseSegments = baseView.triggerSegments;
  const baseCard = shareCardData({ state, result: base, adapter, versions: shareVersions });
  const baseParts = rowOf(baseCard, '分段小计');
  assert.ok(baseParts, '默认分享含分段小计');

  const forged = structuredClone(base);
  const source = base.executions.find(item => item.id === 'clemnt-bombard-physical');
  assert.ok(source, '默认含物理轰炸行');
  forged.executions.push({
    ...structuredClone(source), id: 'forged-same-name', name: source.name, expectedCount: 7, total: 999999,
  });
  const forgedSegments = buildResultViewModel(forged, state).triggerSegments;
  assert.ok(forgedSegments, '伪造行不抹去分段');
  assert.equal(forgedSegments.count, baseSegments.count, '伪造行不改分段总次数');
  const partPairs = segments => segments.parts.map(([label, part]) => [label, part.count, part.total]);
  assert.deepEqual(partPairs(forgedSegments), partPairs(baseSegments), '伪造同名行不纳入分段合计');
  const forgedCard = shareCardData({ state, result: forged, adapter, versions: shareVersions });
  assert.equal(rowOf(forgedCard, '分段小计'), baseParts, '伪造同名行不改分享分段');
  assert.doesNotMatch(rowOf(forgedCard, '分段小计'), /999999/, '伪造行数值不进入分享分段');

  for (const raw of [0, 3, undefined]) {
    const input = raw === undefined ? state : setTalentInput(state, key, raw);
    const result = calculate(input, { adapter });
    const view = buildResultViewModel(result, input);
    const expectedCount = raw ?? 30;
    assert.equal(view.triggerDamage?.count, expectedCount, `${raw} 触发次数保留`);
    const segments = view.triggerSegments;
    assert.ok(segments, `${raw} 分段保留`);
    assert.equal(segments.count, expectedCount * 2, `${raw} 分段次数合计`);
    const total = segments.parts.reduce((sum, [, part]) => sum + part.total, 0);
    assert.ok(Math.abs(total - view.triggerDamage.value) <= 1e-6 * Math.max(1, Math.abs(view.triggerDamage.value)), `${raw} 分段伤害合计保留`);
    if (raw === 0) {
      assert.equal(view.triggerDamage.value, 0, '零触发保留');
      assert.ok(segments.parts.every(([, part]) => part.count === 0 && part.total === 0), '零分段保留');
    }
  }

  const mcnist = setupState('char_4230_mcnist', 'sk2');
  const zeroMcnist = setTalentInput(mcnist, 'char_4230_mcnist:skill:sk2:explicitCount', 0);
  const zeroResult = calculate(zeroMcnist, { adapter });
  const zeroView = buildResultViewModel(zeroResult, zeroMcnist);
  assert.equal(zeroView.triggerDamage?.value, 0, '机械师零触发保留');
  assert.equal(zeroView.triggerDamage?.count, 0, '机械师零触发次数保留');
  const zeroCard = shareCardData({ state: zeroMcnist, result: zeroResult, adapter, versions: shareVersions });
  assert.ok(rowOf(zeroCard, '独立触发').includes('破盾总伤 0'), '机械师分享保留零触发');
}));

test('望 S3 本体停攻只参考单枚：速算、结果、分享与固定结果的总伤和 DPS 均不适用且不出现待补', () => withFullConditions(() => {
  const state = setupState('char_2027_wang', 'sk3');
  const result = calculate(state, { adapter });
  const output = result.skillOutput;
  assert.equal(output.totalDamage, null);
  assert.equal(output.dps, null);
  assert.ok(result.summary.roundDamage > 0, '单枚参考仍保留');
  const dock = renderDockMarkup(result, state);
  const panel = renderResultPanel(result, state, adapter);
  const card = shareCardData({ state, result, adapter, versions: shareVersions });
  const pinned = renderPin(makePin(state, result, adapter), result);
  for (const [label, text] of [['底栏', dock], ['结果', panel], ['分享', JSON.stringify(card)], ['固定结果', pinned]]) {
    assert.match(text, /不适用/, `${label} 显示不适用`);
    assert.doesNotMatch(text, /待补/, `${label} 不出现待补`);
  }
  assert.deepEqual(dockCells(dock), [['整匣总伤', '不适用'], ['整匣 DPS', '不适用']]);
  assert.match(panel, /单枚|棋子/);
  assert.match(panel, /整匣总伤<\/span><strong>不适用<\/strong>/);
  assert.match(panel, /整匣 DPS<\/span><strong>不适用<\/strong>/);
  assert.match(JSON.stringify(card.rows), /总伤 不适用/);
  assert.match(JSON.stringify(card.rows), /整匣 DPS 不适用/);
  assert.match(pinned, /本体整匣总伤 不适用/);
  assert.match(pinned, /本体 DPS 不适用/);
}));

test('斩业星熊 S2 AST-X 三级速算主值为本次伤害 4812，含反伤 4932.3 仅作底层情景参考', () => withFullConditions(() => {
  const id = 'char_1044_hsgma2';
  const module = getOperatorById(id).modules.find((item) => item.type === 'AST-X');
  assert.ok(module, 'AST-X 模组缺失');
  const state = setModuleStageSelection(setModuleSelection(setupState(id, 'sk2'), module.id), 3);
  const result = calculate(state, { adapter });
  const output = result.skillOutput;
  const view = buildResultViewModel(result, state);
  assert.equal(view.moduleMetric?.row?.id ?? view.moduleMetric?.row, 'astx-counter', 'AST-X 模块指标行');
  assert.ok(view.moduleMetric?.label && view.moduleMetric?.unit, 'AST-X 模块指标标签与单位');
  assert.equal(view.moduleMetric?.role, 'counter', 'AST-X 模块指标角色');
  assert.equal(output.type, 'single');
  assert.ok(Math.abs(result.summary.scenarioDamage - 4932.3) < 1e-6, `情景合计 ${result.summary.scenarioDamage}`);
  assert.ok(Math.abs(output.totalDamage - 4812) < 1e-6, `本次伤害 ${output.totalDamage}`);
  assert.match(output.note, /AST-X 受击反伤.*不并入本次/);
  const dock = renderDockMarkup(result, state);
  const panel = renderResultPanel(result, state, adapter);
  assert.deepEqual(dockCells(dock)[0], ['本次伤害', `${fmt(output.totalDamage)} 伤害`], '底栏主值 4812');
  assert.ok(!dock.includes(fmt(result.summary.scenarioDamage)), '底栏不以含反伤情景合计作主值');
  assert.doesNotMatch(dock, /本次合计/, '底栏不以含反伤情景合计作主值');
  assert.ok(panel.includes(`hero-number">${fmt(output.totalDamage)}`), '结果主值 4812');
  assert.match(panel, /技能输出 · 单次释放/, '结果单次释放口径');
  assert.match(panel, /受击 1 次/, '情景参考含受击 1 次');
  assert.match(panel, /AST-X 受击反伤.*不并入本次/, '结果保留反伤不并入说明');
  const legacyStart = panel.indexOf('其他计算结果');
  assert.ok(legacyStart >= 0, '4932.3 其他计算结果标注');
  const legacyHtml = panel.slice(legacyStart, panel.indexOf('</p>', legacyStart));
  assert.ok(legacyHtml.includes(`<strong>${fmt(result.summary.scenarioDamage)}</strong>`), '4932.3 仅作其他计算结果参考');
  assert.match(legacyHtml, /仅供对照/, '4932.3 仅供对照');
  const card = shareCardData({ state, result, adapter, versions: shareVersions });
  assert.equal(card.label, '单次释放 · 本次伤害');
  assert.equal(card.value, fmt(output.totalDamage).replace(/\.00$/, ''));
}));

test('妮芙 S2、塔露拉 S1 情景与本次总伤相同时速算不重复显示情景参考', () => withFullConditions(() => {
  const cases = [
    ['char_4146_nymph', 'sk2'],
    ['char_4247_oxi', 'sk1'],
  ];
  for (const [id, skill] of cases) {
    const label = `${id} ${skill}`;
    const state = setupState(id, skill);
    const result = calculate(state, { adapter });
    const output = result.skillOutput;
    assert.equal(output.type, 'single', `${label} 单次释放`);
    assert.ok(Number.isFinite(output.totalDamage), `${label} 有本次总伤`);
    assert.ok(
      Math.abs(output.totalDamage - result.summary.scenarioDamage) <= 1e-6 * Math.max(1, Math.abs(output.totalDamage)),
      `${label} 情景等于本次总伤`,
    );
    const dock = renderDockMarkup(result, state);
    const panel = renderResultPanel(result, state, adapter);
    assert.deepEqual(dockCells(dock)[0], ['本次伤害', `${fmt(output.totalDamage)} 伤害`], `${label} 底栏主值为本次伤害`);
    assert.ok(panel.includes(`hero-number">${fmt(output.totalDamage)}`), `${label} 结果主值为本次伤害`);
    assert.doesNotMatch(dock, /情景参考|不并入本次伤害/, `${label} 底栏不重复显示情景参考`);
    assert.doesNotMatch(panel, /情景参考|不并入本次伤害/, `${label} 结果不重复显示情景参考`);
  }
}));

test('浮游单元样例的主面板、底栏与分享保留本体主指标，固定比较使用本体DPS且不含浮游单元', () => withFullConditions(() => {
  for (const [id, skill] of [['char_328_cammou', 'sk1'], ['char_4013_kjera', 'sk2']]) {
    const label = `${id}:${skill}`;
    const state = setupState(id, skill);
    const result = calculate(state, { adapter });
    assert.ok(result.summary?.drones, `${label} 保留浮游单元样例`);
    const dockLabels = dockCells(renderDockMarkup(result, state)).map(([text]) => text);
    const panel = renderResultPanel(result, state, adapter);
    const heroLabel = /hero-label">([^<]*)</.exec(panel)?.[1];
    const card = shareCardData({ state, result, adapter, versions: shareVersions });
    const pinned = renderPin(makePin(state, result, adapter), result);
    assert.ok(heroLabel, `${label} 结果主标签`);
    assert.ok(dockLabels.every(text => /^本体/.test(text)), `${label} 底栏标签均为本体口径`);
    assert.equal(dockLabels[0], heroLabel, `${label} 底栏与结果主标签一致`);
    assert.equal(card.label.split(' · ').at(-1), heroLabel, `${label} 分享与结果主标签一致`);
    assert.match(pinned, /本体DPS<\/strong>当前 /, `${label} 固定比较显示本体DPS`);
    assert.doesNotMatch(pinned, /含浮游单元/, `${label} 固定比较无含浮游单元`);
    assert.doesNotMatch(heroLabel, /含浮游单元/, `${label} 结果主标签去除旧浮游单元标记`);
  }
}));

test('结果视图模型归一化输出与独立触发，普通永续不套稳定每轮规则', () => withFullConditions(() => {
  const state = setupState('char_017_huang', 'sk2');
  const result = calculate(state, { adapter });
  const view = buildResultViewModel(result, state);
  assert.equal(view.output, result.skillOutput);
  assert.equal(view.metric.label, '稳定 DPS');
  assert.equal(view.metric.value, result.skillOutput.dps);
  assert.equal(view.waves, false);
  assert.equal(view.permanent, true);
  assert.equal(view.permanentImpact, false);
  assert.equal(view.stableRound, null);
  assert.equal(view.roundRowId, null);
  assert.equal(view.triggerDamage, null);
  const panel = renderResultPanel(result, state, adapter);
  assert.match(panel, /pill-mode">永续/);
  assert.match(panel, /每轮合计/);
  assert.doesNotMatch(panel, /稳定每轮/);
  const card = shareCardData({ state, result, adapter, versions: shareVersions });
  assert.equal(card.stats[1][0], '每轮伤害');
  assert.doesNotMatch(JSON.stringify(card), /稳定每轮/);

  const empty = buildResultViewModel({
    skillOutput: { type: 'unknown' },
    summary: { primary: { label: '伤害', value: 7 } },
  }, null);
  assert.equal(empty.output, null);
  assert.deepEqual(empty.metric, { label: '伤害', value: 7, unit: '伤害' });
  assert.equal(empty.permanent, false);
  assert.equal(empty.permanentImpact, false);
  assert.equal(empty.waves, false);
  assert.equal(empty.stableRound, null);
  assert.equal(empty.roundRowId, null);
  assert.equal(empty.triggerDamage, null);

  const forged = buildResultViewModel({
    facts: { operatorId: 'op', skillId: 'sk1' },
    summary: { actualInterval: 1 },
    skillOutput: {
      type: 'permanent', label: '永续', dpsLabel: '稳定 DPS', dps: 10,
      triggerDamage: { label: '轰炸总伤', value: 0, count: 0, unit: '跳' },
    },
  }, null);
  assert.deepEqual(forged.triggerDamage, { label: '轰炸总伤', value: 0, count: 0, unit: '跳' });
}));

test('塔露拉 S3 手选 hit 与缺失 composition 回退波次，显式非 waves timing 优先', () => withFullConditions(() => {
  const base = setTalentInput(setTalentInput(
    setupState('char_4247_oxi', 'sk3'),
    'char_4247_oxi:talent:1:idleRamp', false), 'char_4247_oxi:talent:2:ticks', 0);
  const windowed = calculate(base, { adapter });
  const missing = structuredClone(windowed);
  delete missing.facts.composition;
  const missingView = buildResultViewModel(missing, base);
  assert.equal(missingView.waves, true);
  const missingPanel = renderResultPanel(missing, base, adapter);
  assert.match(missingPanel, /固定 30 帧\/秒/);
  assert.match(missingPanel, /波数 · 命中数/);
  const missingCard = shareCardData({ state: base, result: missing, adapter, versions: shareVersions });
  assert.match(missingCard.rows.find(([label]) => label === '模式')[1], /固定 30 帧\/秒/);

  const hitState = { ...base, skill: { ...base.skill, measure: 'hit' } };
  const hit = calculate(hitState, { adapter });
  assert.equal(hit.facts.composition, undefined);
  assert.equal(buildResultViewModel(hit, hitState).waves, true);
  const hitPanel = renderResultPanel(hit, hitState, adapter);
  assert.match(hitPanel, /只计算所选波次的首次主击/);
  const hitCard = shareCardData({ state: hitState, result: hit, adapter, versions: shareVersions });
  assert.match(hitCard.rows.find(([label]) => label === '模式')[1], /固定 30 帧\/秒/);

  const explicit = structuredClone(windowed);
  explicit.facts.composition.timing = 'continuous';
  assert.equal(buildResultViewModel(explicit, base).waves, false);
  const explicitPanel = renderResultPanel(explicit, base, adapter);
  assert.match(explicitPanel, /轮数 · 命中数/);
  assert.doesNotMatch(explicitPanel, /kpi-label">波次间隔/);
  const explicitCard = shareCardData({ state: base, result: explicit, adapter, versions: shareVersions });
  const explicitMode = explicitCard.rows.find(([label]) => label === '模式')[1];
  assert.match(explicitMode, /fps/);
  assert.doesNotMatch(explicitMode, /固定 30 帧\/秒/);
}));

test('提丰 S2 稳定每轮保留合法 0、缺间隔回退，额外箭 0 仍正常', () => withFullConditions(() => {
  const state = setupState('char_2012_typhon', 'sk2');
  const base = calculate(state, { adapter });
  const baseView = buildResultViewModel(base, state);
  assert.equal(baseView.permanent, true);
  assert.equal(baseView.permanentImpact, false);
  assert.equal(baseView.roundRowId, 'typhon2-extra-arrow');
  assert.ok(baseView.stableRound > 0);
  assert.ok(Math.abs(base.skillOutput.dps - 1443.75) < 1e-6, `提丰双箭稳定 DPS ${base.skillOutput.dps}`);
  assert.ok(Math.abs(base.summary.actualInterval - 2.4) < 1e-6, `提丰双箭攻击间隔 ${base.summary.actualInterval}`);
  assert.ok(Math.abs(baseView.stableRound - 3465) < 1e-6, `提丰双箭稳定每轮 ${baseView.stableRound}`);
  const basePanel = renderResultPanel(base, state, adapter);
  assert.match(basePanel, /hero-label">稳定 DPS/);
  assert.ok(basePanel.includes('hero-number">1,443.75'), '面板稳定 DPS');
  assert.match(basePanel, /kpi-label">稳定每轮<\/span>\s*<span class="kpi-value">3,465\.00/);
  assert.match(basePanel, /攻击间隔<\/span>\s*<span class="kpi-value">2\.400/);
  const baseCard = shareCardData({ state, result: base, adapter, versions: shareVersions });
  assert.equal(baseCard.label, '永续 · 稳定 DPS');
  assert.equal(baseCard.value, '1,443.75');
  assert.deepEqual(baseCard.stats[0], ['稳定 DPS', '1,443.75']);
  assert.deepEqual(baseCard.stats[1], ['稳定每轮', '3,465']);
  assert.deepEqual(baseCard.stats[2], ['实际间隔', '2.40 秒']);
  assert.deepEqual(dockCells(renderDockMarkup(base, state)), [
    ['稳定 DPS', '1,443.75 DPS'],
    ['稳定每轮', '3,465.00 伤害'],
  ]);

  const zeroState = setTalentInput(state, 'char_2012_typhon:skill:sk2:explicitCount', 0);
  const zeroResult = calculate(zeroState, { adapter });
  const zeroView = buildResultViewModel(zeroResult, zeroState);
  assert.equal(zeroView.roundRowId, 'typhon2-extra-arrow');
  assert.ok(Number.isFinite(zeroView.stableRound));
  assert.ok(Math.abs(zeroView.stableRound - zeroResult.summary.roundDamage)
    <= 1e-6 * Math.max(1, Math.abs(zeroResult.summary.roundDamage)));
  assert.ok(Math.abs(zeroResult.skillOutput.dps - 721.875) < 1e-6, `额外箭 0 稳定 DPS ${zeroResult.skillOutput.dps}`);
  assert.ok(Math.abs(zeroView.stableRound - 1732.5) < 1e-6, `额外箭 0 稳定每轮 ${zeroView.stableRound}`);
  const arrowZeroPanel = renderResultPanel(zeroResult, zeroState, adapter);
  assert.ok(arrowZeroPanel.includes(`hero-number">${fmt(721.875)}`), '额外箭 0 面板稳定 DPS');
  assert.match(arrowZeroPanel, /kpi-label">稳定每轮<\/span>\s*<span class="kpi-value">1,732\.50/);
  const arrowZeroCard = shareCardData({ state: zeroState, result: zeroResult, adapter, versions: shareVersions });
  assert.equal(arrowZeroCard.value, fmt(721.875).replace(/\.00$/, ''));
  assert.deepEqual(arrowZeroCard.stats[1], ['稳定每轮', '1,732.50']);
  assert.deepEqual(arrowZeroCard.stats[2], ['实际间隔', '2.40 秒']);
  assert.deepEqual(dockCells(renderDockMarkup(zeroResult, zeroState)), [
    ['稳定 DPS', `${fmt(721.875)} DPS`],
    ['稳定每轮', `${fmt(1732.5)} 伤害`],
  ]);

  const forgedZero = structuredClone(base);
  forgedZero.summary.actualInterval = 2;
  forgedZero.skillOutput.dps = 0;
  assert.equal(buildResultViewModel(forgedZero, state).stableRound, 0);
  const zeroPanel = renderResultPanel(forgedZero, state, adapter);
  assert.match(zeroPanel, /kpi-label">稳定每轮<\/span>\s*<span class="kpi-value">0\.00/);
  assert.ok(zeroPanel.includes('hero-number">0.00'), '合法零值面板稳定 DPS');
  const zeroCard = shareCardData({ state, result: forgedZero, adapter, versions: shareVersions });
  assert.equal(zeroCard.value, '0');
  assert.deepEqual(zeroCard.stats[0], ['稳定 DPS', '0']);
  assert.deepEqual(zeroCard.stats[1], ['稳定每轮', '0']);
  assert.deepEqual(dockCells(renderDockMarkup(forgedZero, state)), [
    ['稳定 DPS', '0.00 DPS'],
    ['稳定每轮', '0.00 伤害'],
  ]);

  const missingInterval = structuredClone(base);
  missingInterval.summary.actualInterval = null;
  assert.equal(buildResultViewModel(missingInterval, state).stableRound, null);
  const missingPanel = renderResultPanel(missingInterval, state, adapter);
  assert.doesNotMatch(missingPanel, /稳定每轮/);
  assert.match(missingPanel, /kpi-label">每轮合计<\/span>/);
  const missingCard = shareCardData({ state, result: missingInterval, adapter, versions: shareVersions });
  assert.equal(missingCard.stats[1][0], '每轮伤害');
  assert.equal(missingCard.stats[1][1], fmt(missingInterval.summary.roundDamage).replace(/\.00$/, ''));
  assert.deepEqual(dockCells(renderDockMarkup(missingInterval, state)), [
    ['稳定 DPS', `${fmt(missingInterval.skillOutput.dps)} DPS`],
    ['每轮合计', `${fmt(missingInterval.summary.roundDamage)} 伤害`],
  ]);
}));

test('信仰搅拌机 S3 未满反击改写备注后主面板仍标明仅计所选次数', () => withFullConditions(() => {
  const state = setTalentInput(
    setupState('char_4194_rmixer', 'sk3'),
    'char_4194_rmixer:skill:sk3:explicitCount',
    12,
  );
  const result = calculate(state, { adapter });
  const output = result.skillOutput;
  assert.equal(output.type, 'ammo');
  assert.equal(result.summary.castRounds, 12);
  assert.equal(output.totalDamage, null);
  assert.match(output.note, /12 次/, '未满反击备注存在');
  output.note = '备注已改写为无关文字';
  const panel = renderResultPanel(result, state, adapter);
  assert.match(panel, /仅计所选 12 次/, '主面板按实际所选次数标明口径');
}));
