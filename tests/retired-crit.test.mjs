import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, normalizeState } from '../src/runtime/state/defaults.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { decodeShare, encodeState, readStoredState } from '../src/runtime/application/share.js';
import { BUFF_TEMPLATES, BUFF_TYPES, BUFF_TYPE_ORDER } from '../src/runtime/state/buff-types.js';
import {
  EFFECT_SCHEMA, isKnownEffectType, normalizeEffect, normalizeEffectArray,
} from '../src/runtime/engine/effect-schema.js';
import { renderOffenseCard } from '../src/runtime/ui/controls.js';

const retiredTypes = ['critRate', 'critDamage'];

test('通用暴击已从效果协议、增益菜单和模板移除', () => {
  for (const type of retiredTypes) {
    assert.equal(Object.hasOwn(EFFECT_SCHEMA, type), false);
    assert.equal(isKnownEffectType(type), false);
    assert.equal(normalizeEffect({ type, mode: 'add', value: 0.2 }), null);
    assert.equal(Object.hasOwn(BUFF_TYPES, type), false);
    assert.equal(BUFF_TYPE_ORDER.includes(type), false);
    assert.equal(BUFF_TEMPLATES.some(item => item.type === type), false);
  }
  const { effects, skipped } = normalizeEffectArray([
    { type: 'critRate', mode: 'add', value: 0.2 },
    { type: 'critDamage', mode: 'add', value: 0.5 },
  ]);
  assert.equal(effects.length, 0);
  assert.equal(skipped.length, 2);

  const state = createInitialState();
  state.offense.effects = [{ id: 'visible', enabled: true, label: '攻击力 +50%', type: 'atkPct', value: 50 }];
  const html = renderOffenseCard(state);
  assert.match(html, /value="atkPct"/);
  assert.doesNotMatch(html, /critRate|critDamage|暴击率|暴击伤害/);
});

test('历史分享与存档忽略暴击两行并提示，保留其它增益和生效值，未知类型仍拒绝', () => {
  const keep = [
    { id: 'keep-atk', enabled: true, label: '攻击力 +50%', type: 'atkPct', value: 50 },
    { id: 'keep-scale', enabled: true, label: '伤害倍率 ×1.2', type: 'damageScaleMult', value: 1.2 },
  ];
  const state = createInitialState();
  state.offense.effects = keep;
  const baselineState = normalizeState(state);
  const baseline = calculate(baselineState, { adapter: null });

  const atkOnlyState = createInitialState();
  atkOnlyState.offense.effects = [keep[0]];
  const atkOnly = calculate(normalizeState(atkOnlyState), { adapter: null });
  assert.ok(Math.abs(baseline.summary.finalAtk - atkOnly.summary.finalAtk) < 1e-9);

  const raw = JSON.parse(Buffer.from(encodeState(state), 'base64url'));
  raw.offense.effects = [
    raw.offense.effects[0],
    { id: 'legacy-crit-rate', enabled: true, label: '暴击率（扩展）', type: 'critRate', value: 20 },
    { id: 'legacy-crit-damage', enabled: true, label: '暴击伤害（扩展）', type: 'critDamage', value: 50 },
    raw.offense.effects[1],
  ];

  const token = Buffer.from(JSON.stringify(raw)).toString('base64url');
  for (const restored of [decodeShare(token), readStoredState(raw)]) {
    assert.equal(restored.error, '');
    assert.ok(restored.state);
    assert.equal(restored.notice.length > 0, true);
    assert.match(restored.notice, /暴击|critRate|critDamage/);
    assert.deepEqual(restored.state.offense.effects, keep);
    const result = calculate(restored.state, { adapter: null });
    assert.equal(result.summary.finalAtk, baseline.summary.finalAtk);
    assert.equal(result.summary.finalAtk, atkOnly.summary.finalAtk);
    assert.equal(result.summary.finalDamage, baseline.summary.finalDamage);
    assert.equal(result.summary.roundDamage, baseline.summary.roundDamage);
  }

  const badRaw = JSON.parse(JSON.stringify(raw));
  badRaw.offense.effects.push({
    id: 'bad-type', enabled: true, label: '未知非法类型', type: 'critChance', value: 20,
  });
  const badToken = Buffer.from(JSON.stringify(badRaw)).toString('base64url');
  assert.equal(readStoredState(badRaw).state, null);
  assert.equal(decodeShare(badToken).state, null);
});
