import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRTS_INTRINSICS as snapshot } from '../../../src/tools/source/prts-intrinsics.js';
import { PASSIVES, PASSIVES_V2 } from '../../../src/runtime/data/passives.generated.js';
import { buildPassives, compileSpecials, extractPassives, savePassives } from '../../../src/tools/build-passives.mjs';

function edited(name, edit) {
  const rows = snapshot.slice();
  const index = rows.findIndex(op => op.name === name);
  rows[index] = structuredClone(rows[index]);
  edit(rows[index]);
  return rows;
}

test('离线编译可重复，逐天赋分类，只有已审核对象进入运行表', async () => {
  const output = buildPassives(snapshot);
  await savePassives(output, true);
  const { rules, records } = extractPassives(snapshot);
  assert.deepEqual(rules, PASSIVES);
  assert.ok(!PASSIVES.has('char_130_doberm'));
  assert.ok(!PASSIVES_V2.has('char_130_doberm'));
  assert.ok(!rules.has('char_130_doberm'));
  const dobermann = records.find(record => record.operator === '杜宾' && record.name === '新人教官');
  assert.ok(dobermann);
  assert.notEqual(dobermann.status, '已接入');
  assert.equal(dobermann.rule, undefined);
  assert.equal(records.length, snapshot.reduce((n, op) => n + op.talents.length, 0));
  assert.equal(new Set(records.map(r => r.talent)).size, records.length);
  for (const name of ['芙蓉']) {
    const row = records.find(r => r.operator === name);
    assert.equal(row.status, '候选');
    assert.ok(!rules.has(row.id));
  }
  for (const name of ['泡普卡', '石英', '坚雷', '史都华德', '安德切尔', '小满', '但书']) {
    assert.equal(records.find(r => r.operator === name).status, '已接入');
  }
  for (const name of ['电弧', '多萝西', 'Lancet-2', '远山', '诗怀雅']) {
    const rows = records.filter(r => r.operator === name);
    assert.ok(rows.length && rows.every(r => !r.rule), name);
  }
});

test('从原文取数而非写死，按满级条件选择，不依赖版本排列顺序', () => {
  const rows = edited('香草', op => {
    const variants = op.talents[0].variants;
    variants.find(v => v.requirements.level === 55).text = '攻击力+9.5%';
    variants.reverse();
  });
  assert.deepEqual(extractPassives(rows).rules.get('char_240_wyvern')[0].base, [[9.5, 0]]);
});

test('已审核天赋改成条件效果、门槛异常或原文冲突时阻止发布', () => {
  for (const change of [
    op => { op.talents[0].variants[1].text = '攻击空中敌人时，攻击速度+12'; },
    op => { op.talents[0].variants[1].text = '攻击速度+12%'; },
    op => { op.talents[0].variants[1].requirements.special = '提升Ⅱ'; },
    op => { op.talents[0].variants[1].requirements.potentialMin = 3; },
    op => { op.talents[0].variants[1].enhanced = null; },
    op => { op.talents[0].potentialEnhanceAt = 4; },
    op => { op.talents[1].variants[2].enhanced.requirements.moduleStage = 2; },
    op => { op.modules[0].talents[1].text = '攻击力+999%'; },
    op => { op.modules[0].talents.pop(); },
    op => { op.talents[1].variants.push(op.talents[1].variants[0]); },
  ]) assert.throws(() => buildPassives(edited('能天使', change)), /常驻天赋审核失败/);
});

test('特例模组校验覆盖 components 与 omissions，且重复注册直接失败', () => {
  const operator = {
    id: 'test_special', name: '测试干员',
    modules: [{
      id: 'test_mod', type: 'X',
      talents: [{ stage: 2, targetTalent: '测试天赋', change: 'update', text: '模组文本' }],
    }],
    talents: [{
      id: 'test_talent', order: 1,
      variants: [
        { name: '测试天赋', requirements: { elite: 2, text: '精英2' }, text: '基础文本' },
        {
          name: '测试天赋',
          requirements: { elite: 2, moduleType: 'X', moduleStage: 2, text: '精英2 X模组2级' },
          text: '模组文本',
        },
      ],
    }],
  };
  const spec = parse => ({
    operator: '测试干员', talent: '测试天赋',
    parse: text => parse(text === '模组文本'),
  });
  const componentSpec = spec(isModule => ({ effects: [], components: isModule ? [{ id: 'extra' }] : [] }));
  assert.doesNotThrow(() => compileSpecials([operator], [componentSpec]));
  assert.throws(() => compileSpecials([operator], [componentSpec, componentSpec]), /重复注册/);

  const badComponentOperator = structuredClone(operator);
  badComponentOperator.modules[0].talents[0].text = '基础文本';
  assert.throws(() => compileSpecials([badComponentOperator], [componentSpec]),
    /更新文本的解析结果与天赋版本不一致/);

  const omissionSpec = spec(isModule => ({ effects: [], omissions: isModule ? ['未计入附带效果'] : [] }));
  const badOmissionOperator = structuredClone(operator);
  badOmissionOperator.modules[0].talents[0].text = '基础文本';
  assert.throws(() => compileSpecials([badOmissionOperator], [omissionSpec]),
    /更新文本的解析结果与天赋版本不一致/);
});
