import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { loadDataPackageSync } from './node-data.mjs';
import { PRTS_OPERATORS } from '../runtime/data/prts-dataset.js';
import { calculate } from '../runtime/application/calculate.js';
import { standardAdapter } from '../runtime/adapters/standard.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput } from '../runtime/state/defaults.js';

loadDataPackageSync();
const [action, file] = process.argv.slice(2);
assert.ok(file && ['--capture', '--check', '--rea-x'].includes(action));
const baseline = action === '--capture' ? null : JSON.parse(readFileSync(file, 'utf8'));
const fingerprint = createHash('sha256');
const samples = {};
const changes = [];
const equal = (left, right) => left === right || (typeof left === 'number' && typeof right === 'number'
  && Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right)));
function compare(key, expected, actual) {
  assert.deepEqual(Object.keys(actual), Object.keys(expected), key);
  for (const field of Object.keys(actual)) {
    if (!equal(expected[field], actual[field])) changes.push({ key, field, before: expected[field], after: actual[field] });
  }
}
compare('probe', { 'extra.total': 12 }, { 'extra.total': 13 });
assert.equal(changes.pop().field, 'extra.total');

function sample(state, label, defense = 0, resistance = 0, capped = false) {
  const input = { ...state, enemy: { ...state.enemy, defense, resistance } };
  const key = `${state.operator.id}/${state.skill.id}/${label}`;
  fingerprint.update(JSON.stringify([key, input.operator, input.skill, input.enemy, input.talentInputs, capped]));
  const adapter = capped ? { ...standardAdapter, evaluate: () => ({ hooks: { afterFinalDamage: [
    { id: 'cap', label: '限伤', run: value => Math.min(500, value) },
  ] } }) } : standardAdapter;
  const result = calculate(input, { adapter, withBreakdown: false, trace: false });
  const numeric = { status: result.coverage.status };
  const summary = result.summary;
  if (summary) {
    for (const field of ['damageType', 'measure', 'singleCast', 'tickOnly', 'finalAtk', 'finalDamage', 'frames', 'attackRounds',
      'effectiveDefense', 'effectiveRes', 'roundDamage', 'scenarioDamage', 'castRounds', 'castDamage', 'totalDamage', 'dps']) {
      numeric[field] = summary[field] ?? null;
    }
    for (const row of result.executions) {
      numeric[`${row.id}.count`] = row.expectedCount;
      numeric[`${row.id}.damage`] = row.singleDamage;
      numeric[`${row.id}.total`] = row.total;
    }
  }
  if (baseline) compare(key, baseline.samples[key], numeric);
  else samples[key] = numeric;
}

for (const operator of PRTS_OPERATORS.filter(item => item.stars === 6)) {
  const base = setOperatorSelection(createInitialState(), operator.id);
  for (const id of ['normal', ...operator.skills.map(skill => skill.id)]) {
    const selected = setSkillSelection(base, id);
    for (let level = 1; level <= (id === 'normal' ? 1 : 10); level++) {
      const state = setSkillLevelSelection(selected, level);
      sample(state, `L${level}`);
      sample(state, `L${level}-armor`, 500, 30);
    }
    for (let rank = 2; rank <= 6; rank++) sample(setPotentialSelection(selected, rank), `P${rank}`);
    for (const mod of operator.modules) {
      for (let stage = 1; stage <= mod.stages.length; stage++) {
        const equipped = setModuleStageSelection(setModuleSelection(selected, mod.id), stage);
        sample(equipped, `${mod.type}-${stage}`, 500, 30);
      }
    }
    sample(selected, 'cap', 100, 20, true);
    if (operator.id === 'char_1032_excu2') sample(setTalentInput(selected, `${operator.id}:talent:1:extraAttack`, false), 'off', 500);
  }
}
const hash = fingerprint.digest('hex');
if (!baseline) writeFileSync(file, JSON.stringify({ hash, samples }), { flag: 'wx' });
else {
  assert.equal(hash, baseline.hash);
  const unexpected = changes.filter(({ key, field }) => action !== '--rea-x'
    || !/^char_1032_excu2\/(normal|sk[123])\/REA-X-[23]$/.test(key)
    || !['excu2-chosen-extra.damage', 'excu2-chosen-extra.total', 'roundDamage', 'scenarioDamage', 'castDamage', 'totalDamage', 'dps'].includes(field));
  assert.deepEqual(unexpected.slice(0, 10), []);
  if (action === '--rea-x') assert.equal(changes.filter(item => item.field === 'excu2-chosen-extra.damage').length, 8);
}
console.log({ hash, samples: Object.keys(baseline?.samples ?? samples).length, changes: changes.length });
