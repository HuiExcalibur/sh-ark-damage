/**
 * PRTS 抓取 → 固有能力提取 → 规则编译 → 文档/覆盖报告 → 数据版本固化。
 *
 * 默认复用 .cache/prts；--refresh 会重新抓取干员、模组与全部干员页。
 * --from-cache 跳过抓取，只重跑离线转换与校验前需要的生成步骤。
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PRTS_OPERATORS as previousOperators } from '../runtime/data/prts-operators.js';
import { rebaseSkillReviewDigests, revisionOnlyOperatorIds } from './rebase-skill-reviews.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const skipSync = args.includes('--from-cache');
const syncArgs = args.includes('--refresh') ? ['--refresh'] : [];

const steps = [
  ['sync-prts-data.mjs', syncArgs],
  ['build-passives.mjs', []],
  ['build-talent-coverage.mjs', []],
  ['build-sixstar-scope.mjs', []],
  ['build-mechanics.mjs', []],
  ['build-template-inventory.mjs', []],
  ['build-talent-inventory.mjs', []],
  ['build-skill-inventory.mjs', []],
  ['build-skill-effects.mjs', []],
  ['build-skill-fields.mjs', []],
  ['build-skill-rules.mjs', []],
  ['build-skill-templates.mjs', []],
  ['build-primary-triage.mjs', []],
  ['build-data-version.mjs', skipSync && args.includes('--local') ? ['--local'] : []],
  ['build-skill-coverage.mjs', []],
  ['build-readiness.mjs', []],
  ['build-damage-gaps.mjs', []],
];

for (const [script, scriptArgs] of skipSync && steps[0][0] === 'sync-prts-data.mjs' ? steps.slice(1) : steps) {
  console.log(`\n> node src/tools/${script}${scriptArgs.length ? ` ${scriptArgs.join(' ')}` : ''}`);
  const result = spawnSync(process.execPath, [path.join(ROOT, 'src', 'tools', script), ...scriptArgs], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...(script === 'sync-prts-data.mjs' ? { ARK_DATA_PIPELINE_SKIP_DERIVED: '1' } : {}),
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  if (script === 'build-skill-inventory.mjs' && !skipSync) {
    const sourceFile = path.join(ROOT, 'src', 'runtime', 'data', 'prts-operators.js');
    const { PRTS_OPERATORS: nextOperators } = await import(`${pathToFileURL(sourceFile).href}?v=${Date.now()}`);
    const changed = revisionOnlyOperatorIds(previousOperators, nextOperators);
    if (changed === null) {
      console.warn('  手稿或干员集合发生变化，技能审核需人工复核；不自动重绑摘要。');
    } else if (changed.length) {
      const inventory = JSON.parse(readFileSync(path.join(ROOT, 'src', 'tools', 'source', 'skill-inventory.json'), 'utf8')).rows;
      const updated = rebaseSkillReviewDigests(changed, inventory, ROOT);
      console.log(`  仅修订号变化：${changed.join('、')}；重绑 ${updated} 条技能审核摘要。`);
    }
  }
}
