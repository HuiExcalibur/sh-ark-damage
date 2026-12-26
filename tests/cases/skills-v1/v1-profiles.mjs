import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,setOperatorSelection,setSkillSelection,setSkillLevelSelection} from '../../../src/runtime/state/defaults.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';

const pick=(id,sk)=>setSkillSelection(setOperatorSelection(createInitialState(),id),sk);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,`${x} != ${y}`);

test('猎手和散射模组按替换而非叠加，换回无模组不残留',()=>{
  for(const [id,key,base,x,y,atk,scale,hits] of [
    ['char_1013_chen2','sk1',1.5,1.6,1.5,2,1,1],
    ['char_1013_chen2','sk3',1.5,1.6,1.5,2,1,2],
    ['char_4117_ray','sk1',1.2,1.2,1.33,1,4.5,1],
    ['char_4117_ray','sk2',1.2,1.2,1.33,2.2,1,1],
    ['char_4117_ray','sk3',1.2,1.2,1.33,1,3.3,1],
  ]) {
    const state=pick(id,key);
    state.enemy.defense=300;
    for(const [moduleId,factor] of [['none',base],['mod1',x],['mod2',y],['none',base]]) for(const moduleStage of [1,2,3]) {
      Object.assign(state.operator,{moduleId,moduleStage});
      const r=calculate(state);
      const talentAtk=id==='char_1013_chen2'&&moduleId==='mod2'?[0,0.10,0.28][moduleStage-1]:0;
      near(r.summary.roundDamage,(r.facts.baseAttack*(atk+talentAtk)*factor*scale-300)*hits);
      assert.equal(r.summary.dps,null);
      assert.ok(r.coverage.reason.includes(`${Math.round(factor*100)}%`));
      const decoded=readStoredState(JSON.parse(Buffer.from(encodeState(state),'base64url')));
      near(calculate(decoded.state).summary.roundDamage,r.summary.roundDamage);
    }
  }
});

test('固定穿防逐档叠加外部穿防，再应用百分比穿透',()=>{
  for(const [id,key,pen] of [
    ['char_440_pinecn','sk1',[150,160,170,180,190,200,210,220,230,250]],
    ['char_1032_excu2','sk1',[100,130,160,190,220,250,280,320,360,400]],
    ['char_4123_ela','sk2',[200,250,300,350,400,450,500,600,700,800]],
  ]) for(const [i,value] of pen.entries()) {
    const state=setSkillLevelSelection(pick(id,key),i+1);
    Object.assign(state.enemy,{defense:900,defFlatReduce:75,defFlatPen:55,defPctPen:25});
    const m=calculate(state).summary;
    assert.equal(m.defFlatPen,55+value);
    near(m.effectiveDefense,Math.max(0,900-75-55-value)*0.75);
  }
});

test('特米米和缇缇按模组阶段及潜能替换第一天赋',()=>{
  for(const stage of [0,1,2,3]) for(const potential of [1,2,3,4,5,6]) {
    for(const [id,key] of [['char_411_tomimi','sk1'],['char_411_tomimi','sk2'],['char_4056_titi','sk2']]) {
      const s=pick(id,key);
      Object.assign(s.operator,{potential,moduleId:stage?'mod1':'none',moduleStage:stage||1});
      Object.assign(s.enemy,{defense:100,resistance:40});
      const r=calculate(s),base=r.facts.baseAttack;
      if(id==='char_411_tomimi') {
        assert.equal(r.summary.damageType,'physical');
        near(r.summary.roundDamage,base*(1+([100,100,105,110][stage]+(potential>=5?20:0))/100)-100);
      } else {
        assert.equal(r.summary.tickOnly,true);
        near(r.summary.roundDamage,base*2.8*3.3*([30,30,35,40][stage]+(potential>=3?2:0))/100*0.6);
      }
    }
  }
});

test('特米米默认物理，手动假设和自定义类型不强制改写',()=>{
  const s=pick('char_411_tomimi','sk1');
  const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
  const result=readStoredState(raw);
  assert.equal(result.state.skill.damageType,'physical');
  raw.skill.damageType='true';
  assert.equal(readStoredState(raw).state.skill.damageType,'true');
  const manual = JSON.parse(Buffer.from(encodeState({ ...s, manualModel: true, skill: { ...s.skill, damageType: 'arts' } }), 'base64url'));
  assert.equal(readStoredState(manual).state.skill.damageType,'arts');
});

test('结城理 S2 迁移为非本体零伤且无独立面板输入',()=>{
  for(const stage of [0,1,2,3]) for(const potential of [1,2,3,4,5,6]) {
    const s=pick('char_4217_makoto','sk2');
    Object.assign(s.operator,{potential,moduleId:stage?'mod1':'none',moduleStage:stage||1});
    Object.assign(s.enemy,{defense:100,resistance:40});
    assert.equal(Object.hasOwn(s.skill,'subjectAttack'),false);
    const r=calculate(s);
    assert.equal(r.ok,false);
    assert.equal(r.coverage.status,'zero');
    assert.equal(r.coverage.label,'直接伤害 0');
    assert.equal(r.summary,null);
    assert.match(r.coverage.reason,/非本体/);
  }
});
