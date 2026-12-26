import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DIFF_SCHEMA,
  FACTS_SCHEMA,
  buildFactsSnapshot,
  diffFactsSnapshots,
  renderFactsDiff,
} from '../src/tools/parsers/prts-facts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'src', 'tools', 'prts-convert.mjs');

const BASE_WIKITEXT = [
  '{{CharinfoV2|特性=可以阻挡多个敌人}}',
  '{{潜能提升|潜能2=攻击力提升|潜能3=生命上限提升}}',
  '{{天赋列表|天赋=第一天赋|天赋1=破甲|天赋1条件=精英1|天赋1效果=攻击力+10%|潜能增强=2|潜能增强_天赋1效果=攻击力+20%}}',
  '{{技能|技能名=斩击|技能类型1=自动回复|技能类型2=手动触发|技能1描述=攻击力+{{*|10%|10%}}，持续10秒|技能1初始=0|技能1消耗=30|技能1持续=10|技能2描述=攻击力+{{*|15%|15%}}，持续20秒|技能2初始=5|技能2消耗=35|技能2持续=20}}',
  '{{模组|名称=测试模组|类型=ABC-X|特性追加=yes|特性=攻击力+10%|天赋2=天赋【破甲】更新 攻击力+15%|天赋3=天赋【破甲】更新 攻击力+20%|潜能天赋2=天赋【破甲】更新 攻击力+25%}}',
].join('\n');

function operatorRow(overrides = {}) {
  return {
    id: 'op-a',
    page: '甲',
    rarity: 5,
    profession: '近卫',
    sub: '强攻手',
    position: '近战',
    idx: 1,
    hp: '3000',
    atk: '800',
    def: '400',
    res: '10',
    atkSpeed: '1.2',
    trust: '100,50,20',
    potential: 'atk,hp`30,200',
    block: '2→3',
    ...overrides,
  };
}

function moduleRow(overrides = {}) {
  return {
    page: '甲',
    name: '测试模组',
    type: 'ABC-X',
    hp: '0;100;200',
    atk: '10;20;30',
    def: '0;5;10',
    res: '0;1;2',
    atkspd: '0;2;4',
    time: '0;1;2',
    cost: '0;1;2',
    block: '1;2;3',
    traitadd: 'yes',
    lv: '1',
    cond: '精英1',
    ...overrides,
  };
}

function page(title, wikitext, revid = 100, timestamp = '2026-01-01T00:00:00Z') {
  return { title, revid, timestamp, wikitext };
}

function fixture(overrides = {}) {
  return {
    operators: [operatorRow()],
    modules: [moduleRow()],
    pages: {
      pages: {
        甲: page('甲', BASE_WIKITEXT),
      },
      normalized: {},
      redirects: {},
    },
    ...overrides,
  };
}

function writeCache(directory, cache) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'operators-cargo.json'), JSON.stringify(cache.operators), 'utf8');
  writeFileSync(path.join(directory, 'modules-cargo.json'), JSON.stringify(cache.modules ?? []), 'utf8');
  writeFileSync(
    path.join(directory, 'pages-cache.json'),
    JSON.stringify({
      pages: cache.pages?.pages ?? {},
      normalized: cache.pages?.normalized ?? {},
      redirects: cache.pages?.redirects ?? {},
    }),
    'utf8',
  );
}

function tempDir(t, prefix = 'prts-convert-') {
  const directory = mkdtempSync(path.join(tmpdir(), prefix));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
}

