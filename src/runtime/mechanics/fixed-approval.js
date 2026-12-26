/**
 * Reviewed fixed-part skill approvals shared by the rule generator, runtime
 * admission and release checks. This module is a pure, deeply frozen
 * declaration; it trusts no approval marker or caller-provided metadata.
 */

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

const DECLARATIONS = Object.freeze(Object.fromEntries([
  ['char_4082_qiubai:sk2', {
    kind: 'primary',
    referenceId: 'open',
    duration: 5,
    parts: [
      { id: 'open', hits: 1, damageType: 'arts' },
      { id: 'window', hits: 1, damageType: 'physical' },
      { id: 'end', hits: 1, damageType: 'physical', at: 4.88 },
    ],
  }],
  ['char_1050_chen3:sk2', {
    kind: 'primary',
    referenceId: 'open',
    duration: 6,
    parts: [
      { id: 'open', hits: 10, damageType: 'arts' },
      { id: 'window', hits: 1, damageType: 'arts' },
    ],
  }],
  ['char_4247_oxi:sk2', {
    kind: 'primary',
    referenceId: 'window',
    duration: 5,
    sourceText: '之后5秒内',
    parts: [
      { id: 'open', hits: 1, damageType: 'arts' },
      { id: 'window', hits: 1, damageType: 'arts' },
    ],
  }],
  ['char_1044_hsgma2:sk3', {
    kind: 'steady',
    referenceId: 'window',
    duration: 32,
    parts: [
      { id: 'window', hits: 2, damageType: 'arts' },
      { id: 'after', hits: 4, damageType: 'arts', duration: 11 },
    ],
  }],
].map(([id, approval]) => [id, deepFreeze(approval)])));

const COMPOSITION_KEYS = new Set(['type', 'duration', 'parts']);
const PART_KEYS = new Set(['id', 'name', 'atk', 'scale', 'hits', 'damageType', 'at', 'duration']);

function formatValue(value) {
  if (value === undefined) return '缺失';
  if (value === null) return 'null';
  if (typeof value === 'string') return value === '' ? '空字符串' : value;
  if (Array.isArray(value)) return `数组(${value.length})`;
  if (typeof value === 'object') return '对象';
  return String(value);
}

function identity(facts) {
  const operatorId = typeof facts?.operatorId === 'string'
    ? facts.operatorId
    : formatValue(facts?.operatorId);
  const skillId = typeof facts?.skillId === 'string'
    ? facts.skillId
    : formatValue(facts?.skillId);
  return `${operatorId}:${skillId}`;
}

function reject(keyword, label, detail) {
  throw new TypeError(`${keyword}（${label}；${detail}）`);
}

function rejectUnsupportedFields(record, allowed, label, fieldPrefix, keyword) {
  const unsupported = Object.keys(record).find(key => !allowed.has(key));
  if (unsupported === undefined) return;
  reject(keyword, label,
    `字段 ${fieldPrefix}${unsupported}：预期仅含 ${[...allowed].join('/')}，实际出现 ${unsupported}`);
}

/** Return the frozen reviewed approval for a skill, or undefined. */
export function fixedApproval(operatorId, skillId) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string') return undefined;
  const key = `${operatorId}:${skillId}`;
  return Object.hasOwn(DECLARATIONS, key) ? DECLARATIONS[key] : undefined;
}

/**
 * Validate a plan's fixed composition against the reviewed declaration for
 * facts.operatorId/facts.skillId and return the approved reference part id.
 */
export function resolveFixedReference(facts) {
  const approved = fixedApproval(facts?.operatorId, facts?.skillId);
  const label = identity(facts);
  if (!approved) {
    reject('固定分段技能未获批准', label, '预期已审核技能，实际无对应审核声明');
  }
  // 通用结构和值域由引擎 validateFixedComposition 校验；这里只做审核归属、
  // 允许字段和审核声明字段的对照，避免为有效计划重复执行通用结构校验。
  const composition = facts.composition;
  if (!isRecord(composition)) {
    reject('固定分段接口无效', label,
      `字段 composition：预期对象，实际 ${formatValue(composition)}`);
  }
  rejectUnsupportedFields(composition, COMPOSITION_KEYS, label, '', '固定分段接口包含未支持字段');
  if (composition.type !== 'fixed') {
    reject('固定分段类型无效', label,
      `字段 type：预期 fixed，实际 ${formatValue(composition.type)}`);
  }
  if (composition.duration !== approved.duration) {
    reject('固定分段阶段次序或结构无效', label,
      `字段 duration：预期 ${formatValue(approved.duration)}，实际 ${formatValue(composition.duration)}`);
  }
  if (!Array.isArray(composition.parts)) {
    reject('固定分段阶段次序或结构无效', label,
      `字段 parts：预期数组（${approved.parts.length} 段），实际 ${formatValue(composition.parts)}`);
  }
  if (composition.parts.length !== approved.parts.length) {
    reject('固定分段阶段次序或结构无效', label,
      `字段 parts：预期 ${approved.parts.length} 段，实际 ${composition.parts.length} 段`);
  }
  composition.parts.forEach((part, index) => {
    const expected = approved.parts[index];
    const prefix = `parts[${index}]`;
    if (!isRecord(part)) {
      reject('固定分段阶段参数无效', label,
        `字段 ${prefix}：预期对象，实际 ${formatValue(part)}`);
    }
    rejectUnsupportedFields(part, PART_KEYS, label, `${prefix}.`, '固定分段阶段包含未支持字段');
    if (part.id !== expected.id) {
      reject('固定分段阶段次序或结构无效', label,
        `字段 ${prefix}.id：预期 ${formatValue(expected.id)}，实际 ${formatValue(part.id)}`);
    }
    if (part.hits !== expected.hits) {
      reject('固定分段阶段命中次数无效', label,
        `字段 ${prefix}.hits：预期 ${formatValue(expected.hits)}，实际 ${formatValue(part.hits)}`);
    }
    if (part.damageType !== expected.damageType) {
      reject('固定分段阶段伤害类型无效', label,
        `字段 ${prefix}.damageType：预期 ${formatValue(expected.damageType)}，实际 ${formatValue(part.damageType)}`);
    }
    const hasAt = expected.at !== undefined;
    const actualHasAt = Object.hasOwn(part, 'at');
    if (actualHasAt !== hasAt || (hasAt && part.at !== expected.at)) {
      reject('固定分段阶段时点无效', label,
        `字段 ${prefix}.at：预期 ${hasAt ? formatValue(expected.at) : '缺失'}，` +
        `实际 ${actualHasAt ? formatValue(part.at) : '缺失'}`);
    }
    const hasDuration = expected.duration !== undefined;
    const actualHasDuration = Object.hasOwn(part, 'duration');
    if (actualHasDuration !== hasDuration
      || (hasDuration && part.duration !== expected.duration)) {
      reject('固定分段阶段持续时间无效', label,
        `字段 ${prefix}.duration：预期 ${hasDuration ? formatValue(expected.duration) : '缺失'}，` +
        `实际 ${actualHasDuration ? formatValue(part.duration) : '缺失'}`);
    }
  });
  const reference = composition.parts.find(part => part.id === approved.referenceId);
  if (!reference) {
    reject('固定分段参考阶段无效', label,
      `字段 parts：预期包含参考阶段 ${approved.referenceId}，` +
      `实际 ${composition.parts.map(part => formatValue(part.id)).join('/')}`);
  }
  return approved.referenceId;
}
