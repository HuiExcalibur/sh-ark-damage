import { calculationSteps } from '../../../src/runtime/engine/calculator.js';
import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileRules } from '../../../src/tools/build-skill-rules.mjs';
import { SKILL_RULES } from '../../../src/runtime/data/skill-rules.generated.js';
import { getOperatorById, getSkill } from '../../../src/runtime/data/prts-dataset.js';
import { extractSkillFields } from '../../../src/tools/parsers/skill-extract.mjs';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection } from '../../../src/runtime/state/defaults.js';
import { evaluatePlan } from '../../../src/runtime/engine/calculator.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import { encodeState, readStoredState } from '../../../src/runtime/application/share.js';
import { standardAdapter as adapter } from '../../../src/runtime/adapters/standard.js';
import { shareCardData } from '../../../src/runtime/ui/share-image.js';
import { renderSkillCard } from '../../../src/runtime/ui/controls.js';
import { renderResultPanel } from '../../../src/runtime/ui/results.js';

const pick = (id, sk='sk1') => setSkillSelection(setOperatorSelection(createInitialState(), id),sk);
const payload = s => JSON.parse(Buffer.from(encodeState(s),'base64url'));
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
// 手算辅助：按十进制原文的精度化成整数分数，避免浮点误差。
const toFraction = value => {
  const [int, frac=''] = String(value).split('.');
  return [BigInt(int + frac), 10n ** BigInt(frac.length)];
};
// 非负帧数四舍五入，恰好半帧时向上取整。
const roundHalfUp = (num, den) => {
  const q = num / den;
  return q + (num % den * 2n >= den ? 1n : 0n);
};

test('普通攻击占位不虚构伤害，剑豪双段不外推到技能', () => {
  for(const id of ['char_376_therex','char_4091_ulika','char_285_medic2']) {
    assert.equal(calculate(pick(id,'normal')).coverage.status,'zero');
  }
  const s=pick('char_4220_kormr','normal');
  assert.equal(calculate(s).summary.hitsPerAttack,2);
  assert.equal(readStoredState(payload(s)).state.skill.hitsPerAttack,2);
  assert.equal(calculate(pick('char_4116_blkkgt')).summary.hitsPerAttack,2);
});

test('技能运行表只接入固定审核范围，身份和原文变动需复审', async () => {
  const read = async file => JSON.parse(await readFile(new URL('../../../'+file,import.meta.url),'utf8'));
  const inventory = (await read('src/tools/source/skill-inventory.json')).rows;
  const audits = (await read('reports/skill-effects.json')).rows;
  const approvals = await read('src/tools/skill-approvals.json');
  assert.deepEqual(compileRules(inventory,audits,approvals),SKILL_RULES);
  inventory.find(r=>r.id===approvals[0][0]).note='变更';
  assert.throws(()=>compileRules(inventory,audits,approvals),/原文变更/);
});

