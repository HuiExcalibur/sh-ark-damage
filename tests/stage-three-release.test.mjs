import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { calculate } from '../src/runtime/application/calculate.js';
import { DATASET_VERSION } from '../src/runtime/data/versions.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection } from '../src/runtime/state/defaults.js';
import { ZERO_RULES } from '../src/runtime/data/active-data.js';

const matrix = JSON.parse(readFileSync(new URL('./fixtures/sixstar-release-matrix.json', import.meta.url)));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('发布复核不因本次场景或整匣汇总丢失原候选，单跳与下一击不冒充完整窗口', () => {
  const skills = matrix.rows.flatMap(row => row.skills);
  assert.equal(skills.filter(skill => skill.review?.ammo).length, 29);
  assert.equal(matrix.rows.find(row => row.name === '号角').skills[1].review.ammo, 10);
  assert.equal(skills.filter(skill => skill.review?.duration).length, 115);
  assert.equal(skills.filter(skill => skill.review).length, 144);
  for (const s of skills.filter(skill => skill.review?.phase)) {
    assert.ok(!s.checks.includes('有持续时间但未核定窗口'));
    const { duration, frames, fps, firstHit, attackRounds } = s.review;
    if (s.unit === '技能窗口') {
      assert.equal(firstHit, 'after');
      if (s.review.spans) {
        let frame = 0;
        let count = 0;
        for (const span of s.review.spans) {
          assert.equal(span.startFrame, frame + span.frames);
          frame += span.rounds * span.frames;
          count += span.rounds;
        }
        assert.equal(count, attackRounds);
        assert.ok(frame < duration * fps && frame + s.review.spans.at(-1).frames >= duration * fps);
        continue;
      }
      if (s.review.parts?.some(part => part.frames)) {
        assert.equal(s.review.parts.reduce((sum, part) => sum + part.duration, 0), s.review.windowDuration, s.name);
        let count = 0;
        for (const part of s.review.parts) {
          assert.equal(part.duration, s.review.windowDuration / s.review.parts.length, `${s.name} ${part.name}`);
          assert.equal(part.attackRounds, Math.ceil(part.duration * fps / part.frames - 1e-9) - 1, `${s.name} ${part.name}`);
          assert.ok(part.attackRounds * part.frames < part.duration * fps, `${s.name} ${part.name} 边界`);
          assert.ok((part.attackRounds + 1) * part.frames >= part.duration * fps, `${s.name} ${part.name} 边界`);
          count += part.attackRounds;
        }
        assert.equal(count, attackRounds, s.name);
      } else {
        assert.equal(attackRounds, Math.ceil(s.review.windowDuration * fps / frames - 1e-9) - 1);
      }
    } else if (s.unit === '浮游单元情景') {
      assert.equal(s.review.attackRounds, 0);
      assert.match(s.review.phase, /本体停攻/);
    } else if (s.name === '沸腾爆裂') {
      assert.equal(s.unit, '一次释放');
      assert.equal(s.review.skillHits, 9);
      close(s.damage, 15194.748603351955);
    } else if (s.name === '光辉旗帜') assert.equal(s.review.skillHits, 1);
    else if (s.name === '飞翔瞪射') {
      assert.equal(s.unit, '一次释放');
      assert.equal(s.castRounds, 1);
      assert.equal(s.review.duration, 4.2);
      assert.equal(s.review.skillHits, 2);
    }
    else if (s.name === '缺水的碎漩狂舞') assert.equal(s.castRounds, 6);
    else if (['铜印','护身尖刺'].includes(s.name)) assert.equal(s.castRounds, 1);
    else if (['折朽', '临界瞬爆', '绯红壁合', '提喻'].includes(s.name)) assert.equal(s.castRounds, duration * 2);
    else if (s.name === '封护') assert.equal(s.castRounds, duration);
    else if (s.name === '夏末游鳞') assert.equal(s.castRounds, 4);
    else if (s.name === '“得见光芒”') assert.equal(s.castRounds, 1);
    else if (s.name === '明日渺远不及') assert.equal(s.castRounds, 1);
    else if (s.name === '烽烟行刑场') assert.equal(s.castRounds, 3);
    else assert.equal(s.castRounds, duration);
  }
  assert.equal(skills.filter(skill => skill.unit === '零直接伤害').length, 59);
  assert.equal(skills.filter(skill => skill.unit === '待输入').length, 1);
  assert.equal(matrix.rows.find(row => row.name === '能天使').skills[0].unit, '下一击');
  assert.equal(matrix.rows.find(row => row.name === '伊芙利特').skills[2].castRounds, 20);
  assert.equal(matrix.rows.find(row => row.name === '玛恩纳').skills[2].review.duration, 28);
  assert.equal(skills.filter(skill => skill.review?.phase).length, 111);
  assert.deepEqual(
    skills.filter(skill => skill.review?.duration && !skill.review?.phase).map(skill => skill.name),
    ['食噬之印', '冰原秩序', '必须开辟的通路', '策略：熔毁'],
  );
  assert.equal(skills.filter(skill => skill.review?.parts).length, 5);
  for (const [name, index, rounds, durations, hits] of [
    ['号角', 2, [14, 14], [12, 12], [14, 14]],
    ['维什戴尔', 1, [8, 9], [12.5, 12.5], [8, 36]],
    ['塔露拉', 2, [6, 8], [18, 18], [6, 8]],
  ]) {
    const skill = matrix.rows.find(row => row.name === name).skills[index];
    const { parts, attackRounds, windowDuration } = skill.review;
    assert.equal(parts.length, 2, name);
    assert.deepEqual(parts.map(part => part.id), ['normal', 'overload'], name);
    assert.deepEqual(parts.map(part => part.attackRounds), rounds, name);
    assert.deepEqual(parts.map(part => part.duration), durations, name);
    assert.deepEqual(parts.map(part => part.hitCount), hits, name);
    assert.equal(parts.reduce((sum, part) => sum + part.attackRounds, 0), attackRounds, name);
    assert.equal(parts.reduce((sum, part) => sum + part.duration, 0), windowDuration, name);
    if (name === '塔露拉') assert.deepEqual(parts.map(part => part.frames), [80, 60], name);
  }
});

