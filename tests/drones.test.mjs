import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,setOperatorSelection,setSkillSelection,setSkillLevelSelection} from '../src/runtime/state/defaults.js';
import {renderSkillCard} from '../src/runtime/ui/controls.js';
import { evaluatePlan } from '../src/runtime/engine/calculator.js';
import { calculate } from '../src/runtime/application/calculate.js';
import {encodeState,readStoredState} from '../src/runtime/application/share.js';
import {shareCardData} from '../src/runtime/ui/share-image.js';
import {renderResultPanel} from '../src/runtime/ui/results.js';
import {renderCoverage} from '../src/runtime/ui/workbench.js';
import {firstBlastDistribution} from '../src/runtime/engine/drones.js';
import {standardAdapter as adapter} from '../src/runtime/adapters/standard.js';
import {fmt} from '../src/runtime/engine/format.js';

const pick=(id,k='sk1')=>setSkillSelection(setOperatorSelection(createInitialState(),id),k);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-7,`${x} != ${y}`);
const num=value=>fmt(value).replace(/\.00$/,'');
const dronePanel=(result,state)=>{
  const html=renderResultPanel(result,state,adapter);
  const start=html.indexOf('id="drone-reference"');
  assert.ok(start>=0,'浮游参考面板存在');
  return html.slice(start,html.indexOf('</section>',start));
};
const droneRows=(state,result)=>{
  const card=shareCardData({state,result,adapter,versions:{}});
  const row=card.rows.find(([label,value])=>/浮游单元/.test(label)&&/估算合计/.test(value));
  const note=card.rows.find(([label])=>/浮游单元/.test(label)&&/假设/.test(label));
  assert.ok(row,'分享图浮游估算行存在');
  return {card,row,note};
};

test('澄闪火花四溅十档仅合计本体窗口，两个浮游单元首轮情景不随轮数累加',()=>{
  const state=pick('char_377_gdglow','sk1');
  const speed=[20,23,26,29,32,35,38,42,46,50];
  const attack=[20,22,24,26,28,30,32,34,36,40];
  const frames=[33,32,31,30,30,29,28,27,27,26];
  const rounds=[22,23,24,24,24,25,26,27,27,28];
  for(let i=0;i<10;i++) {
    const selected=setSkillLevelSelection(state,i+1);
    const r=calculate(selected);
    assert.equal(r.summary.measure,'window');
    assert.equal(r.summary.windowDuration,25);
    assert.equal(r.summary.aspd,100+speed[i]);
    assert.equal(r.summary.frames,frames[i]);
    assert.equal(r.summary.attackRounds,rounds[i]);
    near(r.summary.totalDamage,391*(1+attack[i]/100)*rounds[i]);
    assert.equal(r.scenarios.count,2);
    selected.skill.firstHit='immediate';
    assert.equal(calculate(selected).summary.attackRounds,rounds[i]+1);
  }
  const result=calculate(state);
  near(result.summary.totalDamage,15327.2);
  near(result.scenarios.values[0][1],264.9416);
  near(result.scenarios.values[1][1],268.226);
  assert.equal(result.coverage.status,'partial');
  assert.match(result.coverage.reason,/本体/);
  assert.match(result.coverage.reason,/窗口/);
  state.skill.measure='hit';
  near(calculate(state).summary.roundDamage,547.4);
  assert.doesNotMatch(renderSkillCard(state),/data-value="window"[^>]*disabled/);
  const third=setSkillSelection(state,'sk3');
  assert.match(renderSkillCard(third),/data-value="window"[^>]*disabled/);
  third.skill.measure='window';
  assert.equal(calculate(third).summary,null);
});

test('澄闪首轮按独立计数列两种假设；不能当作整段，也不加入本体普攻',()=>{
  const state=pick('char_377_gdglow','sk3');
  state.enemy.resistance=50;
  const r=calculate(state);
  near(r.summary.roundDamage,91.494);
  assert.equal(r.summary.dps,null);
  assert.equal(r.summary.samples,null);
  assert.equal(r.scenarios.body,false);
  near(r.scenarios.normal,91.494);
  near(r.scenarios.blast,1372.41);
  near(r.scenarios.values[0][1],332.12322);
  near(r.scenarios.values[1][1],336.24045);
  const html=renderCoverage(r,state);
  assert.match(html,/332\.1232/);
  assert.match(html,/336\.2405/);
  assert.match(html,/浮游单元/);
  assert.match(html,/不能作为|不计入|仅.*参考/);
  const dist=r.scenarios.firstBlast;
  near(dist[1].probability,0.985*0.03);
  near(dist[2].cumulative,1-0.985*0.97*0.955);
  near(dist[38].chance,0.585);
  assert.equal(dist[39].chance,1);
  near(dist.reduce((sum,x)=>sum+x.probability,0),1);
  assert.throws(()=>firstBlastDistribution({step:0,guaranteed:40}),/概率/);
  state.skill.attackScale=1.1;
  assert.equal(calculate(state).scenarios,undefined);
});

