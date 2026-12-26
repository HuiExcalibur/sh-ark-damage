/**
 * When a PRTS refresh changes only page revision metadata, review digests can
 * be re-bound without pretending any reviewed effect text changed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fingerprint } from './skill-source.mjs';

const REVIEW_FILES = [
  ['skill-approvals.json', 4],
  ['plain-skill-reviews.json', 1],
  ['behavior-reviews.json', 1],
  ['skill-effect-reviews.json', 1],
  ['zero-approvals.json', 4],
];

const contentOf = operator => JSON.stringify({ ...operator, source: undefined });
const serializeReviews = (file, reviews) => {
  if (file === 'skill-approvals.json') return `${JSON.stringify(reviews, null, 2)}\n`;
  const lines = reviews.map((review, index) => `  ${JSON.stringify(review)}${index === reviews.length - 1 ? '' : ','}`);
  return `[\n${lines.join('\n')}\n]\n`;
};

/** Return changed operator IDs only when every non-source field is identical. */
export function revisionOnlyOperatorIds(previous, next) {
  if (!Array.isArray(previous) || !Array.isArray(next) || previous.length !== next.length) return null;
  const before = new Map(previous.map(operator => [operator.id, operator]));
  const ids = [];
  for (const operator of next) {
    const old = before.get(operator.id);
    if (!old) return null;
    if (contentOf(old) !== contentOf(operator)) return null;
    if (JSON.stringify(old.source) !== JSON.stringify(operator.source)) ids.push(operator.id);
  }
  return ids;
}

/** Update stored review digests for the given revision-only operator IDs. */
export function rebaseSkillReviewDigests(operatorIds, inventory, root) {
  if (!operatorIds.length) return 0;
  const rows = new Map(inventory.map(row => [row.id, row]));
  let updated = 0;
  for (const [file, digestIndex] of REVIEW_FILES) {
    const target = path.join(root, 'src', 'tools', file);
    const reviews = JSON.parse(readFileSync(target, 'utf8'));
    let changed = false;
    for (const review of reviews) {
      const [id] = review;
      if (!operatorIds.some(operatorId => id.startsWith(`${operatorId}:`))) continue;
      const row = rows.get(id);
      if (!row) throw new Error(`${file} 包含清单中不存在的技能：${id}`);
      const next = fingerprint(row);
      if (review[digestIndex] !== next) {
        review[digestIndex] = next;
        changed = true;
        updated += 1;
      }
    }
    if (changed) writeFileSync(target, serializeReviews(file, reviews), 'utf8');
  }
  return updated;
}