test('P 批固定分段：仇白与赤刃明霄陈按开场、持续、收尾分段，独立段不计普攻轮', () => {
  const skillOf = (operatorName, skillName) => {
    const row = matrix.rows.find(item => item.name === operatorName);
    return row.skills.find(item => item.name === skillName);
  };
  for (const c of [
    { operator: '仇白', skill: '承影', duration: 5, frames: 39,
      ids: ['open', 'window', 'end'], damageTypes: ['arts', 'physical', 'physical'],
      rounds: [1, 3, 1], hits: [1, 3, 1] },
    { operator: '赤刃明霄陈', skill: '赤霄·绝影-驰', duration: 6, frames: 33,
      ids: ['open', 'window'], damageTypes: ['arts', 'arts'],
      rounds: [1, 5], hits: [10, 5] },
  ]) {
    const s = skillOf(c.operator, c.skill);
    assert.equal(s.unit, '技能窗口', c.skill);
    assert.equal(s.review.duration, c.duration, c.skill);
    assert.equal(s.review.frames, c.frames, c.skill);
    assert.deepEqual(s.review.parts.map(part => part.id), c.ids, c.skill);
    assert.deepEqual(s.review.parts.map(part => part.damageType), c.damageTypes, c.skill);
    assert.deepEqual(s.review.parts.map(part => part.attackRounds), c.rounds, c.skill);
    assert.deepEqual(s.review.parts.map(part => part.hitCount), c.hits, c.skill);
    const timed = s.review.parts.filter(part => ['window', 'after'].includes(part.id));
    const independent = s.review.parts.filter(part => ['open', 'end'].includes(part.id));
    assert.ok(independent.every(part => part.attackRounds === 1), `${c.skill} 独立段执行一次`);
    assert.equal(s.review.attackRounds, timed.reduce((sum, part) => sum + part.attackRounds, 0), c.skill);
    assert.equal(timed.reduce((sum, part) => sum + part.attackRounds, 0), c.rounds[c.ids.indexOf('window')], c.skill);
  }
  const tower = skillOf('塔露拉', '阂断骤雪');
  assert.equal(tower.duration, null);
  assert.equal(tower.review, undefined);
  assert.ok(!matrix.rows.flatMap(row => row.skills)
    .some(skill => skill.name === '阂断骤雪' && skill.review?.duration));
  assert.match(tower.reason, /按固定分段估算/);
  assert.match(tower.reason, /受击反击/);
});

