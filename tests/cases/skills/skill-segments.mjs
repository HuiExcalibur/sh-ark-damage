import { calculationSteps } from '../../../src/runtime/engine/calculator.js';
import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection } from '../../../src/runtime/state/defaults.js';
import { evaluatePlan } from '../../../src/runtime/engine/calculator.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import { standardAdapter as adapter } from '../../../src/runtime/adapters/standard.js';
import { encodeState, readStoredState } from '../../../src/runtime/application/share.js';
import { shareCardData } from '../../../src/runtime/ui/share-image.js';
import { renderEnemyCard } from '../../../src/runtime/ui/controls.js';
import { renderResultPanel, buildJsonPayload } from '../../../src/runtime/ui/results.js';
import { renderDockMarkup } from '../../../src/runtime/ui/result-dock.js';
import { fmt } from '../../../src/runtime/engine/format.js';
import { getOperatorById } from '../../../src/runtime/data/prts-dataset.js';

const chen = (skill='sk2') => setSkillSelection(setOperatorSelection(createInitialState(),'char_010_chen'),skill);
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('剑雨分两次法伤、崖心真伤、槐琥部署只触发一次',()=>{
  for (const [id,mult,type] of [['char_102_texas',1.7,'arts'],['char_173_slchan',2,'true'],['char_243_waaifu',2.9,'physical']]) {
    const s=setSkillSelection(setOperatorSelection(createInitialState(),id),'sk2');
    Object.assign(s.enemy,{defense:1000,resistance:50});
    const r=calculate(s);
    const base=r.summary.finalAtk*mult;
    near(r.summary.roundDamage,type==='physical'?Math.max(0.05*base,base-1000):base);
    assert.equal(r.summary.measure,'hit');
    const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
    assert.deepEqual(readStoredState(raw).state.skill,s.skill);
    s.skill.measure='window';
    assert.equal(calculate(s).ok,false);
  }
});

test('基础弹药：轮次不等于段数，分别扣抗，分享图和实时结果取整次而非单轮',()=>{
  for (const [id,k,expected] of [
    ['char_363_toddi','sk2',10*((1049*2.4-500)+(1049*0.8-500))],
    ['char_498_inside','sk1',4*(597*2.3-500)],['char_498_inside','sk2',14*(597*2.3-500)],
    ['char_1052_kalts2','sk2',10*510*2.5*3.8],['char_4230_mcnist','sk1',3*5*(573*1.55-500)],
  ]) {
    const state=setSkillSelection(setOperatorSelection(createInitialState(),id),k);
    state.enemy.defense=500;
    const result=calculate(state);
    const m = result.summary;
    near(m.castDamage,expected);
    assert.equal(m.dps,null);
    assert.equal(result.summary.samples,null);
    assert.equal(calculationSteps(result).at(-1).value,m.castDamage);
    assert.ok(renderDockMarkup(result,state).includes(fmt(expected)), '底栏显示整次伤害');
    assert.equal(shareCardData({state,result,adapter,versions:{}}).value,fmt(expected).replace(/\.00$/,''));
    const old=JSON.parse(Buffer.from(encodeState(state),'base64url'));
    assert.deepEqual(readStoredState(old).state.skill,state.skill);
    state.skill.measure='window';
    assert.equal(calculate(state).ok,false);
  }
});

test('弹药按轮、随击和限时附伤分别计次，末段不能触发连锁',()=>{
  const plan={facts:{measure:'hit',singleCast:true,castRounds:3,hitsPerAttack:5,baseAttack:100,baseInterval:1,firstHit:'immediate'},
    skillSegments:[{damageType:'arts',scale:2}],damageComponents:['onHit','onAttack'].map(type=>({id:type,name:type,trigger:{type},damageType:'true',base:{value:10},duration:2}))};
  const { summary: m, executions: mRows } = evaluatePlan(plan);
  assert.deepEqual(mRows.map(c=>c.expectedCount),[15,3,10,2]);
  assert.equal(m.castDamage,2220);
  assert.equal(m.roundDamage,760);
  assert.throws(()=>evaluatePlan({...plan,facts:{...plan.facts,castRounds:-2}}),/轮数/);
});

