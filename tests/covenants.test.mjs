import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { weishuAdapter as mode, WEISHU_COVENANTS as rules } from '../src/runtime/adapters/weishu.js';
import {
  createInitialState, normalizeState, setModeSelection, setOperatorSelection,
  setSkillLevelSelection, setSkillSelection,
} from '../src/runtime/state/defaults.js';
import { encodeState, decodeState } from '../src/runtime/application/share.js';
import { filterFormulas } from '../src/runtime/ui/formulas-view.js';
import { calculate } from '../src/runtime/application/calculate.js';
import { renderControls } from '../src/runtime/ui/controls.js';
import { renderResultPanel } from '../src/runtime/ui/results.js';
import { renderCovenantPicker, installCovenantPicker } from '../src/runtime/ui/covenant-picker.js';

const select = id => mode.afterFieldChange(mode.defaultState, 'covenant', id);
const evaluate = (id, options = {}) => mode.evaluate({modeState: {...select(id), ...options}});
const effects = (id, options = {}) => evaluate(id, options).effects;
const near = (a, b, label = '') => assert.ok(Math.abs(a-b) < 1e-10, `${label}${a} != ${b}`);

test('规程 V3_1：手册、下拉和分享覆盖同一组 10 核心 + 16 附加盟约', () => {
  const cards = filterFormulas({formulaCategory:'卫戍协议'});
  const options = mode.getFields({})[0].options;
  assert.equal(cards.length, 26);
  assert.equal(options.length, 27);
  for (const [group,count] of [['核心盟约',10],['附加盟约',16]]) assert.equal(cards.filter(c => c.title.includes(group)).length,count);
  for (const [id,rule] of Object.entries(rules)) {
    assert.ok(options.some(o => o.value === id));
    assert.ok(cards.some(c => c.id === `weishu-${id}` && c.title.includes(rule.label)));
    const state = setModeSelection(createInitialState(), 'weishu');
    state.modeState.weishu = select(id);
    assert.deepEqual(decodeState(encodeState(state)), state);
    assert.deepEqual(effects(id, {count:rule.activate-1}), []);
    if (!rule.calc) {
      const r = mode.evaluate({modeState:select(id)});
      assert.deepEqual(r.effects, []);
      assert.match(r.warnings.join(''), new RegExp(`【${rule.label}】仅供查阅`));
    }
  }
});

test('人数、层数与条件增益：上限、切换、全员攻速和精锐倍率', () => {
  assert.equal(effects('sargon',{activeCasts:30})[0].value,300);
  assert.equal(effects('kjerag')[0].value,1.25);
  assert.equal(effects('kjerag',{layers:100,targetCold:true})[0].value,2.35);
  assert.equal(effects('kjerag',{layers:50,targetCold:true})[0].value,1.85);
  assert.equal(effects('siracusa')[0].value,105);
  assert.equal(effects('kazimierz',{deployments:9})[0].value,1.5);
  assert.equal(effects('kazimierz',{deployments:2})[0].value,0.4);
  assert.deepEqual(effects('raid',{layers:49}),[]);
  assert.deepEqual(effects('raid',{layers:50,raiding:true}).map(e=>e.value),[0.75,50]);
  assert.equal(effects('defender',{isElite:true})[0].value,1.4);
  assert.equal(effects('defender')[0].value,1.2);
  assert.equal(effects('elite')[0].value,0.3);
  assert.deepEqual(mode.afterFieldChange(select('sargon'),'covenant','yan'),select('yan'));
});

test('阿戈尔通过原有最终加算结算；手填值不受前面的直接乘算放大', () => {
  const state = setModeSelection(createInitialState(),'weishu');
  state.skill.selfAtkPct = 100;
  state.modeState.weishu = {...select('aegir'),absorbedAtk:500};
  const restored = decodeState(encodeState(state));
  assert.equal(calculate(restored,{adapter:mode}).summary.finalAtk,630*2.06+500);
});

