import { CONTRIBUTION_TYPE } from '../consts/contribution.js';

const CONTRIBUTION_TYPES = new Set(Object.values(CONTRIBUTION_TYPE));

const finite = (value, fallback = null) => {
  const parsed = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
};

function requireString(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${label}无效：${String(value)}`);
  }
  return value;
}

function findRow(rows, rowId) {
  return Array.isArray(rows)
    ? rows.find(row => row && row.id === rowId) ?? null
    : null;
}

function validateDeclaration(declaration) {
  if (!declaration || typeof declaration !== 'object' || Array.isArray(declaration)) {
    throw new TypeError('贡献声明必须是对象');
  }
  const key = requireString(declaration.key, '贡献声明 key ');
  if (!CONTRIBUTION_TYPES.has(declaration.type)) {
    throw new TypeError(`未知贡献类型：${String(declaration.type)}（技能 ${key}）`);
  }
  requireString(declaration.rowId, `贡献声明 ${key} 的 rowId `);
  requireString(declaration.missingValue, `贡献声明 ${key} 的 missingValue `);
  requireString(declaration.activeNote, `贡献声明 ${key} 的 activeNote `);
  requireString(declaration.inactiveNote, `贡献声明 ${key} 的 inactiveNote `);
}

function readRoundTotal(row) {
  const damage = finite(row.total, null);
  if (damage === null) return null;
  return { perRound: damage, perSecond: 0, active: damage > 0 };
}

function readPerSecondDamage(row) {
  const count = finite(row.expectedCount, finite(row.count, 0));
  if (!(count > 0)) return { perRound: 0, perSecond: 0, active: false };
  const damage = finite(row.singleDamage, null);
  if (damage === null) return null;
  return { perRound: 0, perSecond: damage, active: true };
}

const CONTRIBUTION_READERS = Object.freeze(Object.assign(Object.create(null), {
  [CONTRIBUTION_TYPE.ROUND_TOTAL]: readRoundTotal,
  [CONTRIBUTION_TYPE.PER_SECOND]: readPerSecondDamage,
}));

/** 按声明类型创建一条贡献执行器；结果按声明键映射，不接受外部改写。 */
export function createContributionExecutor(declaration) {
  validateDeclaration(declaration);
  const { type, rowId, missingValue, activeNote, inactiveNote } = declaration;
  const read = Object.hasOwn(CONTRIBUTION_READERS, type) ? CONTRIBUTION_READERS[type] : null;
  if (!read) {
    throw new TypeError(`未知贡献类型：${String(type)}（技能 ${declaration.key}）`);
  }
  return Object.freeze(rows => {
    const row = findRow(rows, rowId);
    if (!row) {
      return { invalid: false, perRound: 0, perSecond: 0, active: false, note: inactiveNote };
    }
    const result = read(row);
    if (result === null) {
      return { invalid: true, missingNote: missingValue, perRound: 0, perSecond: 0, active: false, note: '' };
    }
    return {
      invalid: false,
      perRound: result.perRound,
      perSecond: result.perSecond,
      active: result.active,
      note: result.active ? activeNote : inactiveNote,
    };
  });
}

function createReferenceResolver(reference) {
  if (!reference || typeof reference !== 'object' || Array.isArray(reference)) {
    throw new TypeError('参考状态声明必须是对象');
  }
  requireString(reference.key, '参考状态声明 key ');
  const inputKey = requireString(reference.inputKey, `参考状态声明 ${reference.key} 的 inputKey `);
  if (!Object.hasOwn(reference, 'when') || reference.when === undefined
      || !Object.hasOwn(reference, 'value') || reference.value === undefined) {
    throw new TypeError(`参考状态声明 ${reference.key} 缺少 when/value`);
  }
  const { when, value } = reference;
  return Object.freeze(input => {
    if (!input || typeof input !== 'object') return null;
    if (input?.talentInputs?.[inputKey] !== when) return null;
    return { ...input, talentInputs: { ...input.talentInputs, [inputKey]: value } };
  });
}

/**
 * 由静态声明显式装配贡献执行器与参考状态解析器。键与类型在装配时校验，
 * 私有映射仅通过只读接口查询，外部输入无法增删或替换条目。
 */
export function createContributionRegistry(contributions, references = []) {
  if (!Array.isArray(contributions)) throw new TypeError('贡献声明列表必须是数组');
  if (!Array.isArray(references)) throw new TypeError('参考状态声明列表必须是数组');

  const executors = new Map();
  for (const declaration of contributions) {
    if (!declaration || typeof declaration !== 'object' || Array.isArray(declaration)) {
      throw new TypeError('贡献声明必须是对象');
    }
    const key = requireString(declaration.key, '贡献声明 key ');
    if (executors.has(key)) throw new TypeError(`贡献声明键重复：${key}`);
    executors.set(key, createContributionExecutor(declaration));
  }

  const referenceResolvers = new Map();
  for (const reference of references) {
    if (!reference || typeof reference !== 'object' || Array.isArray(reference)) {
      throw new TypeError('参考状态声明必须是对象');
    }
    const key = requireString(reference.key, '参考状态声明 key ');
    if (referenceResolvers.has(key)) throw new TypeError(`参考状态声明键重复：${key}`);
    referenceResolvers.set(key, createReferenceResolver(reference));
  }

  return Object.freeze({
    resolve(key) {
      return typeof key === 'string' && executors.has(key) ? executors.get(key) : null;
    },
    referenceState(key, input) {
      if (typeof key !== 'string' || !referenceResolvers.has(key)) return null;
      if (typeof input?.operator?.id !== 'string' || typeof input?.skill?.id !== 'string') return null;
      if (`${input.operator.id}:${input.skill.id}` !== key) return null;
      return referenceResolvers.get(key)(input);
    },
  });
}
