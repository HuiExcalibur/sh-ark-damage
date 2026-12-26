import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,setOperatorSelection,setSkillSelection,setSkillLevelSelection,normalizeState} from '../../../src/runtime/state/defaults.js';
import {SKILL_RULES,ZERO_RULES} from '../../../src/runtime/data/skill-rules.generated.js';
import {SKILL_COVERAGE_DATA} from '../../../src/runtime/mechanics/special-cases.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {standardAdapter as adapter} from '../../../src/runtime/adapters/standard.js';
import {renderQuickCard,renderSkillCard} from '../../../src/runtime/ui/controls.js';
import {makePin} from '../../../src/runtime/ui/workbench.js';
import {shareCardData} from '../../../src/runtime/ui/share-image.js';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';
const pick=(id,sk)=>setSkillSelection(setOperatorSelection(createInitialState(),id),sk);
const payload=s=>JSON.parse(Buffer.from(encodeState(s),'base64url'));
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,`${x} != ${y}`);

test('独立面板空值不退回干员面板，快速卡和高级卡都提供输入框',()=>{
  for(const [id,rule] of SKILL_RULES) {
    if(!rule.subject) continue;
    const s=pick(...id.split(':'));
    const r=calculate(s);
    assert.equal(r.coverage.status,'input');
    assert.equal(r.facts.baseAttack,0);
    const html=renderQuickCard(s,adapter,r);
    assert.match(html,/data-bind="skill.subjectAttack" value=""/);
    assert.doesNotMatch(html,/结果已按此实时计算|quick-module-select/);
    assert.match(renderSkillCard(s,{}),/data-bind="skill.subjectAttack"/);
    for(const bad of [0,-1,Infinity,NaN,undefined,'120',10000001]) {
      s.skill.subjectAttack=bad;
      assert.equal(calculate(s,{manual:true}).summary,null);
      assert.equal(normalizeState(s).skill.subjectAttack,0);
    }
  }
});

test('独立单位不继承干员面板、天赋、攻击增益和附伤，只对选定目标扣抗',()=>{
  for(const [id,key,value] of [
    ['char_476_blkngt','sk2',1000*2.1*0.6],['char_336_folivo','sk2',1000*2.3-200],
    ['char_4198_christ','sk2',1000*1.15*0.6],
  ]) {
    const s=pick(id,key);s.skill.subjectAttack=1000;
    Object.assign(s.enemy,{defense:200,resistance:40});
    s.operator.potential=6;
    s.offense.effects=[{id:'a',label:'附伤',type:'extra_arts_onHit_finalAttack',value:100,enabled:true}];
    s.moduleOverrides.offense={effects:[{type:'attack',mode:'directPct',value:2,source:'外部'}]};
    const r=calculate(s,{adapter});
    assert.equal(r.facts.baseAttack,1000);
    near(r.summary.roundDamage,value);
    assert.equal(r.summary.totalDamage,null);
    assert.match(makePin(s,r,adapter).label,/攻击力 1000/);
    assert.match(shareCardData({state:s,result:r,adapter,versions:{}}).loadout,/独立攻击力/);
    s.skill.measure='window';
    assert.equal(calculate(s,{manual:true}).ok,false);
  }
});

test('低星独立主体可分享，等级切换保留，换技能后不借用之前的数字',()=>{
  const s=pick('char_476_blkngt','sk2');s.skill.subjectAttack=1234.5;
  const raw=payload(s);
  assert.ok(raw.requiredFeatures.includes('subject-v1'));
  assert.equal(readStoredState(raw).state.skill.subjectAttack,1234.5);
  assert.equal(setSkillLevelSelection(s,1).skill.subjectAttack,1234.5);
  assert.equal(setSkillSelection(s,'sk1').skill.subjectAttack,0);
  const low=pick('char_110_deepcl','sk1');
  assert.equal(setSkillSelection(low,'sk2').skill.subjectAttack,undefined);
  const lowRaw=payload(low);
  assert.equal(readStoredState(lowRaw).state.skill.subjectAttack,0);
  raw.skill.subjectAttack=-1;
  assert.ok(readStoredState(raw).error);
});

