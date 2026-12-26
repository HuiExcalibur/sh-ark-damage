import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperatorById, computeOperatorPanel } from '../src/runtime/data/prts-dataset.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { standardAdapter } from '../src/runtime/adapters/standard.js';
import { describeTalents } from '../src/runtime/mechanics/passives.js';
import { skillRule } from '../src/runtime/mechanics/skills.js';
import { setConditionDefaultMode } from '../src/runtime/mechanics/condition-inputs.js';
import { decodeState, encodeState } from '../src/runtime/application/share.js';
import { renderTalentCard, renderSkillCard } from '../src/runtime/ui/controls.js';
import {
  createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection,
  setModuleSelection, setModuleStageSelection, setPotentialSelection, setTalentInput,
} from '../src/runtime/state/defaults.js';

setConditionDefaultMode('full');
const close = (actual, expected, message = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${message} ${actual} != ${expected}`);
const ELA = 'char_4123_ela';
const LANDMINE = 'char_4123_ela:talent:2:landmineAffected';
const base = (skill, level = 10) => setSkillLevelSelection(
  setSkillSelection(setOperatorSelection(createInitialState(), ELA), skill), level);
const withModule = (state, stage, potential = 1) => {
  const module = getOperatorById(ELA).modules.find(item => item.type === 'TRP-Δ');
  return setModuleStageSelection(setModuleSelection(setPotentialSelection(state, potential), module.id), stage);
};
const target = (state, defense = 0, resistance = 0) =>
  ({ ...state, enemy: { ...state.enemy, defense, resistance } });
const run = state => calculate(state, { adapter: standardAdapter });
const branch = (atk, scale, defense) => Math.max(atk * scale - defense, atk * scale * 0.05);
const mixed = (atk, { defense = 0, chance = 0.3, scale = 1.5 } = {}) =>
  (1 - chance) * branch(atk, 1, defense) + chance * branch(atk, scale, defense);
const detail = (state, name) => {
  const operator = getOperatorById(ELA);
  const skill = operator.skills.find(item => item.id === state.skill.id);
  return describeTalents(ELA, computeOperatorPanel(operator, state.operator), {
    talentInputs: state.talentInputs ?? {}, skillId: state.skill.id, skillLevel: state.skill.level,
    skillRule: skillRule(operator, skill, state.skill.level),
  }).find(item => item.name === name);
};

test('艾拉正中靶心：关闭地雷时按概率替换主击倍率，逐分支扣防/保底后加权，不追加独立伤害段', () => {
  const state = setTalentInput(base('sk3'), LANDMINE, false);
  for (const level of [1, 7, 10]) {
    const selected = setSkillLevelSelection(state, level);
    const skill = getOperatorById(ELA).skills.find(item => item.id === 'sk3');
    const pct = Number(skill.levels.find(item => item.level === level).desc.match(/攻击力\+(\d+)%/)[1]);
    const atk = 668 * (1 + pct / 100);
    for (const defense of [0, 500, 1210, 3000]) {
      const result = run(target(selected, defense, 30));
      const { summary: m, executions: mRows } = result;
      close(m.finalAtk, atk, `Lv${level} 最终攻击`);
      close(m.finalDamage, mixed(atk, { defense, chance: 0.3, scale: 1.5 }), `Lv${level} D=${defense}`);
      close(m.roundDamage, m.finalDamage);
      assert.ok(!mRows?.some(row => row.id.includes('zheng')), '不作为附伤段追加');
      close(m.proc.chance, 0.3);
      close(m.proc.scale, 1.5);
    }
  }
  // 1210 防：100% 分支 59.2 低于 5% 保底 63.46，150% 分支 693.8；分别取保底/防御后加权。
  const guarded = run(target(state, 1210, 0)).summary;
  close(guarded.proc.normal.damage, 1269.2 * 0.05);
  close(guarded.proc.active.damage, 1903.8 - 1210);
  close(guarded.finalDamage, 0.7 * 1269.2 * 0.05 + 0.3 * (1903.8 - 1210));
  assert.equal(computeOperatorPanel(getOperatorById(ELA), state.operator).baseAtk, 668);
});

test('艾拉正中靶心：地雷影响默认必定触发，三技能另计 35% 脆弱，关闭按概率且无脆弱', () => {
  const state = base('sk3');
  const on = run(target(state, 500, 30));
  const off = run(target(setTalentInput(state, LANDMINE, false), 500, 30));
  const atk = 668 * 1.9;
  const active = branch(atk, 1.5, 500);
  close(on.summary.finalAtk, atk);
  close(on.summary.proc.chance, 1);
  close(on.summary.proc.normal.damage, branch(atk, 1, 500) * 1.35);
  close(on.summary.proc.active.damage, active * 1.35);
  close(on.summary.finalDamage, active * 1.35, '必定触发 150% 并乘 35% 脆弱');
  close(on.summary.roundDamage, active * 1.35);
  close(off.summary.finalDamage, 0.7 * branch(atk, 1, 500) + 0.3 * active);
  close(off.summary.proc.chance, 0.3);
  assert.doesNotMatch(on.coverage.missing.join(''), /未勾选「目标受到雷鸣地雷影响」/);
  assert.match(off.coverage.missing.join(''), /未勾选「目标受到雷鸣地雷影响」/);

  const guardedOn = run(target(state, 1100, 0)).summary;
  close(guardedOn.finalDamage, branch(atk, 1.5, 1100) * 1.35, '脆弱在扣防与保底后乘算');

  const sk2 = base('sk2');
  const sk2On = run(target(sk2, 1000, 0)).summary;
  close(sk2On.finalDamage, branch(668, 1.5, 200), '二技能必定触发但没有三技能脆弱');
  const sk2Off = run(target(setTalentInput(sk2, LANDMINE, false), 1000, 0)).summary;
  close(sk2Off.finalDamage, 0.7 * branch(668, 1, 200) + 0.3 * branch(668, 1.5, 200));
});

test('艾拉 TRP-Δ：模组阶位改写概率与倍率，潜能 4 加攻、潜能 5 仅提高倍率', () => {
  const state = base('sk3');
  const p4 = setTalentInput(withModule(state, 1, 4), LANDMINE, false);
  const p5 = setTalentInput(withModule(state, 1, 5), LANDMINE, false);
  close(run(p4).summary.finalAtk, (668 + 36 + 27) * 1.9);
  close(run(p4).summary.proc.scale, 1.5);
  close(run(p5).summary.finalAtk, (668 + 36 + 27) * 1.9);
  close(run(p5).summary.proc.scale, 1.6);
  close(run(p5).summary.finalDamage, mixed((668 + 36 + 27) * 1.9, { chance: 0.3, scale: 1.6 }));

  for (const [stage, potential, atk, chance, scale] of [
    [1, 1, 668 + 36, 0.3, 1.5],
    [2, 1, 668 + 50, 0.4, 1.6],
    [3, 1, 668 + 60, 0.5, 1.7],
    [2, 5, 668 + 50 + 27, 0.4, 1.7],
    [3, 5, 668 + 60 + 27, 0.5, 1.8],
  ]) {
    const s = withModule(state, stage, potential);
    assert.equal(computeOperatorPanel(getOperatorById(ELA), s.operator).baseAtk, atk, `TRP-Δ${stage} P${potential} 面板`);
    const finalAtk = atk * 1.9;
    const offResult = run(setTalentInput(s, LANDMINE, false));
    const off = offResult.summary;
    close(off.finalAtk, finalAtk, `TRP-Δ${stage} P${potential} 攻击`);
    close(off.proc.chance, chance, `TRP-Δ${stage} P${potential} 概率`);
    close(off.proc.scale, scale, `TRP-Δ${stage} P${potential} 倍率`);
    close(off.finalDamage, mixed(finalAtk, { chance, scale }), `TRP-Δ${stage} P${potential} 期望`);
    close(run(target(setTalentInput(s, LANDMINE, false), 800, 40)).summary.finalDamage,
      mixed(finalAtk, { defense: 800, chance, scale }), `TRP-Δ${stage} P${potential} 800 防`);
    assert.match(offResult.coverage.missing.join(''), /未勾选「目标受到雷鸣地雷影响」/);

    const onResult = run(target(s, 800, 40));
    const on = onResult.summary;
    close(on.proc.chance, 1);
    close(on.finalDamage, branch(finalAtk, scale, 800) * 1.35, `TRP-Δ${stage} P${potential} 地雷必定与脆弱`);
    close(run(target(s, 0, 0)).summary.finalDamage, finalAtk * scale * 1.35);
    assert.doesNotMatch(onResult.coverage.missing.join(''), /未勾选「目标受到雷鸣地雷影响」/);
  }
  const off = run(target(setTalentInput(withModule(state, 3, 1), LANDMINE, false), 0, 90)).summary;
  close(off.finalDamage, mixed(728 * 1.9, { chance: 0.5, scale: 1.7 }), '物抗不影响物理主击');
  close(off.proc.chance, 0.5);
});

test('艾拉二技能：800 固定穿防下按主击概率期望，潜能与模组攻击只改面板', () => {
  const sk2 = "sk2";
  const offState = setTalentInput(base(sk2), LANDMINE, false);
  for (const [defense, expectedNormal, expectedActive] of [
    [0, 668, 668 * 1.5], [800, 668, 668 * 1.5], [1000, 468, 802], [1100, 368, 702],
  ]) {
    const m = run(target(offState, defense, 0)).summary;
    close(m.defFlatPen, 800);
    close(m.finalAtk, 668);
    close(m.finalDamage, mixed(668, { defense: Math.max(0, defense - 800), chance: 0.3, scale: 1.5 }));
    close(m.finalDamage, 0.7 * expectedNormal + 0.3 * expectedActive);
  }
  const x3 = withModule(offState, 3, 1);
  const expected = run(target(x3, 0, 0)).summary;
  close(expected.finalAtk, 728);
  close(expected.finalDamage, mixed(728, { chance: 0.5, scale: 1.7 }));
  close(run(target(withModule(base(sk2), 3, 1), 0, 0)).summary.finalDamage, 728 * 1.7, '三技能被动脆弱不作用于二技能');
});

test('艾拉界面与分享：条件开关保留，详情说明替换主击与概率', () => {
  const state = base('sk3');
  const offState = setTalentInput(state, LANDMINE, false);
  const full = detail(state, '“正中靶心”');
  assert.equal(full.status, 'modeled');
  assert.deepEqual(full.inputs.map(input => [input.key, input.type, input.checked]), [[LANDMINE, 'checkbox', true]]);
  assert.match(full.notes.join(''), /概率主击期望：100% 概率 ×1\.5 攻击力倍率/);
  assert.equal(full.components.length, 0, '不再是额外伤害组件');
  const off = detail(offState, '“正中靶心”');
  assert.equal(off.status, 'partial');
  assert.match(off.notes.join(''), /概率主击期望：30% 概率 ×1\.5/);
  assert.match(off.missing.join(''), /未勾选「目标受到雷鸣地雷影响」/);

  const html = renderTalentCard(state);
  assert.match(html, new RegExp(`data-talent-input="${LANDMINE}"[^>]*checked`));
  assert.match(html, /目标受到雷鸣地雷影响/);
  const offHtml = renderTalentCard(offState);
  assert.doesNotMatch(offHtml, new RegExp(`data-talent-input="${LANDMINE}"[^>]*checked`));
  const restored = decodeState(encodeState(offState));
  assert.equal(restored.talentInputs?.[LANDMINE], false);
  close(run(restored).summary.finalDamage, run(offState).summary.finalDamage);
  const backOn = decodeState(encodeState(state));
  assert.equal(backOn.talentInputs?.[LANDMINE], undefined);
  close(run(backOn).summary.finalDamage, run(state).summary.finalDamage);
  assert.match(renderSkillCard(offState), /博萨克风暴/);
});