test('标准化事实快照保留面板、天赋、模组、技能原文、参数与来源', () => {
  const snapshot = buildFactsSnapshot(fixture());
  assert.equal(snapshot.schema, FACTS_SCHEMA);
  assert.equal(snapshot.counts.operators, 1);
  assert.equal(snapshot.anomalies.length, 0);

  const operator = snapshot.operators[0];
  assert.equal(operator.id, 'op-a');
  assert.equal(operator.panel.maxStats.atk, 800);
  assert.equal(operator.panel.maxStats.interval, 1.2);
  assert.equal(operator.panel.maxStats.block, 3);
  assert.deepEqual(operator.panel.trust, { hp: 100, atk: 50, def: 20 });
  assert.equal(operator.panel.potential.length, 2);
  assert.equal(operator.panel.potential[0].label, '攻击力提升');
  assert.equal(operator.trait.text, '可以阻挡多个敌人');
  assert.equal(operator.source.revid, 100);
  assert.equal(operator.source.cargo.atk, '800');
  assert.equal('wikitext' in operator.source, false);
  assert.match(operator.skills[0].source.raw, /技能1描述/);
  assert.match(operator.talents[0].source.raw, /天赋1效果/);
  assert.match(operator.modules[0].source.pageTemplate.raw, /名称=测试模组/);

  assert.equal(operator.talents.length, 1);
  const talent = operator.talents[0];
  assert.equal(talent.label, '第一天赋');
  assert.equal(talent.variants[0].name, '破甲');
  assert.equal(talent.variants[0].source, '攻击力+10%');
  assert.equal(talent.variants[0].enhanced.text, '攻击力+20%');
  assert.equal(talent.source.params['天赋1效果'], '攻击力+10%');

  assert.equal(operator.modules.length, 1);
  const mod = operator.modules[0];
  assert.equal(mod.name, '测试模组');
  assert.equal(mod.type, 'ABC-X');
  assert.equal(mod.stages[2].atk, 30);
  assert.equal(mod.stages[2].block, 3);
  assert.equal(mod.trait.addition, true);
  assert.equal(mod.trait.text, '攻击力+10%');
  assert.equal(mod.talents[0].stage, 2);
  assert.equal(mod.talents[0].text, '天赋【破甲】更新 攻击力+15%');
  assert.equal(mod.talents[0].potential.text, '天赋【破甲】更新 攻击力+25%');
  assert.equal(mod.source.cargo.name, '测试模组');
  assert.equal(mod.source.pageTemplate.name, '模组');

  assert.equal(operator.skills.length, 1);
  const skill = operator.skills[0];
  assert.equal(skill.name, '斩击');
  assert.equal(skill.spType, '自动回复');
  assert.equal(skill.trigger, '手动触发');
  assert.equal(skill.levels.length, 2);
  const level = skill.levels[0];
  assert.equal(level.duration, 10);
  assert.equal(level.init, 0);
  assert.equal(level.spCost, 30);
  assert.equal(level.source, '攻击力+{{*|10%|10%}}，持续10秒');
  assert.equal(level.desc, '攻击力+10%，持续10秒');
  assert.equal(level.markers.length, 1);
  assert.equal(level.markers[0].symbol, '*');
  assert.equal(level.markers[0].algorithm, '10%');
  assert.equal(level.markers[0].display, '10%');
  assert.equal(skill.levels[1].duration, 20);
  assert.equal(skill.source.params['技能1描述'], level.source);
});

test('无技能干员可入库，摘要与快照都不生成占位技能', t => {
  const wikitext = '{{CharinfoV2|特性=持续提供辅助效果}}\n{{潜能提升|潜能2=攻击力提升}}';
  const cache = {
    operators: [operatorRow({ id: 'op-b', page: '乙', potential: 'atk`10', trust: '10,20,30' })],
    modules: [],
    pages: {
      pages: { 乙: page('乙', wikitext, 7) },
      normalized: {},
      redirects: {},
    },
  };
  const snapshot = buildFactsSnapshot(cache);
  assert.equal(snapshot.operators.length, 1);
  assert.deepEqual(snapshot.operators[0].skills, []);
  assert.equal(snapshot.counts.operatorsWithoutSkills, 1);
  assert.equal(snapshot.counts.skills, 0);

  const directory = tempDir(t);
  writeCache(directory, cache);
  const result = runCli(['--cache-dir', directory]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /干员 1/);
  assert.match(result.stdout, /无技能 1/);
  assert.match(result.stdout, /技能 0/);
  assert.match(result.stdout, /关键异常：无/);
});