test('运行表逐等级对照：替换不并加、情景不冒充总伤、分享回读一致', () => {
  const counts = {};
  for (const [key,rule] of SKILL_RULES) {
    counts[rule.kind]=(counts[rule.kind]??0)+1;
    const [id,sk]=key.split(':');
    const op=getOperatorById(id), skill=getSkill(op,sk);
    for (const level of skill.levels) {
      const s=setSkillLevelSelection(pick(id,sk),level.level);
      if (rule.kind==='primary' && rule.levels[level.level-1].composition) s.skill.measure='hit';
      const result=calculate(s);
      if(rule.kind==='droneScenarios') {
        if (sk === 'sk1') {
          assert.equal(result.summary.measure, 'window');
          near(result.summary.totalDamage, result.summary.roundDamage * result.summary.attackRounds);
        } else {
          assert.equal(result.summary.measure,'hit');
          assert.equal(result.summary.totalDamage,null);
        }
        near(result.summary.roundDamage,sk==='sk3'?result.scenarios.normal:result.summary.finalAtk);
        assert.equal(result.scenarios.count,sk==='sk3'?3:2);
        assert.equal(result.scenarios.body,sk!=='sk3');
        assert.equal(result.scenarios.chance,0.015);
        assert.deepEqual(readStoredState(payload(s)).state.skill,s.skill);
        continue;
      }
      if(rule.subject || rule.basis) {
        if(rule.basis==='defense') {
          assert.equal(result.coverage.status,'partial');
          assert.ok(Number.isFinite(result.summary.finalDamage));
        } else {
          assert.equal(result.coverage.status,'input');
          assert.equal(result.summary,null);
        }
        assert.deepEqual(readStoredState(payload(s)).state.skill,s.skill);
        continue;
      }
      assert.ok(result.ok && Number.isFinite(result.summary.finalDamage),key);
      const old=extractSkillFields(op,skill,level).fields;
      if(rule.kind==='steady') {
        assert.equal(result.summary.measure,'window');
        const seconds=level.desc.match(/(\d+)秒/);
        const omitted=({'char_1015_aglna2:sk2':2.5,'char_4231_clemnt:sk2':1.5,'char_4236_tmslot:sk2':20})[key]??0;
        const expected=(level.duration??(level.desc.includes('持续时间无限')?30:
          ['砾','斯卡蒂','宴','傀影'].includes(op.name)?Number(seconds[1]):15))-omitted;
        assert.equal(result.summary.windowDuration,expected,key);
      } else if(rule.kind==='primary') {
        assert.equal(result.summary.measure,'hit');
        assert.equal(Boolean(result.summary.tickOnly),rule.unit==='tick');
        assert.equal(result.summary.dps,null);
        assert.equal(Boolean(result.summary.singleCast),['char_474_glady:sk3','char_1012_skadi2:sk3','char_479_sleach:sk3','char_017_huang:sk3','char_1029_yato2:sk2','char_4065_judge:sk1','char_134_ifrit:sk2','char_134_ifrit:sk3','char_2014_nian:sk2','char_213_mostma:sk2','char_4065_judge:sk2','char_293_thorns:sk2','char_1041_angel2:sk1','char_1041_angel2:sk2','char_1041_angel2:sk3','char_4194_rmixer:sk2','char_4194_rmixer:sk3','char_1040_blaze2:sk3','char_456_ash:sk2','char_4039_horn:sk2','char_2012_typhon:sk3','char_4193_lemuen:sk1','char_4193_lemuen:sk3','char_1035_wisdel:sk3','char_1034_jesca2:sk3','char_4123_ela:sk3','char_4229_aphris:sk3','char_1015_aglna2:sk3','char_450_necras:sk2','char_4229_aphris:sk2','char_4010_etlchi:sk2','char_4056_titi:sk2','char_4202_haruka:sk3','char_1040_blaze2:sk1','char_1042_phatm2:sk2','char_472_pasngr:sk3','char_450_necras:sk3','char_1051_headb2:sk3','char_4182_oblvns:sk1','char_4116_blkkgt:sk3','char_4082_qiubai:sk1','char_456_ash:sk3','char_4009_irene:sk3','char_1048_orchd2:sk3','char_1029_yato2:sk3','char_1502_crosly:sk3','char_4134_cetsyr:sk2','char_4141_marcil:sk3','char_450_necras:sk1','char_4117_ray:sk3','char_4141_marcil:sk1','char_1044_hsgma2:sk1','char_300_phenxi:sk2','char_1048_orchd2:sk1','char_1048_orchd2:sk2','char_4055_bgsnow:sk2','char_4133_logos:sk2'].includes(key),key);
      } else if (rule.kind==='stats') {
        assert.equal(s.skill.selfAtkPct,old.selfAtkPct);
        assert.equal(s.skill.selfAspd,old.selfAspd);
        const effects=result.modules.find(m=>m.id==='skill').effects;
        assert.equal(effects.filter(e=>e.type==='attack').length,Number(Boolean(old.selfAtkPct))+Number(op.name==='特米米'));
        assert.equal(effects.filter(e=>e.type==='aspd').length,Number(Boolean(old.selfAspd)));
      } else if (rule.kind==='nextHit') {
        const hits=({能天使:3,信仰搅拌机:3,风笛:2,历阵锐枪芬:2,艾丽妮:2,酒神:2})[op.name]??1;
        const type='崖心 夕 异客 星源 但书 霍尔海雅 小满 海霓 协律 复奏 史尔特尔 阿罗玛 维娜·维多利亚 酒神 真言 伯塔尼'.split(' ').includes(op.name)?'arts':'physical';
        const ratios=[...level.desc.matchAll(/(\d+)%/g)].map(m=>Number(m[1])/100);
        const scale=['维什戴尔','维娜·维多利亚','忍冬'].includes(op.name)?1:ratios[['泥岩','达格达'].includes(op.name)?1:0];
        assert.equal(s.skill.measure,'hit');
        assert.equal(result.summary.damageType,type,key);
        assert.equal(result.summary.hitsPerAttack,hits,key);
        const expectedMultiplier=({维什戴尔:1.15,风笛:1.075,山:1.12,雪猎:1.2})[op.name]??1;
        if(op.name==='维什戴尔'){
          near(result.summary.roundDamage,result.summary.finalAtk*(1.15*(1+3*ratios[0])+0.45*1.5));
        }else if(op.name==='忍冬'){
          const extra=Number(level.desc.match(/额外造成攻击力(\d+)%的法术伤害/)[1])/100;
          near(result.summary.roundDamage,result.summary.finalAtk*(scale*hits+extra));
        }else if(op.name==='维娜·维多利亚'){
          const extra=Number(level.desc.match(/额外造成相当于攻击力(\d+)%的真实伤害/)[1])/100;
          near(result.summary.roundDamage,result.summary.finalAtk*(scale*hits+extra));
        }else if(op.name==='黑'){
          const chance=Number(level.desc.match(/天赋(?:的)?发动概率提高至(\d+)%/)[1])/100;
          const normal=result.summary.proc.normal.damage, active=result.summary.proc.active.damage;
          near(result.summary.roundDamage,hits*((1-chance)*normal+chance*active));
        }else if(op.name==='克莱门莎'){
          // 保守口径未勾选目标防御低于初始值：按基础 25% 概率逐分支加权。
          const normal=result.summary.proc.normal.damage, active=result.summary.proc.active.damage;
          near(result.summary.proc.chance,0.25);
          near(result.summary.roundDamage,hits*(0.75*normal+0.25*active));
        }else{
          near(result.summary.roundDamage,result.summary.finalAtk*scale*hits*expectedMultiplier);
        }
      } else if (rule.kind==='droneVolley') {
        const scale=Number(level.desc.match(/攻击力(\d+)%/)[1])/100;
        near(result.summary.roundDamage,360*scale*2*1.125);
        near(result.scenarios.first,360*scale*0.2*1.125);
        near(result.scenarios.second,360*scale*0.35*1.125);
      } else if (rule.kind==='drone') {
        const { summary: m, executions: mRows } = result;
        assert.equal(m.drones.count,op.name==='耶拉' && sk==='sk2'?2:1);
        assert.equal(m.drones.locked,sk==='sk2');
        assert.equal(m.drones.referenceOnly,true);
        assert.ok(Array.isArray(m.drones.stages)&&m.drones.stages.length>0);
        assert.ok(Number.isFinite(m.drones.total)&&m.drones.total>0);
        assert.ok(Number.isFinite(m.drones.initial)&&Number.isFinite(m.drones.step)&&Number.isFinite(m.drones.cap));
        assert.equal(m.damageType,'arts');
        assert.equal(m.hitsPerAttack,1);
        const factor=op.name==='至简'?1.125:1;
        near(m.finalDamage,m.finalAtk*factor);
        const body=m.finalAtk*factor*m.attackRounds;
        near(m.totalDamage,body);
        near(m.roundDamage,m.finalAtk*factor);
        near(m.dps,body/m.windowDuration);
        near(m.primary.value,m.dps);
        near(m.samples.totals[0],m.roundDamage);
        near(m.samples.totals.at(-1),body);
        let drones=0;
        for(let i=0;i<m.attackRounds;i++) drones+=m.finalAtk*(Math.min(110,20+15*i)/100)*factor*m.drones.count;
        near(m.drones.total,drones);
        near(m.drones.total,m.drones.stages.reduce((sum,stage)=>sum+stage.damage*stage.rounds*m.drones.count,0));
        assert.equal(m.drones.stages.reduce((sum,stage)=>sum+stage.rounds,0),m.attackRounds);
        assert.equal(mRows[0].id,'primary');
        assert.equal(mRows[0].kind,'primary');
        assert.equal(mRows[0].expectedCount,m.attackRounds);
        assert.ok(mRows.every(row=>row.kind!=='drone'&&row.id!=='drone'&&!/drone/i.test(row.id)&&!/浮游单元/.test(row.name??'')),key);
      } else if (rule.kind==='procWindow') {
        assert.equal(result.summary.hitsPerAttack,op.name==='红隼'?1:2);
        const factor=op.name==='红隼'?Number(level.desc.match(/提升至([\d.]+)倍/)[1]):1;
        near(result.summary.proc.chance,0.2*factor);
      } else if (rule.kind==='shock') {
        const { summary: m, executions: mRows } = result;
        assert.equal(mRows[1].singleDamage,m.finalAtk/2);
        assert.equal(mRows[1].expectedCount,sk==='sk1'?1:(sk==='sk2'?3:1)*m.attackRounds);
        if(sk==='sk1') near(mRows[2].singleDamage,m.finalAtk*Number(level.desc.match(/(\d+)%/)[1])/100);
      } else if (rule.kind==='solo') {
        near(result.summary.attackScale,Number(level.desc.match(/提升至(\d+)%/)[1])/100);
      } else if (rule.kind==='scatter') {
        assert.equal(result.summary.hitsPerAttack,sk==='sk1'?1:2);
        near(result.summary.attackScale,sk==='sk1'?1.5:1);
      } else if (rule.kind==='fixedWindow') {
        assert.equal(s.skill.measure,'window');
        assert.equal(s.skill.attackScale,1);
        assert.equal(s.skill.selfAtkPct,Number(level.desc.match(/攻击力(?:和防御力各?)?\+(\d+)%/)?.[1]??0));
        assert.equal(s.skill.selfAspd,Number(level.desc.match(/攻击速度\+(\d+)/)?.[1]??0));
        assert.equal(s.skill.damageType,['星熊','截云','深巡','余','艾丝黛尔','凛冬','格拉尼','伊桑','百炼嘉维尔','松桐','娜斯提','白铁','国度','阿'].includes(op.name)?'physical':'arts');
      } else if (rule.kind==='healingStrike') {
        assert.equal(s.skill.measure,'hit');
        assert.equal(s.skill.damageType,'arts');
        near(result.summary.attackScale,Number(level.desc.match(/提升至(\d+)%/)[1])/100);
      } else if (rule.kind==='periodic') {
        assert.equal(result.summary.tickOnly,true);
        assert.equal(result.summary.totalDamage,null);
        assert.equal(result.summary.measure,'hit');
      } else if (rule.kind==='follow') {
        assert.deepEqual(result.executions.map(c=>c.damageType),['physical','arts']);
        assert.equal(result.summary.skillHits,op.name==='绮良'?2:op.name==='伊内丝'?4:level.level>=7?5:4);
      } else if (rule.kind==='progression') {
        assert.ok(result.summary.stages.length>1);
        near(result.summary.samples.totals.at(-1),result.summary.totalDamage);
      } else if (rule.kind==='burst') {
        assert.equal(result.summary.singleCast,true);
        assert.equal(result.summary.hitsPerAttack,['德克萨斯','焰尾'].includes(op.name)?2:1);
        assert.equal(result.summary.damageType,op.name==='崖心'?'true':['德克萨斯','柏喙','雪雉'].includes(op.name)?'arts':'physical');
        near(result.summary.attackScale,Number(level.desc.match(/攻击力(\d+)%/)[1])/100);
      } else if (rule.kind==='ammo') {
        const levelRule=rule.levels[level.level-1];
        if (id==='char_1013_chen2') {
          near(result.summary.castRounds,levelRule.rounds/(1-0.2));
          near(result.summary.skillHits,result.summary.castRounds*levelRule.hits);
        } else {
          assert.equal(result.summary.castRounds,Number(level.desc.match(/装有(\d+)发弹药/)[1]));
          assert.equal(result.summary.skillHits,result.summary.castRounds*(op.name==='机械师'?5:op.name==='熔泉'?2:1));
        }
        near(result.summary.castDamage,result.summary.roundDamage*result.summary.castRounds);
      } else if (rule.kind==='interval') {
        const [,sign,amount,unit]=level.desc.match(/攻击间隔[^()]*\(([+*\-])([\d.]+)(%?)\)/);
        const n=Number(amount)/(unit?100:1);
        const factor=sign==='*'?n:1+(sign==='-'?-n:n);
        near(result.summary.intervalBeforeSpeed,op.maxStats.interval*factor);
        // 独立手算帧数：间隔 × 间隔因子 ÷ 攻速 × 3000，正半帧向上取整。
        const [iN,iD]=toFraction(op.maxStats.interval);
        const [aN,aD]=toFraction(amount);
        // 加/减算因子按百分比或秒数缩放，乘算因子直接取原文比例。
        const factorDen=aD*(unit?100n:1n);
        const [fN,fD]=sign==='*'?[aN,factorDen]:[factorDen+(sign==='-'?-aN:aN),factorDen];
        const [sN,sD]=toFraction(result.summary.aspd);
        assert.equal(result.summary.frames,Math.max(1,Number(roundHalfUp(iN*fN*3000n*sD,iD*fD*sN))));
        assert.doesNotMatch(result.coverage.missing.join(''),/手动填写.*间隔/);
      } else {
        assert.equal(s.skill.measure,'hit');
        assert.equal(result.summary.attackScale,Number(level.desc.match(/(\d+)%/)[1])/100);
        assert.equal(result.summary.hitsPerAttack,rule.kind==='sequence' ? (op.name==='陈'?1:6) : rule.kind==='strike'?1:rule.kind==='barrage'?10:op.name==='摆渡人'?3:2);
        if (rule.kind === 'sequence' && op.name==='陈') near(result.summary.roundDamage,result.summary.finalAtk*result.summary.attackScale*2);
      }
      const saved=readStoredState(payload(s));
      assert.equal(saved.notice,'');
      assert.deepEqual(saved.state.skill,s.skill);
    }
  }
  assert.deepEqual(counts,{primary:278,steady:298,stats:41,strike:15,volley:13,interval:21,sequence:3,barrage:1,ammo:8,burst:17,progression:3,follow:3,periodic:4,fixedWindow:32,healingStrike:1,nextHit:48,shock:3,scatter:2,solo:1,procWindow:2,drone:6,droneVolley:1,droneScenarios:3});
});

