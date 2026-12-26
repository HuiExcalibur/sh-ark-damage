import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRTS_INTRINSICS } from '../src/tools/source/prts-intrinsics.js';
import { PRTS_OPERATORS, computeOperatorPanel, PRTS_BY_PAGE } from '../src/runtime/data/prts-dataset.js';
import { createInitialState, setOperatorSelection, setSkillSelection } from '../src/runtime/state/defaults.js';
import { buildMechanics } from '../src/tools/build-mechanics.mjs';
import { resolveTrait } from '../src/runtime/mechanics/resolve.js';
import { resolveIntrinsics } from '../src/runtime/mechanics/passives.js';
import { HP_RULES } from '../src/runtime/data/passives.generated.js';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { encodeState, readStoredState } from '../src/runtime/application/share.js';

test('模组规则与专属补充按原文、模式、成员校验；满生命假设拒绝失血技能', () => {
  const build = (ops, data = PRTS_OPERATORS) => buildMechanics(ops, data);
  const { rows } = build(PRTS_INTRINSICS);
  assert.equal(rows.length, 140);
  assert.deepEqual(['active','conditional','review','unmodeled'].map(status =>
    rows.filter(r => r.status === status).reduce((n,r) => n+r.count, 0)), [14,122,14,365]);
  assert.equal(rows.find(row => row.key === 'AFT-Δ').status, 'conditional');
  const merchant = rows.find(row => row.key === 'MER-Y');
  assert.equal(merchant.status, 'conditional');
  assert.equal(merchant.specialCount, 2);
  for (const edit of [{ text: '攻击速度+12' }, { mode: 'update' }]) {
    const ops = PRTS_INTRINSICS.map(o => o.name !== '号角' ? o : { ...o, modules: o.modules.map(m =>
      m.type !== 'FOR-Y' ? m : { ...m, trait: { ...m.trait, ...edit } }) });
    assert.throws(() => build(ops), /FOR-Y 原文/);
  }
  assert.throws(() => build(PRTS_INTRINSICS.filter(o => o.name !== '号角')), /名单变更/);
  assert.throws(() => build(PRTS_INTRINSICS, PRTS_OPERATORS.map(o => o.name !== '山' ? o :
    { ...o, skills: [{ levels: [{ desc: '流失生命' }] }] })), /山 失血/);
});

test('全量模组及三级切换：特性只计一次，不冒用他人的规则', () => {
  assert.equal(HP_RULES.size, 2);
  for (const op of PRTS_OPERATORS) for (const mod of op.modules) for (const moduleStage of [1,2,3]) {
    const panel = computeOperatorPanel(op, { moduleId: mod.id, moduleStage });
    const { effects, missing } = resolveIntrinsics(op.id, panel);
    const traits = effects.filter(e => e.id?.startsWith('module.'));
    assert.deepEqual(traits.map(e => [e.type,e.mode,e.value]),
      ['FGT-Y','FOR-Y'].includes(mod.type) ? [['aspd','add',10]] : []);
    assert.equal(resolveTrait('foreign', panel).effect, null);
    const reviewed = { 'ART-Y': ['defPen', 100], 'SWO-Y': ['defPen', 70], 'CCR-X': ['resPen', 10] }[mod.type];
    if (reviewed) {
      assert.ok(effects.some(e => e.type === reviewed[0] && e.mode === 'flat' && e.value === reviewed[1] &&
        e.source.startsWith('模组 · ')), `${op.name} ${mod.type}`);
      assert.doesNotMatch(missing.join(''), /无视.*待核/);
    }
    if (mod.type === 'MAR-X' || mod.type === 'MAR-Y') {
      const air = mod.type === 'MAR-X';
      assert.match(missing.join(''), air ? /对空/ : /地面/);
      const known = resolveTrait(op.id, panel, { targetAir: air, groundInRange: !air });
      assert.equal(known.effect.value, air ? 1.1 : 8);
      const off = resolveTrait(op.id, panel, { targetAir: !air, groundInRange: air });
      assert.equal(off.effect, null);
      assert.deepEqual(off.missing, []);
    }
  }
});

test('号角二技能整匣分开计算主击与过载，FOR-Y 攻速、覆盖说明及分享校验同步', () => {
  const op = PRTS_BY_PAGE.get('号角');
  const state = setSkillSelection(setOperatorSelection(createInitialState(), op.id), 'sk2');
  state.operator.moduleId = op.modules.find(m => m.type === 'FOR-Y').id;
  const result = calculate(state);
  assert.equal(result.summary.aspd, 118);
  assert.match(result.coverage.reason, /模组特性 · 攻击速度\+10.*血战 · 攻击速度 \+8.*主击/);
  assert.doesNotMatch(result.coverage.missing.join(''), /仅计面板/);
  const raw = JSON.parse(Buffer.from(encodeState(state), 'base64url'));
  assert.deepEqual(raw.requiredFeatures, ['damage-semantics-v2','full-benefit-defaults-v1','talents-v1','passives-v2','module-trait-v1','skill-assumptions-v1','primary-v1','skill-rules-v1']);
  assert.equal(readStoredState(raw).notice, '');
  raw.requiredFeatures = [];
  assert.equal(readStoredState(raw).state, null);
});

test('百分比减防、减抗之后再结算固定穿透，与固定削减不同', () => {
  const { facts } = calculate(createInitialState());
  const effects = [['defense','base',1000],['defense','pctReduce',0.3],['defPen','flat',100],
    ['resistance','base',80],['resistance','pctReduce',0.5],['resPen','flat',10]]
    .map(([type,mode,value]) => ({ type,mode,value,source:'test' }));
  const { summary: metrics } = evaluatePlan({ facts, effects });
  assert.equal(metrics.effectiveDefense, 600);
  assert.equal(metrics.effectiveRes, 30);
});