test('左乐与埃癸斯首组六次、末击独立扣防，逐级对照且不套目标数',()=>{
  for(const [id,sk,atk,scales,finish] of [
    ['char_4121_zuole','sk3',820,[185,195,200,205,210,215,220,225,235,245],null],
    ['char_4218_aigis','sk2',942,[70,80,90,100,110,120,130,140,150,160],[150,170,190,210,230,250,270,280,290,300]],
  ]) {
    const base=setSkillSelection(setOperatorSelection(createInitialState(),id),sk);
    for(const [i,pct] of scales.entries()) {
      const s=setSkillLevelSelection(base,i+1);
      s.enemy.defense=1500;
      const r=calculate(s);
      const hit=mult=>Math.max(atk*mult/100-1500,atk*mult/2000)*(finish?1.1:1);
      assert.equal(r.summary.skillHits,7);
      assert.deepEqual(r.executions.map(c=>c.expectedCount),[6,1]);
      near(r.summary.roundDamage,6*hit(pct)+hit(finish?.[i]??2*pct));
      assert.match(r.executions[1].name,/第 7 段/);
      assert.doesNotMatch(r.coverage.missing.join(''),/倍率候选/);
      const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
      assert.deepEqual(readStoredState(raw).state.skill,s.skill);
    }
    base.skill.measure='window';
    assert.equal(calculate(base).summary,null);
  }
});

test('埃癸斯自身物理增伤按模组与潜能替换，法术手填段不继承',()=>{
  const s=setSkillSelection(setOperatorSelection(createInitialState(),'char_4218_aigis'),'sk2');
  s.offense.effects=['physical','arts'].map(type=>({id:type,enabled:true,label:type,type:`extra_${type}_onHit_finalAttack`,value:100}));
  const r=calculate(s);
  near(r.executions[2].total,942*1.1*6);
  near(r.executions[3].total,942*6);
  assert.deepEqual(shareCardData({state:s,result:r,adapter,versions:{}}).stats[0],['技能段数','7']);
  for(const [stage,potential,factor] of [[1,1,1.1],[1,5,1.12],[2,5,1.15],[3,1,1.15],[3,5,1.17]]) {
    Object.assign(s.operator,{moduleId:'mod1',moduleStage:stage,potential});
    s.skill.damageType='arts';
    const { summary: m, executions: mRows } = calculate(s);
    near(m.finalDamage,m.finalAtk*1.6);
    near(mRows[1].singleDamage,m.finalAtk*3*factor);
  }
});

test('拔刀按备注先法后物；目标数与剑豪普攻不会翻倍', () => {
  const s = chen();
  assert.equal(calculate(s).summary.roundDamage,6930);
  Object.assign(s.enemy,{defense:800,resistance:50});
  const r = calculate(s);
  assert.equal(r.summary.finalAtk,693);
  assert.deepEqual(r.executions.map(c=>[c.damageType,c.total]),[['arts',1732.5],['physical',2665]]);
  assert.equal(r.summary.roundDamage,4397.5);
  assert.equal(calculationSteps(r).at(-1).value,4397.5);
  assert.equal(r.summary.totalDamage,null);
  const enemy = renderEnemyCard(s,{});
  assert.match(enemy,/enemy.defFlatPen/);
  assert.match(enemy,/enemy.resFlatPen/);
  const dock = renderDockMarkup(r,s);
  assert.ok(dock.includes(fmt(4397.5)), '底栏显示一次释放合计数值');
  const panel = renderResultPanel(r,s,adapter);
  assert.ok(panel.includes(fmt(4397.5)) && panel.includes('一次释放合计'));
  const card = shareCardData({state:s,result:r,adapter,versions:{}});
  assert.equal(card.value,fmt(4397.5));
  assert.deepEqual(card.rows.filter(([name])=>name.startsWith('技能第')).map(row=>row[0]),['技能第 1 段','技能第 2 段']);
  assert.equal(buildJsonPayload(r,s).modules.find(m=>m.id==='skill').skillSegments[0].scale,5);
});

