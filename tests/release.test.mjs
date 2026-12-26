import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { evidenceAccepted, releaseAccepted, releaseMatrix } from '../src/tools/check-release.mjs';
import { readFile } from 'node:fs/promises';
import { compileZero } from '../src/tools/build-skill-rules.mjs';
import { ZERO_RULES } from '../src/runtime/data/skill-rules.generated.js';
import { createInitialState, createSkillState, setOperatorSelection, setSkillSelection, setTalentInput } from '../src/runtime/state/defaults.js';
import { getOperatorById, getSkill, PRTS_OPERATORS } from '../src/runtime/data/prts-dataset.js';
import { DATASET_VERSION, ENGINE_VERSION } from '../src/runtime/data/versions.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { fixedApproval } from '../src/runtime/mechanics/fixed-approval.js';
import { PRTS_SNAPSHOT } from '../src/runtime/data/active-data.js';
import { renderSkillCard } from '../src/runtime/ui/skill-card.js';
import { esc } from '../src/runtime/ui/html.js';

test('纯辅助名单绑定全部技能原文，攻击型医疗不归零，独立实体归入 nonBody',async()=>{
  const read=async path=>JSON.parse(await readFile(new URL('../'+path,import.meta.url),'utf8'));
  const inventory=(await read('src/tools/source/skill-inventory.json')).rows;
  const approvals=await read('src/tools/zero-approvals.json');
  assert.deepEqual(compileZero(inventory,approvals),ZERO_RULES);
  for (const id of ['char_345_folnic:sk2','char_1052_kalts2:sk2']) assert.ok(!ZERO_RULES.has(id));
  assert.equal(ZERO_RULES.get('char_003_kalts:sk3')?.kind, 'nonBody');
  const first=inventory.find(r=>r.id===approvals[0][0]);
  first.levels[0].source+='造成真实伤害';
  assert.throws(()=>compileZero(inventory,approvals),/零伤依据变更/);
});

test('理论发布门禁接受零伤、部分口径与按提示输入，不要求实机证据',()=>{
  const state=createInitialState();
  const partial=calculate(state);
  assert.equal(partial.coverage.status,'partial');
  assert.equal(releaseAccepted(partial.coverage,state,partial.summary),true);
  assert.equal(releaseAccepted({...partial.coverage,status:'estimate'},state,partial.summary),false);
  assert.equal(releaseAccepted({...partial.coverage,status:'unsupported'},state,partial.summary),false);
  assert.equal(releaseAccepted({...partial.coverage,status:'zero'},state,partial.summary),false);
  assert.equal(releaseAccepted({...partial.coverage,reason:''},state,partial.summary),false);
  assert.equal(releaseAccepted({...partial.coverage,missing:null},state,partial.summary),false);
  assert.equal(releaseAccepted({...partial.coverage,manual:true},state,partial.summary),false);
  assert.equal(releaseAccepted({...partial.coverage,invalid:true},state,partial.summary),false);
  assert.equal(releaseAccepted(partial.coverage,state,{...partial.summary,roundDamage:NaN}),false);
  assert.equal(releaseAccepted(partial.coverage,state,{...partial.summary,roundDamage:-1}),false);

  const zeroState=setSkillSelection(setOperatorSelection(createInitialState(),'char_151_myrtle'),'sk1');
  const zero=calculate(zeroState);
  assert.equal(zero.coverage.status,'zero');
  assert.equal(releaseAccepted(zero.coverage,zeroState,null),true);
  assert.equal(releaseAccepted({...zero.coverage,evidenceIds:[]},zeroState,null),false);
  assert.equal(releaseAccepted(zero.coverage,{...zeroState,skill:{...zeroState.skill,level:1}},null),false);
  assert.equal(releaseAccepted({...zero.coverage,reason:''},zeroState,null),false);

  const op=getOperatorById('char_164_nightm');
  const skill=getSkill(op,'sk2');
  const inputState=createInitialState();
  inputState.operator={id:op.id,potential:1,moduleId:'none',moduleStage:1};
  inputState.skill=createSkillState(op,skill,skill.levels.at(-1));
  const input=calculate(inputState);
  assert.equal(input.coverage.status,'input');
  assert.equal(input.summary,null);
  assert.equal(releaseAccepted(input.coverage,inputState,null),true);
  assert.equal(releaseAccepted({...input.coverage,missing:[]},inputState,null),false);
  inputState.skill.basisValue=1000;
  const entered=calculate(inputState);
  assert.equal(entered.coverage.status,'partial');
  assert.equal(releaseAccepted(entered.coverage,inputState,entered.summary),true);
});