test('澄闪两种模组的自爆倍率与法抗穿透分别替换，首击倍率不乘给自爆',()=>{
  const s=pick('char_377_gdglow','sk3');
  s.enemy.resistance=50;
  for(const [moduleId,potential,initial,blast,pen] of [['mod1',3,0.35,3.75,15],['mod2',6,0.2,3.15,23]]) {
    Object.assign(s.operator,{moduleId,potential,moduleStage:3});
    const r=calculate(s);
    const value=r.facts.baseAttack*1.8*(50+pen)/100;
    near(r.scenarios.normal,value*initial);
    near(r.scenarios.blast,value*blast);
    assert.equal(r.coverage.status,'partial');
    near(r.summary.roundDamage,r.scenarios.normal);
  }
});

test('至简二技能主击和单元各自乘技能倍率，协同次数不明时单列不并加',()=>{
  const state=pick('char_4054_malist','sk2');
  state.enemy.resistance=50;
  const result=calculate(state);
  near(result.summary.roundDamage,810);
  near(result.scenarios.values[0][1],81);
  near(result.scenarios.values[1][1],222.75);
  const detailHtml=renderResultPanel(result,state,adapter);
  assert.match(detailHtml,/浮游单元/);
  assert.match(detailHtml,/81(?:\.0+)?/);
  assert.match(detailHtml,/222\.75/);
  const card=shareCardData({state,result,adapter,versions:{}});
  assert.ok(card.rows.some(([label,value])=>/单元/.test(label) && /222\.75/.test(value)));
  const raw=JSON.parse(Buffer.from(encodeState(state),'base64url'));
  assert.equal(readStoredState(raw).state.skill.hitsPerAttack,2);
  state.skill.measure='window';
  assert.equal(calculate(state).summary,null);
});

test('卡达S1专三零抗仅计本体；单元按新目标成长单列参考',()=>{
  const s=pick('char_328_cammou');
  assert.equal(s.skill.level,10);
  const r=calculate(s),m=r.summary;
  assert.equal(m.measure,'window');
  assert.equal(m.windowDuration,25);
  assert.equal(m.aspd,112);
  assert.equal(m.frames,35);
  assert.equal(m.attackRounds,21);
  assert.equal(m.finalAtk,675);
  near(m.totalDamage,14175);
  near(m.dps,567);
  near(m.roundDamage,675);
  assert.equal(m.drones.referenceOnly,true);
  assert.equal(m.drones.count,1);
  assert.equal(m.drones.locked,false);
  assert.equal(m.drones.initial,20);
  assert.equal(m.drones.step,15);
  assert.equal(m.drones.cap,110);
  near(m.drones.total,13466.25);
  assert.deepEqual(m.drones.stages.map(x=>x.percent),[20,35,50,65,80,95,110]);
  assert.equal(m.drones.stages.at(-1).rounds,15);
  near(m.drones.stages.reduce((sum,x)=>sum+x.damage*x.rounds,0),13466.25);
  assert.deepEqual(m.samples.totals.slice(0,2),[675,1350]);
  near(m.samples.totals.at(-1),14175);
  assert.equal(m.samples.roundDamage,675);
  assert.equal(r.executions.length,1);
  assert.equal(r.executions[0].kind,'primary');
  assert.ok(r.executions.every(row=>row.kind!=='drone'));
  s.skill.windowDuration=0.5;
  const empty=calculate(s);
  assert.equal(empty.summary.totalDamage,0);
  assert.equal(empty.summary.dps,0);
  assert.equal(empty.summary.drones.total,0);
  assert.equal(empty.summary.drones.referenceOnly,true);
  assert.deepEqual(empty.summary.drones.stages,[]);
  assert.deepEqual(empty.summary.samples.totals,[]);
  s.skill.firstHit='immediate';
  const immediate=calculate(s);
  assert.equal(immediate.summary.totalDamage,675);
  near(immediate.summary.drones.total,135);
});

