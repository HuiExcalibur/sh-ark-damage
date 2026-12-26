// Functional coverage only. Never use these generated results as game evidence.
import assert from 'node:assert/strict';
import {PRTS_OPERATORS,maxPotentialOf} from '../runtime/data/prts-dataset.js';
import {createInitialState,createSkillState} from '../runtime/state/defaults.js';
import {SKILL_RULES,ZERO_RULES} from '../runtime/data/skill-rules.generated.js';
import { calculate } from '../runtime/application/calculate.js';
import {encodeState,decodeShare} from '../runtime/application/share.js';
import { loadDataPackageSync } from './node-data.mjs';

loadDataPackageSync();
const state=createInitialState();
Object.assign(state.enemy,{defense:400,resistance:40});
const statuses={partial:0,input:0,zero:0};
let skills=0,levels=0,builds=0,shared=0;
for(const op of PRTS_OPERATORS) {
  const max=maxPotentialOf(op);
  const modules=[['none',3],...op.modules.flatMap(m=>[1,2,3].map(n=>[m.id,n]))];
  for(const skill of op.skills) {
    if(skill.id==='normal') continue;
    const id=`${op.id}:${skill.id}`;
    assert.notEqual(SKILL_RULES.has(id),ZERO_RULES.has(id),id);
    skills++;
    for(const level of skill.levels) {
      levels++;
      state.skill=createSkillState(op,skill,level);
      state.operator={id:op.id,potential:1,moduleId:'none',moduleStage:3};
      const initial=calculate(state),status=initial.coverage.status;
      assert(Object.hasOwn(statuses,status),`${id} / ${level.level}: ${status}`);
      statuses[status]++;
      if(status==='input') {
        assert.equal(initial.summary,null,id);
        if(Object.hasOwn(state.skill,'basisValue')) state.skill.basisValue=100;
        else state.skill.subjectAttack=1000;
      }
      for(const [moduleId,moduleStage] of modules) for(let potential=1;potential<=max;potential++) {
        state.operator={id:op.id,potential,moduleId,moduleStage};
        const result=calculate(state);
        const key=[id,level.level,potential,moduleId,moduleStage].join('/');
        builds++;
        assert(!result.coverage.manual && !result.coverage.invalid,key);
        if(status==='zero') {
          assert(result.coverage.status==='zero' && !result.ok && result.summary===null,key);
        } else {
          assert(result.ok && result.coverage.status==='partial',key);
          const m=result.summary;
          const values=[m.finalDamage,m.roundDamage,...(m.measure==='window'?[m.dps,m.totalDamage]:[])];
          assert(values.every(v=>Number.isFinite(v) && v>=0),key);
          assert(m.roundDamage>0,key);
        }
        // Every default grade, plus max potential at every module stage for the top grade.
        if((moduleId==='none' && potential===1) || (level===skill.levels.at(-1) && potential===max)) {
          const back=decodeShare(encodeState(state));
          assert(back.state && !back.error && !back.notice,`${key}: ${back.error||back.notice}`);
          assert.deepEqual(back.state.skill,state.skill,key);
          assert.deepEqual(back.state.operator,state.operator,key);
          shared++;
        }
      }
    }
  }
}
assert.equal(skills,978);
assert.equal(levels,9729);
console.log({skills,levels,builds,shared,statuses});
