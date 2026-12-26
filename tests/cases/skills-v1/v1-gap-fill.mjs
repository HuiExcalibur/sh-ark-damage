import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,setOperatorSelection,setSkillSelection,setSkillLevelSelection,setPotentialSelection,setModuleSelection,setModuleStageSelection} from '../../../src/runtime/state/defaults.js';
import {getOperatorById,getSkill} from '../../../src/runtime/data/prts-dataset.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';

const near=(a,b,msg='')=>assert.ok(Math.abs(a-b)<1e-6,`${msg}${a} != ${b}`);
const pick=(id,sk)=>{let s=setSkillSelection(setOperatorSelection(createInitialState(),id),sk);return setSkillLevelSelection(s,10);};
const withBuild=(id,sk,moduleId='none',stage=3,potential=1)=>{let s=pick(id,sk);s=setPotentialSelection(s,potential);s=setModuleSelection(s,moduleId);s=setModuleStageSelection(s,stage);return s;};

test('常驻天赋接入：银灰、艾雅法拉、早露、斯卡蒂与佩佩逐项核对',()=>{
  let s=withBuild('char_172_svrash','sk3','mod1');
  Object.assign(s.enemy,{defense:800,resistance:30});
  let r=calculate(s);
  near(r.summary.finalAtk,833*3.25,'银灰X3最终攻击');
  near(r.summary.finalDamage,833*3.25-800,'银灰X3物理主击');
  near(r.summary.roundDamage,(833*3.25-800)+833*3.25*0.1*0.7,'银灰X3物理+法术');
  assert.deepEqual(r.executions.map(x=>x.damageType),['physical','arts']);
  near(r.executions[0].singleDamage,1907.25,'银灰物理分量');
  near(r.executions[1].singleDamage,189.5075,'银灰法术分量');
  s=withBuild('char_180_amgoat','sk3','mod1');
  Object.assign(s.enemy,{defense:800,resistance:50});
  r=calculate(s);
  near(r.summary.finalAtk,800*2.52,'艾雅法拉X3最终攻击');
  assert.equal(r.summary.effectiveRes,40);
  near(r.summary.finalDamage,800*2.52*0.6,'艾雅法拉X3抗后');
  s=withBuild('char_180_amgoat','sk3');
  Object.assign(s.enemy,{defense:0,resistance:0});
  near(calculate(s).summary.finalDamage,735*2.44,'艾雅法拉无模组DPH');
  s=withBuild('char_197_poca','sk2','mod1');
  Object.assign(s.enemy,{defense:800,resistance:30});
  near(calculate(s).summary.finalDamage,1232*1.98-800,'早露X3学生楷模');
  s=withBuild('char_263_skadi','sk3');
  near(calculate(s).summary.finalAtk,1095*2.44,'斯卡蒂深海掠食者');
  s=withBuild('char_4058_pepe','sk1');
  let pepe=calculate(s);
  assert.equal(pepe.facts.baseAttack,1360);
  near(pepe.summary.finalAtk,1360*(1+0.16+s.skill.selfAtkPct/100),'佩佩弥漫莲香');
  s=setPotentialSelection(s,3);
  near(calculate(s).summary.finalAtk,1360*(1+0.20+s.skill.selfAtkPct/100),'佩佩三潜');
});

test('安洁莉娜只取全场基础攻速；假日威龙陈分模组档',()=>{
  const ag=withBuild('char_291_aglina','sk3','mod1');
  let m=calculate(ag).summary;
  assert.equal(m.aspd,113);
  assert.equal(m.frames,50);
  m=calculate(setPotentialSelection(ag,6)).summary;
  assert.equal(m.aspd,114);
  assert.equal(m.frames,50);
  let chen=withBuild('char_1013_chen2','sk3','mod2',2);
  assert.equal(calculate(chen).summary.aspd,108);
  near(calculate(chen).summary.finalAtk,933*2.10,'陈Y2');
  chen=withBuild('char_1013_chen2','sk3','mod2',3);
  assert.equal(calculate(chen).summary.aspd,120);
  near(calculate(chen).summary.finalAtk,953*2.28,'陈Y3技能期水地形');
});