test('差异清单按干员和字段报告新增、删除与未知技能', () => {
  const extraSkill = '{{技能|技能名=新技能|技能1描述=新效果|技能1持续=5|技能1初始=0|技能1消耗=10}}';
  const baseline = buildFactsSnapshot(fixture({
    operators: [
      operatorRow(),
      operatorRow({ id: 'op-b', page: '乙', idx: 2 }),
    ],
    modules: [],
    pages: {
      pages: {
        甲: page('甲', BASE_WIKITEXT, 100),
        乙: page('乙', '{{CharinfoV2|特性=乙特性}}', 101),
      },
      normalized: {},
      redirects: {},
    },
  }));
  const current = buildFactsSnapshot(fixture({
    operators: [
      operatorRow(),
      operatorRow({ id: 'op-c', page: '丙', idx: 3 }),
    ],
    modules: [],
    pages: {
      pages: {
        甲: page('甲', `${BASE_WIKITEXT}\n${extraSkill}`, 102),
        丙: page('丙', '{{CharinfoV2|特性=丙特性}}', 103),
      },
      normalized: {},
      redirects: {},
    },
  }));
  const diff = diffFactsSnapshots(baseline, current);
  assert.equal(diff.schema, DIFF_SCHEMA);
  const addedOperator = diff.changes.find((change) =>
    change.kind === 'added' && change.operatorId === 'op-c' && change.field === 'operator');
  assert.ok(addedOperator);
  const removedOperator = diff.changes.find((change) =>
    change.kind === 'removed' && change.operatorId === 'op-b' && change.field === 'operator');
  assert.ok(removedOperator);
  const addedSkill = diff.changes.find((change) =>
    change.kind === 'added' && change.operatorId === 'op-a' && change.path.join('.') === 'skills.新技能');
  assert.ok(addedSkill);
  assert.equal(diff.summary.addedOperators, 1);
  assert.equal(diff.summary.removedOperators, 1);

  const readable = renderFactsDiff(diff);
  assert.match(readable, /\[新增\]/);
  assert.match(readable, /\[删除\]/);
  assert.match(readable, /新技能/);
});

test('混合修订差异保留改值明细，纯修订只标记修订号', () => {
  const baselineCache = fixture({
    operators: [
      operatorRow(),
      operatorRow({ id: 'op-r', page: '丁', idx: 2 }),
    ],
    pages: {
      pages: {
        甲: page('甲', BASE_WIKITEXT, 100, '2026-01-01T00:00:00Z'),
        丁: page('丁', '{{CharinfoV2|特性=丁特性}}', 200, '2026-01-01T00:00:00Z'),
      },
      normalized: {},
      redirects: {},
    },
  });
  const changedWikitext = BASE_WIKITEXT
    .replace('技能1持续=10', '技能1持续=12')
    .replace('持续10秒', '持续12秒');
  const currentCache = fixture({
    operators: [
      operatorRow({ atk: '900' }),
      operatorRow({ id: 'op-r', page: '丁', idx: 2 }),
    ],
    modules: [moduleRow({ atk: '10;20;40' })],
    pages: {
      pages: {
        甲: page('甲', changedWikitext, 101, '2026-01-02T00:00:00Z'),
        丁: page('丁', '{{CharinfoV2|特性=丁特性}}', 201, '2026-01-02T00:00:00Z'),
      },
      normalized: {},
      redirects: {},
    },
  });
  const diff = diffFactsSnapshots(
    buildFactsSnapshot(baselineCache),
    buildFactsSnapshot(currentCache),
  );
  const atkChange = diff.changes.find((change) =>
    change.operatorId === 'op-a'
    && change.kind === 'changed'
    && change.path.join('.') === 'panel.maxStats.atk');
  assert.ok(atkChange);
  assert.equal(atkChange.before, 800);
  assert.equal(atkChange.after, 900);
  const durationChange = diff.changes.find((change) =>
    change.operatorId === 'op-a'
    && change.kind === 'changed'
    && change.path.join('.') === 'skills.斩击.levels.1.duration');
  assert.ok(durationChange);
  assert.equal(durationChange.before, 10);
  assert.equal(durationChange.after, 12);
  const moduleAtkChange = diff.changes.find((change) =>
    change.operatorId === 'op-a'
    && change.kind === 'changed'
    && change.path.join('.') === 'modules.ABC-X|测试模组.stages.3.atk');
  assert.ok(moduleAtkChange);
  assert.equal(moduleAtkChange.before, 30);
  assert.equal(moduleAtkChange.after, 40);
  assert.ok(diff.changes.some((change) =>
    change.operatorId === 'op-a' && change.kind === 'revision' && change.field === 'source.revision'));

  const revisionOnly = diff.changes.filter((change) => change.operatorId === 'op-r');
  assert.equal(revisionOnly.length, 1);
  assert.equal(revisionOnly[0].kind, 'revision-only');
  assert.equal(revisionOnly[0].before.revid, 200);
  assert.equal(revisionOnly[0].after.revid, 201);
  assert.equal(diff.summary.changedOperators, 1);
  assert.equal(diff.summary.revisionOnlyOperators, 1);
  assert.equal(diff.summary.mixedRevisionOperators, 1);

  const readable = renderFactsDiff(diff);
  assert.match(readable, /\[修改\]/);
  assert.match(readable, /\[仅修订\]/);
  assert.match(readable, /内容未变/);
  assert.match(readable, /800 → 900/);
});

