import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { writeReport } from './write-report.mjs';
import { loadDataPackageSync } from './node-data.mjs';
import { PRTS_OPERATORS } from '../runtime/data/prts-dataset.js';
import { APP_VERSION, DATASET_VERSION } from '../runtime/data/versions.js';
import { createInitialState, setOperatorSelection, setSkillSelection, setSkillLevelSelection } from '../runtime/state/defaults.js';
import { calculate } from '../runtime/application/calculate.js';
import { isIndependentSkillReference, needsSkillTimeInput } from '../runtime/application/skill-output-status.js';
import { standardAdapter } from '../runtime/adapters/standard.js';

const TYPES = new Map([
  ['single', { label: '单次释放', dpsLabel: '循环 DPS' }],
  ['permanent', { label: '永续', dpsLabel: '稳定 DPS' }],
  ['duration', { label: '持续技能', dpsLabel: '技能 DPS' }],
  ['ammo', { label: '弹药', dpsLabel: '整匣 DPS' }],
]);
const INPUT_FIELDS = new Set(['ammoSeconds', 'durationSeconds']);
// 澄闪 S3、望 S3 等独立参考技能沿用原分类与 null 值，不列计算缺口。
const BATCH_SIZE = 5;

const loaded = loadDataPackageSync();
assert.equal(loaded.version, DATASET_VERSION, '仅使用当前数据包，不读取历史版本');
const operators = PRTS_OPERATORS.filter(operator => operator.stars === 6);
const refs = operators.flatMap(operator => operator.skills
  .filter(skill => skill.id !== 'normal')
  .map(skill => ({ operator, skill })));
assert.equal(operators.length, 142, '当前六星干员数量应为 142');
assert.ok(refs.every(({ skill }) => skill.id !== 'normal'), '仅审计非 normal 技能');
const uniqueKeys = new Set(refs.map(({ operator, skill }) => `${operator.id}:${skill.id}`));
assert.equal(uniqueKeys.size, refs.length, '六星技能标识重复');
assert.equal(refs.length, 426, '六星非 normal 技能应为 426 个');

function skillCode(id) {
  const match = /^sk(\d+)$/.exec(id);
  return match ? `S${match[1]}` : id;
}

function contextLabel(operator, skill) {
  return `${operator.name} ${skillCode(skill.id)} ${skill.name}`;
}

function isIndependentReference(row) {
  return isIndependentSkillReference(row.result);
}

function checkOptionalNumber(value, field, context) {
  if (value == null) return;
  assert.equal(typeof value, 'number', `${context} ${field} 必须为数字或 null`);
  assert.ok(Number.isFinite(value), `${context} ${field} 必须为有限数`);
  assert.ok(value >= 0, `${context} ${field} 不得为负`);
}

function validateTriggerDamage(trigger, context) {
  assert.ok(trigger && typeof trigger === 'object' && !Array.isArray(trigger),
    `${context} triggerDamage 必须为对象`);
  assert.ok(typeof trigger.label === 'string' && trigger.label.length > 0,
    `${context} triggerDamage.label 必须为非空字符串`);
  assert.ok(typeof trigger.unit === 'string' && trigger.unit.length > 0,
    `${context} triggerDamage.unit 必须为非空字符串`);
  for (const field of ['value', 'count']) {
    assert.equal(typeof trigger[field], 'number', `${context} triggerDamage.${field} 必须为数字`);
    assert.ok(Number.isFinite(trigger[field]), `${context} triggerDamage.${field} 必须为有限数`);
    assert.ok(trigger[field] >= 0, `${context} triggerDamage.${field} 不得为负`);
  }
}