test('双单元不共享攻击次数；外部附伤随本体计入，单元单列参考',()=>{
  const state=pick('char_4013_kjera','sk2');
  state.enemy.resistance=50;
  state.offense.effects=[{type:'extra_arts_onHit_finalAttack',label:'外加',id:'extra',value:100,enabled:true}];
  const result=calculate(state),m=result.summary;
  near(m.finalAtk,354*1.65);
  assert.equal(m.drones.count,2);
  assert.equal(m.drones.locked,true);
  assert.equal(m.drones.referenceOnly,true);
  assert.equal(result.executions[0].id,'primary');
  assert.equal(result.executions[1].kind,'additional');
  assert.deepEqual(result.executions.map(c=>c.expectedCount),[19,19]);
  assert.ok(result.executions.every(c=>c.kind!=='drone'));
  near(m.roundDamage,m.finalAtk*0.5*2);
  near(m.totalDamage,m.finalAtk*0.5*2*19);
  near(m.samples.totals[0],m.finalAtk*0.5*2);
  near(m.samples.totals.at(-1),m.totalDamage);
  near(m.drones.total,m.finalAtk*0.5*m.drones.count*(3.45+13*1.1));
  const detailHtml=renderResultPanel(result,state,adapter);
  assert.match(detailHtml,/浮游单元/);
  assert.ok(detailHtml.includes(fmt(m.drones.total)));
  assert.match(detailHtml,/参考|不计入/);
  const card=shareCardData({state,result,adapter,versions:{}});
  assert.match(card.label,/本体/);
  assert.doesNotMatch(card.label,/浮游单元/);
  assert.equal(card.value,num(m.dps));
  const unitRow=card.rows.find(([label,value])=>/浮游单元/.test(label) && /参考|不计入/.test(`${label} ${value}`));
  assert.ok(unitRow);
  assert.ok(unitRow[1].includes(num(m.drones.total)));
  const extraValue=num(m.finalAtk*0.5*19);
  assert.equal(card.rows.filter(([label,value])=>/附伤/.test(label) && value.includes(extraValue)).length,1);
  state.skill.measure='hit';
  const hitResult=calculate(state),hit=hitResult.summary;
  near(hit.hitDamage,hit.finalAtk*0.5*2);
  near(hit.roundDamage,hit.finalAtk*0.5*2);
  assert.equal(hit.drones.referenceOnly,true);
  near(hit.drones.total,hit.finalAtk*0.2*0.5*hit.drones.count);
  assert.ok(hitResult.executions.every(c=>c.kind!=='drone'));
});

test('浮游参考命中数按单次、零轮与多单元窗口在面板和分享图一致',()=>{
  const checkHits=(result,state,expected)=>{
    const section=dronePanel(result,state);
    const {row}=droneRows(state,result);
    assert.match(section,new RegExp(`估算命中数</span>\\s*<strong>${expected}(?:\\.0+)? 次</strong>`));
    assert.match(row[1],new RegExp(`命中 ${expected}(?:\\.0+)? 次`));
    assert.doesNotMatch(section,/NaN|-\d/);
    assert.doesNotMatch(row[1],/NaN|-\d/);
  };
  const windowState=pick('char_4013_kjera','sk2');
  const windowResult=calculate(windowState);
  assert.equal(windowResult.summary.attackRounds,19);
  assert.equal(windowResult.summary.drones.count,2);
  checkHits(windowResult,windowState,38);

  const singleState=pick('char_4013_kjera','sk2');
  singleState.skill.measure='hit';
  const singleResult=calculate(singleState);
  assert.equal(singleResult.summary.measure,'hit');
  assert.equal(singleResult.summary.drones.count,2);
  checkHits(singleResult,singleState,2);

  const zeroState=pick('char_4013_kjera','sk2');
  zeroState.skill.windowDuration=0.5;
  const zeroResult=calculate(zeroState);
  assert.equal(zeroResult.summary.attackRounds,0);
  assert.equal(zeroResult.summary.drones.total,0);
  checkHits(zeroResult,zeroState,0);
});