test('实机证据校验保持严格，但只用于独立统计与 verified 状态',()=>{
  const s=createInitialState();
  const m=calculate(s).summary;
  const c={status:'verified',reason:'独立游戏实测样本',missing:[],evidenceIds:['case-1']};
  assert.equal(evidenceAccepted(c,s,m),false);
  assert.equal(releaseAccepted(c,s,m),false);
  // Synthetic fixture only: never add calculated values to the release registry.
  const example={kind:'game',source:'synthetic',reviewer:'fixture',engine:ENGINE_VERSION,dataset:DATASET_VERSION,
    skill:`${s.operator.id}:${s.skill.id}`,level:s.skill.level,revision:getOperatorById(s.operator.id).source.revid,
    ...s.operator,measure:m.measure,fps:m.fps,firstHit:m.firstHit,defense:s.enemy.defense,resistance:s.enemy.resistance,expected:{...m}};
  const registry=new Map([['case-1',example]]);
  assert.equal(evidenceAccepted(c,s,m,registry),true);
  assert.equal(releaseAccepted(c,s,m,registry),true);
  for(const override of [{status:'partial'},{status:'estimate'},{status:'unsupported'},{manual:true},{missing:['漏项']},{status:'zero',evidenceIds:[]}]) {
    assert.equal(evidenceAccepted({...c,...override},s,m,registry),false);
  }
  for(const override of [{kind:'formula'},{engine:'old'},{level:1},{moduleId:'unknown'},{reviewer:''},{source:''},{revision:0},{potential:6},{expected:{...m,hitCount:m.hitCount+1}}]) {
    assert.equal(evidenceAccepted(c,s,m,new Map([['case-1',{...example,...override}]])),false);
  }
  const zero=setSkillSelection(setOperatorSelection(createInitialState(),'char_151_myrtle'),'sk1');
  const r=calculate(zero);
  assert.equal(evidenceAccepted(r.coverage,zero,null),true);
  assert.equal(evidenceAccepted(r.coverage,{...zero,skill:{...zero.skill,level:1}},null),false);
  assert.equal(evidenceAccepted({...r.coverage,evidenceIds:['fake']},zero,null),false);
});