function validateInputs(output, operator, skill, context) {
  assert.ok(Array.isArray(output.inputs), `${context} inputs 必须为数组`);
  const prefix = `${operator.id}:skill:${skill.id}:`;
  const seen = new Set();
  for (const input of output.inputs) {
    assert.ok(input && typeof input === 'object' && !Array.isArray(input), `${context} 输入项必须为对象`);
    assert.ok(typeof input.key === 'string' && input.key.startsWith(prefix),
      `${context} 输入键 ${String(input.key)} 不属于当前技能`);
    const field = input.key.slice(prefix.length);
    assert.ok(INPUT_FIELDS.has(field), `${context} 输入字段 ${field} 不在四类输入内`);
    assert.ok(!seen.has(input.key), `${context} 输入键重复：${input.key}`);
    seen.add(input.key);
    assert.equal(typeof input.label, 'string', `${context} ${field} label 必须为字符串`);
    assert.equal(typeof input.unit, 'string', `${context} ${field} unit 必须为字符串`);
    assert.equal(typeof input.hint, 'string', `${context} ${field} hint 必须为字符串`);
    assert.equal(typeof input.value, 'number', `${context} ${field} value 必须为数字`);
    assert.ok(Number.isFinite(input.value), `${context} ${field} value 必须为有限数`);
    for (const name of ['min', 'max', 'step']) {
      assert.equal(typeof input[name], 'number', `${context} ${field} ${name} 必须为数字`);
      assert.ok(Number.isFinite(input[name]), `${context} ${field} ${name} 必须为有限数`);
    }
    assert.ok(input.min <= input.max, `${context} ${field} min 不得大于 max`);
    assert.ok(input.step >= 0, `${context} ${field} step 不得为负`);
  }
}

function validateOutput(output, operator, skill, coverage, context) {
  assert.ok(output && typeof output === 'object' && !Array.isArray(output),
    `${context} skillOutput 必须为对象或 null`);
  const def = TYPES.get(output.type);
  assert.ok(def, `${context} skillOutput.type 非法：${String(output.type)}`);
  assert.equal(output.label, def.label, `${context} skillOutput.label 与类型不符`);
  if (output.type === 'single') {
    assert.ok(output.dpsLabel === null || output.dpsLabel === def.dpsLabel,
      `${context} skillOutput.dpsLabel 必须为“${def.dpsLabel}”或 null`);
  } else {
    assert.equal(output.dpsLabel, def.dpsLabel, `${context} skillOutput.dpsLabel 与类型不符`);
  }
  assert.equal(typeof output.note, 'string', `${context} skillOutput.note 必须为字符串`);
  checkOptionalNumber(output.totalDamage, 'totalDamage', context);
  checkOptionalNumber(output.dps, 'dps', context);
  checkOptionalNumber(output.seconds, 'seconds', context);
  checkOptionalNumber(output.normalRounds, 'normalRounds', context);
  checkOptionalNumber(output.normalDamage, 'normalDamage', context);
  if (output.triggerDamage != null) {
    validateTriggerDamage(output.triggerDamage, context);
    assert.equal(output.type, 'permanent', `${context} triggerDamage 仅用于永续输出`);
    assert.equal(output.totalDamage, null, `${context} 永续总伤必须为 null，触发伤害旁列`);
  }
  validateInputs(output, operator, skill, context);
  if (output.type === 'single') {
    assert.deepEqual(output.inputs, [], `${context} 单次释放 inputs 必须为空数组`);
    if (output.dpsLabel === null) {
      assert.equal(output.dps, null, `${context} 不适用循环 DPS 的单次释放 dps 必须为 null`);
      assert.equal(output.seconds, null, `${context} 不适用循环 DPS 的单次释放 seconds 必须为 null`);
      assert.equal(output.normalRounds, null, `${context} 不适用循环 DPS 的单次释放 normalRounds 必须为 null`);
      assert.equal(output.normalDamage, null, `${context} 不适用循环 DPS 的单次释放 normalDamage 必须为 null`);
    }
  }
  if (coverage.status === 'zero') {
    assert.ok(output.totalDamage == null && output.dps == null,
      `${context} 零伤技能不得以数值冒充四类结果`);
  }
  if (['input', 'unsupported'].includes(coverage.status)) {
    assert.ok(output.totalDamage == null && output.dps == null,
      `${context} 缺条件或不支持时不得无条件伪 0`);
  }
}

function isPendingValue(row) {
  if (isIndependentReference(row)) return false;
  if (row.category === 'single') return row.output.totalDamage == null;
  return (row.category !== 'permanent' && row.output.totalDamage == null) || row.output.dps == null;
}

const rows = [];
let runs = 0;

