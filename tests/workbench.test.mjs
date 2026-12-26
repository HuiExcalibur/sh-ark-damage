import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
} from '../src/runtime/state/defaults.js';
import { readShare, encodeState } from '../src/runtime/application/share.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';
import { buildJsonPayload, renderResultPanel } from '../src/runtime/ui/results.js';
import { damageSummary, makePin, renderPin, renderSources } from '../src/runtime/ui/workbench.js';
import { shareCardData } from '../src/runtime/ui/share-image.js';
import { renderOperatorCard } from '../src/runtime/ui/controls.js';
import { FORMULAS } from '../src/runtime/data/formulas.js';
import { PRTS_SNAPSHOT } from '../src/runtime/data/active-data.js';
import { getOperatorById } from '../src/runtime/data/prts-dataset.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { getConditionDefaultMode, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { fmt } from '../src/runtime/engine/format.js';
import {
  APP_VERSION, DATASET_VERSION, ENGINE_VERSION, STATE_STORAGE_KEY,
} from '../src/runtime/data/versions.js';
import { createAppHarness } from './helpers/app-harness.mjs';

test('本地预览：分享确认、固定、双抗、停攻、手动假设、来源导航与损坏链接', async t => {
  const data = createInitialState();
  data.enemy.resistance = 30;
  const harness = createAppHarness({ url: `http://localhost:4173/#cfg=${encodeState(data)}` });
  t.after(() => harness.restore());
  const { app, store, location, elements } = harness;
  await harness.mount('workbench-main');

  assert.match(app.innerHTML, /采用并按当前版本计算/);
  assert.ok(!store.has(STATE_STORAGE_KEY));
  harness.click('accept-share');
  assert.match(app.innerHTML, /分享图片/);
  assert.match(app.innerHTML, /5,142/);
  assert.equal(readShare().state.enemy.resistance, 30);
  harness.click('pin');
  harness.click('enemy-preset', { def: '500', res: '20' });
  assert.match(app.innerHTML, /已固定/);
  assert.equal(readShare().state.enemy.resistance, 20);
  harness.input({ matches: () => false, tagName: 'INPUT', type: 'number', value: '1000', dataset: { bind: 'enemy.defense' } });
  const liveResult = () => elements['result-root']?.innerHTML || app.innerHTML;
  assert.match(liveResult(), /1,000/);
  assert.match(liveResult(), /有效防御/);
  assert.equal((liveResult().match(/hero-number/g) ?? []).length, 1);
  assert.doesNotMatch(liveResult(), /hero-number">5,142/);
  assert.match(liveResult(), /计算过程/);
  assert.match(liveResult(), /计算数据 · JSON/);
  assert.doesNotMatch(app.innerHTML, /id="quick-output"/);
  assert.equal((app.innerHTML.match(/id="result-root"/g) ?? []).length, 1);
  harness.input({ matches: sel => sel === '[data-curve-limit]', tagName: 'INPUT', type: 'number', value: '500', dataset: { curveLimit: 'defense' } });
  assert.equal(JSON.parse(store.get('sh-ark-damage:curve:v1')).defense, 500);
  harness.click('curve-limit-current');
  assert.equal(JSON.parse(store.get('sh-ark-damage:curve:v1')).defense, 1000);
  assert.equal(elements['resistance-limit-input'].value, '1000');
  harness.click('restore-pin');
  assert.equal(readShare().state.enemy.defense, 0);
  harness.click('unpin');
  assert.doesNotMatch(app.innerHTML, /已固定/);
  harness.click('choose-operator', { operatorId: 'char_151_myrtle' });
  assert.doesNotMatch(app.innerHTML, /分享图片|5,142/);
  assert.match(app.innerHTML, /直接伤害 0/);
  harness.click('manual-model');
  assert.equal(readShare().state.manualModel, true);
  assert.match(app.innerHTML, /手动假设/);
  harness.click('choose-operator', { operatorId: 'char_103_angel' });
  assert.equal(readShare().state.manualModel, undefined);
  harness.click('set-view', { view: 'sources' });
  assert.match(app.innerHTML, /PRTS Wiki/);
  assert.equal(location.searchParams.get('view'), 'sources');
  const old = store.get(STATE_STORAGE_KEY);
  location.hash = '#cfg=invalid';
  harness.event.hashchange();
  assert.match(app.innerHTML, /无法还原配置/);
  assert.equal(store.get(STATE_STORAGE_KEY), old);
});

test('撤销提示出现、撤销恢复、关闭与定时消失，恢复后清理未决定时器', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const harness = createAppHarness();
  t.after(() => harness.restore());
  await harness.mount('undo-dock-lifecycle');
  const { app } = harness;
  const dockCount = () => (app.innerHTML.match(/id="undo-dock"/g) ?? []).length;
  let removed = 0;
  const observeDockRemoval = () => {
    // 简易 DOM 的 getElementById 返回独立桩元素，remove 不会改写 app.innerHTML。
    harness.elements['undo-dock'] = { remove() { removed += 1; } };
  };

  assert.equal(dockCount(), 0);
  harness.click('choose-operator', { operatorId: 'char_151_myrtle' });
  assert.equal(dockCount(), 1);
  assert.match(app.innerHTML, /已切换干员/);
  assert.match(app.innerHTML, /直接伤害 0/);

  harness.click('undo-state');
  assert.equal(dockCount(), 0);
  assert.doesNotMatch(app.innerHTML, /已切换干员/);
  assert.match(app.innerHTML, /5,142/);

  harness.click('choose-operator', { operatorId: 'char_151_myrtle' });
  assert.equal(dockCount(), 1);
  observeDockRemoval();
  harness.click('dismiss-undo');
  assert.equal(removed, 1);
  t.mock.timers.tick(6000);
  assert.equal(removed, 1, '关闭后原定时器不再触发清理');

  harness.click('choose-operator', { operatorId: 'char_103_angel' });
  assert.equal(dockCount(), 1);
  observeDockRemoval();
  t.mock.timers.tick(5999);
  assert.equal(removed, 1, '未到 6 秒不清除');
  t.mock.timers.tick(1);
  assert.equal(removed, 2, '6 秒后定时清除撤销提示');

  harness.click('choose-operator', { operatorId: 'char_151_myrtle' });
  assert.equal(dockCount(), 1);
  harness.restore();
  const removedBeforeTick = removed;
  assert.doesNotThrow(() => t.mock.timers.tick(6000));
  assert.equal(removed, removedBeforeTick, 'restore 清除未决定时器，回调不再执行');
});