test('多盟约独立层数、装备与停用；不注入任何伤害后处理钩子', () => {
  const state = setModeSelection(createInitialState(), 'weishu');
  const change = (k,v) => { state.modeState.weishu = mode.afterFieldChange(state.modeState.weishu,k,v); };
  state.modeState.weishu = select('yan');
  change('yan:temporary',20);
  change('add','agile'); change('agile:layers',40);
  change('add','victoria'); change('victoria:count',6); change('victoria:advancedEquip',1);
  change('add','yan');
  const config = state.modeState.weishu;
  assert.equal(config.rows.length,3);
  const output = mode.evaluate({modeState:config});
  assert.deepEqual(output.effects.map(e=>e.value),[1.31,50,2.05,1.2]);
  assert.equal(output.hooks, undefined);
  assert.deepEqual(decodeState(encodeState(state)),state);
  const html = renderControls(state,mode,{});
  assert.match(html,/data-mode-field="yan:temporary" value="20"/);
  assert.match(html,/data-mode-field="victoria:advancedEquip" value="1"/);
  change('victoria:enabled',false);
  change('agile:remove',true);
  const after = mode.evaluate({modeState:state.modeState.weishu});
  assert.deepEqual(after.effects.map(e=>e.value),[1.31]);
  assert.equal(after.hooks, undefined);
  change('victoria:enabled',true);
  assert.equal(state.modeState.weishu.rows[1].advancedEquip,1);
});