for (let offset = 0; offset < operators.length; offset += BATCH_SIZE) {
  const batchOperators = operators.slice(offset, offset + BATCH_SIZE);
  assert.ok(batchOperators.length > 0 && batchOperators.length <= BATCH_SIZE);
  for (const operator of batchOperators) {
    assert.equal(operator.stars, 6);
    const base = setOperatorSelection(createInitialState(), operator.id);
    assert.equal(base.mode, 'standard');
    assert.equal(base.operator.potential, 1);
    assert.equal(base.operator.moduleId, 'none');
    for (const skill of operator.skills.filter(item => item.id !== 'normal')) {
      const state = setSkillLevelSelection(setSkillSelection(base, skill.id), skill.levels.at(-1).level);
      const result = calculate({
        ...state,
        enemy: { ...state.enemy, defense: 0, resistance: 0 },
      }, { adapter: standardAdapter, withBreakdown: false, trace: false });
      runs++;
      const context = contextLabel(operator, skill);
      assert.ok(Object.hasOwn(result, 'skillOutput'), `${context} calculate() 结果缺少 skillOutput`);
      const output = result.skillOutput;
      const coverage = result.coverage ?? {};
      const zero = coverage.status === 'zero';
      let category = 'pending';
      if (output != null) {
        validateOutput(output, operator, skill, coverage, context);
        category = zero ? 'zero' : output.type;
      } else if (zero) {
        category = 'zero';
      }
      const row = { operator, skill, result, output, category };
      rows.push(row);
    }
  }
}

assert.equal(rows.length, 426, '应逐技能得到 426 条结果');
assert.equal(new Set(rows.map(row => `${row.operator.id}:${row.skill.id}`)).size, 426, '结果存在重复技能');
const categoryCounts = Object.fromEntries([...TYPES.keys()].map(type => [type, 0]));
const categoryDpsCounts = Object.fromEntries([...TYPES.keys()].map(type => [
  type, { applicable: 0, present: 0, missing: 0, notApplicable: 0 },
]));
const categoryPendingCounts = Object.fromEntries([...TYPES.keys()].map(type => [type, 0]));
const categoryPendingInputCounts = Object.fromEntries([...TYPES.keys()].map(type => [type, 0]));
let zeroCount = 0;
let pendingCount = 0;
let pendingGapCount = 0;
let pendingInputCount = 0;
let singleWithDamage = 0;
let singlePendingDamage = 0;
for (const row of rows) {
  if (row.category === 'zero') {
    zeroCount++;
  } else if (row.category === 'pending') {
    pendingCount++;
  } else {
    assert.ok(Object.hasOwn(categoryCounts, row.category));
    categoryCounts[row.category]++;
    const output = row.output;
    const context = contextLabel(row.operator, row.skill);
    if (isIndependentReference(row)) {
      assert.ok(['duration', 'ammo'].includes(row.category),
        `${context} 独立参考须沿用持续技能或弹药分类`);
      assert.equal(output.totalDamage, null, `${context} 独立参考总伤必须为 null`);
      assert.equal(output.dps, null, `${context} 独立参考 DPS 必须为 null`);
      categoryDpsCounts[row.category].notApplicable++;
      continue;
    }
    const needsInput = needsSkillTimeInput(output);
    if (needsInput) {
      assert.ok(['duration', 'ammo'].includes(row.category),
        `${context} 待输入仅允许持续技能或弹药`);
      assert.equal(output.dps, null, `${context} 待输入必须保持 DPS 为 null`);
      assert.match(output.note, /待输入/, `${context} 待输入输出说明应明确标注待输入`);
      if (row.category === 'ammo') {
        assert.ok(Number.isFinite(output.totalDamage), `${context} 待输入整匣必须有有限总伤`);
      }
    }
    if (row.category === 'single') {
      assert.equal(needsInput, false, `${context} 单次释放不得判待输入`);
      if (isPendingValue(row)) {
        singlePendingDamage++;
        categoryPendingCounts.single++;
        pendingGapCount++;
      } else {
        singleWithDamage++;
      }
      if (output.dpsLabel === null) {
        categoryDpsCounts.single.notApplicable++;
      } else {
        assert.equal(output.dpsLabel, TYPES.get('single').dpsLabel,
          `${context} 单次释放适用循环 DPS 时 dpsLabel 必须为“循环 DPS”`);
        categoryDpsCounts.single.applicable++;
        if (output.dps == null) categoryDpsCounts.single.missing++;
        else categoryDpsCounts.single.present++;
      }
    } else {
      categoryDpsCounts[row.category].applicable++;
      if (output.dps == null) categoryDpsCounts[row.category].missing++;
      else categoryDpsCounts[row.category].present++;
      if (isPendingValue(row)) {
        if (needsInput) {
          categoryPendingInputCounts[row.category]++;
          pendingInputCount++;
        } else {
          categoryPendingCounts[row.category]++;
          pendingGapCount++;
        }
      } else {
        assert.equal(needsInput, false, `${context} 非待补技能不得判待输入`);
      }
    }
  }
}
const classTotal = Object.values(categoryCounts).reduce((sum, value) => sum + value, 0);
assert.equal(classTotal + zeroCount + pendingCount, 426);
const sumDpsField = field => Object.values(categoryDpsCounts).reduce((sum, item) => sum + item[field], 0);
const applicableDpsCount = sumDpsField('applicable');
const presentDpsCount = sumDpsField('present');
const missingDpsCount = sumDpsField('missing');
const notApplicableDpsCount = sumDpsField('notApplicable');
const pendingTotalCount = pendingGapCount + pendingInputCount;
const missingDpsGapCount = missingDpsCount - pendingInputCount;
const singleCounts = {
  total: categoryCounts.single,
  withDamage: singleWithDamage,
  applicableDps: categoryDpsCounts.single.applicable,
  withDps: categoryDpsCounts.single.present,
  notApplicable: categoryDpsCounts.single.notApplicable,
  pendingDamage: singlePendingDamage,
};
assert.equal(pendingTotalCount, singleCounts.pendingDamage + missingDpsCount,
  '待补与待输入技能总数应等于单次伤害待补与其他三类缺 DPS 之和');
