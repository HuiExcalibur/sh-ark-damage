import test from 'node:test';
import assert from 'node:assert/strict';
import { createDispatcher, resolveExecutionType } from '../src/runtime/engine/dispatch.js';

const overloadComposition = type => ({ type, timing: 'continuous', splitRatio: 0.5, duration: 4, parts: [] });
const noCall = () => { throw new Error('不应调用'); };

test('旧五路兼容：默认 direct，保留合法共存的优先级', () => {
  assert.equal(resolveExecutionType({}), 'direct');
  assert.equal(resolveExecutionType({ attackProc: { chance: 0.5 }, damageComponents: [] }), 'direct');
  assert.equal(resolveExecutionType({ independentOnly: true }), 'independent');
  assert.equal(resolveExecutionType({ composition: { type: 'fixed' }, closeAt: 8 }), 'fixed');
  assert.equal(resolveExecutionType({ composition: overloadComposition('overload') }), 'overload');
  assert.equal(resolveExecutionType({ progression: { type: 'hits' } }), 'progression');
  assert.equal(
    resolveExecutionType({ independentOnly: true, composition: { type: 'fixed' }, damageComponents: [{}] }),
    'independent',
  );
  assert.equal(
    resolveExecutionType({ independentOnly: true, composition: overloadComposition('overload') }),
    'independent',
  );
});

test('显式类型一致时通过，缺失旧标记不能强制内置特殊路径', () => {
  assert.equal(resolveExecutionType({ executionType: 'direct' }), 'direct');
  assert.equal(resolveExecutionType({ independentOnly: true, executionType: 'independent' }), 'independent');
  assert.equal(resolveExecutionType({ composition: { type: 'fixed' }, executionType: 'fixed' }), 'fixed');
  assert.equal(resolveExecutionType({ composition: overloadComposition('overload'), executionType: 'overload' }), 'overload');
  assert.equal(resolveExecutionType({ progression: { type: 'hits' }, executionType: 'progression' }), 'progression');
  for (const special of ['independent', 'fixed', 'overload', 'progression']) {
    assert.throws(
      () => resolveExecutionType({ executionType: special }),
      error => error instanceof TypeError && error.message.includes(special) && /标记/.test(error.message),
    );
  }
});

test('显式类型与旧标记冲突、互斥旧标记及未知组合在单段求值前报错', () => {
  const conflicts = [
    [{ independentOnly: true, executionType: 'direct' }, /冲突/],
    [{ independentOnly: true, executionType: 'fixed' }, /冲突/],
    [{ composition: { type: 'fixed' }, executionType: 'overload' }, /冲突/],
    [{ composition: overloadComposition('overload'), executionType: 'fixed' }, /冲突/],
    [{ progression: { type: 'hits' }, executionType: 'direct' }, /冲突/],
    [{ composition: { type: 'fixed' }, executionType: 'custom-test' }, /冲突/],
    [{ independentOnly: true, composition: { type: 'fixed' }, executionType: 'fixed' }, /冲突/],
    [{ independentOnly: true, composition: overloadComposition('overload'), executionType: 'overload' }, /冲突/],
    [{ composition: { type: 'fixed' }, progression: { type: 'hits' } }, /固定分段不支持命中推进/],
    [{ composition: overloadComposition('overload'), progression: { type: 'hits' } }, /过载组合不支持命中推进/],
    [{ independentOnly: true, progression: { type: 'hits' } }, /无主击结算/],
    [{ composition: overloadComposition('unknown') }, /composition\.type=unknown/],
    [{ composition: overloadComposition('constructor') }, /composition\.type=constructor/],
    [{ composition: overloadComposition(123) }, /composition\.type=123/],
    [{ composition: null }, /组合接口无效/],
    [{ independentOnly: true, composition: overloadComposition('unknown') }, /composition\.type=unknown/],
    [{ independentOnly: true, composition: overloadComposition(123) }, /composition\.type=123/],
    [{ independentOnly: true, composition: null }, /组合接口无效/],
  ];
  for (const [facts, pattern] of conflicts) {
    assert.throws(() => resolveExecutionType(facts), pattern);
  }
  for (const type of ['unknown', 'constructor', 123]) {
    assert.throws(
      () => resolveExecutionType({ composition: overloadComposition(type) }),
      error => error.message.includes('composition.type') && !error.message.includes('过载'),
    );
    assert.throws(
      () => resolveExecutionType({ independentOnly: true, composition: overloadComposition(type) }),
      error => error.message.includes('composition.type') && !error.message.includes('过载'),
    );
  }
});

test('工厂恰好派发一次并返回实现结果，注册项顺序与非法结构校验', () => {
  const calls = [];
  const context = { id: 'ctx' };
  const plan = { facts: {}, marker: 1 };
  const settle = () => { throw new Error('示例实现不调用 settle'); };
  const handler = (inputPlan, inputSettle, inputContext) => {
    calls.push({ inputPlan, inputSettle, inputContext });
    return { ok: true };
  };
  const dispatch = createDispatcher([['direct', handler]]);
  assert.deepEqual(dispatch(plan, settle, context), { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].inputPlan, plan);
  assert.equal(calls[0].inputSettle, settle);
  assert.equal(calls[0].inputContext, context);
  assert.equal(typeof dispatch, 'function');

  assert.throws(() => createDispatcher(null), /可迭代/);
  assert.throws(() => createDispatcher(['direct', handler]), /\[类型, 实现函数\]/);
  assert.throws(() => createDispatcher([['direct']]), /\[类型, 实现函数\]/);
  assert.throws(() => createDispatcher([['direct', handler, 'extra']]), /\[类型, 实现函数\]/);
  assert.throws(() => createDispatcher([[123, handler]]), /非空字符串/);
  assert.throws(() => createDispatcher([['', handler]]), /非空字符串/);
  assert.throws(() => createDispatcher([['toString', handler]]), /无效执行类型/);
  assert.throws(() => createDispatcher([['__proto__', handler]]), /无效执行类型/);
  assert.throws(() => createDispatcher([['direct', 'not-a-function']]), /必须是函数/);
});

