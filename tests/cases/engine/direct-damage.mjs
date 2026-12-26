import { calculationSteps } from '../../../src/runtime/engine/calculator.js';
import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePlan, parseModuleReplacement } from '../../../src/runtime/engine/index.js';
import { calculate } from '../../../src/runtime/application/calculate.js';
import { createInitialState, setModeSelection } from '../../../src/runtime/state/defaults.js';
import { weishuAdapter as adapter } from '../../../src/runtime/adapters/weishu.js';
import { encodeState, decodeState, decodeShare } from '../../../src/runtime/application/share.js';

const extra = (id, damageType, scale, trigger = 'onHit') => ({ id, name: id, kind: 'additional', damageType, base: { ref: 'finalAtk', scale }, trigger: {type:trigger} });
const fixed = (id, value, trigger) => ({ ...extra(id, 'true', 1, trigger), base:{value} });
const e = (type,mode,value) => ({type,mode,value});
const facts = { baseAttack:1000, damageType:'physical', baseInterval:1, measure:'hit' };
const arcane = extra('arcane','arts',0.6,'onDamage');
const truth = extra('truth','true',0.55);
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, `${a} != ${b}`);

test('600 物理 + 420 法术 + 550 真伤，附伤互不触发', () => {
  const r = evaluatePlan({facts,effects:[e('defense','base',400),e('resistance','base',30)],damageComponents:[arcane,truth]});
  assert.deepEqual(r.executions.map(c=>c.total),[600,420,550]);
  assert.equal(r.summary.finalDamage,600);
  assert.equal(r.summary.hitDamage,1570);
  assert.equal(r.summary.roundDamage,1570);
  assert.equal(calculationSteps(r).at(-1).value,1570);
});

test('主段倍率与固定攻击不重复继承，附伤独立保底、类型脆弱和减伤', () => {
  const r = evaluatePlan({facts,effects:[e('attackScale','mult',2),e('flatDamage','add',50),e('resistance','base',100),{...e('fragile','namedMax',0.5),scope:'arts'},e('damageReduction','final',0.2),e('damageScale','mult',1.5)],damageComponents:[arcane,truth]});
  const [p,a,b] = r.executions;
  near(p.singleDamage,2050*1.5*0.8); near(a.singleDamage,600*0.05*1.5*1.5*0.8); near(b.singleDamage,550*1.5*0.8);
  assert.equal(a.isMinimum,true);
});

test('窗口区分每轮、每段、多段附伤；到期边界与采样累计一致', () => {
  for (const firstHit of ['immediate','after']) {
    const r = evaluatePlan({ facts:{...facts,measure:'window',hitsPerAttack:5,firstHit,windowDuration:1800}, damageComponents:[{...truth,duration:30,hits:2},fixed('once',500,'onAttack')] });
    const offset = firstHit === 'after' ? 1 : 0;
    const rounds = 1800-offset;
    assert.deepEqual(r.executions.map(c=>c.expectedCount),[5*rounds,10*(30-offset),rounds]);
    assert.equal(r.summary.totalDamage,5500*rounds + 5500*(30-offset));
    assert.equal(r.summary.samples.totals.at(-1),r.summary.totalDamage);
    assert.equal(r.summary.samples.sampled,true);
    near(r.summary.dps,r.summary.totalDamage/1800);
  }
});

test('窗口首击未命中时全部为零，按轮附伤不能凭空触发', () => {
  const r = evaluatePlan({ facts:{...facts,measure:'window',windowDuration:1}, damageComponents:[truth,fixed('a',500,'onAttack')] });
  assert.equal(r.summary.totalDamage,0);
  assert.ok(r.executions.every(c=>c.expectedCount===0));
  assert.deepEqual(r.summary.samples.totals,[]);
});