assert.equal(pendingGapCount + pendingInputCount, pendingTotalCount, '待补与待输入之和应守恒');
assert.equal(pendingGapCount, singleCounts.pendingDamage + missingDpsGapCount,
  '待补技能数应等于单次伤害待补与非待输入缺 DPS 之和');
assert.ok(pendingInputCount <= missingDpsCount, '待输入技能数不得超过缺 DPS 数');
assert.equal(notApplicableDpsCount,
  singleCounts.notApplicable + categoryDpsCounts.duration.notApplicable + categoryDpsCounts.ammo.notApplicable,
  '不适用数应为单次循环不适用与独立参考不适用之和');
assert.equal(singleCounts.withDamage + singleCounts.pendingDamage, singleCounts.total,
  '单次释放已给本次伤害与待补之和应等于单次释放总数');
assert.equal(singleCounts.pendingDamage, categoryPendingCounts.single,
  '单次释放本次伤害待补数应与分组待补数一致');
assert.equal(singleCounts.applicableDps + singleCounts.notApplicable, singleCounts.total,
  '单次释放适用与不适用循环 DPS 之和应等于单次释放总数');
assert.equal(singleCounts.withDps + categoryDpsCounts.single.missing, singleCounts.applicableDps,
  '单次释放已有与缺循环 DPS 之和应等于适用循环 DPS 数');
for (const type of TYPES.keys()) {
  assert.equal(categoryDpsCounts[type].present + categoryDpsCounts[type].missing,
    categoryDpsCounts[type].applicable, `${type} 已有与缺 DPS 之和应等于适用 DPS 数`);
  assert.equal(categoryDpsCounts[type].applicable + categoryDpsCounts[type].notApplicable,
    categoryCounts[type], `${type} 适用与不适用 DPS 之和应等于该类型技能数`);
  if (type === 'single') {
    assert.equal(categoryPendingInputCounts.single, 0, '单次释放待输入数应为 0');
  } else {
    assert.equal(categoryPendingCounts[type] + categoryPendingInputCounts[type],
      categoryDpsCounts[type].missing, `${type} 待补与待输入之和应等于缺 DPS 数`);
  }
}
assert.equal(presentDpsCount + missingDpsCount, applicableDpsCount,
  '四类已有与缺 DPS 之和应等于适用 DPS 数');
