import '../../helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildEffects, parameter, selected } from '../../../src/tools/build-skill-effects.mjs';

const load = async path => JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
const sources = (await load('../../../src/tools/source/skill-inventory.json')).rows;
const reviews = await load('../../../src/tools/skill-effect-reviews.json');
const rows = buildEffects(sources,reviews);
const skill = (operator,name) => rows.find(r => r.operator === operator && r.name === name);

test('数值位置逐级覆盖，不将备注、±、显示文案计为第二份数值', () => {
  assert.equal(rows.length,384);
  assert.equal(rows.flatMap(r=>r.effects).length,564);
  const levels = rows.flatMap(r=>r.levels);
  assert.equal(levels.length,3804);
  assert.equal(levels.flatMap(l=>l.values).length,5580);
  assert.equal(levels.filter(l=>!l.values.length).length,15);
  assert.equal(skill('丰川祥子','新月的苏醒'),undefined);
  assert.deepEqual(parameter('(-65%)'),{value:-0.65,percent:true});
  assert.throws(()=>parameter('(+30%'));
  assert.throws(()=>parameter('1.2x'));
});

test('敌方减防不当自身攻击：加算负值与最终乘算因子分开', () => {
  const meteor = skill('流星','碎甲击');
  assert.equal(meteor.effects[0].target,'enemy');
  assert.equal(meteor.effects[0].operation,'finalMult');
  assert.equal(meteor.levels[0].values[0].value,0.8);
  const shell = skill('陨星','高爆弹头');
  assert.equal(shell.effects[0].target,'enemy');
  assert.equal(shell.levels[0].values[0].value,-130);
  assert.equal(shell.eligible,false);
});

test('无标记等级不插值，乘算间隔不转换成秒', () => {
  const angel = skill('能天使','过载模式');
  assert.deepEqual(angel.levels.slice(0,3).map(l=>l.values),[[],[],[]]);
  assert.equal(angel.levels.at(-1).values[0].value,-0.22);
  const chen = skill('赤刃明霄陈','赤霄·奔夜');
  assert.equal(chen.sample,1);
  assert.deepEqual(chen.levels.at(-1).values,[]);
  const indigo = skill('深靛','灯塔守卫者');
  assert.equal(indigo.levels.at(-1).values[0].value,0.2);
  assert.ok(indigo.warnings.includes('间隔乘区需独立审核'));
});

test('仅生成全等级与既有提取一致的替换候选，数值冲突必须排除', () => {
  const mel = rows.find(r=>r.operator==='玫兰莎');
  assert.deepEqual(mel.levels.at(-1).replacement,[{type:'attack',mode:'directPct',value:0.5}]);
  assert.equal(rows.find(r=>r.operator==='芙蓉').eligible,false);
  assert.equal(skill('吽','反制医疗模式').effects[1].state,'review');
  for (const name of ['远牙','冰酿','因陀罗','耀骑士临光']) {
    const conflict = rows.find(r=>r.operator===name && r.warnings.some(w=>/显示不符|单位需核对/.test(w)));
    assert.ok(conflict,name);
    assert.ok(conflict.levels.every(l=>!l.replacement));
  }
});

test('漏审、重复、原文变化、错误对象和错位均拒绝生成', () => {
  const row = selected(sources)[0];
  const review = reviews.find(([id])=>id===row.id);
  assert.throws(()=>buildEffects([row],[]));
  assert.throws(()=>buildEffects([row],[review,review]));
  assert.throws(()=>buildEffects([{...row,note:'修改'}],[review]));
  assert.throws(()=>buildEffects([row],[[row.id,review[1],[]]]));
  assert.throws(()=>buildEffects([row],[[row.id,review[1],[['atk','enemy','direct','']]]]));
});