test('飞翔瞪射按 4.2 秒动作时长登记，不折算普攻轮数，默认一箭加落地一次', () => {
  const skills = matrix.rows.flatMap(row => row.skills);
  const skill = matrix.rows.find(row => row.name === '焰狐龙梓兰').skills.find(item => item.id === 'sk2');
  assert.equal(skill.unit, '一次释放');
  assert.equal(skill.review.duration, 4.2);
  assert.equal(skill.castRounds, 1);
  assert.equal(skill.review.skillHits, 2);
  assert.ok(!skill.checks.includes('有持续时间但未核定窗口'));
  assert.match(skill.review.phase, /4\.2 秒仅.*动作时长/);
  assert.match(skill.review.phase, /不按普攻/);
  assert.match(skill.review.phase, /1–12/);
  assert.ok(skill.levels.every(level => level.castRounds === 1));
  assert.equal(skills.filter(item => item.review?.duration).length, 115);
});

test('固定耗弹批次：仅累加本体命中，首发停顿不减少弹数，等级变化按原文', () => {
  for (const [id, expected] of [
    ['char_1034_jesca2', 20], ['char_4123_ela', 40], ['char_4229_aphris', 20],
    ['char_1015_aglna2', [30, 30, 30, 30, 31, 31, 31, 33, 33, 33]],
  ]) {
    const base = setSkillSelection(setOperatorSelection(createInitialState(), id), 'sk3');
    const skill = matrix.rows.find(row => row.id === id).skills[2];
    for (let level = 1; level <= 10; level++) {
      const rounds = Array.isArray(expected) ? expected[level - 1] : expected;
      const { summary: metrics, coverage } = calculate(setSkillLevelSelection(base, level));
      assert.equal(metrics.castRounds, rounds, id);
      close(metrics.castDamage, rounds * metrics.roundDamage);
      assert.equal(metrics.dps, null);
      assert.match(coverage.reason, new RegExp(`${rounds} 发`));
      assert.doesNotMatch(coverage.reason + coverage.missing.join(''), /不乘弹药数|不计 40 发/);
    }
    assert.equal(skill.unit, '一次释放');
  }
});

test('爆裂黎明十档六发，专三逐段扣防，极高防御逐段保底', () => {
  const base = setSkillSelection(setOperatorSelection(createInitialState(), 'char_1035_wisdel'), 'sk3');
  for (let level = 1; level <= 10; level++) {
    const state = setSkillLevelSelection(base, level);
    for (const defense of [0, 500, 99999]) {
      const { summary: metrics } = calculate({ ...state, enemy: { ...state.enemy, defense } });
      assert.equal(metrics.castRounds, 6);
      close(metrics.castDamage, metrics.roundDamage * 6);
      if (level === 10) {
        const raw = [2.2 * 1.15, 2.2 * 1.15 * 0.5, 1.5].map(scale => 777 * 2.8 * scale);
        close(metrics.castDamage, 6 * raw.reduce((total, value) => total + Math.max(value - defense, value * 0.05), 0));
      }
    }
  }
});