test('山二技能、灰喉与黑按天赋概率取期望，不把期望当保底',()=>{
  let s=withBuild('char_264_f12yin','sk2','mod2');
  Object.assign(s.enemy,{defense:800,resistance:30});
  let r=calculate(s).summary;
  const normal=Math.max(1245.6-800,1245.6*0.05),active=Math.max(1245.6*1.7-800,1245.6*1.7*0.05);
  near(r.finalDamage,0.25*active+0.75*normal,'山二技能Y3期望');
  assert.equal(r.proc.chance,0.25);assert.equal(r.proc.scale,1.7);
  s=pick('char_367_swllow','sk2');Object.assign(s.enemy,{defense:800,resistance:30});
  r=calculate(s).summary;
  const gNormal=Math.max(588*1.4-800,588*1.4*0.05),gActive=Math.max(588*1.4*1.5-800,588*1.4*1.5*0.05);
  near(r.finalDamage,0.15*gActive+0.85*gNormal,'灰喉二技能期望');
  near(r.roundDamage,3*r.finalDamage,'灰喉三发合计');
  for(const [sk,chance] of [['sk1',.8],['sk2',.5],['sk3',1]]){
    s=pick('char_340_shwaz',sk);Object.assign(s.enemy,{defense:300,resistance:30});
    r=calculate(s).summary;
    assert.equal(r.proc.chance,chance,sk);
    assert.equal(r.proc.scale,1.6,sk);
    const scaled=r.finalAtk*r.attackScale;
    near(r.finalDamage,(1-chance)*Math.max(scaled-300,scaled*0.05)+chance*Math.max(scaled*1.6-300,scaled*1.6*0.05),sk);
  }
});

test('杜宾二技能不计新人教官加攻与放大；帕拉斯满生命生效',()=>{
  let s=pick('char_130_doberm','sk2');
  near(calculate(s).summary.finalAtk,632*(1+0.80),'杜宾满级');
  s=setSkillLevelSelection(s,1);
  near(calculate(s).summary.finalAtk,632*(1+0.30),'杜宾一级');
  s=setPotentialSelection(setSkillLevelSelection(s,10),5);
  near(calculate(s).summary.finalAtk,632*(1+0.80),'杜宾五潜');
  for(const [moduleId,stage,expected] of [['none',1,25],['mod1',1,25],['mod1',2,27],['mod1',3,30]]){
    s=withBuild('char_485_pallas','sk1',moduleId,stage);
    const r=calculate(s);
    near(r.summary.finalAtk,r.facts.baseAttack*(1+expected/100),`帕拉斯 ${moduleId}/${stage}`);
  }
});

test('水月额外法伤与薇薇安娜法伤天赋计入，但不声称补完其余机制',()=>{
  let s=withBuild('char_437_mizuki','sk3','mod1');
  Object.assign(s.enemy,{defense:800,resistance:30});
  let r=calculate(s);
  near(r.summary.finalAtk,2662.5);
  near(r.summary.roundDamage,(2662.5-800)+2662.5*0.6*0.7,'水月X3单轮');
  assert.ok(r.executions.some(c=>c.name.includes('创伤性癔症')));
  assert.doesNotMatch(r.coverage.missing.join(''),/未计天赋额外法伤/);
  s=withBuild('char_4098_vvana','sk3');
  r=calculate(s);
  assert.equal(r.summary.damageScale,1.08);
  assert.equal(calculate(setPotentialSelection(s,5)).summary.damageScale,1.09);
  assert.match(calculate(s).coverage.missing.join(''),/不计后续三连击、精英翻倍/);
});