test('固定分段证据边界：从审核声明推导空 DPS 资格，拒绝未批准同构及篡改段/时长/类型/命中，保留手选 hit 与星熊普通/提前关闭',()=>{
  const segments=[['char_4082_qiubai','sk2'],['char_1050_chen3','sk2'],['char_4247_oxi','sk2']];
  for(const [id,skillId] of segments) {
    const key=`${id}:${skillId}`;
    const approval=fixedApproval(id,skillId);
    assert.ok(approval,`${key} 固定分段审核声明缺失`);
    assert.ok(approval.parts.some(part=>part.id==='open'),`${key} 应含开场段`);
    const state=setSkillSelection(setOperatorSelection(createInitialState(),id),skillId);
    const result=calculate(state);
    assert.equal(result.ok,true,`${key} ${result.coverage.reason}`);
    assert.equal(result.coverage.status,'partial',key);
    const summary=result.summary;
    assert.equal(summary.measure,'window',key);
    assert.equal(summary.dps,null,key);
    assert.equal(releaseAccepted(result.coverage,state,summary),true,`${key} 正常分段应通过`);
    assert.equal(releaseAccepted(result.coverage,state,{...summary,dps:0}),false,`${key} 整组 0 DPS 不接受`);
    assert.equal(releaseAccepted(result.coverage,state,{
      ...summary,totalDamage:summary.totalDamage+1,primary:{...summary.primary,value:summary.totalDamage+1},
    }),false,`${key} 损坏分段合计不接受`);
    assert.equal(releaseAccepted(result.coverage,state,{
      ...summary,primary:{...summary.primary,value:summary.totalDamage+1},
    }),false,`${key} 主指标不等于总伤不接受`);
    assert.equal(releaseAccepted(result.coverage,state,{
      ...summary,parts:summary.parts.map((part,index)=>index===0?{...part,totalDamage:part.totalDamage+1}:part),
    }),false,`${key} 分段总伤与合计不符不接受`);
    assert.equal(releaseAccepted(result.coverage,state,{
      ...summary,parts:summary.parts.map(part=>part.id==='open'?{...part,dps:0}:part),
    }),false,`${key} 单次段 DPS 不接受`);
    assert.equal(releaseAccepted(result.coverage,state,{
      ...summary,parts:summary.parts.map(part=>part.id==='window'?{...part,dps:null}:part),
    }),false,`${key} 持续段 DPS 为空不接受`);
    assert.equal(releaseAccepted(result.coverage,state,{
      ...summary,parts:summary.parts.map((part,index)=>index===0?{...part,damageType:part.damageType==='arts'?'physical':'arts'}:part),
    }),false,`${key} 篡改段伤害类型不接受`);
    assert.equal(releaseAccepted(result.coverage,state,{
      ...summary,hitCount:summary.hitCount+1,
      parts:summary.parts.map(part=>part.id==='open'?{...part,hitCount:part.hitCount+1}:part),
    }),false,`${key} 篡改开场段命中不接受`);
    assert.equal(releaseAccepted(result.coverage,state,{
      ...summary,parts:summary.parts.map(part=>part.id==='window'
        ?{...part,duration:part.duration+0.25,dps:part.totalDamage/(part.duration+0.25)}:part),
    }),false,`${key} 篡改窗口时长不接受`);

    const record={kind:'game',source:'synthetic',reviewer:'fixture',engine:ENGINE_VERSION,dataset:DATASET_VERSION,
      skill:key,level:state.skill.level,revision:getOperatorById(id).source.revid,
      ...state.operator,measure:summary.measure,fps:summary.fps,firstHit:summary.firstHit,
      defense:state.enemy.defense,resistance:state.enemy.resistance,expected:{...summary,dps:0}};
    const verified={status:'verified',reason:'合成实测',missing:[],evidenceIds:['seg-forged']};
    const registry=new Map([['seg-forged',record]]);
    assert.equal(evidenceAccepted(verified,state,summary,registry),false,`${key} 合成 0 DPS 证据不能 verified`);
    assert.equal(releaseAccepted(verified,state,summary,registry),false,`${key} 合成 0 DPS 证据不能发布 verified`);

    const hitState={...state,skill:{...state.skill,measure:'hit'}};
    const hit=calculate(hitState);
    assert.equal(hit.ok,true,`${key} 手选 hit`);
    assert.equal(hit.coverage.status,'partial',`${key} 手选 hit 状态`);
    assert.equal(hit.summary.measure,'hit',`${key} 手选 hit measure`);
    assert.equal(releaseAccepted(hit.coverage,hitState,hit.summary),true,`${key} 手选 hit 旧有限值规则`);
    assert.equal(releaseAccepted(hit.coverage,hitState,{...hit.summary,finalDamage:NaN}),false,`${key} 手选 hit 非有限仍拒绝`);
  }
  const qiubai=setSkillSelection(setOperatorSelection(createInitialState(),'char_4082_qiubai'),'sk2');
  const full=calculate(qiubai);
  assert.deepEqual(full.summary.parts.map(part=>part.id),['open','window','end'],'默认窗口含收尾段');
  const shortState={...qiubai,skill:{...qiubai.skill,windowDuration:3}};
  const short=calculate(shortState);
  assert.equal(short.coverage.status,'partial','缩短窗口状态');
  assert.deepEqual(short.summary.parts.map(part=>part.id),['open','window'],'缩短窗口末段不出现');
  assert.equal(releaseAccepted(short.coverage,shortState,short.summary),true,'缩短窗口仍通过发布校验');
  const forgedEnd={...short.summary.parts[0],id:'end',name:'收尾物击',damageType:'physical',
    duration:0,attackRounds:1,hitCount:1,totalDamage:0,dps:null};
  assert.equal(releaseAccepted(short.coverage,shortState,{
    ...short.summary,parts:[...short.summary.parts,forgedEnd],
  }),false,'缩短窗口伪造收尾段不接受');

  const naturalState=setSkillSelection(setOperatorSelection(createInitialState(),'char_1044_hsgma2'),'sk3');
  const natural=calculate(naturalState);
  assert.equal(natural.ok,true,'星熊自然结束');
  assert.equal(natural.summary.measure,'window','星熊自然结束窗口');
  assert.ok(Number.isFinite(natural.summary.dps),'星熊自然结束有限 DPS');
  assert.equal(releaseAccepted(natural.coverage,naturalState,natural.summary),true,'星熊自然结束普通窗口通过');
  assert.equal(releaseAccepted(natural.coverage,naturalState,{...natural.summary,dps:null}),false,'星熊自然结束不可空 DPS');
  const closeKey='char_1044_hsgma2:skill:sk3:closeAt';
  const earlyState=setTalentInput(naturalState,closeKey,8);
  const early=calculate(earlyState);
  assert.equal(early.ok,true,'星熊提前关闭');
  assert.equal(early.summary.measure,'window','星熊提前关闭窗口');
  assert.ok(Number.isFinite(early.summary.dps),'星熊提前关闭有限 DPS');
  assert.equal(releaseAccepted(early.coverage,earlyState,early.summary),true,'星熊提前关闭普通窗口通过');
  assert.equal(releaseAccepted(early.coverage,earlyState,{...early.summary,dps:null}),false,'星熊提前关闭不可空 DPS');
  assert.equal(fixedApproval('char_1044_hsgma2','sk3')?.parts.some(part=>part.id==='open'),false,'星熊无开场段');
  assert.deepEqual(early.summary.parts.map(part=>part.id),['window','after'],'星熊提前关闭分段次序');
  const earlyParts=early.summary.parts;
  assert.equal(releaseAccepted(early.coverage,earlyState,{...early.summary,parts:[...earlyParts].reverse()}),false,'星熊篡改段序不接受');
  assert.equal(releaseAccepted(early.coverage,earlyState,{
    ...early.summary,hitCount:early.summary.hitCount+1,
    parts:earlyParts.map(part=>part.id==='after'?{...part,hitCount:part.hitCount+1}:part),
  }),false,'星熊篡改命中不接受');
  assert.equal(releaseAccepted(early.coverage,earlyState,{
    ...early.summary,
    parts:earlyParts.map(part=>part.id==='after'?{...part,damageType:part.damageType==='arts'?'physical':'arts'}:part),
  }),false,'星熊篡改伤害类型不接受');
  assert.equal(releaseAccepted(early.coverage,earlyState,{
    ...early.summary,windowDuration:early.summary.windowDuration+1,
    parts:earlyParts.map(part=>part.id==='after'?{...part,duration:12,dps:part.totalDamage/12}:part),
  }),false,'星熊篡改后段时长不接受');
  assert.equal(releaseAccepted(early.coverage,earlyState,{
    ...early.summary,parts:earlyParts.filter(part=>part.id!=='after'),
  }),false,'星熊删除后段不接受');
  assert.equal(releaseAccepted(early.coverage,earlyState,{
    ...early.summary,parts:earlyParts.map(part=>part.id==='after'?{...part,dps:null}:part),
  }),false,'星熊后段 DPS 必须为数值');
  const zeroState=setTalentInput(naturalState,closeKey,0);
  const zero=calculate(zeroState);
  assert.equal(zero.ok,true,'星熊 0 秒关闭');
  assert.deepEqual(zero.summary.parts.map(part=>part.id),['window','after'],'星熊 0 秒关闭仍分段');
  assert.equal(zero.summary.parts.find(part=>part.id==='window').duration,0,'星熊 0 秒关闭前段时长');
  assert.equal(releaseAccepted(zero.coverage,zeroState,zero.summary),true,'星熊 0 秒关闭通过');
  assert.equal(natural.summary.parts,undefined,'星熊自然结束无分段');
  assert.equal(releaseAccepted(natural.coverage,naturalState,{...natural.summary,parts:earlyParts}),false,'星熊自然结束注入分段不接受');
  const uncoveredState=setTalentInput({...naturalState,skill:{...naturalState.skill,windowDuration:7.99}},closeKey,8);
  const uncovered=calculate(uncoveredState);
  assert.equal(uncovered.summary.parts,undefined,'未覆盖关闭点无分段');
  assert.equal(releaseAccepted(uncovered.coverage,uncoveredState,uncovered.summary),true,'未覆盖关闭点通过');
  assert.equal(releaseAccepted(uncovered.coverage,uncoveredState,{...uncovered.summary,parts:earlyParts}),false,'未覆盖关闭点注入分段不接受');

  const ordinarySkill=getOperatorById('char_293_thorns').skills.find(item=>item.name==='至高之术');
  assert.ok(ordinarySkill,'普通窗口样例缺失');
  const ordinaryState=setSkillSelection(setOperatorSelection(createInitialState(),'char_293_thorns'),ordinarySkill.id);
  const ordinary=calculate(ordinaryState);
  assert.equal(ordinary.coverage.status,'partial');
  assert.equal(ordinary.summary.measure,'window');
  assert.equal(releaseAccepted(ordinary.coverage,ordinaryState,ordinary.summary),true,'普通窗口保持原校验');
  assert.equal(releaseAccepted(ordinary.coverage,ordinaryState,{...ordinary.summary,dps:null}),false,'普通窗口仍要求有限 DPS');
  const isomorphic={...ordinary.summary,measure:'window',dps:null,totalDamage:100,hitCount:2,attackRounds:2,
    primary:{label:'分段合计',value:100},
    parts:[
      {id:'open',name:'开场',duration:0,attackRounds:1,hitCount:1,damageType:'arts',totalDamage:50,dps:null},
      {id:'window',name:'持续',duration:5,attackRounds:1,hitCount:1,damageType:'physical',totalDamage:50,dps:10},
    ]};
  assert.equal(releaseAccepted(ordinary.coverage,ordinaryState,isomorphic),false,'未批准同构技能空 DPS 不接受');
  assert.equal(releaseAccepted(short.coverage,{...qiubai,operator:{...qiubai.operator,id:'char_293_thorns'},
    skill:{...qiubai.skill,id:ordinarySkill.id}},short.summary),false,'未批准技能借用已批准同构结果不接受');
  assert.equal(releaseAccepted(ordinary.coverage,ordinaryState,early.summary),false,'未批准技能借用有限 DPS 固定段不接受');
  const overloadState=setSkillSelection(setOperatorSelection(createInitialState(),'char_4039_horn'),'sk3');
  const overload=calculate(overloadState);
  assert.deepEqual(overload.summary.parts.map(part=>part.id),['normal','overload'],'过载两段保持');
  assert.equal(releaseAccepted(overload.coverage,overloadState,overload.summary),true,'过载 normal/overload 仍正常');
});