test('16 个已计入盟约逐项核对数值，10 个仅查阅盟约不产生伤害或增益', () => {
  const check = (id, options, expected = [], components = []) => {
    const output = evaluate(id, options);
    assert.equal(output.effects.length, expected.length, id);
    expected.forEach(([type, effectMode, value], index) => {
      const effect = output.effects[index];
      assert.equal(effect.type, type, `${id}[${index}] type`);
      assert.equal(effect.mode, effectMode, `${id}[${index}] mode`);
      if (value === 0) assert.equal(effect.value, 0, `${id}[${index}] value`);
      else near(effect.value, value, `${id}[${index}] value: `);
    });
    assert.equal(output.damageComponents.length, components.length, id);
    components.forEach(([damageType, scale, trigger], index) => {
      const component = output.damageComponents[index];
      assert.equal(component.damageType, damageType, `${id} component type`);
      assert.equal(component.trigger.type, trigger, `${id} component trigger`);
      near(component.base.scale, scale, `${id} component scale: `);
    });
    return { id, output };
  };
  const cases = [
    check('yan', {count:3,layers:100}, [['attack','directPct',1.13]]),
    check('yan', {count:5,layers:100}, [['attack','directPct',1.13]]),
    check('yan', {count:6,layers:100}, [['attack','directPct',1.13]], [['elemental',0.06,'onAttack']]),
    check('sargon', {count:3,layers:50,activeCasts:4}, [['aspd','add',48]]),
    check('victoria', {count:3,layers:100,normalEquip:1,advancedEquip:0}, [['damageScale','mult',2.05]]),
    check('victoria', {count:6,layers:100,normalEquip:1,advancedEquip:1}, [['damageScale','mult',2.05],['attack','directPct',1.2]]),
    check('victoria', {count:3,layers:100,normalEquip:0,advancedEquip:0}, []),
    check('kjerag', {count:3,layers:100,targetCold:false}, [['damageScale','mult',1.25]]),
    check('kjerag', {count:3,layers:100,targetCold:true}, [['damageScale','mult',2.35]]),
    check('aegir', {count:3,absorbedAtk:420}, [['attack','finalAdd',420]]),
    check('siracusa', {count:3,layers:50}, [['aspd','add',65]]),
    check('kazimierz', {count:3,layers:100,deployments:8}, [['attack','directPct',1.5]]),
    check('kazimierz', {count:6,layers:100,deployments:1}, [['attack','directPct',0.2]],[['true',0.65,'onHit']]),
    check('ursus', {count:3,layers:100}, [['attack','directPct',1.1]]),
    check('leithania', {count:3,layers:100}, [['attack','directPct',1.3]]),
    check('precision', {count:2,layers:50}, [['attack','directPct',0.7]]),
    check('precision', {count:3,layers:50}, [['attack','directPct',0.7],['defPen','pct',0.3],['resPen','pct',0.3]]),
    check('agile', {count:2,layers:200}, [['aspd','add',210]]),
    check('raid', {count:2,layers:50,raiding:true}, [['attack','directPct',0.75],['aspd','add',50]]),
    check('raid', {count:2,layers:50,raiding:false}, [['aspd','add',50]]),
    check('defender', {count:2,isElite:false}, [['damageScale','mult',1.2]]),
    check('defender', {count:2,isElite:true}, [['damageScale','mult',1.4]]),
    check('solo', {count:1}, [['attack','directPct',0.6]]),
    check('elite', {count:2}, [['attack','directPct',0.3]]),
    check('arcane', {count:2,layers:100}, [],[['arts',0.6,'onDamage']]),
    check('arcane', {count:3,layers:100}, [],[['arts',0.6,'onDamage']]),
  ];
  const implemented = Object.entries(rules).filter(([,rule]) => rule.calc).map(([id]) => id).sort();
  assert.deepEqual([...new Set(cases.map(({id}) => id))].sort(), implemented);
  assert.equal(implemented.length, 16);
  const documented = Object.entries(rules).filter(([,rule]) => !rule.calc);
  assert.equal(documented.length, 10);
  for (const [id, rule] of documented) {
    const output = evaluate(id);
    assert.deepEqual(output.effects, [], id);
    assert.deepEqual(output.damageComponents, [], id);
    assert.ok(output.warnings.some(text => text.includes(`【${rule.label}】仅供查阅`)), id);
  }
  const arcaneWarning = evaluate('arcane',{count:3,layers:100}).warnings.join('');
  assert.match(arcaneWarning, /奥术按直接附伤计入总伤/);
  assert.match(arcaneWarning, /按当前有效法抗结算/);
  assert.match(rules.arcane.detail, /元素伤害是否触发降抗，尚待确认/);
  assert.match(evaluate('victoria',{count:3,layers:100,normalEquip:0,advancedEquip:0}).warnings.join(''), /装备数为 0/);
  assert.deepEqual(effects('solo',{count:2}), []);
});

test('规程 V3_1：规则文案采用当前维护数值，旧方向数值不再出现', () => {
  const text = id => `${rules[id].formula} ${rules[id].detail} ${rules[id].calc ?? ''}`;
  assert.match(text('yan'), /6% 的随机元素损伤/);
  assert.match(text('yan'), /40 \+ 0\.3 × 层数/);
  assert.doesNotMatch(text('yan'), /20% 的随机|80 \+ 1\.5/);
  assert.match(text('sargon'), /800 \+ 4 × 层数/);
  assert.match(text('sargon'), /5000 \+ 25 × 层数/);
  assert.doesNotMatch(text('sargon'), /1200/);
  assert.match(text('kazimierz'), /65% 的真实伤害/);
  assert.doesNotMatch(text('kazimierz'), /55%/);
  assert.match(text('siracusa'), /30% 概率/);
  assert.match(text('siracusa'), /800 \+ 10 × 层数/);
  assert.doesNotMatch(text('siracusa'), /3% 概率|5000 \+ 50/);
  assert.match(text('kjerag'), /雪山巨人/);
  assert.doesNotMatch(text('kjerag'), /寒风|每 25 秒/);
  assert.match(text('arcane'), /尚待确认/);
  assert.doesNotMatch(text('arcane'), /元素伤害不触发降抗/);
  assert.match(text('swift'), /min\(20 \+ 0\.35 × 层数, 100\)%/);
  assert.match(text('miracle'), /min\(18 \+ 0\.25 × 层数, 100\)%/);
  assert.equal(mode.edition, '规程 · V3_1 / year#1');
});

