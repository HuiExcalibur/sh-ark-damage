#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TOOLS_DIR = join(ROOT, 'src', 'tools');
const REPORTS_DIR = join(ROOT, 'reports');

export const REPORT_GROUPS = [
  { name: 'talent-coverage' },
  { name: 'passives', args: ['--reports-only'], mdOnly: true },
  { name: 'sixstar-scope', requires: ['talent-coverage'] },
  { name: 'mechanic-coverage', script: 'build-mechanics.mjs', args: ['--reports-only'] },
  { name: 'template-inventory' },
  { name: 'talent-inventory' },
  { name: 'skill-inventory', args: ['--reports-only'], mdOnly: true },
  { name: 'skill-effects' },
  { name: 'skill-templates' },
  { name: 'primary-triage' },
  { name: 'skill-coverage' },
  { name: 'skill-readiness', script: 'build-readiness.mjs', requires: ['skill-coverage'] },
  { name: 'damage-gaps', requires: ['talent-coverage', 'talent-inventory', 'skill-coverage', 'mechanic-coverage'] },
].map(({ name, script = `build-${name}.mjs`, args = [], requires = [], mdOnly = false }) => ({
  name, script, args, requires, files: mdOnly ? [`${name}.md`] : [`${name}.json`, `${name}.md`],
}));

export const FULL_REPORT_SCRIPTS = [{ script: 'audit-sixstar-release.mjs', args: [] }, { script: 'audit-skill-output.mjs', args: [] }];

export const TEST_FILE_REPORTS = {
  'skills.test.mjs': ['skill-effects', 'skill-templates', 'primary-triage', 'skill-coverage'],
  'fixed-parts-compile.test.mjs': ['skill-effects'],
  'generation.test.mjs': ['template-inventory', 'passives'],
  'sixstar-scope.test.mjs': ['sixstar-scope'],
  'damage-gaps.test.mjs': ['talent-coverage', 'talent-inventory', 'skill-coverage', 'mechanic-coverage', 'sixstar-scope'],
};

const REPORT_BY_NAME = new Map(REPORT_GROUPS.map(group => [group.name, group]));
const REPORT_GROUP_NAMES = REPORT_GROUPS.map(group => group.name);

function executeScript(script, args) {
  const result = spawnSync(process.execPath, [join(TOOLS_DIR, script), ...args], { cwd: ROOT, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${script} 生成失败`);
}
function expandGroups(names) {
  const selected = new Set();
  const add = (name) => {
    if (selected.has(name)) return;
    const group = REPORT_BY_NAME.get(name);
    if (!group) throw new Error(`未知报告分组: ${name}`);
    selected.add(name);
    for (const dependency of group.requires) add(dependency);
  };
  for (const name of names) add(name);
  return selected;
}
export function generateReports() {
  for (const group of REPORT_GROUPS) executeScript(group.script, group.args);
}
export function generateFullReports() {
  generateReports();
  for (const entry of FULL_REPORT_SCRIPTS) executeScript(entry.script, entry.args);
}
export function missingReports(names = REPORT_GROUP_NAMES, exists = existsSync) {
  const selected = expandGroups(names);
  return REPORT_GROUPS
    .filter(group => selected.has(group.name) && group.files.some(file => !exists(join(REPORTS_DIR, file))))
    .map(group => group.name);
}
export function ensureReports(names = REPORT_GROUP_NAMES) {
  const missing = new Set(missingReports(names));
  const generated = [];
  for (const group of REPORT_GROUPS) {
    if (!missing.has(group.name)) continue;
    executeScript(group.script, group.args);
    generated.push(group.name);
  }
  return generated;
}
export function reportsForTestFiles(files) {
  const selected = expandGroups(files.flatMap(file => TEST_FILE_REPORTS[basename(file)] ?? []));
  return REPORT_GROUP_NAMES.filter(name => selected.has(name));
}
export const ensureReportsForTestFiles = files => ensureReports(reportsForTestFiles(files));
function parseCli(argv) {
  const flags = {
    ensure: false,
    full: false,
    tests: false,
    names: [],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--ensure') {
      flags.ensure = true;
      while (i + 1 < argv.length && !argv[i + 1].startsWith('-')) flags.names.push(argv[++i]);
    } else if (arg === '--full') {
      flags.full = true;
    } else if (arg === '--tests') {
      flags.tests = true;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  if (flags.ensure && flags.full) throw new Error('--ensure 与 --full 不能同时使用');
  if (flags.tests && (flags.ensure || flags.full)) throw new Error('--tests 不能与 --ensure 或 --full 同时使用');
  return flags;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const { ensure, full, tests, names } = parseCli(process.argv.slice(2));
    if (ensure) {
      const generated = names.length > 0 ? ensureReports(names) : ensureReports();
      if (generated.length > 0) console.log(`已补齐普通报告: ${generated.join('、')}`);
    } else if (tests) {
      const generated = ensureReports(reportsForTestFiles(Object.keys(TEST_FILE_REPORTS)));
      if (generated.length > 0) console.log(`已补齐测试报告: ${generated.join('、')}`);
    } else if (full) generateFullReports();
    else generateReports();
  } catch (error) {
    console.error(error?.stack ?? String(error));
    process.exitCode = 1;
  }
}