assert.equal(applicableDpsCount + notApplicableDpsCount, classTotal,
  '四类适用与不适用 DPS 之和应等于四类技能总数');
assert.equal(pendingGapCount, Object.values(categoryPendingCounts).reduce((sum, value) => sum + value, 0),
  '待补技能数应等于各分组待补数之和');
assert.equal(pendingInputCount, Object.values(categoryPendingInputCounts).reduce((sum, value) => sum + value, 0),
  '待输入技能数应等于各分组待输入数之和');

const cell = value => {
  const text = value == null || value === '' ? '无' : String(value);
  return text.replaceAll('|', '／').replaceAll(/\r?\n/g, ' ');
};
const number = value => {
  if (value == null) return '待补';
  assert.ok(Number.isFinite(value), '显示数值必须为有限数');
  return value.toFixed(2);
};
const rounds = value => {
  if (value == null) return '待补';
  assert.ok(Number.isFinite(value), '轮数必须为有限数');
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
};
const seconds = value => {
  if (value == null) return '待补';
  assert.ok(Number.isFinite(value), '秒数必须为有限数');
  return Number.isInteger(value) ? `${value} 秒` : `${value.toFixed(2)} 秒`;
};

function denominatorText(output, type, pendingLabel = '待补') {
  const parts = [];
  if (output.seconds == null) {
    parts.push(pendingLabel);
  } else {
    const prefix = type === 'single' ? '周期' : type === 'duration' ? '持续' : '整匣';
    parts.push(`${prefix} ${seconds(output.seconds)}`);
  }
  if (output.normalRounds != null) parts.push(`普攻 ${rounds(output.normalRounds)} 轮`);
  if (output.normalDamage != null) parts.push(`普攻伤害 ${number(output.normalDamage)}`);
  return parts.join('；');
}

const standaloneDpsPending = /^(?:(?:循环|稳定|技能|整匣)\s*)?DPS\s*待补$/;
function cleanNote(value) {
  const parts = String(value ?? '')
    .split('；')
    .map(part => part
      .trim()
      .replace(/[，,]\s*非实测\s*$/u, '')
      .replace(/[，,]\s*非实测(?=[，,；;。]|$)/gu, '')
      .replace(/^非实测$/u, '')
      .replace(/[。\s]+$/u, '')
      .trim())
    .filter(Boolean);
  const hasDetailedDpsPending = parts.some(part => /DPS\s*待补/.test(part) && !standaloneDpsPending.test(part));
  const seen = new Set();
  const kept = [];
  for (const part of parts) {
    if (hasDetailedDpsPending && standaloneDpsPending.test(part)) continue;
    const dedupeKey = part.replace(/\s+/g, '');
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    kept.push(part);
  }
  return kept.join('；');
}

function rowCells(row) {
  const { operator, skill, result, output, category } = row;
  const name = `${operator.name} ${skillCode(skill.id)} ${skill.name}`;
  if (category === 'zero') {
    return [name, '零伤', '0', '不适用', '不适用', result.coverage?.reason || '零直接伤害'];
  }
  if (category === 'pending') {
    const reason = cleanNote([...new Set([
      result.coverage?.reason,
      ...(result.coverage?.missing ?? []),
    ].filter(Boolean))].join('；'));
    return [name, '待填', '待填', '待填', '待填', reason || '缺少可用输出条件'];
  }
  const def = TYPES.get(category);
  if (isIndependentReference(row)) {
    const note = cleanNote(output.note);
    const notes = note ? [note] : [];
    if (!/不适用/.test(note)) notes.push('总伤与 DPS 不适用');
    return [name, def.label, '不适用', '不适用', '不适用', [...new Set(notes.filter(Boolean))].join('；')];
  }
  const needsInput = needsSkillTimeInput(output);
  const pendingLabel = needsInput ? '待输入' : '待补';
  const singleNotApplicable = category === 'single' && output.dpsLabel === null;
  const total = category === 'permanent'
    ? '不适用'
    : output.totalDamage == null ? pendingLabel : number(output.totalDamage);
  const dps = singleNotApplicable
    ? '不适用'
    : output.dps == null ? pendingLabel : `${number(output.dps)}（${def.dpsLabel}）`;
  const denominator = category === 'permanent' || singleNotApplicable
    ? '不适用'
    : denominatorText(output, category, pendingLabel);
  let note = cleanNote(output.note);
  const notes = note ? [note] : [];
  if (output.triggerDamage) {
    const { label, value, count, unit } = output.triggerDamage;
    notes.push(`${label} ${number(value)}（${rounds(count)} ${unit}）`);
  }
  if (category !== 'permanent' && output.totalDamage == null && !/(?:总伤|本次伤害)/.test(note)) {
    notes.push(singleNotApplicable ? `本次伤害${pendingLabel}` : `总伤/本次伤害${pendingLabel}`);
  }
  if (singleNotApplicable) {
    if (!/不适用/.test(note)) notes.push('循环 DPS 不适用');
  } else if (output.dps == null && !/DPS/.test(note)) {
    notes.push(`DPS ${pendingLabel}`);
  }
  if (!notes.length) {
    notes.push(...(result.coverage?.missing ?? []), result.coverage?.reason);
  }
  return [name, def.label, total, dps, denominator, [...new Set(notes.filter(Boolean))].join('；')];
}