test('无法解析的源文保留并报告关键异常', t => {
  const wikitext = [
    '{{CharinfoV2|特性=异常测试}}',
    '{{技能|技能1描述=缺少名称}}',
    '{{技能|技能名=坏数值|技能1描述=测试|技能1持续=abc|技能1初始=—|技能1消耗=5}}',
    '{{技能|技能名=空等级}}',
    '{{技能|技能名=未闭合|技能1描述=文本',
    '== 无关章节 ==',
    '无关内容',
  ].join('\n');
  const cache = {
    operators: [operatorRow({ id: 'op-x', page: '异常', potential: '`' })],
    modules: [],
    pages: {
      pages: { 异常: page('异常', wikitext, 9) },
      normalized: {},
      redirects: {},
    },
  };
  const snapshot = buildFactsSnapshot(cache);
  const codes = snapshot.anomalies.map((anomaly) => anomaly.code);
  assert.ok(codes.includes('skillTemplateMissingName'));
  assert.ok(codes.includes('invalidNumber'));
  assert.ok(codes.includes('skillWithoutLevels'));
  assert.ok(codes.includes('unclosedTemplate'));
  const operator = snapshot.operators[0];
  assert.equal('wikitext' in operator.source, false);
  assert.ok(operator.unparsed.some((item) => item.raw.includes('缺少名称')));
  const unclosed = operator.unparsed.find((item) => item.kind === 'unclosedTemplate');
  assert.ok(unclosed);
  assert.match(unclosed.raw, /未闭合/);
  assert.equal(JSON.stringify(snapshot).includes('无关内容'), false);
  const bad = operator.skills.find((skill) => skill.name === '坏数值');
  assert.ok(bad);
  assert.equal(bad.levels[0].duration, null);
  assert.equal(bad.levels[0].durationRaw, 'abc');
  assert.equal(bad.levels[0].init, null);
  assert.equal(bad.levels[0].initRaw, '—');
  assert.equal(bad.levels[0].spCost, 5);
  assert.ok(snapshot.anomalies.some((anomaly) => anomaly.code === 'invalidNumber' && anomaly.raw === 'abc'));

  const directory = tempDir(t);
  writeCache(directory, cache);
  const result = runCli(['--cache-dir', directory]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\[skillTemplateMissingName\]/);
  assert.match(result.stdout, /\[invalidNumber\]/);
  assert.match(result.stdout, /关键异常/);
});