test('记录保留计算条件、版本与边界，来源页精简且不展示数据示例', () => {
  const state = createInitialState();
  const payload = buildJsonPayload(calculate(state), state);
  assert.equal(payload.coverage.status, 'partial');
  assert.equal(payload.versions.appVersion, APP_VERSION);
  assert.deepEqual(readShare(`#cfg=${payload.configuration}`).state, state);
  const html = renderSources(state);
  assert.match(html, /PRTS Wiki/);
  assert.ok(html.includes(PRTS_SNAPSHOT.fetchedAt));
  assert.ok(html.includes(`${PRTS_SNAPSHOT.operatorCount} 名干员`));
  assert.ok(html.includes(`${PRTS_SNAPSHOT.skillCount} 个战斗技能`));
  assert.ok(html.includes(`${PRTS_SNAPSHOT.moduleCount} 个模组`));
  assert.match(html, /截至[^<]*，共收录/);
  assert.doesNotMatch(html, /Cargo|chara_data|char_mod/);
  assert.doesNotMatch(html, /当前干员：/);
  assert.doesNotMatch(html, /oldid=/);
  assert.match(html, /最高技能等级 · 无模组/);
  assert.doesNotMatch(html, /已验证\s+0/);
  assert.match(html, /部分支持\s+\d+/);
  assert.match(html, /<p class="fineprint">「部分支持」指按当前条件估算干员对单个目标的伤害。具体计入项见计算详情。<\/p>/);
  assert.match(html, /<h2>计算参考<\/h2>/);
  assert.match(html, /<details><summary>查看参考资料<\/summary>/);
  assert.doesNotMatch(html, /<details[^>]*\sopen[^>]*><summary>查看参考资料<\/summary>/);
  assert.match(html, /伤害公式参考[\s\S]*?PRTS Wiki[\s\S]*?stronghold-dps 的建模说明。本站计算干员对单个目标的理论伤害。/);
  assert.match(html, /data-action="set-view" data-view="formulas"/);
  assert.doesNotMatch(html, /对账|勿附私人地址/);
  for (const label of ['游戏数据基础', '数值范围', 'NGA', 'stronghold-dps · 建模说明', 'stronghold-dps · src/damage.ts']) {
    assert.ok(html.includes(label), `参考资料缺少 ${label}`);
  }
  const refList = /<h2>计算参考<\/h2>[\s\S]*?<details><summary>查看参考资料<\/summary>[\s\S]*?<ul>([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? '';
  const hrefs = [...refList.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
  assert.ok(hrefs.length > 0);
  assert.equal(new Set(hrefs).size, hrefs.length, '参考资料链接应去重');
  assert.equal((html.match(/href="https:\/\/prts\.wiki\/"/g) ?? []).length, 1, 'PRTS 首页链接只保留一处');
  for (const text of ['PRTS 的编辑和维护者', '参与纠错和开发的贡献者', 'Asuka01124', 'stronghold-dps 的建模方法']) {
    assert.ok(html.includes(text), `致谢缺少 ${text}`);
  }
  const examples = FORMULAS.flatMap(item => item.sources ?? []).filter(source => source.dataExample);
  assert.equal(examples.length, 8, '7 个具体干员页与干员一览均应声明为数据示例');
  for (const source of examples) {
    assert.ok(!html.includes(source.label), `来源页不应展示数据示例：${source.label}`);
    if (source.url) assert.ok(!html.includes(source.url), `来源页不应展示数据示例链接：${source.url}`);
  }
});

test('高级干员历史版本链接紧随 PRTS 链接并随切换更新', () => {
  const angel = getOperatorById('char_103_angel');
  const myrtle = getOperatorById('char_151_myrtle');
  assert.ok(angel.source?.revid);
  assert.ok(myrtle.source?.revid);
  assert.notEqual(angel.source.revid, myrtle.source.revid);
  const angelHtml = renderOperatorCard(setOperatorSelection(createInitialState(), angel.id), {});
  assert.ok(angelHtml.includes(`href="https://prts.wiki/index.php?oldid=${angel.source.revid}"`));
  assert.ok(angelHtml.includes(`快照原页 #${angel.source.revid}`));
  assert.doesNotMatch(angelHtml, / · rev \d+/);
  const myrtleHtml = renderOperatorCard(setOperatorSelection(createInitialState(), myrtle.id), {});
  assert.ok(myrtleHtml.includes(`href="https://prts.wiki/index.php?oldid=${myrtle.source.revid}"`));
  assert.ok(!myrtleHtml.includes(`oldid=${angel.source.revid}`));
});

test('链接请求缺失数据版本时回退当前版本，清理失效参数并显示提示', async t => {
  const harness = createAppHarness({ url: 'http://localhost:4173/?data=2026-12-18.2' });
  t.after(() => harness.restore());
  await harness.mount('query-fallback-boot');
  const { app, location } = harness;

  assert.match(app.innerHTML, /已自动按当前版本重算/);
  assert.match(app.innerHTML, /数据版本 2026-12-18\.2 已不可用/);
  assert.match(app.innerHTML, /data-action="dismiss-data-notice"/);
  assert.doesNotMatch(app.innerHTML, /DATA VERSION ERROR|无法加载指定数据版本/);
  assert.equal(location.searchParams.has('data'), false);
});

test('当前输入格式与本地偏好往返', async t => {
  const state = createInitialState();
  state.enemy.defense = 456;
  const harness = createAppHarness();
  harness.store.set(STATE_STORAGE_KEY, encodeState(state));
  harness.store.set('sh-ark-damage:ui:v1', 'advanced');
  harness.store.set('sh-ark-damage:curve:v1', JSON.stringify({ defense: 777 }));
  harness.store.set('sh-ark-damage:recent-operators:v1', JSON.stringify(['char_103_angel']));
  t.after(() => harness.restore());
  await harness.mount('current-storage');

  assert.match(harness.app.innerHTML, /鲨戈尔演算台/);
  assert.match(harness.app.innerHTML, /sh-ark-damage/);
  assert.match(harness.app.innerHTML, /data-bind="enemy\.defense"[^>]*value="456"/);
  assert.equal(harness.location.searchParams.get('ui'), 'advanced');
  assert.match(harness.app.innerHTML, /id="resistance-limit-input"[^>]*value="777"/);
  const migrated = JSON.parse(Buffer.from(harness.store.get(STATE_STORAGE_KEY), 'base64url').toString('utf8'));
  assert.equal(migrated.enemy.defense, 456);

  const { readRecentOperators, rememberOperator } = await import('../src/runtime/ui/operator-recents.js');
  assert.deepEqual(readRecentOperators(), ['char_103_angel']);
  rememberOperator('char_151_myrtle');
  assert.deepEqual(JSON.parse(harness.store.get('sh-ark-damage:recent-operators:v1')), ['char_151_myrtle', 'char_103_angel']);
});

test('快速与高级共用唯一结果区与详情弹层，桌面不渲染手机结果坞', async t => {
  const harness = createAppHarness();
  t.after(() => harness.restore());
  const { app, elements } = harness;
  await harness.mount('ux-shared-result');

  const liveResult = () => elements['result-root']?.innerHTML || app.innerHTML;
  const rootCount = () => (app.innerHTML.match(/id="result-root"/g) ?? []).length;
  const heroCount = () => (liveResult().match(/hero-number/g) ?? []).length;
  const primaryOf = () => /hero-number[^>]*>([^<]+)/.exec(liveResult())?.[1];

  assert.equal(rootCount(), 1);
  assert.doesNotMatch(app.innerHTML, /id="quick-output"/);
  assert.doesNotMatch(app.innerHTML, /ux-dock/);
  assert.match(app.innerHTML, /<dialog class="ux-detail"/);
  assert.match(app.innerHTML, /sh-ark-damage/);
  assert.equal(heroCount(), 1);
  assert.match(liveResult(), /计算过程/);
  assert.match(liveResult(), /计算数据 · JSON/);
  const quickPrimary = primaryOf();
  assert.ok(quickPrimary);

  harness.click('set-experience', { experience: 'advanced' });
  assert.equal(rootCount(), 1);
  assert.doesNotMatch(app.innerHTML, /id="quick-output"/);
  assert.doesNotMatch(app.innerHTML, /ux-dock/);
  assert.match(app.innerHTML, /<dialog class="ux-detail"/);
  assert.equal(heroCount(), 1);
  assert.equal(primaryOf(), quickPrimary);

  harness.input({ matches: () => false, tagName: 'INPUT', type: 'number', value: '1234', dataset: { bind: 'enemy.defense' } });
  assert.match(liveResult(), /1,234/);
  assert.notEqual(primaryOf(), quickPrimary);
  assert.equal(heroCount(), 1);
  assert.doesNotMatch(app.innerHTML, /id="quick-output"/);
});

test('新模块委托监听与原有操作监听共存', async t => {
  const harness = createAppHarness();
  t.after(() => harness.restore());
  const calls = [];
  harness.app.addEventListener('click', () => calls.push('delegate'));
  await harness.mount('ux-listener-coexist');

  harness.click('set-view', { view: 'sources' });
  assert.deepEqual(calls, ['delegate']);
  assert.match(harness.app.innerHTML, /PRTS Wiki/);
});

const pinState = (id, skill) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), 10);
const withFullConditions = (fn) => {
  const previous = getConditionDefaultMode();
  setConditionDefaultMode('full');
  try { return fn(); } finally { setConditionDefaultMode(previous); }
};

test('固定结果有 skillOutput 时只保留统一主指标且标签不与整匣冲突', () => withFullConditions(() => {
  const initial = createInitialState();
  const angel = calculate(initial, { adapter: standardAdapter });
  const angelPin = makePin(initial, angel, standardAdapter);
  const angelHtml = renderPin(angelPin, angel);
  assert.match(angelHtml, /<strong>5,142\.06 技能 DPS<\/strong>当前/);
  assert.equal((angelHtml.match(/5,142\.06/g) ?? []).length, 1, '能天使只出现一行主指标数字');
  assert.doesNotMatch(angelHtml, /<strong>5,142\.06 DPS<\/strong>/);
  assert.match(angelPin.conditions, /持续技能 · 技能 DPS/);
  assert.doesNotMatch(angelPin.conditions, /一次释放|单次命中/);

  const typhonState = pinState('char_2012_typhon', 'sk3');
  const typhon = calculate(typhonState, { adapter: standardAdapter });
  assert.equal(typhon.skillOutput.type, 'ammo');
  assert.ok(Math.abs(typhon.skillOutput.totalDamage - 101062.5) < 1e-6);
  const typhonPin = makePin(typhonState, typhon, standardAdapter);
  assert.match(typhonPin.conditions, /弹药 · 整匣总伤/);
  assert.doesNotMatch(typhonPin.conditions, /一次释放|单次命中/);
  const typhonHtml = renderPin(typhonPin, typhon);
  assert.match(typhonHtml, /<strong>101,062\.50 整匣总伤<\/strong>当前/);
  assert.equal((typhonHtml.match(/101,062\.50/g) ?? []).length, 1, '提丰只出现一行整匣数字');
  assert.doesNotMatch(typhonHtml, /每次释放/);
}));

test('固定结果主值待补时片段只作参考且无百分比，异口径不比较', () => withFullConditions(() => {
  const veenState = pinState('char_4226_veen', 'sk3');
  const veen = calculate(veenState, { adapter: standardAdapter });
  assert.equal(veen.skillOutput.totalDamage, null);
  const veenPin = makePin(veenState, veen, standardAdapter);
  const veenHtml = renderPin(veenPin, veen);
  assert.match(veenHtml, /整匣总伤 待补/);
  assert.doesNotMatch(veenHtml, /%/, '待补片段不显示百分比');
  assert.ok(Number.isFinite(veen.summary.scenarioDamage));
  assert.ok(veenHtml.includes(`<strong>部分伤害 ${fmt(veen.summary.scenarioDamage)}</strong>完整释放其余部分待补`));
  const fragmentStart = veenHtml.indexOf('<strong>部分伤害 ');
  const fragmentEnd = veenHtml.indexOf('</div>', fragmentStart);
  const fragmentHtml = veenHtml.slice(fragmentStart, fragmentEnd > fragmentStart ? fragmentEnd : undefined);
  assert.doesNotMatch(fragmentHtml, /当前/, '片段不显示差值');

  const initial = createInitialState();
  const angel = calculate(initial, { adapter: standardAdapter });
  const angelPin = makePin(initial, angel, standardAdapter);
  const typhonState = pinState('char_2012_typhon', 'sk3');
  const typhon = calculate(typhonState, { adapter: standardAdapter });
  const cross = renderPin(angelPin, typhon);
  assert.match(cross, /5,142\.06 技能 DPS<\/strong>仅作参考/);
  assert.doesNotMatch(cross, /当前|101,062\.50/);

  const normalState = setSkillSelection(initial, 'normal');
  const normal = calculate(normalState, { adapter: standardAdapter });
  assert.equal(normal.skillOutput, null);
  const legacyPin = makePin(normalState, normal, standardAdapter);
  assert.equal(legacyPin.skillOutput, undefined);
  const legacyCross = renderPin(legacyPin, angel);
  assert.match(legacyCross, /仅作参考/);
  assert.doesNotMatch(legacyCross, /当前/, '普攻固定不与技能结果比较');
  const reverseCross = renderPin(angelPin, normal);
  assert.match(reverseCross, /5,142\.06 技能 DPS<\/strong>仅作参考/);
  assert.doesNotMatch(reverseCross, /当前/, '技能固定不与普攻结果比较');
}));

test('damageSummary 显式命中与每轮优先，0、null 与缺字段独立回退，单条明细固定对比与分享同口径', () => {
  const baseSummary = { measure: 'hit', finalDamage: 100, hitsPerAttack: 5, primary: { label: '每轮合计', value: 650 } };
  const primaryRow = { id: 'primary', name: '主伤', damageType: 'physical', singleDamage: 100, expectedCount: 5, total: 500, perRound: 500 };
  const extraRow = { ...primaryRow, id: 'extra', name: '附伤', trigger: 'onHit', singleDamage: 10, expectedCount: 5, total: 50, perRound: 50 };
  const resultOf = (summary, executions = [primaryRow]) => ({ ok: true, summary, executions });

  for (const executions of [[primaryRow], [primaryRow, extraRow]]) {
    const summary = damageSummary(resultOf({ ...baseSummary, hitDamage: 120, roundDamage: 650 }, executions));
    assert.equal(summary.hit, 120, '显式命中优先且不随明细条数改变');
    assert.equal(summary.round, 650, '显式每轮优先且不随明细条数改变');
  }

  const zero = damageSummary(resultOf({ ...baseSummary, hitDamage: 0, roundDamage: 0 }));
  assert.equal(zero.hit, 0, '显式 0 保留');
  assert.equal(zero.round, 0, '显式 0 保留');

  const nil = damageSummary(resultOf({ ...baseSummary, hitDamage: null, roundDamage: null }));
  assert.equal(nil.hit, null, '显式 null 保持不可用');
  assert.equal(nil.round, null, '显式 null 保持不可用');

  const missingBoth = damageSummary(resultOf(baseSummary));
  assert.equal(missingBoth.hit, 100, '命中缺字段回退 finalDamage');
  assert.equal(missingBoth.round, 500, '每轮缺字段回退 finalDamage × hitsPerAttack');
  const missingHit = damageSummary(resultOf({ ...baseSummary, roundDamage: 650 }));
  assert.equal(missingHit.hit, 100, '命中单独缺字段回退');
  assert.equal(missingHit.round, 650, '显式每轮不受命中回退影响');
  const missingRound = damageSummary(resultOf({ ...baseSummary, hitDamage: 120 }));
  assert.equal(missingRound.hit, 120, '显式命中不受每轮回退影响');
  assert.equal(missingRound.round, 500, '每轮单独缺字段回退');

  const state = createInitialState();
  const versions = { appVersion: APP_VERSION, datasetVersion: DATASET_VERSION, engineVersion: ENGINE_VERSION };
  const cardOf = summary => shareCardData({
    state,
    result: { ok: true, operatorName: '测试干员', skillName: '测试技能', summary, executions: [primaryRow] },
    adapter: standardAdapter,
    versions,
  });
  const singleSummary = {
    ...baseSummary, hitDamage: 120, roundDamage: 650,
    effectiveDefense: 0, effectiveRes: 0, finalAtk: 1000, fps: 30, damageType: 'physical',
  };
  const card = cardOf(singleSummary);
  assert.deepEqual(card.stats[0], ['每轮合计', '650'], '单条明细分享取显式每轮');
  const pin = makePin(state, { ok: true, summary: singleSummary, executions: [primaryRow] }, standardAdapter);
  const currentResult = {
    ok: true, summary: { ...singleSummary, hitDamage: 132, roundDamage: 780 }, executions: [primaryRow],
  };
  const pinHtml = renderPin(pin, currentResult);
  assert.match(pinHtml, /120\.00 DPH[\s\S]*?\+12\.00[\s\S]*?\+10\.00%/, '单条明细固定对比取显式命中');

  const nullSummary = { ...singleSummary, hitDamage: null, roundDamage: null, primary: { label: '每轮合计', value: null } };
  const nullCard = cardOf(nullSummary);
  assert.equal(nullCard.stats[0][1], '—', '分享 null 不显示伪 0');
  assert.equal(nullCard.value, '—', '分享主值 null 不显示伪 0');
  const nullPin = renderPin(
    makePin(state, { ok: true, summary: nullSummary, executions: [primaryRow] }, standardAdapter),
    { ok: true, summary: nullSummary, executions: [primaryRow] },
  );
  assert.doesNotMatch(nullPin, /<strong>0(?:\.00)?[ <]/, '固定对比 null 不显示伪 0');
  assert.match(nullPin, /—|待补|未知/, '固定对比 null 保持不可用');
});

test('固定循环主面板按实际命中渲染，零命中窗口不展示固定段数乘法', () => {
  const state = createInitialState();
  const renderCycle = (windowDuration) => {
    const facts = {
      measure: 'window', firstHit: 'after', baseAttack: 100, baseInterval: 14 / 30,
      windowDuration, damageType: 'physical',
      progression: { type: 'cycle', hits: [2, 2, 4, 2] },
    };
    const effects = [{ type: 'defense', mode: 'base', value: 30 }];
    const result = {
      facts, ok: true, operatorName: '测试', skillName: '循环',
      ...evaluatePlan({ facts, effects }),
    };
    return renderResultPanel(result, state, standardAdapter);
  };

  const full = renderCycle(20);
  assert.match(full, /20\.00 秒窗口 · 42 轮 · 104 次命中/);
  assert.match(full, /首轮合计 140\.00/);
  assert.match(full, /初始主击[\s\S]*?70\.00/);
  assert.doesNotMatch(full, /轮 × \d+ 段|1 段 \/ 轮/);

  const empty = renderCycle(0.1);
  assert.match(empty, /0\.10 秒窗口 · 0 轮 · 0 次命中/);
  assert.match(empty, /首轮合计 0\.00/);
  assert.match(empty, /初始主击[\s\S]*?70\.00/);
  assert.doesNotMatch(empty, /轮 × \d+ 段|1 段 \/ 轮/);
});
