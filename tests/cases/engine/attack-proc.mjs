import { calculationSteps } from '../../../src/runtime/engine/calculator.js';
import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePlan } from '../../../src/runtime/engine/calculator.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {createInitialState,setOperatorSelection,setSkillSelection,setSkillLevelSelection} from '../../../src/runtime/state/defaults.js';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';
import {shareCardData} from '../../../src/runtime/ui/share-image.js';
import {standardAdapter as adapter} from '../../../src/runtime/adapters/standard.js';
import {renderResultPanel} from '../../../src/runtime/ui/results.js';
import {renderDockMarkup} from '../../../src/runtime/ui/result-dock.js';
import {fmt} from '../../../src/runtime/engine/format.js';

const pick=(id,k)=>setSkillSelection(setOperatorSelection(createInitialState(),id),k);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('独立对照：高防时每个分支先扣防与保底，不能先平均倍率',()=>{
  for(const [id,sk,def,normal,active,chance,round] of [
    ['char_124_kroos','sk1',700,29.75,192.5,0.2,124.6],
    ['char_264_f12yin','sk3',1200,64,822.4,0.75,1265.6],
    ['char_222_bpipe','sk2',1400,67.1,344.6,0.25,272.95],
  ]) {
    const state=pick(id,sk);
    state.enemy.defense=def;
    const result=calculate(state);
    const m = result.summary;
    near(m.proc.normal.damage,normal);
    near(m.proc.active.damage,active);
    near(m.proc.chance,chance);
    near(m.roundDamage,round);
    assert.ok(calculationSteps(result).some(t=>t.id==='attack-proc'));
    assert.match(renderResultPanel(result,state,adapter),/期望/);
    const dock=renderDockMarkup(result,state);
    const dockValue=result.skillOutput?.dps ?? result.skillOutput?.totalDamage ?? m.roundDamage;
    assert.ok(dock.includes(fmt(dockValue)),`底栏主值 ${fmt(dockValue)}`);
    const card=shareCardData({state,result,adapter,versions:{}});
    assert.match(card.label,result.skillOutput?/(持续技能 · 技能 DPS|单次释放 · 本次伤害)/:/期望/);
    assert.doesNotMatch(result.coverage.missing.join(''),/未计入概率攻击|不计天赋概率/);
  }
});

test('技能指定概率替换天赋概率，概率倍数乘潜能版本，模组只取一档',()=>{
  const mountain=pick('char_264_f12yin','sk3');
  Object.assign(mountain.operator,{potential:5,moduleId:'mod2',moduleStage:3});
  for(const [i,p] of [40,42,44,48,50,52,55,60,65,75].entries()) {
    const {proc}=calculate(setSkillLevelSelection(mountain,i+1)).summary;
    near(proc.chance,p/100);
    near(proc.scale,1.75);
  }
  const kestrel=pick('char_4023_rfalcn','sk2');
  kestrel.operator.potential=5;
  near(calculate(kestrel).summary.proc.chance,0.55);
  const bagpipe=pick('char_222_bpipe','sk2');
  Object.assign(bagpipe.operator,{potential:3,moduleId:'mod2',moduleStage:3});
  near(calculate(bagpipe).summary.proc.chance,0.36);
  near(calculate(bagpipe).summary.proc.scale,1.4);
});

test('先做模式单段限伤再求期望，外部附伤不重复乘天赋',()=>{
  const plan={facts:{baseAttack:100,measure:'window',firstHit:'immediate',windowDuration:4,baseInterval:1,
    attackProc:{name:'样例',chance:0.25,scale:2}},hooks:{afterFinalDamage:[{run:n=>Math.min(n,120)}]},
    damageComponents:[{id:'extra',name:'追加',damageType:'arts',base:{ref: 'finalAtk',scale:0.5},trigger:{type:'onHit'}}]};
  const r=evaluatePlan(plan);
  assert.equal(r.summary.finalDamage,105);
  assert.equal(r.executions[1].singleDamage,50);
  assert.deepEqual(r.summary.samples.totals,[155,310,465,620]);
  assert.equal(r.summary.totalDamage,620);
  plan.damageComponents[0].trigger.type='onDamage';
  plan.effects=[{type:'flatDamage',mode:'add',value:-100}];
  const { summary: m, executions: mRows } = evaluatePlan(plan);
  assert.equal(mRows[1].expectedCount,1);
  assert.equal(m.hitDamage,37.5);
  assert.equal(m.totalDamage,150);
  plan.facts.attackProc.chance=1.01;
  assert.throws(()=>evaluatePlan(plan),/概率/);
});

test('分享缺少概率攻击能力声明时拒绝读取',()=>{
  const s=pick('char_124_kroos','sk1');
  s.skill.attackScale=3;s.skill.hitsPerAttack=5;
  const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
  assert.ok(raw.requiredFeatures.includes('attack-proc-v1'));
  raw.requiredFeatures=raw.requiredFeatures.filter(k=>k!=='attack-proc-v1');
  assert.equal(readStoredState(raw).state,null);
});
