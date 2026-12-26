import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,setOperatorSelection,setSkillSelection,setSkillLevelSelection} from '../../../src/runtime/state/defaults.js';
import {SKILL_RULES} from '../../../src/runtime/data/skill-rules.generated.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {standardAdapter as adapter} from '../../../src/runtime/adapters/standard.js';
import {fmt} from '../../../src/runtime/engine/format.js';
import {makePin,renderPin} from '../../../src/runtime/ui/workbench.js';
import {renderResultPanel} from '../../../src/runtime/ui/results.js';
import {renderEnemyCard} from '../../../src/runtime/ui/controls.js';
import {renderDockMarkup} from '../../../src/runtime/ui/result-dock.js';
import {shareCardData} from '../../../src/runtime/ui/share-image.js';

const pick=(id,sk)=>setSkillSelection(setOperatorSelection(createInitialState(),id),sk);
const near=(a,b,id)=>assert.ok(Math.abs(a-b)<1e-6,`${id}: ${a} != ${b}`);

test('工匠主击扣防，友方攻击、反伤与侵蚀损伤不作本体倍率',()=>{
  for(const [id,key,expected] of [
    ['char_4072_ironmn','sk2',633*1.6-100],['char_4072_ironmn','sk3',633*1.55-100],
    ['char_4212_nasti','sk1',614*1.8-100],['char_4212_nasti','sk3',614*2.6-100],
    ['char_4246_dminon','sk3',967*2-100],['char_225_haak','sk3',753*1.5-100],
  ]) {
    const state=pick(id,key);
    Object.assign(state.enemy,{defense:100,resistance:90});
    const m=calculate(state).summary;
    assert.equal(m.measure,'window');
    assert.equal(m.damageType,'physical');
    assert.equal(m.hitsPerAttack,1);
    near(m.roundDamage,expected,id);
  }
  const r=calculate(pick('char_4225_tanya','sk2'));
  near(r.summary.finalDamage,r.facts.baseAttack,'裂响');
  assert.match(r.coverage.missing.join(''),/侵蚀损伤/);
});

test('分阶段及多段主击：分开加攻与倍率，不计独立末击',()=>{
  for(const [id,key,expected] of [
    ['char_293_thorns','sk2',741*1.6*0.8-100],
    ['char_017_huang','sk3',825*1.8*4-100 + 8*(825-100) + 825*0.8*36/8.95],['char_4116_blkkgt','sk3',10*(685*2.35*1.6-100)+(685*3.3*1.6-100)],
    ['char_1001_amiya2','sk2',702*2.2*0.6],['char_4247_oxi','sk3',965*2.4*2.5*0.6],
  ]) {
    const state=pick(id,key);
    state.skill.measure='hit';
    Object.assign(state.enemy,{defense:100,resistance:40});
    const m=calculate(state).summary;
    near(m.roundDamage,expected,id);
    assert.equal(m.totalDamage,null);
  }
});

test('判零不延伸至同一干员的其他技能',()=>{
  for(const [id,zero,positive] of [['char_1012_skadi2','sk2','sk3'],['char_245_cello','sk3','sk1'],['char_4212_nasti','sk2','sk1'],['char_4244_tocka','sk2','sk3']]) {
    const r=calculate(pick(id,zero));
    assert.equal(r.coverage.status,'zero');
    assert.equal(r.summary,null);
    assert.ok(calculate(pick(id,positive)).summary.roundDamage>0);
  }
});

