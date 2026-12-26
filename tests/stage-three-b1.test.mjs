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
    "id": "char_450_necras",
    "skill": "sk2",
    "title": "死芒 S2 折朽",
    "key": "char_450_necras:skill:sk2:explicitCount",
    "base": 678,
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
      0.98,
      1.12,
      1.26,
      1.4,
      1.54,
      1.68,
      1.82,
      1.96,
      2.1,
      2.24
    ],
    "ticks": [
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24
    ],
    "max": [
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24
    ],
    "damageType": "arts",
    "resPen": 0
  },
  {
    "id": "char_4229_aphris",
    "skill": "sk2",
    "title": "谬因 S2 临界瞬爆",
    "key": "char_4229_aphris:skill:sk2:explicitCount",
    "base": 986,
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
    "atkMult": 1.25,
    "scales": [
      0.6,
      0.7,
      0.8,
      0.9,
      1,
      1.1,
      1.2,
      1.3,
      1.4,
      1.5
    ],
    "ticks": [
      16,
      16,
      16,
      16,
      16,
      16,
      16,
      16,
      16,
      16
    ],
    "max": [
      16,
      16,
      16,
      16,
      16,
      16,
      16,
      16,
      16,
      16
    ],
    "damageType": "arts",
    "resPen": 10
  },
  {
    "id": "char_4010_etlchi",
    "skill": "sk2",
    "title": "隐德来希 S2 绯红壁合",
    "key": "char_4010_etlchi:skill:sk2:explicitCount",
    "base": 750,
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
      1.1,
      1.2,
      1.3,
      1.35,
      1.5,
      1.6,
      1.7,
      1.75,
      1.85,
      1.95
    ],
    "ticks": [
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24
    ],
    "max": [
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24,
      24
    ],
    "damageType": "physical",
    "resPen": 0
  },
  {
    "id": "char_4056_titi",
    "skill": "sk2",
    "title": "缇缇 S2 封护",
    "key": "char_4056_titi:skill:sk2:explicitCount",
    "base": 598,
    "atkPct": [
      100,
      105,
      110,
      115,
      120,
      130,
      150,
      160,
      170,
      180
    ],
    "atkMult": 1,
    "scales": [
      0.6,
      0.63,
      0.69,
      0.72,
      0.75,
      0.78,
      0.84,
      0.87,
      0.93,
      0.99
    ],
    "ticks": [
      10,
      10,
      10,
      12,
      12,
      12,
      15,
      15,
      15,
      15
    ],
    "max": [
      10,
      10,
      10,
      12,
      12,
      12,
      15,
      15,
      15,
      15
    ],
    "damageType": "arts",
    "resPen": 0
  },
  {
    "id": "char_4202_haruka",
    "skill": "sk3",
    "title": "遥 S3 夏末游鳞",
    "key": "char_4202_haruka:skill:sk3:explicitCount",
    "base": 535,
    "atkPct": [
      10,
      15,
      20,
      25,
      30,
      35,
      40,
      45,
      50,
      55
    ],
    "atkMult": 1,
    "scales": [
      0.5,
      0.5,
      0.5,
      0.6,
      0.6,
      0.6,
      0.7,
      0.7,
      0.7,
      0.8
    ],
    "ticks": [
      2,
      2,
      2,
      3,
      3,
      3,
      4,
      4,
      4,
      4
    ],
    "max": [
      4,
      4,
      4,
      4,
      4,
      4,
      4,
      4,
      4,
      4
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
