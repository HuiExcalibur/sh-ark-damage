#!/usr/bin/env node
import { readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from 'node:test';
import { parseArgs } from 'node:util';
import { TEST_GROUPS } from './test-groups.mjs';
import { ensureReportsForTestFiles } from './run-reports.mjs';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TESTS_DIR = join(ROOT, 'tests');
const GROUPS = ['engine', 'mechanics', 'passives', 'hit', 'duration', 'ammo', 'stages', 'ui', 'share', 'data', 'release'];
const USAGE = '用法: npm run test:group -- <组名...> [--operator <文本>] 或 npm run test:group -- --operator <文本> 或 npm run test:groups:check';
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normalizePath = (value) => value.replace(/\\/g, '/');
function checkGroups() {
  if (!isPlainObject(TEST_GROUPS)) return ['TEST_GROUPS 必须是普通对象'];
  const errors = [], configured = new Set();
  for (const name of GROUPS) if (!Object.hasOwn(TEST_GROUPS, name)) errors.push(`缺少分组: ${name}`);
  for (const name of Object.keys(TEST_GROUPS)) if (!GROUPS.includes(name)) errors.push(`未知分组: ${name}`);
  for (const name of GROUPS) {
    if (!Object.hasOwn(TEST_GROUPS, name)) continue;
    const entries = TEST_GROUPS[name];
    if (!Array.isArray(entries)) { errors.push(`分组 ${name} 必须是入口数组`); continue; }
    if (entries.length === 0) { errors.push(`分组 ${name} 不能为空`); continue; }
    const seen = new Set();
    for (const entry of entries) {
      const valid = typeof entry === 'string' && entry !== '' && entry === entry.trim() && !/[\\/]/.test(entry) && entry.endsWith('.test.mjs');
      if (!valid) errors.push(`分组 ${name} 含无效入口: ${typeof entry === 'string' ? JSON.stringify(entry) : String(entry)}`);
      else if (seen.has(entry)) errors.push(`分组 ${name} 内入口重复: ${entry}`);
      else { seen.add(entry); configured.add(entry); }
    }
  }
  let actual = [];
  try { actual = readdirSync(TESTS_DIR, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith('.test.mjs')).map((e) => e.name).sort(); }
  catch (error) { errors.push(`无法读取 tests 目录: ${error.message}`); }
  const actualSet = new Set(actual);
  for (const entry of [...configured].sort()) if (!actualSet.has(entry)) errors.push(`配置入口不存在: ${entry}`);
  for (const file of actual) if (!configured.has(file)) errors.push(`测试入口未归组: ${file}`);
  return errors;
}
function parseCli(argv) {
  if (argv.filter((a) => a === '--check').length > 1) return { error: '重复参数: --check' };
  if (argv.filter((a) => a === '--operator' || a.startsWith('--operator=')).length > 1) return { error: '重复参数: --operator' };
  let parsed;
  try { parsed = parseArgs({ args: argv, allowPositionals: true, options: { operator: { type: 'string' }, check: { type: 'boolean' } } }); } catch (error) { return { error: error.message }; }
  const { values, positionals } = parsed;
  if (values.operator !== undefined && values.operator.trim() === '') return { error: '--operator 需要非空文本' };
  if (values.check && (positionals.length > 0 || values.operator !== undefined)) return { error: '--check 不能与分组或 --operator 同时使用' };
  if (argv.includes('--check') && !values.check) return { error: '--check 不能与分组或 --operator 同时使用' };
  if (!values.check && positionals.length === 0 && values.operator === undefined) return { error: USAGE };
  for (const group of positionals) if (!GROUPS.includes(group)) return { error: `未知分组: ${group}（可用: ${GROUPS.join(' ')}）` };
  return { check: Boolean(values.check), groups: positionals, operator: values.operator };
}
const isPlaceholder = ({ name, file }) => {
  if (typeof name !== 'string') return true;
  if (typeof file !== 'string' || !file) return false;
  const n = normalizePath(name);
  return n === normalizePath(file) || n === normalizePath(relative(process.cwd(), file)) || n === normalizePath(relative(ROOT, file)) || name === basename(file);
};
const isReal = (data) => Boolean(data) && !data.skip && !data.todo && !data.details?.skipped && !data.details?.todo && data.details
  && data.details.type !== 'suite' && typeof data.name === 'string' && data.name.length > 0 && !isPlaceholder(data);
async function execute(files, operator) {
  const titleRegex = operator === undefined ? null : new RegExp(escapeRegExp(operator));
  const options = titleRegex ? { files, testNamePatterns: [titleRegex] } : { files };
  let matched = 0, passed = 0, failed = 0, hadFailure = false;
  for await (const { type, data } of run({ ...options, concurrency: true })) {
    if (type === 'test:pass' && isReal(data) && (!titleRegex || titleRegex.test(data.name))) {
      matched += 1; passed += 1; console.log(`通过: ${data.name}`);
    } else if (type === 'test:fail' && !(data?.todo || data?.details?.todo)) {
      hadFailure = true;
      if (isReal(data) && (!titleRegex || titleRegex.test(data.name))) {
        matched += 1; failed += 1; console.error(`失败: ${data.name}`);
      }
      if (data?.details?.error !== undefined) console.error(data.details.error);
      else if (data?.details?.message) console.error(data.details.message);
    }
  }
  console.log(`测试汇总: 通过 ${passed}，失败 ${failed}`);
  if (matched === 0) {
    console.error(`错误: 没有匹配的真实测试项${operator === undefined ? '' : `（--operator ${JSON.stringify(operator)}）`}`);
    process.exitCode = 1;
  } else if (hadFailure) process.exitCode = 1;
}
async function main() {
  const errors = checkGroups();
  if (errors.length > 0) {
    console.error(['测试分组完整性检查失败:', ...errors.map((e) => `- ${e}`)].join('\n'));
    process.exitCode = 1; return;
  }
  const parsed = parseCli(process.argv.slice(2));
  if (parsed.error) { console.error(parsed.error); process.exitCode = 1; return; }
  if (parsed.check) {
    const entries = new Set(GROUPS.flatMap((name) => TEST_GROUPS[name]));
    console.log(`测试分组完整性检查通过: ${GROUPS.length} 组, ${entries.size} 个入口`); return;
  }
  const groups = parsed.groups.length > 0 ? parsed.groups : GROUPS;
  const files = [...new Set(groups.flatMap((group) => TEST_GROUPS[group]))].map((entry) => join(TESTS_DIR, entry));
  ensureReportsForTestFiles(files);
  await execute(files, parsed.operator);
}
try { await main(); } catch (error) { console.error(error?.stack ?? String(error)); process.exitCode = 1; }
