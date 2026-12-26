import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { REPORT_GROUPS, missingReports, reportsForTestFiles } from '../src/tools/run-reports.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const CLI = 'src/tools/run-test-groups.mjs';
const GROUPS = ['engine', 'mechanics', 'passives', 'hit', 'duration', 'ammo', 'stages', 'ui', 'share', 'data', 'release'];
const childEnv = () => {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return env;
};

test('CLI --check 完整性检查通过', () => {
  const result = spawnSync(process.execPath, [CLI, '--check'], { encoding: 'utf8', env: childEnv() });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('package.json 登记约定 11 组测试脚本', () => {
  for (const group of GROUPS) {
    assert.equal(pkg.scripts[`test:${group}`], `node ${CLI} ${group}`);
  }
  assert.equal(pkg.scripts['test:group'], `node ${CLI}`);
  assert.equal(pkg.scripts['test:groups:check'], `node ${CLI} --check`);
});

test('CLI --operator 过滤成功与失败路径', () => {
  const ok = spawnSync(process.execPath, [CLI, 'ammo', '--operator', '灰烬'], { encoding: 'utf8', env: childEnv() });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /灰烬/);
  const fail = spawnSync(process.execPath, [CLI, 'ammo', '--operator', '.*不存在.*'], { encoding: 'utf8', env: childEnv() });
  assert.notEqual(fail.status, 0);
});

test('按实际测试文件选取报告并展开依赖、去重', () => {
  assert.deepEqual(reportsForTestFiles(['tests/fixed-parts-compile.test.mjs']), ['skill-effects']);
  assert.deepEqual(reportsForTestFiles(['tests/sixstar-scope.test.mjs']), ['talent-coverage', 'sixstar-scope']);
  assert.deepEqual(reportsForTestFiles(['tests/damage-gaps.test.mjs']), [
    'talent-coverage', 'sixstar-scope', 'mechanic-coverage', 'talent-inventory', 'skill-coverage',
  ]);
  assert.deepEqual(reportsForTestFiles(['tests/skills.test.mjs', 'tests/fixed-parts-compile.test.mjs']), [
    'skill-effects', 'skill-templates', 'primary-triage', 'skill-coverage',
  ]);
  assert.deepEqual(reportsForTestFiles(['tests/workbench.test.mjs', 'tests/talent-ui.test.mjs']), []);
});

test('特殊报告脚本携带避免写源的 flags，skill-inventory 仅生成 md', () => {
  const byName = new Map(REPORT_GROUPS.map(group => [group.name, group]));
  assert.deepEqual(byName.get('mechanic-coverage').args, ['--reports-only']);
  assert.equal(byName.get('mechanic-coverage').script, 'build-mechanics.mjs');
  assert.deepEqual(byName.get('passives').args, ['--reports-only']);
  assert.equal(byName.get('passives').script, 'build-passives.mjs');
  assert.deepEqual(byName.get('passives').files, ['passives.md']);
  assert.deepEqual(byName.get('skill-inventory').args, ['--reports-only']);
  assert.deepEqual(byName.get('skill-inventory').files, ['skill-inventory.md']);
  assert.deepEqual(byName.get('talent-coverage').files, ['talent-coverage.json', 'talent-coverage.md']);
});

test('missingReports 注入存在判定：全缺、部分缺、齐全跳过且不检查无关文件', () => {
  const allNames = REPORT_GROUPS.map(group => group.name);
  assert.deepEqual(missingReports(allNames, () => false), allNames);

  const onlyJson = missingReports(['talent-coverage'], path => basename(path) === 'talent-coverage.json');
  assert.deepEqual(onlyJson, ['talent-coverage']);

  const dependencyMissing = missingReports(['sixstar-scope'], path => basename(path).startsWith('sixstar-scope.'));
  assert.deepEqual(dependencyMissing, ['talent-coverage']);

  assert.deepEqual(missingReports(['skill-readiness'], () => true), []);

  const checked = [];
  const missing = missingReports(['talent-coverage'], path => {
    const file = basename(path);
    checked.push(file);
    return file === 'talent-coverage.json' || file === 'talent-coverage.md';
  });
  assert.deepEqual(missing, []);
  assert.deepEqual(checked.sort(), ['talent-coverage.json', 'talent-coverage.md']);
});

test('--ensure 指定单项时展开依赖，未知报告名或参数直接拒绝', () => {
  assert.deepEqual(missingReports(['damage-gaps'], () => false), [
    'talent-coverage', 'mechanic-coverage', 'talent-inventory', 'skill-coverage', 'damage-gaps',
  ]);
  const unknownName = spawnSync(process.execPath, ['src/tools/run-reports.mjs', '--ensure', '不存在'], { encoding: 'utf8', env: childEnv() });
  assert.notEqual(unknownName.status, 0);
  assert.match(unknownName.stderr, /未知报告分组: 不存在/);
  const unknownArg = spawnSync(process.execPath, ['src/tools/run-reports.mjs', '--ensure', 'talent-coverage', '--nope'], { encoding: 'utf8', env: childEnv() });
  assert.notEqual(unknownArg.status, 0);
  assert.match(unknownArg.stderr, /未知参数: --nope/);
});

test('package.json 的 test/check 仅补齐测试报告，data:check/release:check 保留 --ensure', () => {
  assert.match(pkg.scripts.test, /^node src\/tools\/run-reports\.mjs --tests && /);
  assert.match(pkg.scripts.check, /^node src\/tools\/run-reports\.mjs --tests && /);
  assert.match(pkg.scripts['data:check'], /^node src\/tools\/run-reports\.mjs --ensure && /);
  assert.match(pkg.scripts['release:check'], /^node src\/tools\/run-reports\.mjs --ensure && /);
});