const GAP_GROUPS = [
  '缺完整单次释放',
  '缺稳定频率或每轮伤害',
  '缺完整持续段',
  '缺完整整匣',
];
const INPUT_GROUPS = [
  '完整持续时长待输入',
  '有效攻击时长待输入',
  '整匣耗时待输入',
];
const gapMembers = new Map(GAP_GROUPS.map(name => [name, []]));
const inputMembers = new Map(INPUT_GROUPS.map(name => [name, []]));
for (const row of rows) {
  if (row.output == null || !TYPES.has(row.category) || !isPendingValue(row)) continue;
  const output = row.output;
  const name = `${row.operator.name} ${skillCode(row.skill.id)}`;
  if (needsSkillTimeInput(output)) {
    let group;
    if (row.category === 'duration') {
      const input = output.inputs.find(item => typeof item?.key === 'string'
        && item.key.endsWith(':durationSeconds'));
      assert.ok(input, `${contextLabel(row.operator, row.skill)} 待输入持续技能缺少 durationSeconds 输入`);
      const text = `${input.label} ${input.hint}`;
      group = /有效攻击/.test(text) ? '有效攻击时长待输入' : '完整持续时长待输入';
      if (group === '有效攻击时长待输入') {
        assert.equal(output.totalDamage, null, `${contextLabel(row.operator, row.skill)} 有效攻击时间待输入前总伤必须为 null`);
        assert.equal(output.dps, null, `${contextLabel(row.operator, row.skill)} 有效攻击时间待输入前 DPS 必须为 null`);
      }
    } else if (row.category === 'ammo') {
      group = '整匣耗时待输入';
    } else {
      assert.fail(`${contextLabel(row.operator, row.skill)} 待输入类型非法：${row.category}`);
    }
    inputMembers.get(group).push(name);
  } else {
    let group;
    if (row.category === 'single') {
      group = '缺完整单次释放';
    } else if (row.category === 'permanent') {
      group = '缺稳定频率或每轮伤害';
    } else if (row.category === 'duration') {
      group = '缺完整持续段';
    } else {
      group = '缺完整整匣';
    }
    gapMembers.get(group).push(name);
  }
}
const gapMemberCount = [...gapMembers.values()].reduce((sum, names) => sum + names.length, 0);
const inputMemberCount = [...inputMembers.values()].reduce((sum, names) => sum + names.length, 0);
const completeDurationInputCount = inputMembers.get('完整持续时长待输入').length;
const effectiveAttackInputCount = inputMembers.get('有效攻击时长待输入').length;
const ammoTimeInputCount = inputMembers.get('整匣耗时待输入').length;
assert.equal(gapMemberCount, pendingGapCount,
  '缺口明细数量应与待补技能数一致');
assert.equal(inputMemberCount, pendingInputCount,
  '待输入明细数量应与待输入技能数一致');
assert.equal(gapMemberCount + inputMemberCount, pendingTotalCount,
  '缺口与待输入明细合计应与待补和待输入总数一致');
assert.equal(completeDurationInputCount + effectiveAttackInputCount + ammoTimeInputCount,
  pendingInputCount, '各待输入分组数量之和应等于待输入技能数');