test('盟约表单覆盖所有可计算条目，谢拉格显示永久/临时层数与寒冷目标开关', () => {
  const layerRules = new Set(['yan','sargon','victoria','kjerag','siracusa','kazimierz',
    'ursus','leithania','precision','agile','raid','arcane']);
  const conditional = {
    sargon:['activeCasts'], kjerag:['targetCold'], aegir:['absorbedAtk'], kazimierz:['deployments'],
    defender:['isElite'], raid:['raiding'], victoria:['normalEquip','advancedEquip'],
  };
  for (const [id, rule] of Object.entries(rules)) {
    const group = mode.getFields(select(id)).find(field => field.type === 'group' && field.key === id);
    assert.ok(group, id);
    const keys = group.fields.map(field => field.key.slice(id.length + 1));
    if (!rule.calc) {
      assert.deepEqual(keys, ['remove'], id);
      continue;
    }
    assert.ok(keys.includes('enabled'), id);
    assert.ok(keys.includes('count'), id);
    if (layerRules.has(id)) {
      assert.ok(keys.includes('layers'), id);
      assert.ok(keys.includes('temporary'), id);
    } else {
      assert.ok(!keys.includes('layers') && !keys.includes('temporary'), id);
    }
    for (const key of conditional[id] ?? []) assert.ok(keys.includes(key), `${id}:${key}`);
  }
  const kjerag = select('kjerag');
  assert.equal(kjerag.layers, 100);
  assert.equal('targetCold' in kjerag, false);
  const group = mode.getFields(kjerag).find(field => field.type === 'group' && field.key === 'kjerag');
  const cold = group.fields.find(field => field.key === 'kjerag:targetCold');
  assert.equal(cold.type, 'checkbox');
  assert.equal(cold.value, false);
  const checked = mode.getFields({rows:[{covenant:'kjerag',enabled:true,targetCold:true}]})
    .find(field => field.type === 'group' && field.key === 'kjerag')
    .fields.find(field => field.key === 'kjerag:targetCold');
  assert.equal(checked.value, true);
});

test('谢拉格寒冷状态接入网页控件、分享能力校验', () => {
  const state = setModeSelection(createInitialState(),'weishu');
  const change = (key, value) => { state.modeState.weishu = mode.afterFieldChange(state.modeState.weishu,key,value); };
  change('add','kjerag');
  assert.equal(state.modeState.weishu.rows[0].layers,100);
  assert.equal('targetCold' in state.modeState.weishu.rows[0],false);
  assert.equal(mode.summary(state.modeState.weishu),'谢拉格 3人 100层');
  change('kjerag:temporary',25);
  assert.equal(mode.summary(state.modeState.weishu),'谢拉格 3人 125层');
  change('kjerag:targetCold',true);
  assert.equal(state.modeState.weishu.rows[0].targetCold,true);
  assert.equal(mode.summary(state.modeState.weishu),'谢拉格 3人 125层 · 寒冷/冻结目标');
  near(mode.evaluate({modeState:state.modeState.weishu}).effects[0].value,2.6);

  const html = renderControls(state,mode,{});
  assert.match(html,/data-mode-field="kjerag:layers" value="100"/);
  assert.match(html,/data-mode-field="kjerag:temporary" value="25"/);
  assert.match(html,/data-mode-field="kjerag:targetCold"[^>]*checked/);

  const token = encodeState(state);
  const raw = JSON.parse(Buffer.from(token,'base64url').toString());
  assert.ok(raw.requiredFeatures.includes('weishu-kjerag-target-v1'));
  const restored = decodeState(token);
  assert.deepEqual(restored,normalizeState(state));
  assert.equal(restored.modeState.weishu.rows[0].targetCold,true);

  const tampered = structuredClone(raw);
  tampered.requiredFeatures = tampered.requiredFeatures.filter(feature => feature !== 'weishu-kjerag-target-v1');
  assert.equal(decodeState(Buffer.from(JSON.stringify(tampered)).toString('base64url')),null);

  const oldRaw = structuredClone(tampered);
  delete oldRaw.modeState.weishu.rows[0].targetCold;
  const old = decodeState(Buffer.from(JSON.stringify(oldRaw)).toString('base64url'));
  assert.ok(old);
  assert.equal('targetCold' in old.modeState.weishu.rows[0],false);
  assert.equal(mode.evaluate({modeState:old.modeState.weishu}).effects[0].value,1.25);

  change('kjerag:targetCold',false);
  assert.equal('targetCold' in state.modeState.weishu.rows[0],false);
  const unchecked = renderControls(state,mode,{});
  assert.ok(!/data-mode-field="kjerag:targetCold"[^>]*checked/.test(unchecked));
  const normalRaw = JSON.parse(Buffer.from(encodeState(state),'base64url').toString());
  assert.ok(!normalRaw.requiredFeatures.includes('weishu-kjerag-target-v1'));

  const legacy = setModeSelection(createInitialState(),'weishu');
  legacy.modeState.weishu = {...select('kjerag'),targetCold:true};
  assert.deepEqual(decodeState(encodeState(legacy)),normalizeState(legacy));
});

