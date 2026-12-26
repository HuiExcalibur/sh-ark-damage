import assert from 'node:assert/strict';

const core = (result) => {
  const { summary } = result;
  return {
    summary: {
      hitDamage: summary.hitDamage,
      roundDamage: summary.roundDamage,
      totalDamage: summary.totalDamage,
      dps: summary.dps,
      finalDamage: summary.finalDamage,
      attackRounds: summary.attackRounds,
      hitCount: summary.hitCount,
      parts: (summary.parts ?? []).map(part => ({
        id: part.id,
        totalDamage: part.totalDamage,
      })),
    },
    executions: result.executions.map(row => ({
      id: row.id,
      singleDamage: row.singleDamage,
      expectedCount: row.expectedCount,
      probability: row.probability,
      total: row.total,
    })),
    warnings: [...result.warnings],
  };
};

export function assertDeterministic(evaluate, plan) {
  const snapshot = structuredClone(plan);
  const evaluateAndCheck = (options) => {
    const result = options === undefined ? evaluate(plan) : evaluate(plan, options);
    assert.deepEqual(plan, snapshot, '求值不应修改输入 plan');
    return { result, core: core(result) };
  };

  const first = evaluateAndCheck();
  const second = evaluateAndCheck();
  const light = evaluateAndCheck({ trace: false });

  assert.deepEqual(second.core, first.core, '重复求值数值与警告应一致');
  assert.deepEqual(light.core, first.core, '追踪开关不应改变数值与警告');
  assert.ok(first.result.summary.steps?.length > 0, '默认求值应包含步骤');
  assert.equal(light.result.summary.steps, undefined, '关闭追踪不应输出步骤');
  return first.result;
}
