import '../../helpers/load-default-data.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { PRTS_BY_PAGE, computeOperatorPanel } from '../../../src/runtime/data/prts-dataset.js';
import { createInitialState, setOperatorSelection, setSkillSelection } from '../../../src/runtime/state/defaults.js';
import { hpEffect } from '../../../src/runtime/mechanics/passives.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import { encodeState, readStoredState } from '../../../src/runtime/application/share.js';
import { PRTS_INTRINSICS } from '../../../src/tools/source/prts-intrinsics.js';
import { buildPassives } from '../../../src/tools/build-passives.mjs';

test('已审核技能出现主动失血时停止生成，不沿用满生命假设', () => {
  const roster = [...PRTS_BY_PAGE.values()].map(o => o.name !== '铎铃' ? o : {
    ...o, skills: [{ levels: [{ desc: '部署后立即流失50%当前生命' }] }],
  });
  assert.throws(() => buildPassives(PRTS_INTRINSICS, roster), /铎铃.*失血/);
});

test('拳卫只在 FGT-Y 生效，严格高于 50%，不重复累计模组等级', () => {
  for (const name of ['因陀罗','猎蜂','燧石','山','达格达','重岳','贝洛内']) {
    const op = PRTS_BY_PAGE.get(name);
    assert.equal(hpEffect(op.id, computeOperatorPanel(op)), null);
    for (const mod of op.modules) for (const moduleStage of [1, 2, 3]) {
      const panel = computeOperatorPanel(op, { moduleId: mod.id, moduleStage });
      for (const hp of [0, 49, 50, 50.01, 100]) {
        assert.equal(hpEffect(op.id, panel, hp)?.value ?? 0, mod.type === 'FGT-Y' && hp > 50 ? 10 : 0);
      }
    }
  }
});

test('燧石二技能：技能攻速和满生命模组攻速各计一次', () => {
  const op = PRTS_BY_PAGE.get('燧石');
  const s = setSkillSelection(setOperatorSelection(createInitialState(), op.id), 'sk2');
  s.operator.moduleId = op.modules.find(m => m.type === 'FGT-Y').id;
  const raw = JSON.parse(Buffer.from(encodeState(s), 'base64url'));
  assert.ok(raw.requiredFeatures.includes('self-hp-v1'));
  const result = calculate(readStoredState(raw).state);
  assert.equal(result.summary.aspd, 165);
  assert.match(result.coverage.reason, /满生命.*攻速 \+10/);
  assert.match(result.coverage.missing.join(''), /天赋/);
  raw.requiredFeatures = [];
  assert.equal(readStoredState(raw).state, null);
});

test('铎铃满生命：攻击力强化与走山路相加，潜能和模组选择最终值', () => {
  const op = PRTS_BY_PAGE.get('铎铃');
  const s = setSkillSelection(setOperatorSelection(createInitialState(), op.id), 'sk1');
  for (const potential of [1,4,5,6]) for (const stage of [0,1,2,3]) {
    Object.assign(s.operator, { potential, moduleId: stage ? op.modules[0].id : 'none', moduleStage: stage || 1 });
    const panel = computeOperatorPanel(op, s.operator);
    const pct = [20,20,28,33][stage] + (potential >= 5 ? 2 : 0);
    assert.equal(hpEffect(op.id, panel, 50), null);
    assert.equal(hpEffect(op.id, panel).value, pct / 100);
    assert.ok(Math.abs(calculate(s).summary.finalAtk - panel.baseAtk * (2 + pct / 100)) < 1e-8);
  }
});

test('不把自身失血、阵营光环或敌人生命阈值当作满血自增益', () => {
  for (const name of ['宴','菲亚梅塔','异客','红豆']) {
    const op = PRTS_BY_PAGE.get(name);
    for (const mod of [null, ...op.modules]) {
      assert.equal(hpEffect(op.id, computeOperatorPanel(op, { moduleId: mod?.id })), null);
    }
  }
});

test('帕拉斯满生命获得英雄的诞生，X 模组另按高于 50% 档换算', () => {
  const op = PRTS_BY_PAGE.get('帕拉斯');
  for (const mod of [null, ...op.modules]) for (const moduleStage of [1, 2, 3]) {
    const panel = computeOperatorPanel(op, { moduleId: mod?.id ?? 'none', moduleStage });
    const branch = mod?.type === 'INS-X' && moduleStage >= 2;
    const threshold = branch ? 50 : 80;
    const percent = branch ? [27, 30][moduleStage - 2] : 25;
    assert.equal(hpEffect(op.id, panel, threshold)?.value ?? null, null);
    assert.equal(hpEffect(op.id, panel, threshold + 0.01).value, percent / 100);
    assert.equal(hpEffect(op.id, panel, 100).value, percent / 100);
  }
});
