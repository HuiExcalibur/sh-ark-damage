import { calculationSteps } from '../src/runtime/engine/calculator.js';
import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection } from '../src/runtime/state/defaults.js';
import { getOperatorById, PRTS_OPERATORS } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { releaseAccepted } from '../src/tools/check-release.mjs';

const OPEN_FIXED_SKILLS = new Set(['char_4082_qiubai:sk2', 'char_1050_chen3:sk2', 'char_4247_oxi:sk2']);

// 来源为快照中的 PRTS 干员页最高等级描述与职业，修订可经 ?oldid=<source.revid> 查阅。
// 以下验证资料边界与简化公式，不宣称游戏实测。以名称选技能，避免依赖技能排序。
function selection(id, name) {
  const op = getOperatorById(id);
  const skill = op?.skills.find((item) => item.name === name);
  assert.ok(skill && op.source.revid, `${id} / ${name} 缺少可追溯的技能资料`);
  return setSkillSelection(setOperatorSelection(createInitialState(), id), skill.id);
}

test('独立附伤不覆盖物理主击，未核定倾泻或持续时间不推算 DPS', () => {
  for (const [id, name, attack] of [
    ['char_355_ethan', '花式回旋', 742],
    ['char_4039_horn', '暴风号令', 1006 * 1.2 * 2.4],
  ]) {
    const state = selection(id, name);
    state.enemy.defense = 300;
    const result = calculate(state);
    assert.equal(result.coverage.status, 'partial');
    assert.match(result.coverage.missing.join(''), /法术伤害|法伤/);
    assert.equal(result.summary.measure, 'hit');
    assert.equal(result.summary.damageType, 'physical');
    assert.ok(Math.abs(result.summary.finalDamage - (attack - 300)) < 1e-8);
    assert.equal(result.summary.dps, null);
    for (let level = 1; level <= 10; level++) {
      assert.equal(calculate(setSkillLevelSelection(state, level)).coverage.status, 'partial');
    }
  }
});

test('锚击主物理独立扣防，法术追加只计一次',()=>{
  const state=selection('char_478_kirara','锚击');
  Object.assign(state.enemy,{defense:300,resistance:50});
  const r=calculate(state);
  assert.equal(r.summary.finalDamage,858-300);
  assert.equal(r.summary.roundDamage,858-300+858*1.5*0.5);
  assert.doesNotMatch(r.coverage.missing.join(''),/未计入额外法术/);
});

const limits = [
  ['char_476_blkngt','半醒','input',/眠兽/],
  ['char_164_nightm','夜魇魔影','input',/距离的真实伤害/],
  ['char_4032_provs','致胜立论','partial',/造成一次/],
  ['char_494_vendla','荆藤庇荫','partial',/受到攻击时/],
  ['char_123_fang', '冲锋号令·α型', 'zero', /立即获得.*费用/],
  ['char_209_ardign', '生命回复·α型', 'zero', /恢复最大生命/],
  ['char_254_vodfox', '诅咒娃娃', 'zero', /娃娃周围/],
  ['char_113_cqbw', 'D12', 'partial', /炸弹/],
  ['char_145_prove', '狼眼', 'partial', /生命每降低/],
  ['char_151_myrtle', '支援号令·β型', 'zero', /停止攻击.*部署费用/],
  ['char_151_myrtle', '治愈之翼', 'zero', /停止攻击.*治疗/],
  ['char_401_elysm', '聆听', 'zero', /停止攻击.*锁定/],
  ['char_479_sleach', '信仰传承', 'zero', /停止攻击.*军旗/],
  ['char_150_snakek', '壳状防御', 'zero', /停止攻击.*防御力/],
  ['char_183_skgoat', '流沙化', 'zero', /停止攻击.*停顿/],
  ['char_358_lisa', '狐火渺然', 'zero', /停止攻击.*回复/],
  ['char_337_utage', '分神', 'zero', /停止攻击.*恢复/],
  ['char_304_zebra', '群体迷彩', 'zero', /停止攻击.*迷彩/],
  ['char_479_sleach', '光辉旗帜', 'partial', /停止攻击.*物理伤害/],
  ['char_2014_nian', '铜印', 'partial', /受到攻击时.*法术伤害/],
  ['char_293_thorns', '护身尖刺', 'partial', /受到敌人普通攻击时释放尖刺/],
  ['char_214_kafka', '怪异魔方', 'partial', /结束时.*法术伤害/],
  ['char_377_gdglow', '澄净闪耀', 'partial', /释放浮游单元/],
  ['char_4122_grabds', '乡音沉沉', 'partial', /之后攻击速度/],
  ['char_147_shining', '教条力场', 'zero', /医疗.*防御力/],
  ['char_1016_agoat2', '火山回响', 'zero', /治疗.*5连发/],
  ['char_128_plosis', '脑啡肽', 'zero', /医疗.*间隔/],
  ['char_4064_mlynar', '未照耀的荣光', 'partial', /物理伤害.*真实伤害/],
  ['char_1013_chen2', '“假日风暴”', 'partial', /两次伤害.*弹药/],
  ['char_1035_wisdel', '爆裂黎明', 'partial', /召唤.*弹药/],
  ['char_293_thorns', '至高之术', 'partial', /第二次及以后/],
  ['char_4055_bgsnow', '抑扬格', 'partial', /几率/],
];