test('全量矩阵在理论口径下满足发布条件，并保持状态分布',async()=>{
  const rows=releaseMatrix();
  const levels=rows.flatMap(r=>r.levels);
  assert.equal(rows.length,978);
  assert.equal(levels.length,9729);
  assert.ok(rows.every(r=>r.ready&&r.levels.every(l=>l.ready)));
  const counts={};
  for(const level of levels) counts[level.status]=(counts[level.status]??0)+1;
  assert.deepEqual(counts,{partial:7914,zero:1725,input:90});
  const partialSkills=rows.filter(r=>r.levels.every(l=>l.status==='partial')).length;
  const zeroSkills=rows.filter(r=>r.levels.every(l=>l.status==='zero')).length;
  const inputSkills=rows.filter(r=>r.levels.every(l=>l.status==='input')).length;
  assert.equal(partialSkills,795);
  assert.equal(zeroSkills,174);
  assert.equal(inputSkills,9);
  const operatorStats={};
  for(const row of rows) {
    const operator=getOperatorById(row.id.slice(0,row.id.indexOf(':')));
    assert.ok(operator,`矩阵行 ${row.id} 缺少对应干员`);
    const stars=operator.stars;
    assert.ok(stars>=1&&stars<=6,`矩阵行 ${row.id} 出现未预期星级：${stars}`);
    operatorStats[stars]??={skills:0,levels:0,partial:0,zero:0,input:0};
    const stat=operatorStats[stars];
    stat.skills+=1;
    stat.levels+=row.levels.length;
    const last=row.levels.at(-1);
    assert.ok(last,`矩阵行 ${row.id} 缺少末档等级`);
    assert.ok(['partial','zero','input'].includes(last.status),`矩阵行 ${row.id} 末档状态不可发布：${last.status}`);
    stat[last.status]+=1;
  }
  const starLabels={1:'一星',2:'二星',3:'三星',4:'四星',5:'五星',6:'六星'};
  const expectedByStars={
    6:{skills:426,levels:4260,partial:366,zero:59,input:1},
    5:{skills:411,levels:4110,partial:320,zero:84,input:7},
    4:{skills:124,levels:1240,partial:97,zero:26,input:1},
    3:{skills:17,levels:119,partial:12,zero:5,input:0},
    2:{skills:0,levels:0,partial:0,zero:0,input:0},
    1:{skills:0,levels:0,partial:0,zero:0,input:0},
  };
  for(const [stars,expected] of Object.entries(expectedByStars)) {
    const actual=operatorStats[stars]??{skills:0,levels:0,partial:0,zero:0,input:0};
    assert.deepEqual(actual,expected,`${starLabels[stars]}战斗技能/等级档/末档状态统计与当前矩阵不一致`);
  }
  for(const operator of PRTS_OPERATORS) {
    if(operator.stars>2) continue;
    const current=getOperatorById(operator.id);
    assert.ok(current,`${starLabels[operator.stars]}干员 ${operator.id} 缺少数据`);
    assert.ok(current.skills.every(skill=>skill.id==='normal'),`${starLabels[current.stars]}干员 ${current.name} 不应有战斗技能`);
  }
  const readme=await readFile(new URL('../README.md',import.meta.url),'utf8');
  const currentDataLine=readme.split(/\r?\n/).find(line=>line.includes('**当前数据**'));
  assert.ok(currentDataLine,'README 缺少当前数据行');
  assert.ok(currentDataLine.includes(`${PRTS_SNAPSHOT.operatorCount} 名干员、${PRTS_SNAPSHOT.skillCount} 个战斗技能、${PRTS_SNAPSHOT.moduleCount} 个模组，PRTS 快照日期 ${PRTS_SNAPSHOT.fetchedAt}`),'README 干员/技能/模组/快照日期与当前数据不一致');
  const hasCount=(value,unit)=>new RegExp(`(?<!\\d)${value}(?!\\d) ${unit}`).test(currentDataLine);
  assert.ok(hasCount(levels.length,'个等级档'),'README 等级档总数与矩阵不一致');
  assert.ok(hasCount(partialSkills,'个技能按'),'README 部分口径技能数与矩阵不一致');
  assert.ok(hasCount(zeroSkills,'个确认'),'README 零直接伤害技能数与矩阵不一致');
  assert.ok(hasCount(inputSkills,'个需要'),'README 待填面板或条件技能数与矩阵不一致');
});

