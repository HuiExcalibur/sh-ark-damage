import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,setOperatorSelection,setSkillSelection,setSkillLevelSelection} from '../../../src/runtime/state/defaults.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';
import {SKILL_RULES} from '../../../src/runtime/data/skill-rules.generated.js';
import {getOperatorById,getSkill} from '../../../src/runtime/data/prts-dataset.js';

const pick=(id,sk='sk2')=>setSkillSelection(setOperatorSelection(createInitialState(),id),sk);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);

test('开技转伤和独立附伤不能相互替代',()=>{
  for(const [id,key,type,damage] of [
    ['char_140_whitew','sk2','arts',760*2.2*0.5],
    ['char_155_tiger','sk2','arts',605*2.2*0.5],
    ['char_337_utage','sk2','arts',723*2.1*0.5],
    ['char_2013_cerber','sk3','physical',757*3.1-300+300*0.4*0.5],
    ['char_4107_vrdant','sk2','arts',732*0.5],
    ['char_261_sddrag','sk2','physical',632*1.8-300],
    ['char_294_ayer','sk2','arts',745*0.5],
    ['char_263_skadi','sk3','physical',1095*2.44-300],
    ['char_4178_alanna','sk1','physical',610-300],
    ['char_4100_caper','sk2','physical',(665*1.6-300)*2],
  ]) {
    const s=pick(id,key);
    Object.assign(s.enemy,{defense:300,resistance:50});
    const m=calculate(s).summary;
    assert.equal(m.damageType,type,id);
    near(m.roundDamage,damage);
  }
});

test('初雪、熔泉、贝娜和圣聆初雪按不同削减与穿透层结算',()=>{
  for(const [id,k,expected] of [
    ['char_174_slbell','sk2',(80-10)*0.8*0.7-5],
    ['char_1046_sbell2','sk3',(80-10)*0.8-5-10],
    ['char_363_toddi','sk1',((600-100)*0.7-20)*0.9],
    ['char_369_bena','sk1',(600-100-20)*(1-0.35-0.1)],
  ]) {
    const s=pick(id,k);
    Object.assign(s.enemy,{defense:600,defFlatReduce:100,defFlatPen:20,defPctPen:10,resistance:80,resFlatReduce:10,resPctReduce:20,resFlatPen:5});
    const m=calculate(s).summary;
    near(m.damageType==='arts'?m.effectiveRes:m.effectiveDefense,expected);
  }
});

test('部署技能使用说明中的持续时间，当前格式保留手填值',()=>{
  for(const [id,k,list] of [
    ['char_263_skadi','sk2',[15,16,17,20,21,22,25,27,28,30]],
    ['char_337_utage','sk2',[13,13,13,14,14,14,15,15,15,16]],
    ['char_250_phatom','sk1',Array(10).fill(10)],
  ]) {
    const s=pick(id,k);
    for(const [i,t] of list.entries()) assert.equal(calculate(setSkillLevelSelection(s,i+1)).summary.windowDuration,t);
    const old=JSON.parse(Buffer.from(encodeState(s),'base64url'));
    assert.equal(readStoredState(old).state.skill.windowDuration,list.at(-1));
    old.skill.windowDuration=12.5;
    assert.equal(readStoredState(old).state.skill.windowDuration,12.5);
  }
  const plat=calculate(pick('char_204_platnm'));
  assert.equal(plat.summary.aspd,80);
  assert.match(plat.coverage.missing.join(''),/观察/);
});

test('旧属性和间隔规则全档明确主击类型、段数及低倍率',()=>{
  const magic=new Set(['扩散术师','中坚术师','轰击术师','凝滞师','驭法铁卫','链术师','秘术师']);
  let count=0;
  for(const [key,rule] of SKILL_RULES) {
    if(!['stats','interval'].includes(rule.kind)) continue;
    const [id,sk]=key.split(':'),op=getOperatorById(id);
    for(const l of getSkill(op,sk).levels) {
      const s=setSkillLevelSelection(pick(id,sk),l.level);
      const arts=['雷蛇','布洛卡'].includes(op.name)||magic.has(op.subProfession)&&op.name!=='特米米';
      assert.equal(s.skill.damageType,arts?'arts':'physical',key);
      assert.equal(s.skill.hitsPerAttack,sk==='sk3'&&op.name==='风笛'?3:sk==='sk3'&&op.name==='山'?2:1);
      const explicit=['安洁莉娜','爱丽丝','深靛','黑键'].includes(op.name);
      const ratio=explicit?Number(l.desc.match(/攻击力(\d+)%的法术伤害/)[1])/100:1;
      near(s.skill.attackScale,ratio);
      count++;
    }
  }
  assert.equal(count,602);
});
