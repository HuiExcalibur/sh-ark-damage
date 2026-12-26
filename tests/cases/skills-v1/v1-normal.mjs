import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, createSkillState } from '../../../src/runtime/state/defaults.js';
import { getOperatorById, getSkill } from '../../../src/runtime/data/prts-dataset.js';
import { calculate } from '../../../src/runtime/application/calculate.js';

// Independent level-by-level values: ATK%, except 凛视 (ASPD). No healing, control or ally ratios.
const windows = [
  ['char_127_estell:sk2', 'physical', [85,90,95,100,105,110,115,125,135,150], /禁疗/],
  ['char_185_frncat:sk2', 'arts', [27,30,33,36,39,42,45,55,65,75], /二连击/],
  ['char_110_deepcl:sk2', 'arts', Array(10).fill(0), /触手/],
  ['char_115_headbr:sk2', 'physical', [25,30,35,35,40,45,45,50,55,60], /回费/],
  ['char_164_nightm:sk1', 'arts', Array(10).fill(0), /治疗/],
  ['char_220_grani:sk2', 'physical', [30,35,40,45,50,55,60,66,72,80], /阻挡/],
  ['char_355_ethan:sk2', 'physical', [20,25,30,35,40,45,50,55,60,70], /束缚/],
  ['char_1026_gvial2:sk1', 'physical', [30,35,40,45,50,55,60,65,70,80], /自疗/],
  ['char_4102_threye:sk2', 'arts', [10,14,18,22,26,30,35,40,45,50], /凋亡损伤/, true],
  ['char_4133_logos:sk3', 'arts', [100,120,140,160,180,200,220,240,260,300], /其他目标/],
  ['char_4199_makiri:sk2', 'physical', [25,30,35,40,45,50,55,60,65,70], /待部署/],
  ['char_4056_titi:sk1', 'arts', [50,55,60,65,70,75,80,90,95,100], /沉睡/],
];

for (const [id, type, values, omitted, speed] of windows) {
  const [opId, skillId] = id.split(':');
  const op = getOperatorById(opId);
  const skill = getSkill(op, skillId);
  const passiveAtk = { 'char_1026_gvial2': 10, 'char_4102_threye': 6 }[opId] ?? 0;
  test(`${op.name} · ${skill.name} 各等级只算单目标本体普通攻击`, () => {
    assert.equal(skill.levels.length, values.length);
    const state = createInitialState();
    state.operator = { id: opId, moduleId: 'none', moduleStage: 1, potential: 1 };
    Object.assign(state.enemy, { enabled: true, defense: 100, resistance: 40 });
    for (const [i, level] of skill.levels.entries()) {
      state.skill = createSkillState(op, skill, level);
      const atk = speed ? 0 : values[i];
      assert.equal(state.skill.selfAtkPct, atk);
      assert.equal(state.skill.selfAspd, speed ? values[i] : 0);
      assert.equal(state.skill.attackScale, 1);
      const { coverage, summary: metrics, facts, ok } = calculate(state);
      assert.ok(ok, `${id} Lv.${level.level} ${coverage.reason}`);
      assert.match(coverage.missing.join(' '), omitted);
      assert.equal(metrics.damageType, type);
      assert.equal(metrics.measure, 'window');
      assert.equal(metrics.windowDuration, level.duration);
      assert.equal(metrics.hitsPerAttack, 1);
      const attack = facts.baseAttack * (1 + (atk + passiveAtk) / 100);
      // 保守口径下剜魂具辞未勾选；逻各斯语汇演化按 40%×60% 的期望额外法伤常驻计入（同样过 40 法抗）。
      const evolution = id === 'char_4133_logos:sk3' ? attack * 0.6 * 0.4 * 0.6 : 0;
      const direct = (type === 'arts' ? attack * 0.6 : attack - 100) + evolution;
      assert.ok(Math.abs(metrics.roundDamage - direct) < 1e-6, `${id} Lv.${level.level}: ${metrics.roundDamage} ≠ ${direct}`);
      assert.ok(Math.abs(metrics.totalDamage - direct * metrics.attackRounds) < 1e-6);
    }
  });
}
