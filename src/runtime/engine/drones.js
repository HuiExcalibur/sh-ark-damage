import {fmt} from './format.js';
import { inheritedByAdditionalDamage } from './inheritance.js';
import { DRONE_BLAST_MAX_ATTEMPTS, DRONE_MAX_COUNT, DRONE_MAX_PERCENT } from './consts/limits.js';

// 当前浮游单元仅结算法术伤害，不扩展其他伤害类型。
const DRONE_DAMAGE_TYPE='arts';

// Each unit starts on the same new target. Repeated capped strikes share a
// profile, but mitigation and per-hit caps always precede multiplication.
export function settleDrones(result,plan,settle,rounds) {
  const {initial,cap,step,count,locked}=result.facts.drones;
  if (![initial,cap,step,count].every(n=>Number.isInteger(n) && n>0) || initial>cap || cap>DRONE_MAX_PERCENT || count>DRONE_MAX_COUNT ||
      plan.skillSegments?.length || result.facts.castRounds || result.hitsPerAttack!==1) {
    throw new TypeError('浮游单元倍率、数量或攻击轮次不支持');
  }
  const shared=result.effects.filter(inheritedByAdditionalDamage);
  const stages=[];
  let total=0;
  for(let i=0;i<rounds;i++) {
    const percent=Math.min(cap,initial+i*step);
    const span=percent===cap?rounds-i:1;
    const child=settle({facts:{...result.facts,damageType:DRONE_DAMAGE_TYPE,measure:'hit',componentId:'drone',unitAttack:true},
      effects:[...shared,{type:'attackScale',mode:'mult',value:percent/100,source:'浮游单元'}],hooks:plan.hooks});
    const m=child;
    stages.push({first:i+1,rounds:span,percent,damage:m.finalDamage,basic:m.basicDamage,minimum:m.isMinimum,beforeHooks:m.damageBeforeHooks,proc:m.proc});
    result.warnings.push(...child.warnings);
    total+=m.finalDamage*count*span;
    if(percent===cap) break;
  }
  result.drones={count,initial,cap,step,locked,stages,total,referenceOnly:true};
  return !result.detailed ? null : {
    id:'drone-growth',stage:'独立估算',title:`${locked?'锁定同一目标':'协同攻击同一目标'} · 独立估算（不计入合计）`,
    symbolic:`同目标同步等假设下的逐轮独立估算，仅供显示，不计入合计；各单元分别从 ${initial}% 起，每轮 +${step} 个百分点，最高 ${cap}%；逐段扣法抗、保底及限伤`,
    expression:stages.map(s=>`第 ${s.first} 轮起 · ${s.percent}% → 基本 ${fmt(s.basic)} → 单段 ${fmt(s.damage)}${s.minimum?'（保底）':''} × ${count} 单元 × ${s.rounds} 轮`).join('\n')||'窗口内无命中',
    value:total,valueText:fmt(total),unit:'独立估算（不计入合计）',
  };
}

// Attempts, not elapsed seconds. No assumptions about returning after a blast.
export function firstBlastDistribution({step,guaranteed}) {
  if(!(Number.isFinite(step) && step>0 && Number.isInteger(guaranteed) && guaranteed>1 && guaranteed<=DRONE_BLAST_MAX_ATTEMPTS && step*(guaranteed-1)<1)) throw new RangeError('自爆概率参数无效');
  let survive=1;
  return Array.from({length:guaranteed},(_,i)=>{
    const attempt=i+1;
    const chance=attempt===guaranteed?1:attempt*step;
    const probability=survive*chance;
    survive*=1-chance;
    return {attempt,chance,probability,cumulative:1-survive};
  });
}

export function droneHitPlan(plan,scale) {
  const {dronePreview:d,...facts}=plan.facts;
  const shared=plan.effects.filter(inheritedByAdditionalDamage);
  return {...plan,damageComponents:[],facts:{...facts,unitAttack:true,componentId:'drone',primaryUnit:'drone',measure:'hit',damageType:DRONE_DAMAGE_TYPE,hitsPerAttack:1},
    effects:[...shared,{type:'attackScale',mode:'mult',source:'浮游单元',value:scale}]};
}

// Conditional values only. No timeline, since re-locking and follow-up timing are unknown.
export function firstDroneScenarios(plan,settle) {
  const d=plan.facts.dronePreview;
  const hit=scale=>settle(droneHitPlan(plan,scale)).summary.finalDamage;
  if (!d.blast) {
    const first=hit(d.scale*d.initial/100);
    const second=hit(d.scale*Math.min(d.initial+d.step,d.cap)/100);
    return {type:'volley',first,second,values:[['若协同一次',first],['若连续协同两次',first+second]]};
  }
  const normal=hit(d.initial/100), blast=hit(d.blast.scale), chance=d.blast.step;
  return {type:'blast',normal,blast,chance,count:d.count,body:d.body,firstBlast:firstBlastDistribution(d.blast),values:[
    ['自爆替代当次攻击',d.count*((1-chance)*normal+chance*blast)],
    ['自爆与当次攻击并存',d.count*(normal+chance*blast)],
  ]};
}
