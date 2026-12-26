import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { encodeState, decodeShare } from '../src/runtime/application/share.js';
import { fmt } from '../src/runtime/engine/format.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import { makePin, renderPin, versions } from '../src/runtime/ui/workbench.js';
import { shareCardData, renderShareCanvas } from '../src/runtime/ui/share-image.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const adapter = standardAdapter;
const number = value => value == null ? '—' : fmt(value).replace(/\.00$/, '');
const hornState = () => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), 'char_4039_horn'), 'sk3'), 10);
const close = (actual, expected, label = '') => assert.ok(
  Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)), `${label}${actual} != ${expected}`);

function traceOf(html, id) {
  const start = html.indexOf(`data-part-trace="${id}"`);
  assert.ok(start >= 0, `缺少 data-part-trace="${id}"`);
  const end = html.indexOf('</details>', start);
  assert.ok(end > start, `未闭合 data-part-trace="${id}"`);
  return html.slice(start, end + '</details>'.length);
}

test('号角 S3 窗口按 summary.parts 展示两段明细与逐步追溯，不显示整窗乘法等式', () => {
  const state = hornState();
  const result = calculate(state, { adapter });
  const m = result.summary;
  assert.equal(m.measure, 'window');
  assert.ok(Array.isArray(m.parts) && m.parts.length === 2);
  assert.deepEqual(m.parts.map(part => part.id), ['normal', 'overload']);
  const fields = ['id', 'name', 'duration', 'attackRounds', 'hitCount', 'finalAtk', 'roundDamage', 'totalDamage', 'dps'];
  for (const part of m.parts) {
    for (const field of fields) assert.ok(Object.hasOwn(part, field), `缺少 part.${field}`);
  }
  close(m.parts[0].totalDamage + m.parts[1].totalDamage, m.totalDamage, '两段总伤之和 ');

  const html = renderResultPanel(result, state, adapter);
  assert.match(html, /id="composition-parts"/);
  for (const part of m.parts) {
    assert.match(html, new RegExp(`data-part="${part.id}"`));
    assert.match(html, new RegExp(part.name));
    assert.ok(html.includes(fmt(part.duration, 2)));
    assert.ok(html.includes(`${fmt(part.attackRounds, 0)} 轮 · ${fmt(part.hitCount, 0)} 次`));
    assert.ok(html.includes(fmt(part.finalAtk)));
    assert.ok(html.includes(fmt(part.roundDamage)));
    assert.ok(html.includes(fmt(part.totalDamage)));
    assert.ok(html.includes(fmt(part.dps)));
    const trace = traceOf(html, part.id);
    assert.match(trace, /展开计算步骤/);
    assert.match(trace, /trace-list/);
  }
  assert.doesNotMatch(html, /秒窗口内 · [^<]*轮 × \d+ 段 =/);
  const wrongWindowEquation = `${m.attackRounds} 轮 × ${m.hitsPerAttack} 段 = ${m.hitCount}`;
  assert.ok(!html.includes(wrongWindowEquation));
  assert.ok(html.includes(m.parts.map(part => fmt(part.totalDamage)).join(' + ')));
});

test('组合窗口分享启用 overload-v1，不持久化parts；旧单击保持原行为', () => {
  const windowState = hornState();
  const token = encodeState(windowState);
  const raw = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  assert.equal(raw.skill.measure, 'window');
  assert.ok(raw.requiredFeatures.includes('overload-v1'));
  assert.ok(!('parts' in raw));
  assert.ok(!JSON.stringify(raw).includes('"parts"'));
  const restored = decodeShare(token);
  assert.ok(restored.state);
  assert.equal(restored.state.skill.id, 'sk3');
  assert.ok(!('parts' in restored.state));
  assert.ok(!('composition' in restored.state));

  const hitState = { ...windowState, skill: { ...windowState.skill, measure: 'hit' } };
  const hitResult = calculate(hitState, { adapter });
  assert.equal(hitResult.summary.measure, 'hit');
  assert.equal(hitResult.summary.parts, undefined);
  const hitRaw = JSON.parse(Buffer.from(encodeState(hitState), 'base64url').toString('utf8'));
  assert.ok(!hitRaw.requiredFeatures.includes('overload-v1'));
  const hitHtml = renderResultPanel(hitResult, hitState, adapter);
  assert.doesNotMatch(hitHtml, /composition-parts|data-part-trace/);
});

test('阶段分享图与固定对比保留整窗结果，不泄漏parts快照且无整窗乘法', () => {
  const state = hornState();
  const result = calculate(state, { adapter });
  const m = result.summary;
  const card = shareCardData({ state, result, adapter, versions });
  assert.equal(result.skillOutput.type, 'duration');
  assert.equal(card.label, '持续技能 · 技能 DPS');
  assert.equal(card.value, number(result.skillOutput.dps));
  for (const part of m.parts) {
    const row = card.rows.find(([label]) => label === part.name);
    assert.ok(row, `分享图缺少 ${part.name}`);
    assert.ok(row[1].includes(`${number(part.duration)} 秒`));
    assert.ok(row[1].includes(`${part.attackRounds} 轮`));
    assert.ok(row[1].includes(`${number(part.hitCount)} 次`));
    assert.ok(row[1].includes(number(part.finalAtk)));
    assert.ok(row[1].includes(number(part.totalDamage)));
    assert.ok(row[1].includes(number(part.dps)));
  }
  const attackRow = card.rows.find(([label]) => ['主攻击', '攻击', '技能'].includes(label));
  assert.ok(attackRow);
  assert.doesNotMatch(attackRow[1], /轮 × \d+ 段/);
  const labels = [];
  const noop = () => {};
  const context = {
    scale: noop, save: noop, restore: noop, transform: noop, fillRect: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    measureText: text => ({ width: text.length * 17 }),
    fillText: (text, x, y, width) => labels.push({ text, x, y, width }),
  };
  const canvas = renderShareCanvas({ getContext: () => context }, card);
  assert.equal(canvas.width, 1080);
  assert.ok(canvas.height > 0);
  assert.ok(labels.some(({ text }) => text.includes(m.parts[0].name)));

  const pin = makePin(state, result, adapter);
  assert.equal(pin.summary.parts, undefined);
  assert.ok(!('parts' in pin.summary));
  assert.match(renderPin(pin, result), /DPS[\s\S]*当前/);
});