test('命令行支持显式导出、可读差异和机器可读差异', t => {
  const baselineDir = tempDir(t, 'prts-convert-base-');
  const currentDir = tempDir(t, 'prts-convert-next-');
  const baselineCache = fixture({
    operators: [
      operatorRow(),
      operatorRow({ id: 'op-r', page: '丁', idx: 2 }),
    ],
    pages: {
      pages: {
        甲: page('甲', BASE_WIKITEXT, 100),
        丁: page('丁', '{{CharinfoV2|特性=丁特性}}', 200),
      },
      normalized: {},
      redirects: {},
    },
  });
  const currentCache = fixture({
    operators: [operatorRow({ atk: '850' }), operatorRow({ id: 'op-r', page: '丁', idx: 2 })],
    pages: {
      pages: {
        甲: page('甲', BASE_WIKITEXT, 100),
        丁: page('丁', '{{CharinfoV2|特性=丁特性}}', 201),
      },
      normalized: {},
      redirects: {},
    },
  });
  writeCache(baselineDir, baselineCache);
  writeCache(currentDir, currentCache);

  const summaryOnly = runCli(['--cache-dir', baselineDir]);
  assert.equal(summaryOnly.status, 0, summaryOnly.stderr);
  assert.match(summaryOnly.stdout, /PRTS 事实摘要/);
  assert.equal(readdirSync(baselineDir).length, 3);

  const outFile = path.join(baselineDir, 'facts-snapshot.json');
  const exported = runCli(['--cache-dir', baselineDir, '--out', outFile]);
  assert.equal(exported.status, 0, exported.stderr);
  assert.match(exported.stdout, /已导出事实快照/);
  const written = JSON.parse(readFileSync(outFile, 'utf8'));
  assert.equal(written.schema, FACTS_SCHEMA);
  assert.equal(written.operators.length, 2);

  const human = runCli(['--cache-dir', currentDir, '--baseline', outFile]);
  assert.equal(human.status, 0, human.stderr);
  assert.match(human.stdout, /\[修改\]/);
  assert.match(human.stdout, /\[仅修订\]/);
  assert.match(human.stdout, /panel\.maxStats\.atk/);

  const machine = runCli(['--cache-dir', currentDir, '--baseline', outFile, '--json']);
  assert.equal(machine.status, 0, machine.stderr);
  const parsed = JSON.parse(machine.stdout);
  assert.equal(parsed.schema, DIFF_SCHEMA);
  assert.ok(parsed.changes.some((change) =>
    change.kind === 'changed' && change.path.join('.') === 'panel.maxStats.atk'
    && change.before === 800 && change.after === 850));
  assert.ok(parsed.changes.some((change) =>
    change.kind === 'revision-only' && change.operatorId === 'op-r'));

  const jsonOutFile = path.join(currentDir, 'facts-snapshot-2.json');
  const machineWithOut = runCli([
    '--cache-dir', currentDir,
    '--baseline', outFile,
    '--out', jsonOutFile,
    '--json',
  ]);
  assert.equal(machineWithOut.status, 0, machineWithOut.stderr);
  const parsedWithOut = JSON.parse(machineWithOut.stdout);
  assert.equal(parsedWithOut.schema, DIFF_SCHEMA);
  const readback = JSON.parse(readFileSync(jsonOutFile, 'utf8'));
  assert.equal(readback.schema, FACTS_SCHEMA);
  assert.equal(readback.operators.length, 2);
});

