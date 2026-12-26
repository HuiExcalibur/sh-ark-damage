import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');

const selectState = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const yatoState = () => selectState('char_1029_yato2', 'sk1');
const detailOf = (html, id) => {
  const start = html.indexOf(`<details class="execution-detail" data-execution="${id}">`);
  assert.ok(start >= 0, `缺少 data-execution="${id}"`);
  const end = html.indexOf('</details>', start);
  assert.ok(end > start, `未闭合 data-execution="${id}"`);
  return html.slice(start, end + '</details>'.length);
};
const summaryOf = detail => detail.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] ?? '';

test('夜刀 S1 命中循环为主击与附伤补摘要，按实际段数汇总整窗', () => {
  const state = yatoState();
  const result = calculate(state, { adapter: standardAdapter });
  assert.equal(result.summary.hitCount, 104);
  const html = renderResultPanel(result, state, standardAdapter);
  const primary = summaryOf(detailOf(html, 'primary'));
  const extra = summaryOf(detailOf(html, 'talent-always-shuang'));
  assert.match(primary, /命中循环/);
  assert.match(primary, /单段 740\.15 × 104\.0000 = 76,975\.60/);
  assert.match(extra, /命中循环/);
  assert.match(extra, /单段 148\.03 × 104\.0000 = 15,395\.12/);
  assert.doesNotMatch(extra, /22\.0000|3,256\.66/);
});

test('循环摘要逐段列出实际段与每轮击数，不写成连续轮次区间', () => {
  const state = yatoState();
  const result = calculate(state, { adapter: standardAdapter });
  const html = renderResultPanel(result, state, standardAdapter);
  const extra = detailOf(html, 'talent-always-shuang');
  assert.match(extra, /总命中 104\.0000 段/);
  assert.match(extra, /循环第 1 段：出现 11 轮，每轮 2 击，共 22\.0000 段/);
  assert.match(extra, /循环第 2 段：出现 11 轮，每轮 2 击，共 22\.0000 段/);
  assert.match(extra, /循环第 3 段：出现 10 轮，每轮 4 击，共 40\.0000 段/);
  assert.match(extra, /循环第 4 段：出现 10 轮，每轮 2 击，共 20\.0000 段/);
  assert.doesNotMatch(extra, /第\s*1\s*[-–—~至]\s*11\s*轮/);
  assert.doesNotMatch(extra, /每轮固定\s*2\s*击/);
});

test('立即首击按实际 43 轮 108 段渲染循环摘要', () => {
  const state = yatoState();
  state.skill = { ...state.skill, firstHit: 'immediate' };
  const result = calculate(state, { adapter: standardAdapter });
  assert.equal(result.summary.hitCount, 108);
  const html = renderResultPanel(result, state, standardAdapter);
  const extra = detailOf(html, 'talent-always-shuang');
  assert.match(summaryOf(extra), /单段 148\.03 × 108\.0000 = 15,987\.24/);
  assert.match(extra, /总命中 108\.0000 段/);
  assert.match(extra, /循环第 3 段：出现 11 轮，每轮 4 击，共 44\.0000 段/);
  assert.match(extra, /循环第 4 段：出现 10 轮，每轮 2 击，共 20\.0000 段/);
});

test('非循环推进窗口不补循环摘要', () => {
  const state = selectState('char_4082_qiubai', 'sk3');
  const result = calculate(state, { adapter: standardAdapter });
  assert.ok(result.summary.stages.length > 0);
  assert.ok(result.summary.stages.every(stage => stage.cycle == null));
  const html = renderResultPanel(result, state, standardAdapter);
  assert.doesNotMatch(html, /命中循环/);
  assert.doesNotMatch(html, /data-execution="talent-always-ruxi"/);
});