test('时隙S2十档默认20秒本体普通法术，保留自身天赋且不并入过载加攻攻速', () => {
  const base=pick('char_4236_tmslot','sk2');
  let reference=null;
  for(let level=1;level<=10;level++) {
    const state=setSkillLevelSelection(base,level);
    const result=calculate(state);
    const m=result.summary;
    assert.equal(result.ok,true,'时隙S2 '+level);
    assert.equal(m.measure,'window');
    assert.equal(m.windowDuration,20);
    assert.equal(m.damageType,'arts');
    assert.equal(m.hitsPerAttack,1);
    assert.equal(m.attackScale,1);
    assert.ok(m.attackRounds>0);
    assert.equal(state.skill.selfAtkPct,0);
    assert.equal(state.skill.selfAspd,0);
    assert.equal(m.aspd,100);
    near(m.atkDirectPct,0.08);
    near(m.finalAtk,m.baseAttack*1.08);
    near(m.finalDamage,m.finalAtk);
    near(m.roundDamage,m.finalAtk);
    near(m.totalDamage,m.finalAtk*m.attackRounds);
    near(m.dps,m.totalDamage/20);
    near(m.primary.value,m.dps);
    near(m.samples.totals.at(-1),m.totalDamage);
    assert.equal(m.drones,undefined);
    assert.deepEqual(result.executions.map(row=>row.id),['primary']);
    assert.match(result.coverage.reason,/过载/);
    assert.match(result.coverage.reason,/停攻|浮游单元/);
    assert.match(result.coverage.reason,/20\s*秒/);
    const html=renderResultPanel(result,state,adapter);
    assert.match(html,/过载/);
    assert.match(html,/停攻|浮游单元/);
    assert.match(html,/20\s*秒/);
    if(reference) {
      assert.equal(m.finalAtk,reference.finalAtk);
      assert.equal(m.aspd,reference.aspd);
      assert.equal(m.frames,reference.frames);
      assert.equal(m.attackRounds,reference.attackRounds);
      near(m.totalDamage,reference.totalDamage);
    } else reference={finalAtk:m.finalAtk,aspd:m.aspd,frames:m.frames,attackRounds:m.attackRounds,totalDamage:m.totalDamage};
  }
  base.operator.potential=5;
  const upgraded=calculate(base);
  near(upgraded.summary.atkDirectPct,0.11);
  near(upgraded.summary.finalAtk,upgraded.summary.baseAttack*1.11);
  assert.equal(upgraded.summary.measure,'window');
  assert.equal(upgraded.summary.windowDuration,20);
  assert.equal(upgraded.summary.aspd,100);
});