test('五个额外伤害段逐档按原文倍率核对，斥罪继承蓄力倍率',()=>{
  const yato=getOperatorById('char_1029_yato2');
  for(const level of getSkill(yato,'sk2').levels){
    const state=pick('char_1029_yato2','sk2');
    state.skill=setSkillLevelSelection(state,level.level).skill;
    Object.assign(state.enemy,{defense:300,resistance:30});
    const m=calculate(state).summary;
    const mult=Number(level.desc.match(/第一天赋效果提升至([\d.]+)倍/)[1]);
    const scale=Number(level.desc.match(/攻击力提升至(\d+)%/)[1])/100;
    const atk=655*1.13;
    near(m.finalDamage,Math.max(atk*scale-300,atk*scale*0.05),`夜刀Lv${level.level}主击`);
    near(m.roundDamage,16*(Math.max(atk*scale-300,atk*scale*0.05)+atk*0.2*mult*0.7),`夜刀Lv${level.level}合计`);
    assert.equal(m.singleCast,true);
  }
  const vulpis=getOperatorById('char_4026_vulpis');
  for(const level of getSkill(vulpis,'sk1').levels){
    const state=setSkillLevelSelection(pick('char_4026_vulpis','sk1'),level.level);
    Object.assign(state.enemy,{defense:300,resistance:30});
    const m=calculate(state).summary;
    const extra=Number(level.desc.match(/额外造成攻击力(\d+)%的法术伤害/)[1])/100;
    near(m.roundDamage,Math.max(622-300,622*0.05)+622*extra*0.7,`忍冬Lv${level.level}`);
  }
  const judge=getOperatorById('char_4065_judge');
  for(const level of getSkill(judge,'sk1').levels){
    const state=setSkillLevelSelection(pick('char_4065_judge','sk1'),level.level);
    Object.assign(state.enemy,{defense:300,resistance:30});
    const m=calculate(state).summary;
    const extra=Number(level.desc.match(/额外造成相当于攻击力(\d+)%的法术伤害/)[1])/100;
    const charged=Number(level.desc.match(/攻击时攻击力提升至(\d+)%/)[1])/100;
    near(m.roundDamage,Math.max(916*charged-300,916*charged*0.05)+916*charged*extra*0.7,`斥罪Lv${level.level}`);
  }
  const ifrit=getOperatorById('char_134_ifrit');
  for(const level of getSkill(ifrit,'sk2').levels){
    const state=setSkillLevelSelection(pick('char_134_ifrit','sk2'),level.level);
    Object.assign(state.enemy,{defense:300,resistance:30});
    const m=calculate(state).summary;
    const main=Number(level.desc.match(/造成相当于攻击力(\d+)%的法术伤害/)[1])/100;
    near(m.roundDamage,980*main*0.7+3*980*0.33*0.7,`伊芙利特Lv${level.level}`);
  }
  const vina=getOperatorById('char_1019_siege2');
  for(const level of getSkill(vina,'sk1').levels){
    const state=setSkillLevelSelection(pick('char_1019_siege2','sk1'),level.level);
    Object.assign(state.enemy,{defense:300,resistance:30});
    const m=calculate(state).summary;
    const extra=Number(level.desc.match(/额外造成相当于攻击力(\d+)%的真实伤害/)[1])/100;
    near(m.roundDamage,745*0.7+745*extra,`维娜Lv${level.level}`);
  }
});

test('新增常驻与模组收益声明分享能力',()=>{
  const silver=withBuild('char_172_svrash','sk3','mod1');
  const raw=JSON.parse(Buffer.from(encodeState(silver),'base64url'));
  for(const feature of ['passives-v2','module-extra-arts-v1','steady-v1','skill-rules-v1']) assert.ok(raw.requiredFeatures.includes(feature),feature);
  const eyja=withBuild('char_180_amgoat','sk3','mod1');
  const rawEyja=JSON.parse(Buffer.from(encodeState(eyja),'base64url'));
  assert.ok(rawEyja.requiredFeatures.includes('passives-v2'));
  assert.ok(rawEyja.requiredFeatures.includes('module-penetration-v1'));
});
