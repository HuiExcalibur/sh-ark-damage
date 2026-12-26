import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { analyze, markers, inspectLevel } from '../../../src/tools/build-skill-inventory.mjs';

const { rows } = JSON.parse(await readFile(new URL('../../../src/tools/source/skill-inventory.json', import.meta.url), 'utf8'));
const byName = (operator, name) => rows.find(r => r.operator === operator && r.name === name);

test('技能清单覆盖全部实际技能和各级描述，不依赖模板名判断是否有算法', () => {
  assert.equal(rows.length, 978);
  assert.equal(rows.flatMap(r => r.levels).length, 9729);
  assert.equal(rows.filter(r => r.note).length, 580);
  const annotated = rows.filter(r => r.levels.some(l => l.markers.some(m => m.symbol !== '±')));
  assert.equal(annotated.length, 384);
  assert.equal(annotated.filter(r => r.template === '技能').length, 5);
  assert.equal(rows.filter(r => r.range?.startsWith('<tabber>') && r.range.endsWith('</tabber>')).length, 6);
  assert.throws(() => analyze([{ ...rows[0], revision: -1 }]));
});

test('嵌套算法值、显示值和补充文字分别保留，不重复计为效果', () => {
  const values = markers('{{color|red|攻击力{{**|70%|{{color|blue|-30%}}}}}}{{±|[[数值范围|嘲讽等级]]}}{{+|1|易受击}}');
  assert.deepEqual(values.map(m => [m.symbol,m.algorithm,m.display]), [
    ['**','70%','-30%'], ['±','[[数值范围|嘲讽等级]]',''], ['+','1','易受击'],
  ]);
  assert.ok(rows.find(r => r.name === '部族技艺').range.includes('应用2级或以上模组'));
});

test('技能差异队列区分连续射击、充能和间隔变化，避免把后续属性当作间隔百分比', () => {
  assert.ok(byName('史都华德','强力击·α型').warnings.includes('倍率与提取值不同'));
  assert.ok(byName('灰喉','飞羽').warnings.includes('连续攻击次数与提取值不同'));
  assert.ok(!inspectLevel('可充能3次', {}).tags.includes('连击'));
  assert.ok(!byName('号角','终极防线').tags.includes('百分比间隔'));
  assert.ok(inspectLevel('攻击间隔缩短(*0.6)', {}).tags.includes('间隔倍率'));
  assert.ok(byName('能天使','过载模式').variants > 1);
});