test('风笛、山逐段扣防；非输出概率不阻断主击，未核实阶段不默认开火', () => {
  for (const [id,hits,atk] of [['char_222_bpipe',3,120],['char_264_f12yin',2,100]]) {
    const s=pick(id,'sk3');
    s.enemy.defense=200;
    const { summary:m }=calculate(s);
    assert.equal(s.skill.selfAtkPct,atk);
    assert.equal(m.hitsPerAttack,hits);
    near(m.roundDamage,(m.finalAtk*(hits===3?1.075:1.45)-200)*hits);
  }
  assert.equal(calculate(pick('char_107_liskam','sk2')).summary.damageType,'arts');
  const mudrock=pick('char_311_mudrok','sk3');
  const after=calculate(mudrock);
  near(after.summary.roundDamage,882*2.4);
  assert.match(after.coverage.reason,/前 10 秒无法行动/);
  assert.equal(after.summary.windowDuration,20);
  assert.equal(after.summary.attackRounds,17);
});

test('同类间隔相加后再乘最终因子，攻速与帧量化最后处理', () => {
  const effects=[['interval','add',-0.2],['interval','directPct',-0.3],['interval','directPct',0.1],
    ['interval','finalMult',0.5],['interval','finalMult',0.8],['aspd','add',20]]
    .map(([type,mode,value])=>({type,mode,value,source:'test'}));
  const plan={facts:{baseInterval:2,measure:'window'},effects};
  for (const fps of [20,30,60]) {
    const r=evaluatePlan(plan,{settings:{fps}});
    near(r.summary.intervalBeforeSpeed,0.576);
    near(r.summary.rawInterval,0.48);
    assert.equal(r.summary.frames,Math.round(0.48*fps));
    assert.match(calculationSteps(r).find(t=>t.id==='timing').expression,/0\.576/);
  }
});