test('缺页和重复身份明确失败', t => {
  assert.throws(
    () => buildFactsSnapshot({
      operators: [operatorRow()],
      modules: [],
      pages: { pages: {}, normalized: {}, redirects: {} },
    }),
    /干员页缺失/,
  );
  assert.throws(
    () => buildFactsSnapshot(fixture({
      operators: [operatorRow(), operatorRow({ page: '乙' })],
    })),
    /干员身份重复/,
  );
  assert.throws(
    () => buildFactsSnapshot(fixture({
      operators: [operatorRow(), operatorRow({ id: 'op-b' })],
    })),
    /干员页面身份重复/,
  );
  assert.throws(
    () => buildFactsSnapshot(fixture({
      modules: [moduleRow(), moduleRow()],
    })),
    /模组身份重复/,
  );
  assert.throws(
    () => buildFactsSnapshot(fixture({ operators: [] })),
    /干员缓存为空/,
  );
  assert.throws(
    () => buildFactsSnapshot(fixture({
      modules: [moduleRow({ page: '不存在', name: '游离模组', type: 'ABC-Y' })],
    })),
    /模组缓存条目找不到对应干员/,
  );

  const valid = buildFactsSnapshot(fixture());
  const emptySnapshot = { ...valid, operators: [] };
  const duplicateSnapshot = { ...valid, operators: [valid.operators[0], valid.operators[0]] };
  assert.throws(
    () => diffFactsSnapshots(emptySnapshot, valid),
    /基线快照干员表为空/,
  );
  assert.throws(
    () => diffFactsSnapshots(valid, emptySnapshot),
    /当前快照干员表为空/,
  );
  assert.throws(
    () => diffFactsSnapshots(duplicateSnapshot, valid),
    /基线快照干员身份重复/,
  );
  assert.throws(
    () => diffFactsSnapshots(valid, duplicateSnapshot),
    /当前快照干员身份重复/,
  );

  const directory = tempDir(t);
  writeCache(directory, {
    operators: [operatorRow()],
    modules: [],
    pages: { pages: {}, normalized: {}, redirects: {} },
  });
  const result = runCli(['--cache-dir', directory]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /干员页缺失/);
});

test('快照不保存整页源文，无关页面编辑只报告修订', () => {
  const withExtra = (text) => `${BASE_WIKITEXT}\n== 无关章节 ==\n${text}`;
  const makeSnapshot = (text, revid) => buildFactsSnapshot(fixture({
    pages: {
      pages: { 甲: page('甲', withExtra(text), revid) },
      normalized: {},
      redirects: {},
    },
  }));
  const baseline = makeSnapshot('无关内容甲', 300);
  const current = makeSnapshot('无关内容乙', 301);
  assert.equal('wikitext' in baseline.operators[0].source, false);
  assert.equal(JSON.stringify(baseline).includes('无关内容甲'), false);
  assert.equal(JSON.stringify(current).includes('无关内容乙'), false);
  const diff = diffFactsSnapshots(baseline, current);
  assert.equal(diff.summary.changedOperators, 0);
  assert.equal(diff.summary.revisionOnlyOperators, 1);
  assert.equal(diff.changes.length, 1);
  assert.equal(diff.changes[0].kind, 'revision-only');
  assert.equal(diff.changes[0].path.join('.'), 'source.revision');
  assert.equal(JSON.stringify(diff).includes('无关内容'), false);
});