test('发布矩阵按整次释放取值，同时保留弹药单轮与期望轮数', () => {
  for (const [name, index, rounds, damage] of [
    ['维什戴尔', 2, 6, 11519.802], ['假日威龙陈', 0, 5, 2559],
    ['假日威龙陈', 1, 25, 1535.4], ['假日威龙陈', 2, 20, 5118],
  ]) {
    const skill = matrix.rows.find(row => row.name === name).skills[index];
    assert.equal(skill.unit, '一次释放');
    assert.equal(skill.castRounds, rounds);
    close(skill.roundDamage, damage);
    close(skill.damage, rounds * damage);
    assert.ok(!skill.checks.some(check => check.includes('弹药')));
    for (const level of skill.levels) {
      close(level.damage, level.roundDamage * level.castRounds);
      close(level.targetDamage, level.targetRoundDamage * level.castRounds);
    }
  }
});

test('发布矩阵：主击次数不等于破盾和轰炸次数，独立伤害不混入单轮', () => {
  for (const [name, index, unit, expected] of [
    ['号角', 1, '一次释放', 32594.4], ['烛煌', 2, '一次释放', 78414.8],
    ['机械师', 1, '本次场景', 25785], ['克莱门莎', 2, '本次场景', 189016.5875],
  ]) {
    const skill = matrix.rows.find(row => row.name === name).skills[index];
    assert.equal(skill.unit, unit);
    close(skill.damage, expected);
    assert.equal(skill.checks.includes('明确弹药数但未核定整匣'), false);
  }
});

test('弹药核查保留单发、单枚和能量选段裁决，不再把独立场景当作未核定整匣', () => {
  for (const [name, unit, reason] of [['圣约送葬人', '单发', /耗弹叠攻/], ['望', '单枚棋子', /棋子/], ['维伊', '单次弹射', /能量/]]) {
    const s = matrix.rows.find(row => row.name === name).skills[2];
    assert.equal(s.unit, unit);
    assert.match(s.review.ammoUnit, reason);
    assert.equal(s.castRounds, undefined);
  }
  const ammo = matrix.rows.flatMap(row => row.skills).filter(s => s.review?.ammo);
  assert.equal(ammo.filter(s => s.castRounds).length, 24);
  assert.equal(ammo.filter(s => s.review.ammoUnit && !s.castRounds).length, 5);
});

