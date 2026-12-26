import { calculationSteps } from '../../../src/runtime/engine/calculator.js';
import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,setOperatorSelection,setSkillSelection,setSkillLevelSelection} from '../../../src/runtime/state/defaults.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {standardAdapter as adapter} from '../../../src/runtime/adapters/standard.js';
import {renderQuickCard,renderSkillCard} from '../../../src/runtime/ui/controls.js';
import {renderResultPanel} from '../../../src/runtime/ui/results.js';
import {shareCardData} from '../../../src/runtime/ui/share-image.js';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';
import { getOperatorById } from '../../../src/runtime/data/prts-dataset.js';

const pick=(id,sk='sk2')=>setSkillSelection(setOperatorSelection(createInitialState(),id),sk);
const payload=s=>JSON.parse(Buffer.from(encodeState(s),'base64url'));
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,`${x} != ${y}`);
for(const [id,label,value,expected] of [
  ['char_164_nightm','实际移动距离',1.25,1500],
  ['char_4202_haruka','实际治疗量',600,600*2*0.6],
]) test(`${label}输入、零值、隔离和分享`,()=>{
  const s=pick(id);
  const empty=calculate(s);
  assert.equal(empty.coverage.status,'input');
  assert.equal(empty.summary,null);
  assert.match(renderQuickCard(s,adapter,empty),/data-bind="skill.basisValue" value=""/);
  assert.ok(renderSkillCard(s,{}).includes(label));
  Object.assign(s.enemy,{defense:300,resistance:40});
  s.moduleOverrides.offense={effects:[{type:'attack',mode:'directPct',value:5,source:'外部'}]};
  for(const bad of [-1,null,'100',Infinity,NaN,10000001]) {
    s.skill.basisValue=bad;
    assert.equal(calculate(s,{manual:true}).summary,null);
  }
  s.skill.basisValue=0;
  assert.equal(calculate(s).summary.finalDamage,0);
  assert.equal(readStoredState(payload(s)).state.skill.basisValue,0);
  s.skill.basisValue=value;
  const r=calculate(s);
  near(r.summary.finalDamage,expected);
  assert.ok(calculationSteps(r).find(t=>t.id==='basic').symbolic.includes(label));
  assert.ok(renderResultPanel(r,s,adapter).includes(label));
  assert.ok(shareCardData({state:s,result:r,adapter,versions:{}}).loadout.includes(label));
  assert.equal(setSkillLevelSelection(s,1).skill.basisValue,value);
  assert.equal(setSkillSelection(s,'sk1').skill.basisValue,undefined);
  const raw=payload(s);
  assert.equal(readStoredState(raw).state.skill.basisValue,value);
});

test('泡泡开技前防御力默认取干员面板，手填值仍可覆盖并随选择更新',()=>{
  const s=pick('char_381_bubble','sk2');
  const panel=calculate(s);
  assert.equal(panel.coverage.status,'partial');
  assert.match(panel.coverage.reason,/开技前防御力：720（按当前干员面板自动计算）/);
  assert.match(renderQuickCard(s,adapter,panel),/按面板条件计算/);
  assert.match(renderQuickCard(s,adapter,panel),/data-bind="skill\.basisValue" value="720"/);
  assert.ok(renderSkillCard(s,{}).includes('开技前防御力'));
  Object.assign(s.enemy,{defense:300,resistance:40});
  near(calculate(s).summary.finalDamage,720*2.2*0.5-300);
  s.operator.potential=4;
  near(calculate(s).summary.finalDamage,745*2.2*0.5-300);
  const bubble=getOperatorById('char_381_bubble');
  s.operator.moduleId=bubble.modules.find(module=>module.type==='PRO-X').id;
  s.operator.moduleStage=3;
  near(calculate(s).summary.finalDamage,810*2.2*0.5-300);
  s.skill.basisValue=600;
  near(calculate(s).summary.finalDamage,600*2.2*0.5-300);
  assert.equal(readStoredState(payload(s)).state.skill.basisValue,600);
  s.skill.basisValue=0;
  assert.equal(calculate(s).summary.finalDamage,0);
  for(const bad of [-1,null,'100',Infinity,NaN,10000001]) {
    s.skill.basisValue=bad;
    if(bad===null) {
      near(calculate(s).summary.finalDamage,810*2.2*0.5-300);
    } else {
      assert.equal(calculate(s,{manual:true}).summary,null);
    }
  }
});

test('澄闪分开本体与单元',()=>{
  for(const [sk,expected] of [['sk1',355.81],['sk2',406.64],['sk3',91.494]]) {
    const s=pick('char_377_gdglow',sk);
    s.enemy.resistance=50;
    const r=calculate(s);
    near(r.summary.roundDamage,expected);
    if(sk==='sk1') near(r.summary.dps,9962.68/25);
    else assert.equal(r.summary.dps,null);
    if(sk==='sk3') {
      s.offense.effects=[{type:'extra_arts_onHit_finalAttack',id:'extra',label:'附伤',value:100,enabled:true}];
      const unit=calculate(s);
      near(unit.summary.roundDamage,expected);
      const card=shareCardData({state:s,result:unit,adapter,versions:{}});
      assert.match(card.label,/持续技能 · 技能 DPS/);
      assert.match(card.risk,/浮游单元/);
      s.skill.hitsPerAttack=3;
      assert.equal(calculate(s).summary,null);
    }
  }
});

test('技能100%主击不是缺失倍率，也不乘元素损伤',()=>{
  for(const [id,level] of [['char_4102_threye',7],['char_487_bobb',1]]) {
    const s=setSkillLevelSelection(pick(id,'sk1'),level);s.enemy.resistance=30;
    const r=calculate(s);
    near(r.summary.roundDamage,r.facts.baseAttack*(id==='char_4102_threye'?1.06:1)*0.7);
  }
});