test('重复注册失败且指出冲突类型，改变加载顺序也不能相互覆盖', () => {
  const first = () => 'first';
  const second = () => 'second';
  for (const entries of [
    [['duplicate', first], ['duplicate', second]],
    [['duplicate', second], ['duplicate', first]],
  ]) {
    assert.throws(
      () => createDispatcher(entries),
      error => error instanceof TypeError && /重复注册/.test(error.message) && error.message.includes('duplicate'),
    );
  }
});

test('注册表初始化后不可改写，源列表后续修改不影响绑定', () => {
  const original = () => 'original';
  const replacement = () => 'replacement';
  const entries = [['custom', original]];
  const dispatch = createDispatcher(entries);
  entries.push(['late', replacement]);
  entries[0][1] = replacement;

  assert.equal(dispatch({ facts: { executionType: 'custom' } }, noCall), 'original');
  assert.throws(
    () => dispatch({ facts: { executionType: 'late' } }, noCall),
    /未知执行类型/,
  );
  assert.equal(Object.isFrozen(dispatch), true);
  assert.equal('registry' in dispatch, false);
  assert.equal(dispatch.registry, undefined);
  assert.equal(dispatch.set, undefined);
  assert.throws(() => {
    dispatch.registry = new Map();
  }, TypeError);
  assert.throws(() => {
    dispatch.set = () => {};
  }, TypeError);
});

test('不同实例互不污染，扩展测试类型只在所属实例可派发', () => {
  const customCalls = [];
  const custom = (plan, settle, context) => {
    customCalls.push({ plan, settle, context });
    return settle(plan);
  };
  const withCustom = createDispatcher([
    ['direct', (plan, settle) => settle(plan)],
    ['custom-test', custom],
  ]);
  const withoutCustom = createDispatcher([
    ['direct', (plan, settle) => settle(plan)],
  ]);
  const plan = { facts: { executionType: 'custom-test' } };
  const settled = [];
  const settle = input => {
    settled.push(input);
    return { damage: 7 };
  };
  const context = { run: 1 };

  assert.deepEqual(withCustom(plan, settle, context), { damage: 7 });
  assert.equal(customCalls.length, 1);
  assert.equal(customCalls[0].plan, plan);
  assert.equal(customCalls[0].settle, settle);
  assert.equal(customCalls[0].context, context);
  assert.equal(settled.length, 1);

  let extraSettleCalls = 0;
  assert.throws(
    () => withoutCustom(plan, () => { extraSettleCalls += 1; }, context),
    /未知执行类型/,
  );
  assert.equal(extraSettleCalls, 0);
  assert.equal(withCustom({ facts: {} }, settle, context).damage, 7);
});

test('未知显式类型、非字符串和原型名在调用实现与单段结算前报错', () => {
  const calls = [];
  const handler = (plan, settle, context) => {
    calls.push(context);
    return settle(plan);
  };
  const dispatch = createDispatcher([
    ['direct', handler],
    ['custom-test', handler],
  ]);
  let settleCalls = 0;
  const settle = () => { settleCalls += 1; };

  for (const [executionType, pattern] of [
    ['unknown-type', /未知执行类型/],
    ['constructor', /无效执行类型/],
    ['toString', /无效执行类型/],
    [123, /非空字符串/],
    [null, /非空字符串/],
    ['', /非空字符串/],
  ]) {
    assert.throws(
      () => dispatch({ facts: { executionType } }, settle, {}),
      pattern,
    );
  }
  assert.equal(calls.length, 0);
  assert.equal(settleCalls, 0);
});

test('独立标记叠加未知组合类型时在路径选择前拒绝，不调用实现与单段结算', () => {
  const calls = [];
  const handler = (plan, settle, context) => {
    calls.push(context);
    return settle(plan);
  };
  const dispatch = createDispatcher([
    ['direct', handler],
    ['independent', handler],
    ['fixed', handler],
    ['overload', handler],
  ]);
  let settleCalls = 0;
  const settle = () => { settleCalls += 1; };

  for (const [type, value] of [['unknown', 'unknown'], ['constructor', 'constructor'], [123, '123']]) {
    assert.throws(
      () => dispatch({
        facts: {
          independentOnly: true,
          composition: overloadComposition(type),
        },
      }, settle, {}),
      error => error instanceof TypeError
        && error.message.includes('composition.type')
        && error.message.includes(value)
        && !error.message.includes('过载'),
    );
  }
  assert.throws(
    () => dispatch({ facts: { composition: overloadComposition('unknown') } }, settle, {}),
    /composition\.type=unknown/,
  );
  assert.equal(calls.length, 0);
  assert.equal(settleCalls, 0);
});
