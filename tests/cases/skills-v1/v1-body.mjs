import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,createSkillState} from '../../../src/runtime/state/defaults.js';
import {getOperatorById,getSkill} from '../../../src/runtime/data/prts-dataset.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import {encodeState,readStoredState} from '../../../src/runtime/application/share.js';

const cases=[
  ['char_2026_yu','sk1','physical',[0,0,0,0,0,0,0,0,0,0],/灼燃损伤/],
  ['char_1042_phatm2','sk3','arts',[60,65,70,75,80,85,95,105,115,125],/神经损伤/],
  ['char_4146_nymph','sk3','arts',[110,120,130,140,150,160,170,190,205,220],/凋亡|爆发/],
];
for(const [id,key,type,atk,reason] of cases) {
  const op=getOperatorById(id), skill=getSkill(op,key);
  test(`${op.name}逐档分离本体攻击和损伤`,()=>{
    for(const [i,level] of skill.levels.entries()) {
      const s=createInitialState();
      s.operator={id,potential:1,moduleId:'none',moduleStage:1};
      s.skill=createSkillState(op,skill,level);
      s.enemy.resistance=80;
      s.enemy.defense=100;
      const r=calculate(s);
      assert.equal(r.coverage.status,'partial');
      assert.match(r.coverage.reason+r.coverage.missing.join(''),reason);
      assert.equal(s.skill.damageType,type);
      assert.equal(s.skill.attackScale,1);
      const damage=r.facts.baseAttack*(1+atk[i]/100);
      assert.ok(Math.abs(r.summary.roundDamage-(type==='arts'?damage*0.2:damage-100))<1e-6);
      const raw=JSON.parse(Buffer.from(encodeState(s),'base64url'));
      if(id==='char_4146_nymph') {
        const changed=calculate({...s,skill:{...s.skill,damageType:'elemental'}});
        assert.match(changed.coverage.reason,/爆发期间的元素/);
        assert.ok(Math.abs(changed.summary.roundDamage-damage)<1e-6);
      }
      raw.skill.attackScale=1.75;
      assert.equal(readStoredState(raw).state.skill.attackScale,1.75);
    }
  });
}
