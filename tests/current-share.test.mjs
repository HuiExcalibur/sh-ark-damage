import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from '../src/runtime/state/defaults.js';
import { decodeShare, encodeState, readStoredState } from '../src/runtime/application/share.js';
import { SHARE_VERSION } from '../src/runtime/data/versions.js';

test('只读写当前输入格式，拒绝历史版本和错位选择', () => {
  const state = createInitialState();
  const token = encodeState(state);
  const raw = JSON.parse(Buffer.from(token, 'base64url'));
  assert.equal(raw.version, SHARE_VERSION);
  assert.deepEqual(decodeShare(token).state, state);
  for (const field of ['shared', 'executions', 'summary', 'identity']) assert.ok(!(field in raw));
  for (const version of [SHARE_VERSION - 1, SHARE_VERSION + 1, 99]) {
    assert.equal(readStoredState({ ...raw, version }).state, null);
  }
  assert.equal(readStoredState({ ...raw, skill: { ...raw.skill, id: 'unknown' } }).state, null);
  assert.equal(readStoredState({ ...raw, datasetVersion: 'invalid' }).state, null);
  assert.equal(decodeShare('坏链接').state, null);
});

test('分享不持久化外部来源地址，手动模式可往返', () => {
  const state = createInitialState();
  state.manualModel = true;
  state.moduleOverrides.offense = { name: '外部增益', effects: [], sourceUrl: 'https://example.com/' };
  const token = encodeState(state);
  assert.doesNotMatch(Buffer.from(token, 'base64url').toString(), /example\.com/);
  const restored = decodeShare(token).state;
  assert.equal(restored.manualModel, true);
  assert.equal(restored.moduleOverrides.offense.sourceUrl, null);
  assert.equal(state.moduleOverrides.offense.sourceUrl, 'https://example.com/');
});

test('分享载荷不能通过增益覆盖携带局部穿防', () => {
  const raw = JSON.parse(Buffer.from(encodeState(createInitialState()), 'base64url'));
  raw.moduleOverrides.offense = { effects: [], damageComponents: [{
    id: 'external', name: '外部段', damageType: 'physical', base: { ref: 'finalAtk', scale: 1 },
    trigger: { type: 'onHit' }, effects: [{ type: 'defPen', mode: 'flat', value: 300, source: '额外穿防' }],
  }] };
  raw.requiredFeatures.push('direct-damage');
  assert.equal(readStoredState(raw).state, null);
});