test('逐档独立扣抗，单发、单跳和选定主伤不推整段',()=>{
  for(const [id,rule] of SKILL_RULES) {
    if(rule.kind!=='primary') continue;
    const base=pick(...id.split(':'));
    for(const [index,d] of rule.levels.entries()) {
      const state=setSkillLevelSelection(base,index+1);
      state.skill.measure='hit';
      if(rule.subject) state.skill.subjectAttack=1000;
      if(rule.basis) state.skill.basisValue=1000;
      Object.assign(state.enemy,{defense:100,resistance:40});
      const r=calculate(state);
      assert.equal(r.coverage.status,'partial',id);
      if(id.startsWith('char_1044_hsgma2:')) {
        assert.ok(r.coverage.missing.length);
        assert.doesNotMatch(r.coverage.missing.join(''),/不计其他目标、模组附伤/);
      } else if (id.startsWith('char_1035_wisdel:')) assert.match(r.coverage.reason,/余震.*残影爆炸/);
      else if (id==='char_4194_rmixer:sk3') assert.match(r.coverage.reason,/反击 30 次.*最多 30 发/);
      else if (id==='char_4193_lemuen:sk2') assert.match(r.coverage.reason,/未被通缉.*不耗弹/);
      else if (id==='char_2027_wang:sk3') assert.match(r.coverage.reason,/一枚手放棋子/);
      else if (id==='char_4226_veen:sk3') assert.match(r.coverage.reason,/一次弹射/);
      else if (id==='char_1032_excu2:sk3') assert.match(r.coverage.reason,/单发.*整匣.*结束/);
      else if (id==='char_4230_mcnist:sk2') assert.match(r.coverage.reason,/1 次破盾/);
      else if (id==='char_4231_clemnt:sk3') assert.match(r.coverage.reason,/30 跳轰炸/);
      else if (id==='char_479_sleach:sk3') assert.match(r.coverage.reason, /一次物理伤害/);
      else if (id==='char_017_huang:sk3') assert.match(r.coverage.reason, /第 9 秒满攻爆炸.*8 次切割/);
      else if (id==='char_2014_nian:sk2') assert.match(r.coverage.reason, /反伤 1 次/);
      else if (id==='char_293_thorns:sk2') assert.match(r.coverage.reason, /尖刺命中当前目标 1 次/);
      else if (id==='char_136_hsguma:sk2') {
        assert.match(r.coverage.reason,/主动稳定 DPS.*反伤/);
        assert.ok(!r.coverage.reason.includes(rule.note)&&!r.coverage.missing.includes(rule.note),id);
      }
      else if (id==='char_4145_ulpia:sk3') {
        assert.match(r.coverage.reason,/有效攻击时间.*船锚/);
        assert.ok(!r.coverage.reason.includes(rule.note)&&!r.coverage.missing.includes(rule.note),id);
      }
      else if (id==='char_4179_monstr:sk3') {
        assert.match(r.coverage.reason,/有效攻击时间.*真实伤害/);
        assert.ok(!r.coverage.reason.includes(rule.note)&&!r.coverage.missing.includes(rule.note),id);
      }
      else if (id==='char_4146_nymph:sk2') {
        assert.match(r.coverage.reason,/失魂.*技能等级/);
        assert.match(r.coverage.missing.join(''),/0\.33秒.*溅射/);
        assert.ok(!r.coverage.reason.includes(rule.note)&&!r.coverage.missing.includes(rule.note),id);
      }
      else if (id==='char_4247_oxi:sk1') {
        assert.match(r.coverage.reason,/足迹按手动关联触发/);
        assert.ok(!r.coverage.reason.includes(rule.note)&&!r.coverage.missing.includes(rule.note),id);
      }
      else if (r.summary.tickOnly && r.summary.castRounds) assert.match(r.coverage.reason, /跳/);
      else if (r.summary.castRounds) assert.match(r.coverage.reason, /一次释放.*每轮消耗/);
      else assert.ok(r.coverage.missing.includes(rule.note));
      const trait=({hunter:1.2,scatter:1.5,sleep:0.3})[rule.profile?.kind]??1;
      const talentScale=id.startsWith('char_1035_wisdel:')?1.15:id.startsWith('char_4088_hodrer:')?1.1:id.startsWith('char_1043_leizi2:')?1.07:1;
      const hitFor = scale => {
        const baseAtk=rule.basis?1000*(1+(rule.basis==='defense'?d.atk/100:0)):r.summary.finalAtk;
        const raw=baseAtk*scale*trait*talentScale;
        const afterDefense=d.damageType==='arts'?Math.max(raw*(1-r.summary.effectiveRes/100),raw*0.05)
          :d.damageType==='physical'?Math.max(raw-r.summary.effectiveDefense,raw*0.05):raw;
        return afterDefense*r.summary.damageScale;
      };
      const expected=r.summary.proc
        ? (1-r.summary.proc.chance)*hitFor(d.scale)+r.summary.proc.chance*hitFor(d.scale*r.summary.proc.scale)
        : hitFor(d.scale);
      near(r.summary.finalDamage,expected,id);
      assert.equal(r.summary.totalDamage,null);
      assert.equal(r.summary.samples,null);
      if (d.composition?.type==='fixed') {
        state.skill.measure='window';
        const w=calculate(state);
        assert.ok(w.summary,id);
        assert.equal(w.coverage.status,'partial',id);
        assert.deepEqual(w.facts.composition,d.composition,id);
        assert.equal(w.summary.measure,'window',id);
        near(w.summary.windowDuration,d.composition.duration,id);
        assert.ok(Array.isArray(w.summary.parts),id);
        assert.equal(w.summary.parts.length,d.composition.parts.length,id);
        assert.equal(w.summary.dps,null,id);
        near(w.summary.parts.filter(part=>part.dps!==null).reduce((sum,part)=>sum+part.duration,0),w.summary.windowDuration,`${id} parts.duration`);
        let total=0;
        for(const [i,part] of w.summary.parts.entries()) {
          const expectedPart=d.composition.parts[i];
          assert.equal(part.id,expectedPart.id,`${id} part ${i} id`);
          assert.equal(part.name,expectedPart.name,`${id} part ${i} name`);
          for(const key of ['duration','attackRounds','hitCount','finalAtk','roundDamage','totalDamage'])
            assert.ok(Number.isFinite(part[key]),`${id} part ${i} ${key}`);
          const rows=w.executions.filter(row=>row.partId===part.id);
          near(part.totalDamage,rows.reduce((sum,row)=>sum+row.total,0),`${id} part ${i} totalDamage`);
          near(part.roundDamage,rows.reduce((sum,row)=>sum+row.perRound,0),`${id} part ${i} roundDamage`);
          for(const row of rows.filter(row=>row.trigger==='explicitCount'))
            near(row.total,row.singleDamage*row.expectedCount,`${id} part ${i} explicitCount`);
          if(part.dps===null) {
            assert.equal(part.duration,0,`${id} part ${i} duration`);
            assert.equal(part.attackRounds,1,`${id} part ${i} attackRounds`);
            assert.equal(part.hitCount,expectedPart.hits,`${id} part ${i} hitCount`);
            near(part.totalDamage,part.roundDamage,`${id} part ${i} single totalDamage`);
          } else {
            assert.ok(Number.isFinite(part.dps),`${id} part ${i} dps`);
            assert.ok(part.duration>0,`${id} part ${i} duration`);
            assert.equal(part.hitCount,part.attackRounds*expectedPart.hits,`${id} part ${i} hitCount`);
            near(part.dps,part.totalDamage/part.duration,`${id} part ${i} dps`);
          }
          total+=part.totalDamage;
        }
        near(w.summary.totalDamage,total,`${id} totalDamage`);
        const windowPart=w.summary.parts.find(part=>part.id==='window');
        assert.ok(windowPart,id);
        near(w.summary.finalAtk,windowPart.finalAtk,`${id} finalAtk`);
        near(w.summary.roundDamage,windowPart.roundDamage,`${id} roundDamage`);
      } else if (d.composition) {
        state.skill.measure='window';
        const w=calculate(state);
        assert.ok(w.summary,id);
        assert.equal(w.coverage.status,'partial',id);
        assert.deepEqual(w.facts.composition,d.composition,id);
        assert.equal(w.summary.measure,'window',id);
        near(w.summary.windowDuration,d.composition.duration,id);
        assert.ok(Array.isArray(w.summary.parts),id);
        assert.equal(w.summary.parts.length,d.composition.parts.length,id);
        near(w.summary.parts.reduce((sum,part)=>sum+part.duration,0),w.summary.windowDuration,`${id} parts.duration`);
        let total=0;
        for(const [i,part] of w.summary.parts.entries()) {
          const expectedPart=d.composition.parts[i];
          assert.equal(part.id,expectedPart.id,`${id} part ${i} id`);
          assert.equal(part.name,expectedPart.name,`${id} part ${i} name`);
          for(const key of ['duration','attackRounds','hitCount','finalAtk','roundDamage','totalDamage','dps'])
            assert.ok(Number.isFinite(part[key]),`${id} part ${i} ${key}`);
          assert.ok(part.duration>0,`${id} part ${i} duration`);
          assert.equal(part.hitCount,part.attackRounds*expectedPart.hits,`${id} part ${i} hitCount`);
          near(part.totalDamage,part.roundDamage*part.attackRounds,`${id} part ${i} totalDamage`);
          near(part.dps,part.totalDamage/part.duration,`${id} part ${i} dps`);
          if(i>0 && expectedPart.atk>d.composition.parts[i-1].atk)
            assert.ok(part.finalAtk>w.summary.parts[i-1].finalAtk,`${id} part ${i} finalAtk`);
          total+=part.totalDamage;
        }
        near(w.summary.totalDamage,total,`${id} totalDamage`);
        near(w.summary.dps,w.summary.totalDamage/w.summary.windowDuration,`${id} dps`);
        near(w.summary.finalAtk,w.summary.parts[0].finalAtk,`${id} finalAtk`);
        near(w.summary.roundDamage,w.summary.parts[0].roundDamage,`${id} roundDamage`);
      } else {
        state.skill.measure='window';
        assert.equal(calculate(state).summary,null,id);
      }
    }
  }
});