test('3.5 发布矩阵核对 426 项完整性与零伤来源，59 项保留旧 45 并迁入 14 项 nonBody', () => {
  const entries = matrix.rows.flatMap(row => row.skills.map(skill => ({
    row, skill, key: `${row.id}:${skill.id}`,
  })));
  assert.equal(entries.length, 426);
  assert.equal(new Set(entries.map(({ key }) => key)).size, 426);
  for (const { skill, key } of entries) {
    assert.ok(typeof skill.unit === 'string' && skill.unit.trim(), `${key} 缺少非空单位`);
    assert.ok(typeof skill.reason === 'string' && skill.reason.trim(), `${key} 缺少非空原因`);
    assert.equal(skill.levels.length, 10, `${key} 等级档数量`);
    assert.ok(skill.levels.every(level => level.status === skill.status), `${key} 十档状态不一致`);
  }
  assert.equal(entries.reduce((sum, { skill }) => sum + skill.levels.length, 0), 4260);
  const statusCounts = {};
  for (const { skill } of entries) statusCounts[skill.status] = (statusCounts[skill.status] ?? 0) + 1;
  assert.deepEqual(statusCounts, { partial: 366, zero: 59, input: 1 });
  const remote = entries.find(({ row, skill }) => row.name === '遥' && skill.id === 'sk2');
  assert.ok(remote, '缺少遥 S2');
  assert.equal(remote.skill.status, 'input');
  assert.equal(remote.skill.unit, '待输入');

  const allKeys = new Set(entries.map(({ key }) => key));
  const baseline = JSON.parse(readFileSync(new URL('../src/tools/sixstar-zero-baseline.json', import.meta.url)));
  assert.equal(baseline.dataset, '2026-12-24.3');
  assert.equal(baseline.verifiedAgainst, '2026-12-24.12');
  assert.equal(baseline.zero.length, 45);
  assert.equal(new Set(baseline.zero).size, 45);
  assert.equal(
    createHash('sha256').update(JSON.stringify([...baseline.zero].sort())).digest('hex'),
    '05f08f06eb3bc3d71f4739def31fd210341bffd1b7bd28c7c207196af24531ee',
  );
  const currentZeroRules = JSON.parse(readFileSync(new URL(`../data/versions/${DATASET_VERSION}/skill-rules.json`, import.meta.url))).zeroRules;
  const old3 = [...baseline.zero].sort();
  assert.ok(old3.every(key => allKeys.has(key)));

  const zeroEntries = entries.filter(({ skill }) => skill.status === 'zero');
  assert.equal(zeroEntries.length, 59);
  for (const { skill, key } of zeroEntries) {
    const zeroSource = skill.zeroSource;
    assert.ok(zeroSource && typeof zeroSource === 'object', `${key} 缺少 zeroSource`);
    assert.equal(zeroSource.dataset, '2026-12-24.3', `${key} zeroSource.dataset`);
    assert.ok(['zero', 'input', 'partial'].includes(zeroSource.from), `${key} zeroSource.from`);
    assert.ok(currentZeroRules[key], `${key} 不在 ${DATASET_VERSION} zeroRules`);
    assert.equal(zeroSource.kind, currentZeroRules[key].kind, `${key} zeroSource.kind`);
    assert.equal(zeroSource.kind, ZERO_RULES.get(key)?.kind, `${key} 当前 zeroRules.kind`);
  }
  const migratedInput = [
    'char_003_kalts:sk2', 'char_003_kalts:sk3',
    'char_1033_swire2:sk2', 'char_427_vigil:sk2',
  ].sort();
  const migratedPartial = [
    'char_113_cqbw:sk2', 'char_4048_doroth:sk1', 'char_4048_doroth:sk2', 'char_4048_doroth:sk3',
    'char_4046_ebnhlz:sk2', 'char_2027_wang:sk1', 'char_2027_wang:sk2',
    'char_4217_makoto:sk1', 'char_4217_makoto:sk2', 'char_4217_makoto:sk3',
  ].sort();
  assert.deepEqual([...baseline.input].sort(), [...migratedInput, 'char_4202_haruka:sk2'].sort());
  const fromKeys = source => zeroEntries
    .filter(({ skill }) => skill.zeroSource.from === source)
    .map(({ key }) => key)
    .sort();
  assert.deepEqual(fromKeys('zero'), old3);
  assert.deepEqual(fromKeys('input'), migratedInput);
  assert.deepEqual(fromKeys('partial'), migratedPartial);
  for (const key of [...migratedInput, ...migratedPartial]) {
    const entry = zeroEntries.find(item => item.key === key);
    assert.ok(entry, `${key} 未保留在发布矩阵`);
    assert.equal(entry.skill.zeroSource.kind, 'nonBody', `${key} 当前类别`);
    assert.equal(currentZeroRules[key]?.kind, 'nonBody', `${key} 当前类别`);
    assert.ok(!baseline.zero.includes(key), `${key} 不应属于旧零伤`);
  }
});

test('3.4 提丰 S2 首开 20 秒与卡涅利安 S3 21 秒仍为未核定窗口', () => {
  const skillOf = (operatorName, skillId) => matrix.rows.find(row => row.name === operatorName)
    .skills.find(skill => skill.id === skillId);
  const typhon = skillOf('提丰', 'sk2');
  assert.equal(typhon.status, 'partial');
  assert.equal(typhon.unit, '本次场景');
  assert.equal(typhon.review.duration, 20);
  assert.equal(typhon.review.reason, '首开 20 秒未计，仅二次起稳定 DPS');
  assert.ok(typhon.checks.includes('有持续时间但未核定窗口'));
  assert.equal(typhon.review.phase, undefined);
  const carnelian = skillOf('卡涅利安', 'sk3');
  assert.equal(carnelian.status, 'partial');
  assert.equal(carnelian.unit, '单轮主击');
  assert.equal(carnelian.review.duration, 21);
  assert.equal(carnelian.review.reason, '21 秒渐变时点不明，仅满攻参考');
  assert.ok(carnelian.checks.includes('有持续时间但未核定窗口'));
  assert.equal(carnelian.review.phase, undefined);
});