for (const [id, name, status, evidence] of limits) {
  test(`${name}：${status} 不产生可误读的指标`, () => {
    const state = selection(id, name);
    const op = getOperatorById(id);
    const level = op.skills.find((item) => item.id === state.skill.id).levels.at(-1);
    assert.match(`${op.profession} ${level.desc}`, evidence);
    const result = calculate(state);
    assert.equal(result.coverage.status, status);
    assert.equal(result.coverage.manual, false);
    if (name === '至高之术' || name === '未照耀的荣光') {
      assert.equal(result.summary.measure, 'window');
      assert.equal(result.summary.windowDuration, name === '至高之术' ? 30 : 28);
      assert.equal(result.summary.dps, result.summary.totalDamage / result.summary.windowDuration);
      return;
    }
    if(status==='partial') {
      assert.equal(result.summary.measure,'hit');
      assert.equal(result.summary.totalDamage,null);
      assert.equal(result.summary.dps,null);
      state.skill.measure='window';
      assert.equal(calculate(state).summary,null);
      return;
    }
    assert.equal(result.ok, false);
    assert.equal(result.summary, null);
    assert.deepEqual(result.executions, []);
    assert.deepEqual(calculationSteps(result), []);
    assert.deepEqual(result.errors, [result.coverage.reason]);
    if (status === 'zero') assert.match(result.coverage.reason, /直接攻击伤害为 0/);
  });
}

test('独立实体技能迁移为非本体零伤且不生成独立面板输入', () => {
  for (const [id, name] of [['char_427_vigil', '领袖的馈赠'], ['char_003_kalts', '指令：熔毁']]) {
    const base = selection(id, name);
    const op = getOperatorById(id);
    const skill = op.skills.find((item) => item.name === name);
    for (const level of skill.levels) {
      const state = setSkillLevelSelection(base, level.level);
      assert.equal(Object.hasOwn(state.skill, 'subjectAttack'), false);
      const result = calculate(state);
      assert.equal(result.ok, false);
      assert.equal(result.coverage.status, 'zero');
      assert.equal(result.coverage.label, '直接伤害 0');
      assert.equal(result.coverage.manual, false);
      assert.equal(result.summary, null);
      assert.deepEqual(result.executions, []);
      assert.deepEqual(calculationSteps(result), []);
      assert.deepEqual(result.errors, [result.coverage.reason]);
      assert.match(result.coverage.reason, /非本体/);
    }
  }
});

