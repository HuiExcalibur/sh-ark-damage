import { calculationSteps } from '../../../src/runtime/engine/calculator.js';
import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {createInitialState,setOperatorSelection,setSkillSelection} from '../../../src/runtime/state/defaults.js';
import {PRTS_INTRINSICS} from '../../../src/tools/source/prts-intrinsics.js';
import {getOperatorById,computeOperatorPanel} from '../../../src/runtime/data/prts-dataset.js';
import {resolveIntrinsics} from '../../../src/runtime/mechanics/passives.js';
import {buildPassives} from '../../../src/tools/build-passives.mjs';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';

const pick=(id,sk='sk1',moduleId='none')=>{
  const s=setSkillSelection(setOperatorSelection(createInitialState(),id),sk);
  Object.assign(s.enemy,{defense:500,resistance:50});
  s.operator.moduleId=moduleId;
  return s;
};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('攻击者穿透是属性不是目标削减；潜能与指定模组互斥替换',()=>{
  for(const [id,type,gate,bonus,branch,amounts] of [
    ['char_279_excu','defPen',5,15,'RPR-X',[160,190,210]],
    ['char_391_rosmon','defPen',5,15,'BOM-X',[160,190,220]],
    ['char_350_surtr','resPen',5,2,'AFT-X',[20,24,26]],
    ['char_1014_nearl2','defPen',5,3,'DRE-X',[20,25,28]],
    ['char_377_gdglow','resPen',6,3,'FUN-Y',[15,18,20]],
  ]) {
    const op=getOperatorById(id);
    for(const module of [null,...op.modules]) for(const moduleStage of [1,2,3]) for(let potential=1;potential<=6;potential++) {
      const panel=computeOperatorPanel(op,{potential,moduleStage,moduleId:module?.id??'none'});
      const effects=resolveIntrinsics(id,panel).effects.filter(e=>e.type===type);
      const pct=branch==='DRE-X';
      const expected=amounts[module?.type===branch?moduleStage-1:0]+(potential>=gate?bonus:0);
      assert.equal(effects.length,1);
      assert.equal(effects[0].mode,pct?'pct':'flat');
      near(effects[0].value,pct?expected/100:expected);
    }
  }
  const first=calculate(pick('char_377_gdglow','sk3'));
  near(first.summary.roundDamage,first.scenarios.normal);
});

test('送葬人全范围特性与近距离未知分开，双击逐段扣防',()=>{
  for(const [moduleId,atk,scale,def,round] of [['none',785,1.5,340,890],['mod1',837,1.6,290,1094]]) {
    const one=calculate(pick('char_279_excu','sk1',moduleId)).summary;
    near(one.finalDamage,atk*1.7*scale-def);
    const two=calculate(pick('char_279_excu','sk2',moduleId)).summary;
    near(two.roundDamage,round);
    near(two.totalDamage,14*round);
  }
});

test('迷迭香主爆炸与余震逐段穿透，独立法伤只追加一次，限时附伤按主击计数',()=>{
  for(const [moduleId,total,count] of [['none',1115.2,1],['mod1',1546.7,2]]) {
    const { summary: m, executions: mRows } = calculate(pick('char_391_rosmon','sk1',moduleId));
    assert.deepEqual(mRows.map(r=>r.expectedCount),[1,count,1]);
    near(m.roundDamage,total);
    const s=pick('char_391_rosmon','sk2',moduleId);
    s.offense.effects=[{id:'extra',enabled:true,label:'物理附伤',type:'extra_physical_onHit_finalAttack',value:100}];
    const r=calculate(s);
    const { summary: w, executions: wRows } = r;
    const physical=attack=>Math.max(attack-w.effectiveDefense,attack*0.05);
    const round=2*physical(w.finalAtk)+(count+2)*physical(w.finalAtk/2);
    assert.deepEqual(wRows.map(c=>c.expectedCount),[12,12*(count+2),12]);
    near(w.totalDamage,12*round);
    near(r.summary.samples.totals.at(-1),w.totalDamage);
    assert.equal(calculationSteps(r).filter(t=>t.id.endsWith('window-summary')).length,1);
    s.skill.windowDuration=0.1;
    assert.equal(calculate(s).summary.totalDamage,0);
  }
});

test('法抗固定穿透位于百分比削减后；破晓百分比与外部穿透加算',()=>{
  const s=pick('char_350_surtr','sk2');
  Object.assign(s.enemy,{resPctReduce:20,resFlatPen:5});
  const m = calculate(s).summary;
  assert.equal(m.resAfterReduce,40);
  assert.equal(m.effectiveRes,15);
  near(m.finalDamage,772*2.2*1.6*0.85);
  const n=pick('char_1014_nearl2');
  Object.assign(n.enemy,{defPctReduce:20,defFlatPen:50,defPctPen:10});
  near(calculate(n).summary.effectiveDefense,245);
});

test('手填穿透可分享；天赋依据变更停止生成',()=>{
  const s=pick('char_279_excu','sk2');
  s.enemy.defFlatPen=160;
  const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
  const copy=PRTS_INTRINSICS.map(o=>o.name==='史尔特尔'?structuredClone(o):o);
  copy.find(o=>o.name==='史尔特尔').talents[0].note='目标法抗降低';
  assert.throws(()=>buildPassives(copy),/穿透作用范围/);
});
