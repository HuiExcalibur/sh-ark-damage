import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDataset } from '../../../src/tools/sync-prts-data.mjs';
import { computeOperatorPanel, maxPotentialOf } from '../../../src/runtime/data/prts-dataset.js';

test('空 Cargo 潜能向量保留页面天赋阶位，不虚构面板属性', () => {
  const [robot, fixed] = buildDataset(['a','b'].map(page => ({ page, potential: '`', atk: 80 })), [], {
    normalized: {}, redirects: {}, pages: { a: { wikitext: '{{潜能提升|潜能2=天赋效果加强|潜能3=天赋效果加强}}' }, b: {} },
  });
  assert.equal(maxPotentialOf(robot), 3);
  assert.equal(maxPotentialOf(fixed), 1);
  const panel = computeOperatorPanel(robot, { potential: 3 });
  assert.equal(panel.steps.length, 2);
  assert.equal(panel.baseAtk, 80);
  assert.equal(panel.aspdBonus, 0);
});

test('满级阻挡数取末阶段，保留 0 与单值数字，缺失默认 1', () => {
  const cases = [
    { block: '2→2→3', expected: 3 },
    { block: '2→3→3', expected: 3 },
    { block: '1→2→2', expected: 2 },
    { block: '2→3', expected: 3 },
    { block: '0', expected: 0 },
    { block: 3, expected: 3 },
    { expected: 1 },
  ];
  const operators = buildDataset(
    cases.map((c, i) => ({ page: `block-${i}`, potential: '`', idx: i + 1, block: c.block })),
    [],
    { normalized: {}, redirects: {}, pages: {} },
  );
  operators.forEach((op, i) => {
    assert.equal(op.maxStats.block, cases[i].expected, `第 ${i + 1} 个样本阻挡数`);
  });
});