test('锏 · 纯粹的武力专三：原生谢拉格寒冷+卡西米尔+莱塔尼亚+维多利亚+灵巧与手算一致', () => {
  let state = setOperatorSelection(createInitialState(),'char_4116_blkkgt');
  state = setSkillSelection(state,'sk1');
  state = setSkillLevelSelection(state,10);
  state = setModeSelection(state,'weishu');
  state.enemy.defense = 0;
  state.enemy.resistance = 0;
  state.enemy.fragile = [];
  let config = state.modeState.weishu;
  for (const [key,value] of [
    ['add','kazimierz'],['kazimierz:deployments',8],['kazimierz:layers',100],
    ['add','kjerag'],['kjerag:layers',100],['kjerag:targetCold',true],
    ['add','leithania'],['leithania:layers',100],
    ['add','victoria'],['victoria:layers',100],
    ['add','agile'],['agile:layers',200],
  ]) config = mode.afterFieldChange(config,key,value);
  state.modeState.weishu = config;

  const result = calculate(state,{adapter:mode});
  near(result.summary.finalAtk,2603);
  near(result.summary.aspd,310);
  assert.equal(result.summary.frames,8);
  near(result.summary.finalDamage,29243.16923);
  near(result.summary.roundDamage,58486.33846);
  const breakdown = result.attackBreakdown;
  assert.equal(breakdown.normal.label, '普通攻击');
  assert.equal(breakdown.normal.hits, 2);
  assert.equal(breakdown.normal.expected, true);
  near(breakdown.normal.single,13292.34965);
  near(breakdown.normal.round,26584.6993);
  assert.equal(breakdown.skill.label, '纯粹的武力');
  assert.equal(breakdown.skill.levelLabel, '专精三');
  assert.equal(breakdown.skill.hits, 2);
  near(breakdown.skill.single,29243.16923);
  near(breakdown.skill.round,58486.33846);
  const panel = renderResultPanel(result,state,mode);
  assert.match(panel,/普攻与技能伤害/);
  assert.match(panel,/26,584\.70/);
  assert.match(panel,/58,486\.34/);

  const normalState = structuredClone(state);
  normalState.skill.attackScale = 1;
  const normal = calculate(normalState,{adapter:mode});
  near(normal.summary.finalDamage,13292.34965);
  near(normal.summary.roundDamage,26584.6993);
  near((result.summary.roundDamage + 2 * normal.summary.roundDamage) / 3 / 0.4,93046.44755);

  const normalTarget = structuredClone(state);
  delete normalTarget.modeState.weishu.rows.find(row => row.covenant === 'kjerag').targetCold;
  near(calculate(normalTarget,{adapter:mode}).summary.roundDamage,31109.7545);
});

