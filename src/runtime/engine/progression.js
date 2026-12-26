import { fmt } from './format.js';
import {
  MAX_CYCLE_SEQUENCE_LENGTH, MAX_HITS_PER_SEGMENT, MAX_PROGRESSION_PARAMETER_VALUE,
  MAX_PROGRESSION_STAGES,
} from './consts/limits.js';
import { validateDirectDamage, withDirectDamage } from './direct-damage.js';
import { FRAME_EPSILON, MAX_TIMELINE_POINTS } from './timing.js';

function validCycleProgression(p) {
  return p && Object.keys(p).length === 2 &&
    Array.isArray(p.hits) && p.hits.length > 0 && p.hits.length <= MAX_CYCLE_SEQUENCE_LENGTH &&
    p.hits.every(n => Number.isInteger(n) && n > 0 && n <= MAX_HITS_PER_SEGMENT);
}

// All attacks in a span share one settled profile. A threshold or an expiring
// component starts a new span, including when its first hit is exactly on expiry.
export function settleProgression(plan, settle) {
  const {progression:p,...facts}=plan.facts;
  const cycle=p?.type==='cycle';
  const integer=n=>Number.isInteger(n) && n>0 && n<=MAX_PROGRESSION_PARAMETER_VALUE;
  if (facts.measure!=='window' || plan.skillSegments?.length || facts.castRounds || facts.drones ||
      !(cycle ? validCycleProgression(p) :
        p && (p.type==='hits' ? integer(p.threshold) && integer(p.after) && p.after<=MAX_HITS_PER_SEGMENT :
          ['aspd','defense'].includes(p.type) && integer(p.step) && integer(p.limit) && Math.ceil(p.limit/p.step)<=MAX_PROGRESSION_STAGES))) {
    throw new TypeError('不支持的命中推进参数');
  }
  const defs=validateDirectDamage(plan.damageComponents??[], { internal: true });
  if (defs.some(item => item.trigger.type === 'explicitCount')) throw new TypeError('分阶段窗口不能自动分配独立触发次数');
  if (cycle && defs.some(item => item.duration !== undefined)) throw new TypeError('固定循环不支持限时附伤');
  const result=settle(plan);
  const m=result;
  const limit=m.windowDuration*m.fps;
  const stages=[];
  const totals=new Map();
  const addRows=(v,first,span)=>{
    const rows=v.components??[{id:'primary',name:'主伤害',damageType:m.damageType,trigger:'onHit',damage:v.finalDamage,count:v.hitsPerAttack,total:v.roundDamage}];
    for(const row of rows) {
      const item=totals.get(row.id)??{id:row.id,name:row.name,damageType:row.damageType,trigger:row.trigger,damage:row.damage,count:0,total:0,activeRounds:0,
        hits:row.hits ?? 1,prob:row.prob, triggerCount:0, stages:{ spans:[] }};
      item.stages.spans.push({ first, rounds:span, singleDamage:row.damage, expectedCount:row.count*span, stages:row.stages ?? v.segmentStages });
      item.triggerCount+=(row.triggerCount ?? row.count)*span;
      if(item.damage!==row.damage) item.damage=null;
      item.count+=row.count*span;
      item.total+=row.total*span;
      item.activeRounds+=span;
      totals.set(row.id,item);
    }
  };
  let rounds=0, hits=0, damage=0, frame=0, cycleDamage;
  if (cycle) {
    const length=p.hits.length, frames=m.frames, offset=m.firstHit==='immediate'?0:1;
    rounds=Math.max(0,Math.ceil(limit/frames-FRAME_EPSILON)-offset);
    const full=Math.floor(rounds/length), rest=rounds%length;
    const profiles=new Map();
    for(const count of new Set(p.hits)) {
      const input={facts:{...facts,measure:'hit',hitsPerAttack:count},effects:[...m.effects],hooks:plan.hooks};
      const base=settle(input);
      const child=withDirectDamage(base,{...input,damageComponents:defs},settle);
      profiles.set(count,child);
      m.warnings.push(...child.warnings);
    }
    const phaseProfiles=p.hits.map(c=>profiles.get(c));
    cycleDamage=phaseProfiles.map(v=>v.roundDamage);
    let before=0;
    for(let i=0;i<length;i++) {
      const span=full+(i<rest?1:0), v=phaseProfiles[i];
      if(span) {
        stages.push({first:i+1,cycle:length,rounds:span,startFrame:(i+offset)*frames,frames,hitsPerAttack:p.hits[i],bonus:0,
          defense:v.effectiveDefense,aspd:v.aspd,damageBefore:before,roundDamage:v.roundDamage,totalDamage:v.roundDamage*span,hitCount:span*p.hits[i]});
        addRows(v,i+1,span);
      }
      hits+=span*p.hits[i]; damage+=span*v.roundDamage; before+=v.roundDamage;
    }
    if(rounds) { m.hitDamage=phaseProfiles[0].hitDamage??phaseProfiles[0].finalDamage; m.roundDamage=phaseProfiles[0].roundDamage; }
    else m.hitDamage=m.roundDamage=0;
  } else {
    while(true) {
      const bonus=p.type==='hits'?0:Math.min(rounds*p.step,p.limit);
      const count=p.type==='hits' && hits>=p.threshold?p.after:m.hitsPerAttack;
      const effects=[...result.effects];
      if(bonus) effects.push({type:p.type,mode:p.type==='aspd'?'add':'flatReduce',value:bonus,source:'逐轮偷取'});
      const input={facts:{...facts,measure:'hit',hitsPerAttack:count},effects,hooks:plan.hooks};
      const base=settle(input);
      const interval=base.frames;
      const start=frame+(rounds===0 && m.firstHit==='immediate'?0:interval);
      if(start>=limit-FRAME_EPSILON) break;
      const active=defs.filter(d=>d.duration===undefined || d.duration*m.fps>start+FRAME_EPSILON);
      const end=Math.min(limit,...active.filter(d=>d.duration!==undefined).map(d=>d.duration*m.fps));
      let span=Math.max(1,Math.ceil((end-start)/interval-FRAME_EPSILON));
      if(p.type==='hits' && hits<p.threshold) span=Math.min(span,Math.ceil((p.threshold-hits)/count));
      if(p.type!=='hits' && bonus<p.limit) span=1;
      const child=withDirectDamage(base,{...input,damageComponents:active},settle);
      const v=child;
      if(!rounds) { m.hitDamage=v.hitDamage??v.finalDamage; m.roundDamage=v.roundDamage; }
      result.warnings.push(...child.warnings);
      stages.push({first:rounds+1,rounds:span,startFrame:start,frames:interval,hitsPerAttack:count,bonus,
        defense:v.effectiveDefense,aspd:v.aspd,damageBefore:damage,roundDamage:v.roundDamage});
      addRows(v,rounds+1,span);
      rounds+=span;
      hits+=count*span;
      damage+=span*v.roundDamage;
      frame=start+(span-1)*interval;
    }
  }
  if(!Number.isFinite(damage)) throw new RangeError('分阶段合计超出可计算范围');
  Object.assign(m,{attackRounds:rounds,hitCount:hits,totalDamage:damage,dps:damage/m.windowDuration,stages});
  if(defs.length) result.damageComponents=defs;
  if(totals.size) m.components=[...totals.values()];
  result.warnings=[...new Set(result.warnings)];
  result.timeline={count:rounds,sampled:rounds>MAX_TIMELINE_POINTS,times:[],totals:[],roundDamage:null,duration:m.windowDuration};
  if (cycle) {
    const length=p.hits.length, frames=m.frames, offset=m.firstHit==='immediate'?0:1;
    const prefix=[0];
    for(const value of cycleDamage) prefix.push(prefix.at(-1)+value);
    for(let i=0;i<Math.min(rounds,MAX_TIMELINE_POINTS);i++) {
      const n=rounds>MAX_TIMELINE_POINTS?Math.round(i*(rounds-1)/(MAX_TIMELINE_POINTS-1)):i;
      result.timeline.times.push((n+offset)*frames/m.fps);
      result.timeline.totals.push(Math.floor((n+1)/length)*prefix.at(-1)+prefix[(n+1)%length]);
    }
  } else {
    let index=0;
    for(let i=0;i<Math.min(rounds,MAX_TIMELINE_POINTS);i++) {
      const n=rounds>MAX_TIMELINE_POINTS?Math.round(i*(rounds-1)/(MAX_TIMELINE_POINTS-1)):i;
      while(stages[index].first+stages[index].rounds<=n+1) index++;
      const s=stages[index], offset=n+1-s.first;
      result.timeline.times.push((s.startFrame+offset*s.frames)/m.fps);
      result.timeline.totals.push(s.damageBefore+(offset+1)*s.roundDamage);
    }
  }
  if (!result.detailed) return result;
  result.steps=result.steps.filter(t=>t.id!=='window-summary');
  result.steps.push({id:'progression',title:cycle?'固定循环命中':'命中后推进',stage:'分阶段',
    symbolic:cycle?`按命中循环 [${p.hits.join('、')}] 逐段结算；每段分别扣除防御、触发 5% 保底并结算附伤`:'上方为初始主击；各阶段按新属性重新扣抗并结算附伤',
    expression:stages.map(s=>`${cycle?`循环第 ${s.first} 段`:`第 ${s.first} 轮起`} · 攻速 ${s.aspd} · ${s.frames} 帧 · 有效防御 ${fmt(s.defense)} · 每轮 ${s.hitsPerAttack} 段 · ${s.rounds} 轮 × ${fmt(s.roundDamage)}`).join('\n')||'窗口内无命中',
    value:hits,valueText:String(hits),unit:'主击段数'},
    {id:'window-summary',title:'窗口总伤害 & DPS',stage:'汇总',tone:'result',symbolic:'各阶段总伤之和 ÷ 窗口时长',
      expression:`${fmt(damage)} ÷ ${fmt(m.windowDuration)} 秒 = ${fmt(m.dps)} DPS`,value:damage,valueText:fmt(damage),unit:'总伤害'});
  return result;
}