test('发布快照文案与技能卡日期跟随当前 PRTS 数据并转义',async()=>{
  const notice=await readFile(new URL('../NOTICE.md',import.meta.url),'utf8');
  assert.ok(notice.includes(`${PRTS_SNAPSHOT.fetchedAt} 快照`),'NOTICE 快照日期与当前 PRTS 数据不一致');
  const state=createInitialState();
  const fetchedAt=PRTS_SNAPSHOT.fetchedAt;
  assert.ok(renderSkillCard(state,{}).includes(`数据快照 ${esc(fetchedAt)}`),'技能卡未显示当前快照日期');
  try {
    PRTS_SNAPSHOT.fetchedAt='2099-01-02';
    assert.ok(renderSkillCard(state,{}).includes('数据快照 2099-01-02'),'技能卡未跟随切换后的快照日期');
    PRTS_SNAPSHOT.fetchedAt='<img src=x onerror=1>';
    const escaped=renderSkillCard(state,{});
    assert.ok(escaped.includes(`数据快照 ${esc('<img src=x onerror=1>')}`),'技能卡快照日期未转义');
    assert.ok(!escaped.includes('<img src=x onerror=1>'),'技能卡快照日期存在未转义输出');
  } finally {
    PRTS_SNAPSHOT.fetchedAt=fetchedAt;
  }
});