test('普攻与技能对照只对剑豪的多段下次攻击技能生成，不改变原技能结果', () => {
  const fallback = calculate(createInitialState(), { adapter: mode });
  assert.equal(fallback.attackBreakdown, undefined);
  let state = setOperatorSelection(createInitialState(), 'char_4116_blkkgt');
  state = setSkillSelection(state, 'sk2');
  state = setSkillLevelSelection(state, 10);
  assert.equal(calculate(state, { adapter: mode }).attackBreakdown, undefined);

  state = setSkillSelection(state, 'sk1');
  state = setSkillLevelSelection(state, 7);
  const result = calculate(state, { adapter: mode });
  assert.equal(result.summary.attackScale, 1.9);
  assert.equal(result.attackBreakdown.skill.hits, 2);
  near(result.attackBreakdown.skill.single, result.summary.finalDamage);
  assert.ok(result.attackBreakdown.normal.single < result.attackBreakdown.skill.single);
});

test('盟约组合框渲染选项与隐藏select标记，点击委托会触发change', () => {
  const field = mode.getFields({})[0];
  const html = renderCovenantPicker(field, 'weishu-add');
  assert.equal((html.match(/data-covenant-option(?=[\s>])/g) ?? []).length, 26);
  assert.match(html, /data-value="yan"/);
  assert.match(html, /<select[^>]*data-covenant-native[^>]*data-mode-field="add"[^>]*hidden/);

  class FakeEvent {
    constructor(type, init = {}) { this.type = type; this.bubbles = Boolean(init.bubbles); }
  }
  const createNode = (props = {}) => {
    const listeners = new Map();
    const classes = new Set();
    const node = {
      value: '', hidden: false, dataset: {}, isConnected: true, ownerDocument: null,
      listeners,
      classList: {
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        contains: name => classes.has(name),
        toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
      },
      addEventListener(type, fn) {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      setAttribute() {}, removeAttribute() {},
      contains: () => false,
      ...props,
    };
    node.dispatchEvent = event => {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
      return true;
    };
    return node;
  };

  const doc = { defaultView: { Event: FakeEvent }, addEventListener() {} };
  const root = createNode();
  root.ownerDocument = doc;
  const container = createNode({
    querySelector: () => null,
    querySelectorAll: selector => (selector === '[data-covenant-option]' ? [option] : []),
  });
  const input = createNode();
  const panel = createNode({ hidden: true });
  const native = createNode({ value: 'none', options: [{ value: 'none' }, { value: 'yan' }] });
  const option = createNode({
    dataset: { value: 'yan', covenantSearch: '炎 灼燃' },
    closest(selector) {
      if (selector === '[data-covenant-option]') return option;
      if (selector === '[data-covenant-picker]') return container;
      return null;
    },
  });
  Object.assign(container, {
    querySelector: selector => ({
      '[data-covenant-native]': native,
      '[data-covenant-input]': input,
      '[data-covenant-panel]': panel,
    })[selector] ?? null,
  });
  for (const node of [container, input, panel, native, option]) node.ownerDocument = doc;

  installCovenantPicker(root);
  let changes = 0;
  native.addEventListener('change', event => {
    changes += 1;
    assert.equal(event.type, 'change');
    assert.equal(event.bubbles, true);
  });
  const click = root.listeners.get('click')?.[0];
  assert.equal(typeof click, 'function');
  click({ target: option, preventDefault() {} });
  assert.equal(native.value, 'yan');
  assert.equal(changes, 1);
  assert.equal(input.value, '');
});
