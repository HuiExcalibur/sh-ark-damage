import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,setOperatorSelection,setSkillSelection,setSkillLevelSelection} from '../../../src/runtime/state/defaults.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';
import {renderSkillCard} from '../../../src/runtime/ui/controls.js';

const pick=(id,key='sk2')=>setSkillSelection(setOperatorSelection(createInitialState(),id),key);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);

test('带 s 的秒数不能丢失；正负间隔均参与帧取整和窗口结算',()=>{
  const saga=pick('char_362_saga','sk3'),mizuki=pick('char_437_mizuki');
  for(let i=1;i<=10;i++) {
    const a=calculate(setSkillLevelSelection(saga,i));
    const b=calculate(setSkillLevelSelection(mizuki,i));
    assert.equal(a.summary.frames,47);
    assert.equal(a.summary.attackRounds,12);
    assert.equal(b.summary.frames,i<7?84:i<10?69:60);
  }
  near(calculate(saga).summary.totalDamage,16974);
  const raw=JSON.parse(Buffer.from(encodeState(saga),'base64url'));
  const migrated=readStoredState(raw);
  assert.equal(migrated.state.skill.intervalAdd,0.5);
  raw.skill.intervalAdd=0.8;
  assert.equal(readStoredState(raw).state.skill.intervalAdd,0.8);
});

test('松果首次开启的范围完全吃特性，X 模组替换而不叠加',()=>{
  const s=pick('char_440_pinecn');
  near(calculate(s).summary.totalDamage,13862.4);
  s.operator.moduleId='mod1';s.enemy.defense=300;
  const r=calculate(s);
  near(r.summary.roundDamage,r.facts.baseAttack*1.6*1.6-300);
  assert.match(r.coverage.reason,/160%/);
  s.skill.measure='hit';
  assert.doesNotMatch(renderSkillCard(s,{}),/data-value="window"[^>]+disabled/);
});

test('闪避法术不改变物理主击；强制切换只答单次，滑翔按有效攻击窗结算',()=>{
  const s=pick('char_4191_tippi');
  Object.assign(s.enemy,{defense:300,resistance:40});
  const m=calculate(s).summary;
  assert.equal(m.damageType,'physical');
  near(m.roundDamage,2632.5);
  const phase=pick('char_4124_iana');
  assert.equal(calculate(phase).summary.dps,null);
  phase.skill.measure='window';
  assert.equal(calculate(phase).summary,null);
  const glide=pick('char_1015_aglna2');
  const g=calculate(glide).summary;
  assert.equal(g.measure,'window');
  assert.equal(g.windowDuration,19.5);
  assert.equal(g.frames,21);
  assert.equal(g.attackRounds,27);
  near(g.dps,g.totalDamage/19.5);
  glide.skill.windowDuration=22;
  const longer=calculate(glide).summary;
  assert.equal(longer.windowDuration,22);
  assert.equal(longer.attackRounds,31);
  glide.skill.measure='hit';
  assert.equal(calculate(glide).summary.dps,null);
});

test('点燃主目标先减抗再独立结算两段；因陀罗先加攻后穿防',()=>{
  const eyja=pick('char_180_amgoat'),indra=pick('char_155_tiger','sk1');
  Object.assign(eyja.enemy,{resistance:80,resPctReduce:20,resFlatPen:5});
  indra.enemy.defense=500;
  for(let i=0;i<10;i++) {
    const a=calculate(setSkillLevelSelection(eyja,i+1)).summary;
    const b=calculate(setSkillLevelSelection(indra,i+1)).summary;
    const res=80*0.8*[.9,.9,.9,.85,.85,.85,.8,.8,.8,.75][i]-5;
    const half=[120,125,130,137.5,142.5,147.5,155,165,175,185][i]/100;
    near(a.effectiveRes,res);
    near(a.finalDamage,735*1.14*half*(1-res/100));
    near(a.roundDamage,a.finalDamage*2);
    near(b.effectiveDefense,500*(1-[35,35,35,40,40,40,45,50,55,60][i]/100));
  }
  near(calculate(indra).summary.roundDamage,605*2.4-200);
});

test('主目标段数和替换治疗不按其他目标的倍率结算',()=>{
  const b=pick('char_252_bibeak','sk1');b.enemy.defense=150;
  const r=calculate(b);
  near(r.summary.roundDamage,2*(r.facts.baseAttack*1.8-150));
  const n=calculate(pick('char_4146_nymph'));
  near(n.summary.roundDamage,5960);
  assert.match(n.coverage.missing.join(''),/0.33秒/);
  const z=calculate(pick('char_304_zebra','sk1'));
  assert.equal(z.coverage.status,'zero');
  assert.equal(z.summary,null);
});