// 面板 + 信赖，零双抗，无模组及附伤；能天使含常驻加攻，倍率手录。
const simplified = [
  ['char_103_angel', '冲锋模式', 667.8 * 1.45, 3, 'physical'],
  ['char_103_angel', '扫射模式', 667.8 * 1.25, 4, 'physical'],
  ['char_103_angel', '过载模式', 667.8 * 1.1, 5, 'physical'],
  ['char_002_amiya', '奇美拉', (612 + 70) * 3.3, 1, 'true'],
  ['char_172_svrash', '真银斩', (713 + 50) * 3.1, 1, 'physical'],
  ['char_190_clour', '双弦开弓', (485 + 65) * 1.45, 1, 'physical'],
  ['char_109_fmout', '命运', (715 + 70) * 2, 1, 'arts'], // 停攻发生在技能结束后
  ['char_358_lisa', '全力以赴', (521 + 75) * 1.8, 1, 'arts'],
  ['char_350_surtr', '黄昏', (672 + 100) * 4.3, 1, 'arts'],
];
for (const [id, name, damage, hits, type] of simplified) {
  test(`${name}：简化面板单段与段数`, () => {
    const result = calculate(selection(id, name));
    assert.equal(result.ok, true, result.coverage.reason);
    assert.equal(result.coverage.status,'partial');
    assert.equal(result.coverage.manual, false);
    assert.ok(Math.abs(result.summary.finalDamage - damage) < 1e-8);
    assert.equal(result.summary.hitsPerAttack, hits);
    assert.equal(result.summary.damageType, type);
    if (id === 'char_103_angel') assert.match(result.coverage.reason, /快速弹匣.*天使的祝福/);
    else assert.ok(result.coverage.missing.length > 0);
  });
}

test('默认过载模式明确计入两项天赋', () => {
  const result = calculate(createInitialState());
  assert.ok(Math.abs(result.summary.dps - 5142.06) < 1e-8);
  assert.match(result.coverage.reason, /攻速 \+12.*攻击力 \+6%/);
});

test('参数覆盖只标记，显式手动假设仅本次生效，不改变原状态', () => {
  for (const state of [selection('char_151_myrtle', '治愈之翼'), selection('char_147_shining', '教条力场')]) {
    state.skill.attackScale = 2;
    const before = structuredClone(state);
    assert.equal(calculate(state).coverage.manual, true);
    assert.equal(calculate(state).summary, null);
    const simulated = calculate(state, { manual: true });
    assert.equal(simulated.coverage.manual, true);
    assert.equal(simulated.coverage.status, 'estimate');
    assert.match(simulated.coverage.reason, /假设.*非实战/);
    assert.ok(simulated.summary.finalDamage > 0);
    assert.deepEqual(state, before);
    assert.equal(calculate(state).summary, null);
  }
});

test('未知干员、技能、等级与模组不能通过手动假设恢复为其他选项', () => {
  for (const [key, field, invalid] of [['operator', 'id', 'unknown'], ['skill', 'id', 'unknown'], ['skill', 'level', -1], ['operator', 'moduleId', 'unknown']]) {
    const state = createInitialState();
    state[key][field] = invalid;
    assert.equal(calculate(state, { manual: true }).coverage.status, 'unsupported');
  }
});

test('所有档位：可算结果有限，阻断结果无残留指标', () => {
  for (const op of PRTS_OPERATORS) {
    const state = setOperatorSelection(createInitialState(), op.id);
    for (const skill of op.skills) {
      const selected = setSkillSelection(state, skill.id);
      for (const level of skill.levels) {
        const item = setSkillLevelSelection(selected, level.level);
        const result = calculate(item);
        assert.equal(result.coverage.manual, false);
        if (result.ok) {
          assert.ok(Number.isFinite(result.summary.finalDamage));
          if (result.summary.measure === 'window') {
            const key = `${op.id}:${skill.id}`;
            if (OPEN_FIXED_SKILLS.has(key)) {
              const summary = result.summary;
              assert.equal(summary.dps, null, `${key} 开场单次段不含整组 DPS`);
              assert.equal(summary.primary.label, '分段合计', key);
              assert.equal(summary.primary.value, summary.totalDamage, key);
              assert.ok(Array.isArray(summary.parts), `${key} 缺少分段结果`);
              assert.ok(summary.parts.some(part => part.id === 'open'), `${key} 缺少 open 段`);
              assert.ok(summary.parts.some(part => part.id === 'window'), `${key} 缺少 window 段`);
              for (const part of summary.parts) {
                assert.ok(Number.isFinite(part.totalDamage) && part.totalDamage >= 0, `${key} ${part.id} 总伤`);
                assert.ok(Number.isFinite(part.hitCount) && part.hitCount >= 0, `${key} ${part.id} 命中数`);
                if (part.id === 'open' || part.id === 'end') assert.equal(part.dps, null, `${key} ${part.id} 单次 DPS`);
                else assert.ok(Number.isFinite(part.dps) && part.dps >= 0, `${key} ${part.id} 持续段 DPS`);
              }
              const partTotal = summary.parts.reduce((sum, part) => sum + part.totalDamage, 0);
              assert.ok(Math.abs(partTotal - summary.totalDamage) <= 1e-6, `${key} 分段合计等于总伤`);
            } else assert.ok(Number.isFinite(result.summary.dps), `${op.id}:${skill.id} 窗口 DPS 必须有限`);
          }
        } else {
          assert.ok(['unsupported', 'zero','input'].includes(result.coverage.status));
          assert.equal(result.summary, null);
        }
      }
    }
  }
});