const versionLine = `APP ${APP_VERSION}，数据 ${DATASET_VERSION}。运行 \`node src/tools/audit-skill-output.mjs\` 更新；\`--check\` 只比对不写入，不改既有矩阵文件。`;
const lines = [
  '# 六星技能输出口径核查', '',
  versionLine, '',
  '统一接口仅覆盖当前数据包、六星、非 normal 技能。统计口径为专三、潜能 1、无模组、满收益、标准模式单目标、零防零抗。',
  '口径：单次释放仅攻击回复且强化下一次攻击时计算稳定循环 DPS，按每轮普攻回复 1 点技力、强化轮本身不回技且无其他回技，周期为（消耗点数 + 1）× 实际普攻间隔，循环 DPS =（消耗轮普攻合计 + 本次伤害）/ 周期；其余单次释放只给本次伤害，以 skillOutput.type === "single" && skillOutput.dpsLabel === null 表示仅循环 DPS 及周期不适用，不展示也不计 DPS 缺口，本次伤害仍给出或标待补；所有单次释放 inputs 均为空，不手填周期或普攻轮数。弹药整匣 DPS 优先采用实填耗时，未填时按现有口径估算或标“待输入”；持续技能按有效窗计算，完整时长与有效攻击时长均可通过时长输入补填；永续仅给稳定 DPS（含技能期间主动攻击），不套观察窗或虚拟窗口，也不展示总伤，破盾、轰炸等触发伤害另列且不与稳定 DPS 相加。已有完整总伤且仅缺完整时长或整匣耗时的持续技能与弹药技能，以及有效攻击时间待输入（输入前总伤与 DPS 均为空）的选段持续技能标“待输入”，其余缺值标“待补”；非完整整匣即使带耗时输入仍标“待补”。',
  '表内数值为部分估算与既有假设结果，非实测、未签署；单段、单跳、独立次数与旧固定窗口只作明细，不冒充完整释放；零伤与待填作为独立状态单列，不列入四类，四类缺值按原因显示“待补”或“待输入”，独立待填项显示“待填”；单次释放不适用循环 DPS 时仅循环 DPS 与周期显示“不适用”，本次伤害仍给出或显示“待补”且待补计入缺口；本体停攻、仅浮游单元独立参考的澄闪 S3（沿用持续技能分类）与仅保留单枚棋子参考的望 S3（沿用弹药分类）等独立参考技能（总伤与 DPS 为 null）才是总伤、DPS 与分母均显示“不适用”且不计缺口；永续的总伤与分母显示“不适用”且不展示观察窗，触发伤害另列。', '',
  `共运行 ${runs} 次计算，覆盖 ${operators.length} 名六星干员、${rows.length} 个非 normal 技能。`, '',
  '## 四类汇总', '',
  '| 分类 | 类型 | 技能数 | 适用DPS数 | 已有DPS数 | 缺DPS数 | 不适用数 | 待补数 | 待输入数 |', '|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ...[...TYPES.entries()].map(([type, def]) => `| ${def.label} | ${type} | ${categoryCounts[type]} | ${categoryDpsCounts[type].applicable} | ${categoryDpsCounts[type].present} | ${categoryDpsCounts[type].missing} | ${categoryDpsCounts[type].notApplicable} | ${categoryPendingCounts[type]} | ${categoryPendingInputCounts[type]} |`),
  '',
  `独立状态（不列入四类）：零伤 ${zeroCount}，待填 ${pendingCount}；四类共 ${classTotal} 个技能，适用 DPS ${applicableDpsCount} 个、已有 DPS ${presentDpsCount} 个、缺 DPS ${missingDpsCount} 个、不适用 ${notApplicableDpsCount} 个；待补技能 ${pendingGapCount} 个（缺单次本次伤害 ${singleCounts.pendingDamage}、缺 DPS ${missingDpsGapCount}），待输入技能 ${pendingInputCount} 个（缺 DPS ${pendingInputCount}，其中有效攻击时间待输入 ${effectiveAttackInputCount} 个输入前总伤也为空，仅因可填耗时输入缺失），待补与待输入合计 ${pendingTotalCount} 个。`,
  `单次释放细分：共 ${singleCounts.total} 个，已给本次伤害 ${singleCounts.withDamage} 个，本次伤害待补 ${singleCounts.pendingDamage} 个；适用循环 DPS ${singleCounts.applicableDps} 个（已有 DPS ${singleCounts.withDps} 个），不适用循环 DPS ${singleCounts.notApplicable} 个。`, '',
  '## 缺口汇总', '',
  '| 缺失项 | 数量 | 对应干员（S编号） |', '|---|---:|---|',
  ...GAP_GROUPS.map(group => {
    const names = gapMembers.get(group);
    return `| ${group} | ${names.length} | ${names.length ? names.map(cell).join('、') : '无'} |`;
  }),
  '',
  `计算缺口合计 ${pendingGapCount} 个技能待补：单次本次伤害待补 ${singleCounts.pendingDamage} 个，其他三类缺 DPS ${missingDpsGapCount} 个。已有完整伤害仅缺整匣耗时或完整时长的，以及有效攻击时间待输入（输入前总伤与 DPS 均为空）的列入待输入，不计计算缺口；其余先核对完整伤害或频率；单次释放不适用循环 DPS 不计 DPS 缺口，本次伤害待补仍计入计算缺口；仅独立参考技能（澄闪 S3、望 S3 等，总伤与 DPS 为 null）不计缺口。`, '',
  '## 待输入汇总', '',
  '| 待输入项 | 数量 | 对应干员（S编号） |', '|---|---:|---|',
  ...INPUT_GROUPS.map(group => {
    const names = inputMembers.get(group);
    return `| ${group} | ${names.length} | ${names.length ? names.map(cell).join('、') : '无'} |`;
  }),
  '',
  `待输入合计 ${pendingInputCount} 个技能：完整持续时长待输入 ${completeDurationInputCount} 个、有效攻击时长待输入 ${effectiveAttackInputCount} 个（输入前总伤与 DPS 均为空）、整匣耗时待输入 ${ammoTimeInputCount} 个；数据 null 保持，按实际输入补填。待输入不计计算缺口，非完整整匣即使有耗时输入仍计入待补。待补与待输入合计 ${pendingTotalCount} 个技能。`, '',
  '## 技能明细', '',
  '| 技能 | 分类 | 总伤/本次伤害 | DPS | 分母/周期 | 说明 |',
  '|---|---|---:|---:|---:|---|',
  ...rows.map(row => `| ${rowCells(row).map(cell).join(' | ')} |`),
  '',
];

