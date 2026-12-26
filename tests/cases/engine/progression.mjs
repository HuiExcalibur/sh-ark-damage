import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePlan } from '../../../src/runtime/engine/calculator.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import { createInitialState,setOperatorSelection,setSkillSelection } from '../../../src/runtime/state/defaults.js';
import { encodeState,readStoredState } from '../../../src/runtime/application/share.js';

const windowPlan = progression => ({facts:{measure:'window',firstHit:'immediate',baseAttack:100,baseInterval:1,windowDuration:5,progression}});

test('偷取防御只作用于下一轮；限时附伤独立扣防并在到期边界停止',()=>{
  const plan=windowPlan({type:'defense',step:10,limit:30});
  plan.effects=[{type:'defense',mode:'base',value:70}];
  plan.damageComponents=[{id:'extra',name:'追加',trigger:{type:'onHit'},base:{value:80},damageType:'physical',duration:2}];
  const r=evaluatePlan(plan);
  assert.deepEqual(r.summary.samples.totals,[40,100,150,210,270]);
  assert.deepEqual(r.executions.map(c=>c.total),[240,30]);
  assert.equal(r.executions[0].singleDamage,null);
  assert.equal(r.summary.dps,54);
});

test('偷取攻速使用命中后的新间隔，首击不预支，停止在右边界',()=>{
  const plan=windowPlan({type:'aspd',step:50,limit:100});
  plan.facts.firstHit='after'; plan.facts.windowDuration=95/30;
  const r=evaluatePlan(plan);
  assert.deepEqual(r.summary.samples.times.map(t=>Math.round(t*30)),[30,50,65,80]);
  assert.equal(r.summary.totalDamage,400);
  plan.facts.windowDuration=1;
  assert.equal(evaluatePlan(plan).summary.totalDamage,0);
});

test('寒芒克洛丝每轮二段，命中32次后的下一轮四段；分享不丢失行为',()=>{
  const s=setSkillSelection(setOperatorSelection(createInitialState(),'char_1021_kroos2'),'sk2');
  const r=calculate(s);
  assert.equal(r.summary.frames,19);
  assert.deepEqual(r.summary.stages.map(x=>[x.rounds,x.hitsPerAttack]),[[16,2],[31,4]]);
  assert.equal(r.summary.hitCount,156);
  assert.ok(Math.abs(r.summary.totalDamage-156*577*1.1)<1e-8);
  const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
  assert.ok(raw.requiredFeatures.includes('progression-v1'));
  assert.deepEqual(readStoredState(raw).state.skill,s.skill);
});

test('累计阈值跨轮不拆同一轮，超长窗口按采样点精确累计',()=>{
  const plan=windowPlan({type:'hits',threshold:5,after:4});
  Object.assign(plan.facts,{hitsPerAttack:2,windowDuration:2000});
  const r=evaluatePlan(plan);
  assert.equal(r.summary.hitCount,6+1997*4);
  assert.equal(r.summary.samples.times.length,1200);
  assert.equal(r.summary.samples.totals.at(-1),r.summary.totalDamage);
  assert.equal(r.summary.samples.totals[0],200);
});
