import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { automaticCounts, setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const run = state => calculate(state, { adapter: standardAdapter });
const setup = (id, skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), id), skill), level);
const close = (actual, expected, label = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${label}${actual} != ${expected}`);

const cases = [
  {
    "id": "char_1040_blaze2",
    "skill": "sk1",
    "title": "烛煌 S1 炙手之援",
    "key": "char_1040_blaze2:skill:sk1:explicitCount",
    "base": 752,
    "atkPct": [
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0
    ],
    "atkMult": 1,
    "scales": [
      0.35,
      0.4,
      0.43,
      0.46,
      0.49,
      0.52,
      0.55,
      0.6,
      0.65,
      0.7
    ],
    "ticks": [
      20,
      20,
      20,
      20,
      20,
      20,
      20,
      20,
      20,
      20
    ],
    "max": [
      20,
      20,
      20,
      20,
      20,
      20,
      20,
      20,
      20,
      20
    ],
    "damageType": "arts",
    "resPen": 0
  },
  {
    "id": "char_1042_phatm2",
    "skill": "sk2",
    "title": "酒神 S2 群体性谵妄",
    "key": "char_1042_phatm2:skill:sk2:explicitCount",
    "base": 530,
    "atkPct": [
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0
    ],
    "atkMult": 1,
    "scales": [
      0.85,
      0.9,
      0.95,
      1,
      1.05,
      1.1,
      1.2,
      1.3,
      1.4,
      1.5
    ],
    "ticks": [
      12,
      12,
      12,
      12,
      12,
      12,
      12,
      12,
      12,
      12
    ],
    "max": [
      12,
      12,
      12,
      12,
      12,
      12,
      12,
      12,
      12,
      12
    ],
    "damageType": "arts",
    "resPen": 0
  },
  {
    "id": "char_472_pasngr",
    "skill": "sk3",
    "title": "异客 S3 辉煌裂片",
    "key": "char_472_pasngr:skill:sk3:explicitCount",
    "base": 774,
    "atkPct": [
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0
    ],
    "atkMult": 1.08,
    "scales": [
      1.2,
      1.26,
      1.32,
      1.38,
      1.44,
      1.5,
      1.56,
      1.62,
      1.68,
      1.8
    ],
    "ticks": [
      8,
      8,
      8,
      8,
      8,
      8,
      8,
      8,
      8,
      8
    ],
    "max": [
      8,
      8,
      8,
      8,
      8,
      8,
      8,
      8,
      8,
      8
    ],
    "damageType": "arts",
    "resPen": 0
  }
];

for (const c of cases) {
  test(`${c.title}：单次倍率不变，默认与 0/1/上限累计对照`, () => {
    for (let index = 0; index < 10; index++) {
      const level = index + 1;
      const state = setup(c.id, c.skill, level);
      const finalAtk = c.base * (1 + c.atkPct[index] / 100) * c.atkMult;
      const singleTick = finalAtk * c.scales[index];
      const ticks = c.ticks[index];
      const cap = c.max[index];
      const result = run(state);
      const m = result.summary;
      assert.equal(m.singleCast, true, `${c.id} Lv.${level} singleCast`);
      assert.equal(m.tickOnly, true, `${c.id} Lv.${level} tickOnly`);
      assert.equal(m.measure, 'hit', `${c.id} Lv.${level} measure`);
      close(m.finalAtk, finalAtk, `${c.id} Lv.${level} finalAtk `);
      close(m.finalDamage, singleTick, `${c.id} Lv.${level} single `);
      close(m.roundDamage, singleTick, `${c.id} Lv.${level} round `);
      assert.equal(m.castRounds, ticks, `${c.id} Lv.${level} castRounds`);
      assert.equal(m.skillHits, ticks, `${c.id} Lv.${level} skillHits`);
      close(m.castDamage, singleTick * ticks, `${c.id} Lv.${level} castDamage `);
      const primary = result.executions[0];
      assert.equal(primary.id, 'primary');
      assert.equal(primary.expectedCount, ticks);
      assert.equal(primary.triggerCount, ticks);
      close(primary.singleDamage, singleTick, `${c.id} Lv.${level} primary single `);
      close(primary.total, singleTick * ticks, `${c.id} Lv.${level} primary total `);

      const zero = run(setTalentInput(state, c.key, 0)).summary;
      const one = run(setTalentInput(state, c.key, 1)).summary;
      const capped = run(setTalentInput(state, c.key, cap + 5)).summary;
      close(zero.roundDamage, singleTick, `${c.id} Lv.${level} zero single `);
      close(zero.castDamage, 0, `${c.id} Lv.${level} zero total `);
      assert.equal(zero.castRounds, 0);
      assert.equal(one.castRounds, 1);
      close(one.finalDamage, singleTick, `${c.id} Lv.${level} one single `);
      close(one.castDamage, singleTick, `${c.id} Lv.${level} one total `);
      assert.equal(capped.castRounds, cap);
      close(capped.castDamage, singleTick * cap, `${c.id} Lv.${level} cap total `);
    }
  });
}

test('单跳仍按防御/法抗与 5% 保底，累计按输入次数放大', () => {
  for (const c of cases) {
    const state = setup(c.id, c.skill, 10);
    Object.assign(state.enemy, { defense: 500, resistance: 30 });
    const finalAtk = c.base * (1 + c.atkPct[9] / 100) * c.atkMult;
    const raw = finalAtk * c.scales[9];
    const effectiveRes = Math.max(0, 30 - c.resPen);
    const single = c.damageType === 'physical'
      ? Math.max(raw - 500, raw * 0.05)
      : raw * (100 - effectiveRes) / 100;
    const result = run(state);
    close(result.executions[0].singleDamage, single, `${c.id} resisted single `);
    close(result.summary.castDamage, single * c.ticks[9], `${c.id} resisted cast `);
  }
});

test('默认次数与快速计算一致，分享往返保留手动次数', () => {
  for (const c of cases) {
    const state = setup(c.id, c.skill, 10);
    const dflt = run(state).summary;
    const manual = setTalentInput(state, c.key, 1);
    close(run(automaticCounts(manual)).summary.castDamage, dflt.castDamage, `${c.id} quick `);
    const restored = decodeState(encodeState(manual));
    assert.equal(restored.talentInputs[c.key], 1);
    close(run(restored).summary.castDamage, run(manual).summary.castDamage, `${c.id} share `);
  }
});