test('卫戍适配器不提供最终伤害钩子；高额单段与附伤保持原值', () => {
  const {hooks} = adapter.evaluate({modeState:adapter.defaultState});
  assert.equal(hooks, undefined);
  const r = evaluatePlan({facts:{...facts,baseAttack:300001},hooks,damageComponents:[arcane,fixed('limit',300000),fixed('over',300001)]});
  assert.deepEqual(r.executions.map(c=>c.total),[300001,180000.6,300000,300001]);
  assert.equal(r.summary.hookApplied, false);
  const ok = evaluatePlan({facts:{...facts,baseAttack:250000},hooks,damageComponents:[fixed('limit',300000)]});
  assert.equal(ok.summary.hitDamage,550000);
});

test('卫戍多盟约与手填附伤叠加，3 人奥术不虚构降抗', () => {
  const state = setModeSelection(createInitialState(),'weishu');
  for (const [k,v] of [['add','arcane'],['arcane:count',3],['add','kazimierz'],['kazimierz:count',6],['kazimierz:deployments',0]]) state.modeState.weishu=adapter.afterFieldChange(state.modeState.weishu,k,v);
  state.offense.effects.push({type:'extra_true_onAttack_fixed',enabled:true,id:'a',label:'每轮',value:500});
  state.enemy.resistance=30;
  state.skill.selfDamageScale=2;
  state.skill.windowDuration=40;
  const token = encodeState(state);
  const r = calculate(decodeState(token),{adapter});
  const warnings = r.warnings.join('');
  assert.match(warnings, /奥术按直接附伤计入总伤/);
  assert.match(warnings, /按当前有效法抗结算/);
  const [main,manual,magic,kaz] = r.executions;
  near(main.singleDamage,667.8*1.1*2); near(magic.singleDamage,667.8*0.6*0.7); near(kaz.singleDamage,667.8*0.65);
  assert.equal(manual.expectedCount,r.summary.attackRounds);
  assert.equal(kaz.expectedCount,5*(Math.ceil(30*20/r.summary.frames)-1));
});

test('外部增益支持直接附伤，替换而非叠加；非法触发、重复 ID 与敌方注入拒绝', () => {
  const state=createInitialState();
  state.offense.effects=[{type:'extra_true_onAttack_fixed',enabled:true,id:'a',label:'每轮',value:500}];
  const payload={effects:[],damageComponents:[truth]};
  state.moduleOverrides.offense=parseModuleReplacement('offense',payload);
  const r=calculate(decodeState(encodeState(state)));
  assert.equal(r.executions.length,2);
  near(r.executions[1].singleDamage,667.8*0.55);
  assert.throws(()=>parseModuleReplacement('enemy',payload));
  for(const invalid of [[truth,truth],[{...truth,trigger:{type:'periodic'}}],[{...truth,probability:0.3}],[{...truth,hits:0}]]) assert.throws(()=>evaluatePlan({facts,damageComponents:invalid}));
});

test('炎 6 人：每次攻击额外一段 6% 攻击力的元素附伤', () => {
  const state = { ...adapter.afterFieldChange(adapter.defaultState, 'covenant', 'yan'), count: 6, layers: 100 };
  const { effects, damageComponents, notes } = adapter.evaluate({ modeState: state });
  const r = evaluatePlan({ facts, effects, damageComponents });
  assert.deepEqual(r.executions.map(c => c.damageType), ['physical', 'elemental']);
  near(r.executions[0].singleDamage, 2130);
  near(r.executions[1].singleDamage, 2130 * 0.06);
  near(r.summary.roundDamage, 2130 * 1.06);
  assert.match(notes.join(''), /6% 攻击力随机元素附伤/);

  const withoutYan = adapter.evaluate({ modeState: { ...state, count: 5 } });
  assert.equal(withoutYan.damageComponents.length, 0);
  const withoutYanNote = withoutYan.notes.join('');
  assert.match(withoutYanNote, /当前按 3 人基础效果计入攻击力/);
  assert.match(withoutYanNote, /6 人进阶的 6% 随机元素附伤在 6 人时生效/);
});