test('P 三技能固定分段发布门禁拒绝缺失/伪造分段与非有限、空 DPS 值', () => {
  const skills = [
    ['char_4082_qiubai', '承影'],
    ['char_1050_chen3', '赤霄·绝影-驰'],
    ['char_4247_oxi', '阂断骤雪'],
  ];
  for (const [id, name] of skills) {
    const key = `${id}:sk2`;
    const state = selection(id, name);
    const result = calculate(state);
    assert.equal(result.ok, true, `${key} ${result.coverage.reason}`);
    assert.equal(result.coverage.status, 'partial', key);
    const summary = result.summary;
    assert.equal(summary.measure, 'window', key);
    assert.equal(summary.dps, null, key);
    assert.equal(summary.primary.label, '分段合计', key);
    assert.equal(summary.primary.value, summary.totalDamage, key);
    assert.ok(summary.parts.some(part => part.id === 'open'), `${key} open`);
    assert.ok(summary.parts.some(part => part.id === 'window'), `${key} window`);
    assert.equal(releaseAccepted(result.coverage, state, summary), true, `${key} 正常分段应通过`);

    assert.equal(releaseAccepted(result.coverage, state, { ...summary, parts: undefined }), false, `${key} 缺失分段`);
    assert.equal(releaseAccepted(result.coverage, state, { ...summary, parts: [] }), false, `${key} 空分段`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, parts: summary.parts.filter(part => part.id !== 'open'),
    }), false, `${key} 缺失 open`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, parts: summary.parts.filter(part => part.id !== 'window'),
    }), false, `${key} 缺失 window`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, parts: summary.parts.map(part => part.id === 'window' ? { ...part, id: 'after' } : part),
    }), false, `${key} 伪造分段标识`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, parts: summary.parts.map((part, index) => index === 0 ? { ...part, totalDamage: part.totalDamage + 1 } : part),
    }), false, `${key} 伪造分段总伤`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, totalDamage: summary.totalDamage + 1, primary: { ...summary.primary, value: summary.totalDamage + 1 },
    }), false, `${key} 分段合计与总伤不符`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, primary: { ...summary.primary, value: summary.totalDamage + 1 },
    }), false, `${key} 主指标不等于总伤`);
    assert.equal(releaseAccepted(result.coverage, state, { ...summary, dps: 0 }), false, `${key} 整组 DPS 非 null`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, parts: summary.parts.map(part => part.id === 'open' ? { ...part, dps: 0 } : part),
    }), false, `${key} 单次段 DPS 非 null`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, parts: summary.parts.map(part => part.id === 'window' ? { ...part, dps: null } : part),
    }), false, `${key} 持续段 DPS 为空`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, parts: summary.parts.map(part => part.id === 'open' ? { ...part, totalDamage: NaN } : part),
    }), false, `${key} 分段总伤非有限`);
    assert.equal(releaseAccepted(result.coverage, state, {
      ...summary, parts: summary.parts.map(part => part.id === 'window' ? { ...part, hitCount: null } : part),
    }), false, `${key} 分段命中数为空`);
    assert.equal(releaseAccepted(result.coverage, state, { ...summary, totalDamage: Infinity }), false, `${key} 总伤非有限`);
    assert.equal(releaseAccepted(result.coverage, state, { ...summary, hitCount: null }), false, `${key} 命中数为空`);
  }
  const ordinaryState = selection('char_293_thorns', '至高之术');
  const ordinary = calculate(ordinaryState);
  assert.equal(ordinary.coverage.status, 'partial');
  assert.equal(ordinary.summary.measure, 'window');
  assert.equal(releaseAccepted(ordinary.coverage, ordinaryState, ordinary.summary), true, '普通窗口应通过');
  assert.equal(releaseAccepted(ordinary.coverage, ordinaryState, { ...ordinary.summary, dps: null }), false, '普通窗口 DPS 必须有限');
});