test('蓝毒专一开始同目标二连，不把其他目标和中毒并入',()=>{
  const base=pick('char_129_bluep','sk2');
  for(let level=1;level<=10;level++) {
    const state=setSkillLevelSelection(base,level);
    state.enemy.defense=200;
    const m=calculate(state).summary;
    assert.equal(m.hitsPerAttack,level>=8?2:1);
    near(m.roundDamage,(m.finalAtk-200)*(level>=8?2:1),'蓝毒');
  }
});

test('满蓄力首次主击、条件加攻和召唤技能分开取值',()=>{
  for(const [id,key,type,expected,scope] of [
    ['char_250_phatom','sk2','physical',648*(1+10*0.2)-100,/第一击/],
    ['char_271_spikes','sk1','physical',(695*1.5*0.8-100)*2,/远程/],
  ]) {
    const state=pick(id,key);
    Object.assign(state.enemy,{defense:100,resistance:40});
    const r=calculate(state);
    assert.equal(r.summary.damageType,type);
    near(r.summary.roundDamage,expected,id);
    assert.match(r.coverage.missing.join(''),scope);
    assert.equal(r.summary.totalDamage,null);
  }
});

test('主击与附伤、反伤、剑雨及真实伤害分离',()=>{
  for(const [id,key,expected] of [
    ['char_1035_wisdel','sk3',777*2.8*(2.2*1.15*1.5+1.5)-300],
    ['char_1041_angel2','sk3',(778*1.39*1.6-100)*5],
    ['char_2012_typhon','sk3',1155*1.75-100],
    ['char_1029_yato2','sk2',16*((655*1.13*1.5-100)+(655*1.13*0.5*0.6))],
    ['char_494_vendla','sk2',580*1.8*0.5*0.6],
    ['char_1012_skadi2','sk3',418*0.7],
  ]) {
    const state=pick(id,key);
    Object.assign(state.enemy,{defense:100,resistance:40});
    const result=calculate(state);
    near(result.summary.roundDamage,expected,id);
    const card=shareCardData({state,result,adapter,versions:{}});
    assert.equal(card.stats[0][0],['char_1029_yato2','char_1035_wisdel','char_1041_angel2','char_2012_typhon','char_1012_skadi2'].includes(id)?'技能段数':'所选段合计');
    const dock=renderDockMarkup(result,state);
    const dockValue=result.skillOutput?(result.skillOutput.totalDamage??result.skillOutput.dps):result.summary.primary.value;
    assert.ok(Number.isFinite(dockValue),`${id}: 底栏主值有效`);
    assert.ok(dock.includes(fmt(dockValue)),`${id}: 底栏显示实际结果数值`);
    assert.doesNotMatch(renderResultPanel(result,state,adapter),/切回「技能窗口 DPS」/);
    if(result.facts.primaryUnit!=='shot') {
      state.offense.effects=[{type:'extra_arts_onHit_finalAttack',label:'附伤',id:'extra',value:100,enabled:true}];
      const updated = calculate(state).summary;
      if (id === 'char_1035_wisdel') {
        near(updated.roundDamage, expected + 777 * 2.8 * 0.6, id);
        near(updated.castDamage, updated.roundDamage * 6, id);
      } else if (id === 'char_1041_angel2') {
        near(updated.roundDamage, expected + 5 * 778 * 1.39 * 0.6, id);
        near(updated.castDamage, updated.roundDamage * 10, id);
      } else if (id === 'char_2012_typhon') {
        near(updated.roundDamage, expected + 1155 * 0.6, id);
        near(updated.castDamage, updated.roundDamage * 10, id);
      } else near(updated.roundDamage,expected,id);
    }
  }
});

