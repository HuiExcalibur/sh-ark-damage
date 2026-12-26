import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';
import { parseModuleReplacement } from '../src/runtime/engine/module-overrides.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setModuleSelection,
  setModuleStageSelection, setPotentialSelection, setSkillLevelSelection } from '../src/runtime/state/defaults.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const extra = { id: 'bomb', name: '爆炸', damageType: 'physical', base: { ref: 'finalAtk', scale: 1.5 },
  trigger: { type: 'onHit' }, hits: 2 };
const plan = { facts: { baseAttack: 1000, damageType: 'physical', hitsPerAttack: 2, baseInterval: 1,
  measure: 'window', windowDuration: 4, firstHit: 'immediate' }, effects: [{ type: 'defense', mode: 'base', value: 1200 }] };

test('prob 在逐段扣防后加权，单击、每轮、窗口与时间轴一致', () => {
  for (const prob of [0, 0.15, 1]) {
    const { summary: metrics, executions } = evaluatePlan({ ...plan, damageComponents: [{ ...extra, prob }] });
    const row = executions.at(-1);
    close(row.singleDamage, 300);
    close(row.expectedCount, 16 * prob);
    close(metrics.hitDamage, 50 + 600 * prob);
    close(metrics.roundDamage, 100 + 1200 * prob);
    close(metrics.totalDamage, metrics.roundDamage * 4);
    close(metrics.samples.totals.at(-1), metrics.totalDamage);
  }
  for (const prob of [-1, 1.1, null, NaN, '0.15']) {
    assert.throws(() => evaluatePlan({ ...plan, damageComponents: [{ ...extra, prob }] }));
  }
  assert.throws(() => parseModuleReplacement('offense', { effects: [], damageComponents: [{ ...extra, prob: 0.15 }] }));
});

test('维什戴尔：好礼加成只作用于主击和余震，按余震次数判定残影', () => {
  const base = setOperatorSelection(createInitialState(), 'char_1035_wisdel');
  for (const [stage, main, bomb] of [[0, 1.15, 1.5], [1, 1.15, 1.5], [2, 1.2, 1.7], [3, 1.25, 1.75]]) {
    const mod = stage ? setModuleStageSelection(setModuleSelection(base, 'mod1'), stage) : base;
    for (const potential of [1, 5]) {
      for (const [skill, level, scale, append] of [['sk1', 1, 1, 0.6], ['sk1', 10, 1, 1.2], ['sk2', 10, 1, 0.5], ['sk3', 10, 2.2, 0.5]]) {
        const state = setSkillLevelSelection(setSkillSelection(setPotentialSelection(mod, potential), skill), level);
        state.skill.measure = 'hit';
        const result = calculate({ ...state, enemy: { ...state.enemy, defense: 500 } });
        const { summary: metrics, executions } = result;
        const damage = factor => Math.max(metrics.finalAtk * factor - 500, metrics.finalAtk * factor * 0.05);
        const shocks = (stage ? 2 : 1) + (skill === 'sk1' ? 2 : 0);
        const prob = skill === 'sk3' ? 1 : 0.15;
        assert.deepEqual(executions?.map(row => row.id), ['primary', 'wisdel-aftershock', 'wisdel-bomb']);
        close(executions[1].singleDamage, damage(main * scale * append));
        const rounds = skill === 'sk3' ? 6 : 1;
        close(executions[1].expectedCount, shocks * rounds);
        close(executions[2].expectedCount, shocks * prob * rounds);
        close(executions[2].singleDamage, damage(bomb + (potential === 5 ? 0.1 : 0)));
        close(metrics.roundDamage, damage(main * scale) + shocks * (damage(main * scale * append) + prob * executions[2].singleDamage));
        if (skill === 'sk3') {
          assert.equal(metrics.castRounds, 6);
          close(metrics.castDamage, metrics.roundDamage * 6);
          assert.match(result.coverage.reason, /6 发/);
        } else assert.equal(metrics.castRounds, undefined);
        assert.doesNotMatch(result.warnings.join(''), /不计余震|不含余震|残影附着、爆炸/);
      }
    }
  }
});
