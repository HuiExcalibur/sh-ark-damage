import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,setOperatorSelection,setSkillSelection} from '../../../src/runtime/state/defaults.js';
import {PRTS_OPERATORS} from '../../../src/runtime/data/prts-dataset.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';
import {parseModuleReplacement} from '../../../src/runtime/engine/module-overrides.js';

const pick=(id,sk='sk1')=>setSkillSelection(setOperatorSelection(createInitialState(),id),sk);

test('当前格式保留间隔替换和非默认段数',()=>{
  const s=pick('char_4194_rmixer');
  s.moduleOverrides.offense=parseModuleReplacement('offense',[{type:'interval',mode:'directPct',value:0.15,source:'测试'}]);
  const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
  assert.deepEqual(readStoredState(raw).state.skill,s.skill);
  raw.skill.hitsPerAttack=7;
  assert.equal(readStoredState(raw).state.skill.hitsPerAttack,7);
  raw.requiredFeatures=[];
  assert.equal(readStoredState(raw).state,null);
});

test('治疗替换不攻击，瑕光同时攻击和治疗只算物理主击',()=>{
  for(const id of ['char_196_sunbr','char_148_nearl','char_202_demkni','char_226_hmau','char_4109_baslin','char_2025_shu']) {
    const state=pick(id);
    const r=calculate(state);
    assert.equal(r.coverage.status,'zero',id);
    assert.equal(r.summary,null);
    assert.match(r.coverage.reason,/替换为治疗/);
    assert.ok(readStoredState(JSON.parse(Buffer.from(encodeState(state),'base64url'))).state);
  }
  const s=pick('char_423_blemsh');
  s.enemy.defense=300;
  const r=calculate(s);
  assert.equal(r.summary.roundDamage,581*2.6-300);
  assert.doesNotMatch(r.coverage.missing.join(''),/倍率候选/);
});

test('连射逐段扣防，不乘充能、补弹或部署费用',()=>{
  for(const [id,k,atk,scale,count] of [
    ['char_222_bpipe','sk2',671,2,2],['char_1036_fang2','sk1',640,1.8,2],
    ['char_4194_rmixer','sk1',564,1.9,3],['char_311_mudrok','sk2',882,2.7,1],
  ]) {
    const s=pick(id,k);
    s.enemy.defense=300;
    const m=calculate(s).summary;
    if (id==='char_222_bpipe') {
      assert.equal(m.proc.normal.damage,atk*scale-300);
      assert.ok(Math.abs(m.roundDamage-2285.3)<1e-8);
    } else assert.equal(m.roundDamage,(atk*scale-300)*count,id);
    assert.equal(m.dps,null);
    s.skill.measure='window';
    assert.equal(calculate(s).ok,false);
  }
});

test('护佑者只在技能中转治疗；遥的治疗转伤、浮泡伤害不能归零',()=>{
  const roster=PRTS_OPERATORS.filter(o=>o.subProfession==='护佑者');
  assert.equal(roster.length,7);
  for(const op of roster) for(const sk of op.skills) {
    const r=calculate(pick(op.id,sk.id));
    if(op.name==='遥' && sk.id==='sk3') {
      assert.equal(r.coverage.status,'partial');
      assert.equal(r.summary.tickOnly,true);
      assert.ok(Math.abs(r.summary.finalDamage-r.facts.baseAttack*1.55*0.8)<1e-6);
      assert.equal(r.summary.totalDamage,null);
      continue;
    }
    const exception=op.name==='遥' && sk.id!=='sk1';
    assert.equal(r.coverage.status,exception?'input':'zero',`${op.name} ${sk.name}`);
    assert.equal(r.summary,null);
  }
});

test('九色鹿分享往返后不生成攻击伤害',()=>{
  const s=pick('char_4019_ncdeer');
  const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
  assert.ok(raw.requiredFeatures.includes('blessing-v1'));
  const saved=readStoredState(raw);
  assert.equal(calculate(saved.state).coverage.status,'zero');
});

test('攻击附带治疗不折算成低倍率主击，攻速量化后按左闭右开窗口统计',()=>{
  // 手工对照：刺玫 1.6s / 1.90，阿米娅 1.6s / 1.75。均从一个间隔后开始。
  for(const [id,atk,frames,hits] of [['char_494_vendla',550+30,25,35],['char_1037_amiya3',532+45,27,55]]) {
    const state=pick(id);
    Object.assign(state.enemy,{defense:2000,resistance:50});
    const m=calculate(state).summary;
    assert.equal(m.frames,frames);
    assert.equal(m.hitCount,hits);
    assert.equal(m.finalDamage,atk/2);
    assert.equal(m.totalDamage,atk/2*hits);
    const raw=JSON.parse(Buffer.from(encodeState(state),'base64url'));
    assert.deepEqual(readStoredState(raw).state.skill,state.skill);
    raw.skill.attackScale=1.7;
    assert.equal(readStoredState(raw).state.skill.attackScale,1.7);
  }
});

test('星熊防御加成不并入攻击；初旬的治疗附带不产生第二次攻击',()=>{
  const s=pick('char_136_hsguma');
  s.enemy.defense=300;
  const m=calculate(s).summary;
  assert.equal(m.finalDamage,(430+60)*1.4-300);
  assert.equal(m.totalDamage,386*24);
  const next=pick('char_4241_renatu');
  next.enemy.resistance=50;
  assert.equal(calculate(next).summary.roundDamage,(550+40)*2.5/2);
  next.skill.measure='window';
  assert.equal(calculate(next).ok,false);
});
