import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyCalculatorCrosschecks } from '../../../src/tools/check-calculator-crosschecks.mjs';

test('ArkDPS 第三方对照：DPH、分支期望与首击时序可离线复算，不冒充实战', () => {
  const results = verifyCalculatorCrosschecks();
  assert.equal(results.length, 31);
  const doc = JSON.parse(readFileSync(new URL('../../../src/tools/calculator-crosschecks.json', import.meta.url), 'utf8'));
  assert.equal(doc.notGameEvidence, true);
  assert.equal(doc.reviewed.length, 20);
  assert.ok(results.every(result => result.error <= result.tolerance));
});