test('跨口径比较不改写固定值，也不比较单跳和单发',()=>{
  const shot=calculate(pick('char_4117_ray','sk1'));
  for(const [id,key,metric,legacy] of [
    ['char_363_toddi','sk2','33,568.00 每次释放',true],
    ['char_134_ifrit','sk3','1,372.00 技能 DPS',false],
    ['char_1012_skadi2','sk3','292.60 技能 DPS',false],
    ['char_4065_judge','sk2','1,282.40 技能 DPS',false],
  ]) {
    const state=pick(id,key),result=calculate(state),pin=makePin(state,result,adapter);
    const pinned=renderPin(pin,result);
    const original=pinned.match(/<strong>[^<]+/)[0];
    assert.ok(original.endsWith(metric),`${id}: ${original}`);
    if(legacy) {
      assert.equal(result.skillOutput,null,`${id}: 无skillOutput`);
      assert.ok(pinned.includes(`<strong>${metric}</strong>`),`${id}: 保留旧标签与值`);
    }
    else {
      assert.equal(result.skillOutput?.seconds,20,`${id}: 20秒`);
      assert.doesNotMatch(pinned,/<strong>[^<]*每次释放<\/strong>/,`${id}: 不显示重复旧每次释放行`);
      assert.doesNotMatch(pinned,/[\d,]+(?:\.\d+)? 每次释放/,`${id}: 不显示旧每次释放数值`);
    }
    assert.equal(pinned.split(metric).length-1,1,`${id}: 主指标仅一行`);
    const compared=renderPin(pin,shot);
    assert.ok(compared.includes(original));
    assert.match(compared,/仅作参考/);
    assert.doesNotMatch(compared,/%/);
  }
});

test('高级敌方卡片按手动附伤显示所需抗性字段',()=>{
  const state=pick('char_103_angel','sk3');
  assert.equal(state.skill.damageType,'physical');
  assert.match(renderEnemyCard(state,{}),/data-bind="enemy\.defense"/);
  assert.doesNotMatch(renderEnemyCard(state,{}),/data-bind="enemy\.resistance"/);

  state.offense.effects=[{type:'extra_arts_onHit_finalAttack',label:'法术附伤',id:'extra',value:100,enabled:true}];
  const mixed=renderEnemyCard(state,{});
  assert.match(mixed,/data-bind="enemy\.defense"/);
  assert.match(mixed,/data-bind="enemy\.resistance"/);
  assert.match(mixed,/多种伤害类型/);

  state.offense.effects=[];
  state.skill.damageType='true';
  const truth=renderEnemyCard(state,{});
  assert.doesNotMatch(truth,/data-bind="enemy\.defense"/);
  assert.doesNotMatch(truth,/data-bind="enemy\.resistance"/);
  assert.match(truth,/真实伤害/);
});