test('命令行 --out 独占创建并拒绝覆盖缓存、基线与项目正式数据包路径', t => {
  const cacheDir = tempDir(t);
  writeCache(cacheDir, fixture());
  const help = runCli(['--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /data\/versions/);
  assert.match(help.stdout, /不覆盖已有文件/);

  const existing = path.join(cacheDir, 'existing.json');
  writeFileSync(existing, '保留内容', 'utf8');
  const overwrite = runCli(['--cache-dir', cacheDir, '--out', existing]);
  assert.notEqual(overwrite.status, 0);
  assert.match(overwrite.stderr, /拒绝覆盖/);
  assert.equal(readFileSync(existing, 'utf8'), '保留内容');

  const cacheFiles = ['operators-cargo.json', 'modules-cargo.json', 'pages-cache.json'];
  for (const name of cacheFiles) {
    const cacheFile = path.join(cacheDir, name);
    const before = readFileSync(cacheFile, 'utf8');
    const result = runCli(['--cache-dir', cacheDir, '--out', cacheFile]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /拒绝 --out/);
    assert.equal(readFileSync(cacheFile, 'utf8'), before);
  }

  const operatorsFile = path.join(cacheDir, 'operators-cargo.json');
  const operatorsBefore = readFileSync(operatorsFile, 'utf8');
  const relativeOut = path.relative(ROOT, operatorsFile);
  const relative = runCli(['--cache-dir', cacheDir, '--out', relativeOut]);
  assert.notEqual(relative.status, 0);
  assert.match(relative.stderr, /拒绝 --out/);
  assert.equal(readFileSync(operatorsFile, 'utf8'), operatorsBefore);

  const caseVariant = runCli([
    '--cache-dir', cacheDir,
    '--out', path.join(cacheDir, 'OPERATORS-CARGO.JSON'),
  ]);
  assert.notEqual(caseVariant.status, 0);
  assert.match(caseVariant.stderr, /拒绝 --out/);
  assert.equal(readFileSync(operatorsFile, 'utf8'), operatorsBefore);

  const parentPath = runCli(['--cache-dir', cacheDir, '--out', cacheDir]);
  assert.notEqual(parentPath.status, 0);
  assert.match(parentPath.stderr, /父目录/);

  const baselineFile = path.join(cacheDir, 'facts-baseline.json');
  const exported = runCli(['--cache-dir', cacheDir, '--out', baselineFile]);
  assert.equal(exported.status, 0, exported.stderr);
  const baselineBefore = readFileSync(baselineFile, 'utf8');
  const baselineOverwrite = runCli([
    '--cache-dir', cacheDir,
    '--baseline', baselineFile,
    '--out', baselineFile,
  ]);
  assert.notEqual(baselineOverwrite.status, 0);
  assert.match(baselineOverwrite.stderr, /拒绝 --out/);
  assert.equal(readFileSync(baselineFile, 'utf8'), baselineBefore);

  const baselineCase = runCli([
    '--cache-dir', cacheDir,
    '--baseline', baselineFile,
    '--out', path.join(cacheDir, 'FACTS-BASELINE.JSON'),
  ]);
  assert.notEqual(baselineCase.status, 0);
  assert.match(baselineCase.stderr, /拒绝 --out/);
  assert.equal(readFileSync(baselineFile, 'utf8'), baselineBefore);

  const officialIndex = path.join('data', 'versions', 'index.json');
  const officialBefore = readFileSync(path.join(ROOT, officialIndex), 'utf8');
  const officialOverwrite = runCli(['--cache-dir', cacheDir, '--out', officialIndex]);
  assert.notEqual(officialOverwrite.status, 0);
  assert.match(officialOverwrite.stderr, /data\/versions/);
  assert.equal(readFileSync(path.join(ROOT, officialIndex), 'utf8'), officialBefore);

  const protectedRelative = path.join('data', 'versions', 'never-write.json');
  const protectedOut = runCli(['--cache-dir', cacheDir, '--out', protectedRelative]);
  assert.notEqual(protectedOut.status, 0);
  assert.match(protectedOut.stderr, /data\/versions/);
  assert.equal(existsSync(path.join(ROOT, protectedRelative)), false);

  const parentTraversal = path.join('data', 'versions', '..', 'versions', 'nested', 'never-write.json');
  const protectedParent = runCli(['--cache-dir', cacheDir, '--out', parentTraversal]);
  assert.notEqual(protectedParent.status, 0);
  assert.match(protectedParent.stderr, /data\/versions/);
  assert.equal(existsSync(path.join(ROOT, 'data', 'versions', 'nested')), false);

  const protectedCase = runCli([
    '--cache-dir', cacheDir,
    '--out', path.join('DATA', 'VERSIONS', 'never-write.json'),
  ]);
  assert.notEqual(protectedCase.status, 0);
  assert.match(protectedCase.stderr, /data\/versions/);
  assert.equal(existsSync(path.join(ROOT, protectedRelative)), false);
});