test('拔刀独立扣抗、穿透、保底与同名分类型脆弱；手填首段不污染后段', () => {
  const s=chen();
  Object.assign(s.enemy,{defense:800,defFlatPen:100,resistance:50,resFlatPen:10,
    fragile:[{scope:'arts',value:30},{scope:'physical',value:10}],damageReduction:20});
  Object.assign(s.skill,{attackScale:2,flatDamage:100,selfDamageScale:1.5});
  const { summary: m, executions: mRows } = calculate(s);
  near(m.finalDamage,(693*2+100)*0.6*1.5*1.3*0.8);
  near(mRows[1].singleDamage,(3465-700)*1.1*0.8);
  s.enemy.defense=9999;
  assert.ok(calculate(s).executions[1].isMinimum);
  s.skill.measure='window';
  assert.equal(calculate(s).summary,null);
  assert.equal(calculate(s,{manual:true}).executions.length,1);
});

test('异倍率技能段共享外部倍率，逐段限伤；随击和按轮附伤不连锁', () => {
  const plan={facts:{baseAttack:100,measure:'hit',damageType:'arts'},
    effects:[{type:'attackScale',mode:'mult',value:2,primaryOnly:true},{type:'attackScale',mode:'mult',value:1.5}],
    hooks:{afterFinalDamage:[{run:n=>Math.min(n,200)}]},
    skillSegments:[{damageType:'physical',scale:1,hits:2},{damageType:'true',scale:3}],
    damageComponents:['onHit','onDamage','onAttack'].map(type=>({id:type,name:type,trigger:{type},damageType:'true',base:{value:10}}))};
  const { summary: m, executions: mRows } = evaluatePlan(plan);
  assert.deepEqual(mRows.map(c=>c.total),[200,300,200,10,10,10]);
  assert.equal(m.skillDamage,700);
  assert.equal(m.roundDamage,730);
  assert.equal(m.hitDamage,220);
  assert.throws(()=>evaluatePlan({...plan,skillSegments:[{damageType:'arts',scale:-1}]}),/独立段/);
});

test('多伤害类型技能段、天赋组件与模组附伤在敌方卡显示对应抗性输入', () => {
  for (const [operatorId, skillId] of [
    ['char_478_kirara', 'sk1'], ['char_391_rosmon', 'sk1'],
    ['char_1029_yato2', 'sk2'], ['char_4026_vulpis', 'sk1'],
  ]) {
    const state = setSkillSelection(setOperatorSelection(createInitialState(), operatorId), skillId);
    const html = renderEnemyCard(state, {});
    assert.match(html, /enemy\.defense/, `${operatorId}:${skillId} 缺少防御字段`);
    assert.match(html, /enemy\.resistance/, `${operatorId}:${skillId} 缺少法抗字段`);
    assert.match(html, /多种伤害类型/);
  }
  const svrash = getOperatorById('char_172_svrash');
  const state = setOperatorSelection(createInitialState(), svrash.id);
  state.operator.moduleId = svrash.modules.find(module => module.type === 'LOR-X').id;
  state.operator.moduleStage = 3;
  const html = renderEnemyCard(state, {});
  assert.match(html, /enemy\.resistance/);
  assert.match(html, /多种伤害类型/);
});

test('鞘击一次、绝影十次逐段扣防，缺少能力标记时拒绝读取', () => {
  for (const id of ['sk1','sk2','sk3']) {
    const s=chen(id);
    s.enemy.defense=800;
    const r=calculate(s);
    if (id!=='sk2') near(r.summary.roundDamage,(693*3.2-800)*(id==='sk3'?10:1));
    const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
    assert.ok(raw.requiredFeatures.includes('passives-v3'));
    raw.requiredFeatures=[];
    assert.equal(readStoredState(raw).state,null);
    s.skill.measure='window';
    assert.equal(calculate(s).ok,false);
  }
});
