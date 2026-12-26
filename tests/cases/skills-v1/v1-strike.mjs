import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById, getSkill } from '../../../src/runtime/data/prts-dataset.js';
import { createInitialState, createSkillState } from '../../../src/runtime/state/defaults.js';
import { calculate } from '../../../src/runtime/application/calculate.js';

const normal = Array(10).fill(100);
const strong = [170,175,180,185,190,195,200,210,220,230];
const cases = [
  ['char_340_shwaz','physical',1,[160,165,170,175,180,185,190,200,210,220],/概率/],
  ['char_4039_horn','physical',1,[160,170,180,190,200,210,220,240,260,280],/溅射/],
  ['char_4009_irene','physical',2,[100,110,120,130,140,150,160,170,190,200],/浮空/],
  ['char_157_dagda','physical',1,[120,130,140,150,160,170,180,190,200,210],/触发减伤/],
  ['char_4100_caper','physical',1,strong,/回收/],
  ['char_446_aroma','arts',1,[120,130,140,150,160,170,180,190,200,210],/对空/],
  ['char_1035_wisdel','physical',1,normal,/余震/],
  ['char_1019_siege2','arts',1,normal,/真实伤害/],
  ['char_4026_vulpis','physical',1,normal,/法术伤害/],
  ['char_1042_phatm2','arts',2,[90,95,100,105,110,115,120,130,140,150],/神经损伤/],
  ['char_4204_mantra','arts',1,[190,210,230,230,250,250,275,275,300,325],/元素伤害/],
  ['char_4211_snhunt','physical',1,strong,/猎手特性/],
  ['char_4223_botany','arts',1,[55,60,65,70,75,80,85,90,100,110],/侵蚀损伤/],
  ['char_4231_clemnt','physical',1,[190,195,200,205,210,215,225,250,265,290],/侵蚀损伤/],
];

for (const [id, type, hits, percents, omission] of cases) {
  const op = getOperatorById(id);
  const skill = getSkill(op, 'sk1');
  test(`${op.name} · ${skill.name}：只算一次触发的本体主击，逐档独立扣抗`, () => {
    const state = createInitialState();
    state.operator = { id, potential:1, moduleId:'none', moduleStage:1 };
    Object.assign(state.enemy, { defense:100, resistance:40 });
    assert.equal(skill.levels.length, percents.length);
    for (const level of skill.levels) {
      const scale = percents[level.level - 1] / 100;
      state.skill = createSkillState(op, skill, level);
      const { coverage, summary:m } = calculate(state);
      assert.equal(coverage.status, 'partial');
      assert.match(id === 'char_1035_wisdel' ? coverage.reason : coverage.missing.join(' '), omission);
      assert.equal(m.measure, 'hit');
      assert.equal(m.damageType, type);
      assert.equal(m.hitsPerAttack, hits);
      const basic = m.finalAtk * scale * (id==='char_4211_snhunt'?1.2:id==='char_1035_wisdel'?1.15:1);
      const hit = type === 'physical' ? Math.max(basic - 100, basic * 0.05) : basic * 0.6;
      let expected = hits * hit;
      if (id === 'char_1035_wisdel') {
        const append = Number(level.desc.match(/余震伤害变为攻击力的(\d+)%/)[1]) / 100;
        expected += 3 * (basic * append - 100) + 0.45 * (m.finalAtk * 1.5 - 100);
      } else if (id === 'char_340_shwaz') {
        const chance = Number(level.desc.match(/天赋(?:的)?发动概率提高至(\d+)%/)[1]) / 100;
        const triggered = m.finalAtk * scale * 1.6;
        const active = Math.max(triggered - 100, triggered * 0.05);
        expected = hits * ((1 - chance) * hit + chance * active);
      } else if (id === 'char_1019_siege2') {
        expected += m.finalAtk * Number(level.desc.match(/额外造成相当于攻击力(\d+)%的真实伤害/)[1]) / 100;
      } else if (id === 'char_4026_vulpis') {
        expected += m.finalAtk * Number(level.desc.match(/额外造成攻击力(\d+)%的法术伤害/)[1]) / 100 * 0.6;
      } else if (id === 'char_4231_clemnt') {
        // 保守口径：生死定夺按基础 25% 概率 ×1.35 倍率替换主击，触发/未触发分别扣防与保底。
        const active = Math.max(basic * 1.35 - 100, basic * 1.35 * 0.05);
        expected = hits * (0.75 * hit + 0.25 * active);
      }
      assert.ok(Math.abs(m.roundDamage - expected) < 1e-6, `Lv.${level.level}: ${m.roundDamage} != ${expected}`);
      state.skill.measure = 'window';
      assert.equal(calculate(state).summary, null);
    }
  });
}