test('借用持有者面板的陷阱和残影不能使用装置的占位攻击力',()=>{
  for(const [id,sk,type,scale,hits] of [['char_451_robin','sk1','physical',3.5,1],['char_4171_wulfen','sk2','physical',2.5,2]]) {
    const s=pick(id,sk);Object.assign(s.enemy,{defense:200,resistance:40});
    const r=calculate(s);
    assert.equal(r.facts.subject,undefined);
    assert.ok(r.facts.baseAttack>100);
    const raw=r.facts.baseAttack*scale;
    near(r.summary.roundDamage,hits*(type==='arts'?raw*0.6:raw-200));
  }
});

test('X1 独立实体迁入 nonBody：本体零伤且无独立面板输入',()=>{
  const reason=SKILL_COVERAGE_DATA.zeroReasons.nonBody;
  assert.equal(typeof reason,'string');
  assert.match(reason,/非本体/);
  const targets = [
    ["char_003_kalts","sk2","凯尔希","指令：战术协同"],
    ["char_003_kalts","sk3","凯尔希","指令：熔毁"],
    ["char_1033_swire2","sk2","琳琅诗怀雅","“见面礼”"],
    ["char_427_vigil","sk2","伺夜","领袖的馈赠"],
  ];
  for(const [operatorId,skillId,operatorName,skillName] of targets) {
    const key=operatorId+':'+skillId;
    const label=operatorName+' '+skillName+' ('+key+')';
    assert.equal(SKILL_RULES.has(key),false,label+' 不应保留伤害规则');
    const zero=ZERO_RULES.get(key);
    assert.ok(zero,label+' 缺少零伤规则');
    assert.equal(zero.kind,'nonBody',label);
    assert.equal(zero.name,skillName,label);
    const initial=pick(operatorId,skillId);
    assert.equal(Object.hasOwn(initial.skill,'subjectAttack'),false,label+' 不应生成面板输入');
    for(let level=1;level<=zero.levels;level++) {
      const state=setSkillLevelSelection(initial,level);
      assert.equal(Object.hasOwn(state.skill,'subjectAttack'),false,label+' Lv'+level);
      assert.doesNotMatch(renderSkillCard(state,{}),/skill\.subjectAttack/,label+' Lv'+level);
      const result=calculate(state);
      assert.equal(result.ok,false,label+' Lv'+level);
      assert.equal(result.coverage.status,'zero',label+' Lv'+level);
      assert.equal(result.coverage.label,'直接伤害 0',label+' Lv'+level);
      assert.equal(result.summary,null,label+' Lv'+level);
      assert.deepEqual(result.executions,[],label+' Lv'+level);
      assert.equal(result.coverage.reason,reason,label+' Lv'+level);
      assert.ok(result.coverage.evidenceIds.includes('prts:'+zero.revision+':'+key+':'+level+':nonBody'),label+' Lv'+level+' 缺少零伤依据');
    }
    const initialResult=calculate(initial);
    assert.doesNotMatch(renderQuickCard(initial,adapter,initialResult),/skill\.subjectAttack/,label);
  }
});