test('校验技能能力声明；保留手填值，不与间隔倍率重复', () => {
  for (const [id,field,expected] of [['char_210_stward','attackScale',1.9],['char_367_swllow','hitsPerAttack',2]]) {
    const raw=payload(pick(id));
    assert.ok(raw.requiredFeatures.includes('skill-rules-v1'));
    raw.requiredFeatures=raw.requiredFeatures.filter(k=>k!=='skill-rules-v1');
    assert.equal(readStoredState(raw).state,null);
  }
  const s=pick('char_137_brownb','sk2');
  s.skill.intervalAdd=-0.2;
  const raw=payload(s);
  const restored=readStoredState(raw);
  near(calculate(restored.state).summary.intervalBeforeSpeed,0.58);
  restored.state.skill.intervalAdd=0;
  near(calculate(restored.state).summary.intervalBeforeSpeed,0.312);
});

test('克洛丝与灰喉逐段扣防，分享图显示正确轮伤而非充能总和', () => {
  for (const id of ['char_124_kroos','char_367_swllow']) {
    const state=pick(id);
    state.enemy.defense=100;
    const result=calculate(state);
    if(id==='char_367_swllow'){
      const base=result.summary.finalAtk*result.summary.attackScale;
      const normal=Math.max(base-100,base*0.05);
      const active=Math.max(base*1.5-100,base*1.5*0.05);
      near(result.summary.roundDamage,2*(0.85*normal+0.15*active));
    }else{
      near(result.summary.roundDamage,(result.summary.finalAtk*1.4*1.1-100)*2);
    }
    const card=shareCardData({state,result,adapter,versions:{}});
    assert.deepEqual(card.stats[1],['每轮段数','2']);
    assert.match(card.risk,/一次触发/);
  }
});

test('快速卡、参数面板、分享图与手填覆盖说明一致', () => {
  const state=pick('char_137_brownb','sk2');
  for(const [seconds,pattern] of [[0,/缩短 60%/],[-0.2,/手填 -0\.2 秒/]]) {
    state.skill.intervalAdd=seconds;
    const result=calculate(state);
    assert.match(renderSkillCard(state,{}),pattern);
    assert.match(renderResultPanel(result,state,adapter),pattern);
    assert.match(shareCardData({state,result,adapter,versions:{}}).risk,pattern);
  }
});