const target = new URL('../../reports/sixstar-skill-output.md', import.meta.url);
const baseline = new URL('../../tests/fixtures/sixstar-skill-output.sha256', import.meta.url);
const content = lines.join('\n');
if (process.argv.includes('--check')) {
  const versionLineIndex = lines.indexOf(versionLine);
  assert.notEqual(versionLineIndex, -1, '报告缺少独立版本说明行');
  assert.equal(lines.indexOf(versionLine, versionLineIndex + 1), -1, '独立版本说明行重复');
  assert.ok(versionLine.startsWith('APP ') && versionLine.includes('node src/tools/audit-skill-output.mjs'),
    '独立版本说明行格式不符');
  const checkedLines = lines.filter((_, index) => index !== versionLineIndex);
  const expected = (await readFile(baseline, 'utf8')).trim();
  const actual = createHash('sha256')
    .update(checkedLines.join('\n').replaceAll('\r\n', '\n'), 'utf8')
    .digest('hex');
  assert.equal(actual, expected, '六星技能输出报告与独立基线不一致，请核对生成结果');
} else {
  await writeReport(target, content);
}
console.log({
  app: APP_VERSION,
  dataset: DATASET_VERSION,
  runs,
  operators: operators.length,
  skills: rows.length,
  categories: categoryCounts,
  dps: categoryDpsCounts,
  single: singleCounts,
  zero: zeroCount,
  pending: pendingCount,
  pendingGaps: pendingGapCount,
  pendingInputs: pendingInputCount,
  pendingValues: pendingTotalCount,
  gaps: Object.fromEntries([...gapMembers].map(([group, names]) => [group, names.length])),
  inputs: Object.fromEntries([...inputMembers].map(([group, names]) => [group, names.length])),
});