test('浮游参考概率阶段优先回退摘要，空总值显示破折号且不改本体',()=>{
  const procState=pick('char_4013_kjera','sk2');
  const base=calculate(procState);
  const withStage=structuredClone(base);
  withStage.summary.proc={name:'摘要天赋',chance:0.5,scale:2};
  withStage.summary.drones.stages[0].proc={name:'阶段天赋',chance:0.25,scale:1.5};
  let section=dronePanel(withStage,procState);
  let rows=droneRows(procState,withStage);
  assert.match(section,/阶段天赋/);
  assert.match(section,/含同一天赋\s*25(?:\.0+)?%/);
  assert.doesNotMatch(section,/含同一天赋\s*50(?:\.0+)?%|摘要天赋/);
  assert.ok(rows.note);
  assert.match(rows.note[1],/天赋概率\s*25(?:\.0+)?%/);
  assert.doesNotMatch(rows.note[1],/天赋概率\s*50(?:\.0+)?%/);

  const fallback=structuredClone(base);
  fallback.summary.proc={name:'摘要天赋',chance:0.5,scale:2};
  for(const stage of fallback.summary.drones.stages) delete stage.proc;
  section=dronePanel(fallback,procState);
  rows=droneRows(procState,fallback);
  assert.match(section,/摘要天赋/);
  assert.match(section,/含同一天赋\s*50(?:\.0+)?%/);
  assert.doesNotMatch(section,/含同一天赋\s*25(?:\.0+)?%|阶段天赋/);
  assert.ok(rows.note);
  assert.match(rows.note[1],/天赋概率\s*50(?:\.0+)?%/);

  const bodyState=pick('char_328_cammou');
  const body=calculate(bodyState);
  const bodyCard=shareCardData({state:bodyState,result:body,adapter,versions:{}});
  const empty=structuredClone(body);
  empty.summary.drones.total=null;
  const emptyPanel=renderResultPanel(empty,bodyState,adapter);
  assert.match(dronePanel(empty,bodyState),/估算合计<\/span>\s*<strong>—<\/strong>/);
  const emptyData=droneRows(bodyState,empty);
  assert.match(emptyData.row[1],/估算合计\s*—/);
  assert.ok(emptyPanel.includes(fmt(body.summary.totalDamage)));
  assert.equal(emptyData.card.label,bodyCard.label);
  assert.equal(emptyData.card.value,bodyCard.value);

  const direct=structuredClone(body);
  direct.summary.drones.total=4321;
  assert.match(dronePanel(direct,bodyState),/估算合计<\/span>\s*<strong>4,321(?:\.0+)?<\/strong>/);
  assert.match(droneRows(bodyState,direct).row[1],/估算合计 4,321(?:\.0+)?/);
});

test('六个驭械术师窗口的本体合计、曲线与时间轴均不含浮游单元',()=>{
  const windows=[
    ['char_328_cammou','sk1','卡达S1'],
    ['char_328_cammou','sk2','卡达S2'],
    ['char_4013_kjera','sk1','耶拉S1'],
    ['char_4013_kjera','sk2','耶拉S2'],
    ['char_4054_malist','sk1','至简S1'],
    ['char_4236_tmslot','sk1','时隙S1'],
  ];
  for(const [id,sk,label] of windows){
    const state=pick(id,sk);
    const result=calculate(state,{withCurve:true});
    const m=result.summary,d=m.drones;
    assert.ok(result.ok,label);
    assert.equal(m.measure,'window',label);
    assert.ok(d,`${label} drones`);
    assert.equal(d.referenceOnly,true,label);
    assert.ok(Number.isInteger(d.count)&&d.count>0,label);
    assert.ok(Array.isArray(d.stages)&&d.stages.length>0,label);
    assert.ok(Number.isFinite(d.total)&&d.total>0,label);
    assert.ok(Number.isFinite(d.initial)&&Number.isFinite(d.step)&&Number.isFinite(d.cap),label);
    assert.equal(typeof d.locked,'boolean',label);
    const body=m.finalDamage*m.hitsPerAttack*m.attackRounds;
    near(m.totalDamage,body);
    near(m.roundDamage,m.finalDamage*m.hitsPerAttack);
    near(m.dps,m.totalDamage/m.windowDuration);
    near(m.primary.value,m.dps);
    near(m.samples.totals[0],m.roundDamage);
    near(m.samples.totals.at(-1),m.totalDamage);
    near(d.total,d.stages.reduce((sum,stage)=>sum+stage.damage*stage.rounds*d.count,0));
    assert.equal(d.stages.reduce((sum,stage)=>sum+stage.rounds,0),m.attackRounds);
    assert.ok(Math.abs(m.totalDamage-d.total)>1e-6,`${label} must not add drones to total`);
    assert.ok(result.executions.length>=1);
    assert.equal(result.executions[0].kind,'primary');
    assert.ok(result.executions.every(row=>row.kind!=='drone'&&row.id!=='drone'&&!/drone/i.test(row.id)&&!/浮游单元/.test(row.name??'')),label);
    const curve=result.resistanceCurve;
    assert.ok(curve,`${label} curve`);
    near(curve.currentY,m.dps);
    near(curve.points.at(-1).y,m.dps*(100-curve.maxX)/100);
    const detailHtml=renderResultPanel(result,state,adapter);
    assert.match(detailHtml,/浮游单元/,label);
    assert.ok(detailHtml.includes(fmt(d.total)),`${label} detail reference value`);
    assert.match(detailHtml,/参考|不计入/,label);
    const card=shareCardData({state,result,adapter,versions:{}});
    assert.match(card.label,/本体/,label);
    assert.equal(card.value,num(m.dps),label);
    const unitRow=card.rows.find(([rowLabel,value])=>/浮游单元/.test(rowLabel)&&/参考|不计入/.test(`${rowLabel} ${value}`));
    assert.ok(unitRow,`${label} share unit reference row`);
    assert.ok(unitRow[1].includes(num(d.total)),`${label} share unit total`);
  }
});