test('X2 独立实体迁入 nonBody：本体零伤且无独立面板输入',()=>{
  const reason=SKILL_COVERAGE_DATA.zeroReasons.nonBody;
  assert.equal(typeof reason,'string');
  assert.match(reason,/非本体/);
  const targets = [
    ["char_113_cqbw","sk2","W","惊吓盒子"],
    ["char_4048_doroth","sk1","多萝西","危险目标清除"],
    ["char_4048_doroth","sk2","多萝西","流沙区域生成"],
    ["char_4048_doroth","sk3","多萝西","高速共振排障"],
    ["char_4046_ebnhlz","sk2","黑键","荒芜回响"],
  ];
  for(const [operatorId,skillId,operatorName,skillName] of targets) {
    const key=operatorId+':'+skillId;
    const label=operatorName+' '+skillName+' ('+key+')';
    assert.equal(SKILL_RULES.has(key),false,label+' 不应保留伤害规则');
    const zero=ZERO_RULES.get(key);
    assert.ok(zero,label+' 缺少零伤规则');
    assert.equal(zero.kind,'nonBody',label);
    assert.equal(zero.name,skillName,label);
    const initial=pick(operatorId,skillId);
    assert.equal(Object.hasOwn(initial.skill,'subjectAttack'),false,label+' 不应生成面板输入');
    for(let level=1;level<=zero.levels;level++) {
      const state=setSkillLevelSelection(initial,level);
      assert.equal(Object.hasOwn(state.skill,'subjectAttack'),false,label+' Lv'+level);
      assert.doesNotMatch(renderSkillCard(state,{}),/skill\.subjectAttack/,label+' Lv'+level);
      const result=calculate(state);
      assert.equal(result.ok,false,label+' Lv'+level);
      assert.equal(result.coverage.status,'zero',label+' Lv'+level);
      assert.equal(result.coverage.label,'直接伤害 0',label+' Lv'+level);
      assert.equal(result.summary,null,label+' Lv'+level);
      assert.deepEqual(result.executions,[],label+' Lv'+level);
      assert.equal(result.coverage.reason,reason,label+' Lv'+level);
      assert.ok(result.coverage.evidenceIds.includes('prts:'+zero.revision+':'+key+':'+level+':nonBody'),label+' Lv'+level+' 缺少零伤依据');
    }
    const initialResult=calculate(initial);
    assert.doesNotMatch(renderQuickCard(initial,adapter,initialResult),/skill\.subjectAttack/,label);
  }
});

test('X3 独立实体迁入 nonBody：本体零伤且无独立面板输入',()=>{
  const reason=SKILL_COVERAGE_DATA.zeroReasons.nonBody;
  assert.equal(typeof reason,'string');
  assert.match(reason,/非本体/);
  const targets = [
    ["char_2027_wang","sk1","望","取势"],
    ["char_2027_wang","sk2","望","连星"],
    ["char_4217_makoto","sk1","结城理","俄耳甫斯的竖琴"],
    ["char_4217_makoto","sk2","结城理","塔纳托斯的囚锁"],
    ["char_4217_makoto","sk3","结城理","开辟明日的剑刃"],
  ];
  for(const [operatorId,skillId,operatorName,skillName] of targets) {
    const key=operatorId+':'+skillId;
    const label=operatorName+' '+skillName+' ('+key+')';
    assert.equal(SKILL_RULES.has(key),false,label+' 不应保留伤害规则');
    const zero=ZERO_RULES.get(key);
    assert.ok(zero,label+' 缺少零伤规则');
    assert.equal(zero.kind,'nonBody',label);
    assert.equal(zero.name,skillName,label);
    const initial=pick(operatorId,skillId);
    assert.equal(Object.hasOwn(initial.skill,'subjectAttack'),false,label+' 不应生成面板输入');
    for(let level=1;level<=zero.levels;level++) {
      const state=setSkillLevelSelection(initial,level);
      assert.equal(Object.hasOwn(state.skill,'subjectAttack'),false,label+' Lv'+level);
      assert.doesNotMatch(renderSkillCard(state,{}),/skill\.subjectAttack/,label+' Lv'+level);
      const result=calculate(state);
      assert.equal(result.ok,false,label+' Lv'+level);
      assert.equal(result.coverage.status,'zero',label+' Lv'+level);
      assert.equal(result.coverage.label,'直接伤害 0',label+' Lv'+level);
      assert.equal(result.summary,null,label+' Lv'+level);
      assert.deepEqual(result.executions,[],label+' Lv'+level);
      assert.equal(result.coverage.reason,reason,label+' Lv'+level);
      assert.ok(result.coverage.evidenceIds.includes('prts:'+zero.revision+':'+key+':'+level+':nonBody'),label+' Lv'+level+' 缺少零伤依据');
    }
    const initialResult=calculate(initial);
    assert.doesNotMatch(renderQuickCard(initial,adapter,initialResult),/skill\.subjectAttack/,label);
  }
});