test('X 模组只改变起始比例，Y 模组只改变上限；天赋潜能选择独立',()=>{
  const x=pick('char_4236_tmslot');
  near(calculate(x).summary.finalAtk,385*2.08);
  x.operator.moduleId='mod1';x.operator.potential=5;
  const mx=calculate(x).summary;
  assert.deepEqual(mx.drones.stages.map(r=>r.percent),[35,50,65,80,95,110]);
  near(mx.atkDirectPct,1.16);
  const y=pick('char_328_cammou','sk2');
  y.operator.moduleId='mod1';
  const my=calculate(y).summary;
  assert.equal(my.aspd,118);
  assert.deepEqual(my.drones.stages.map(r=>r.percent),[20,35,50,65,80,95,110,120]);
  const raw=JSON.parse(Buffer.from(encodeState(y),'base64url'));
  const saved=readStoredState(raw);
  near(calculate(saved.state).summary.totalDamage,my.totalDamage);
});

test('长期窗口按本体和独立单元分别限伤，合计只含本体与真实附伤',()=>{
  const plan={facts:{measure:'window',baseAttack:100,windowDuration:2000,firstHit:'immediate',baseInterval:1,
    drones:{initial:20,step:15,cap:110,count:2,locked:true}},hooks:{afterFinalDamage:[{run:n=>Math.min(40,n)}]},
    damageComponents:[{id:'a',name:'a',damageType:'true',trigger:{type:'onAttack'},base:{value:10},duration:2}]};
  const r=evaluatePlan(plan);
  const m=r.summary,d=m.drones;
  assert.equal(d.referenceOnly,true);
  assert.equal(d.count,2);
  assert.deepEqual(d.stages.map(s=>s.percent),[20,35,50,65,80,95,110]);
  assert.deepEqual(d.stages.map(s=>s.rounds),[1,1,1,1,1,1,1994]);
  for(const [index,expected] of [20,35,40,40,40,40,40].entries()) near(d.stages[index].damage,expected);
  assert.equal(m.finalDamage,40);
  assert.equal(m.hitDamage,40);
  assert.equal(m.roundDamage,50);
  assert.equal(m.totalDamage,2000*40+2*10);
  near(m.dps,m.totalDamage/2000);
  near(m.samples.totals[0],50);
  near(m.samples.totals.at(-1),m.totalDamage);
  assert.equal(m.samples.times.length,1200);
  near(d.total,2*(20+35+1998*40));
  assert.equal(r.executions[0].id,'primary');
  assert.equal(r.executions[0].singleDamage,40);
  assert.equal(r.executions[1].id,'a');
  assert.equal(r.executions[1].singleDamage,10);
  assert.ok(r.executions.every(row=>row.kind!=='drone'));
  plan.facts.drones.step=0;
  assert.throws(()=>evaluatePlan(plan),/浮游单元/);
  assert.equal(calculate(pick('char_377_gdglow','sk3')).summary.totalDamage,null);
  const body=calculate(pick('char_1038_whitw2','sk3'));
  assert.equal(body.summary.measure,'window');
  assert.equal(body.summary.windowDuration,40);
  assert.equal(body.summary.attackRounds,30);
  assert.equal(body.summary.drones,undefined);
  assert.deepEqual(body.executions.map(row=>row.id),['primary']);
  near(body.summary.roundDamage,body.facts.baseAttack*1.8);
  near(body.summary.totalDamage,body.facts.baseAttack*1.8*30);
});
