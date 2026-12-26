import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { INTRINSICS_SNAPSHOT, PRTS_INTRINSICS } from './source/prts-intrinsics.js';
import { PRTS_SNAPSHOT } from '../runtime/data/prts-dataset.js';
import { DATASET_VERSION } from '../runtime/data/versions.js';
import { installStagingDataPackage } from './load-staging-data.mjs';
import { writeReport } from './write-report.mjs';

export const INVENTORY_SCHEMA = 'sh-ark-damage.template-inventory/v1';
export const REVIEWED_AT = '2026-12-19';

export const CLASSIFICATIONS = [
  {
    id: 'direct_calculation',
    label: '直接计算',
    description: '无额外触发条件、可对自身伤害确定量化的规则；乘区按具体模组类型核对。',
  },
  {
    id: 'conditional_calculation',
    label: '已知条件计算',
    description: '条件或作用范围明确，可在已知该条件时计算（含攻速、穿透或 SP 恢复等战斗资源）。',
  },
  {
    id: 'description_only',
    label: '仅说明',
    description: '描述攻击方式、范围、索敌或表现，不含可直接套用的数值规则。',
  },
  {
    id: 'damage_irrelevant',
    label: '与伤害无关',
    description: '主要影响治疗、防御、费用、阻挡或控制等，不改变自身输出伤害。',
  },
  {
    id: 'special_review',
    label: '特殊待核',
    description: '复合、动态、概率、召唤/陷阱/弹药、多目标、混合变体或异常文本，需单独建模或人工复核。',
  },
];
const CLASS_BY_ID = new Map(CLASSIFICATIONS.map(item => [item.id, item]));

export const ANOMALY_LABELS = {
  duplicateOperatorId: '干员 ID 重复',
  missingTrait: '特性原文为空',
  missingRevision: '缺少 PRTS 修订号',
  iconResidue: '文本含 plus-circle 图标占位残留',
  wikitextResidue: '文本含疑似未清洗标记',
  branchTextVariation: '分支原文存在多个版本',
  branchContentVariation: '分支内容差异（去注释、格式归一后仍不同）',
  moduleTextVariation: '同型模组原文存在多个版本',
  moduleModeMixed: '同型模组混用追加与更新',
  moduleUnknownMode: '模组特性模式未知',
  moduleContentVariation: '同型模组内容差异（去注释、格式归一后仍不同）',
  moduleDuplicateOnOperator: '同一干员重复出现同型模组',
  moduleTalentStagesMissing: '缺少 2 级或 3 级天赋文本',
  moduleTalentTargetMissing: '模组天赋未标注目标天赋名',
  moduleTalentMarkerInTrait: '特性原文混入天赋更新文本',
  moduleTalentTextMissing: '模组天赋原文为空',
  moduleTalentMarkup: '模组天赋原文含疑似未清洗标记',
  moduleStagesMalformed: '模组等级数据不是完整 1–3 级',
  missingReview: '缺少人工分类',
  invalidReview: '人工分类字段无效',
  unexpectedReviewEntry: '审核表含快照中不存在的键',
  reviewOperatorScopeMismatch: '审核范围与快照干员集合不一致',
  snapshotCountMismatch: '快照汇总计数与逐项统计不一致',
};
const ANOMALY_ORDER = new Map(Object.keys(ANOMALY_LABELS).map((code, index) => [code, index]));
const REVIEW_FIELDS = ['classification', 'scope', 'conditions', 'summary', 'applicability', 'risks'];
const REGULAR_MODULE_TYPE = /-[XY]$/;

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const percent = (part, total) => (total ? Number(((part / total) * 100).toFixed(1)) : 0);

/** Remove a trailing PRTS ※ annotation. Inventory keeps the original text; only comparison layers remove it. */
export function stripTrailingAnnotation(text) {
  const value = String(text ?? '');
  const index = value.indexOf('※');
  return (index >= 0 ? value.slice(0, index) : value).trim();
}

/** Formatting-only normalization: NFKC, icon residue, 秒→s, whitespace, and repeated trailing full stops. */
export function normalizeTraitLayout(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/plus-circle/g, '')
    .replace(/\/\s*秒/g, '/s')
    .replace(/(\d+(?:\.\d+)?)\s*秒/g, '$1s')
    .replace(/\s+/g, '')
    .replace(/。+$/g, '');
}

/** Comparison text used for statistics only. Annotations are preserved separately in the inventory. */
export function normalizeTraitText(text) {
  return normalizeTraitLayout(stripTrailingAnnotation(text));
}

function uniqueSorted(values) {
  return [...new Set(values)].sort(compareText);
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

function variantsFor(rows, keyFn, fieldsFn) {
  return [...groupBy(rows, keyFn).entries()]
    .map(([key, members]) => ({
      sortKey: key,
      value: {
        ...fieldsFn(members[0]),
        count: members.length,
        operatorIds: members.map(row => row.operatorId),
        operatorNames: members.map(row => row.operatorName),
      },
    }))
    .sort((a, b) => b.value.count - a.value.count || compareText(a.sortKey, b.sortKey))
    .map(({ value }) => value);
}

function layerKey(row, layer) {
  const text = layer === 'exact' ? row.traitText
    : layer === 'layout' ? normalizeTraitLayout(row.traitText)
      : layer === 'annotationRemoved' ? stripTrailingAnnotation(row.traitText)
        : normalizeTraitText(row.traitText);
  return `${row.traitMode}|${text}`;
}

function variationKind(rawCount, layoutCount, normalizedCount) {
  if (rawCount === 1) return 'identical';
  if (layoutCount === 1) return 'format_only';
  if (normalizedCount === 1) return 'annotation_only';
  return 'content_diff';
}

function variationLabel(variation, variantCount) {
  if (variation === 'identical') return '一致';
  if (variation === 'format_only') return `仅格式（${variantCount} 版）`;
  if (variation === 'annotation_only') return `注释差异（${variantCount} 版）`;
  return `内容差异（${variantCount} 版）`;
}

function reviewFieldsFor(kind, key, reviewMap, anomalies, strictReviews) {
  const entry = reviewMap[key];
  if (entry == null) {
    anomalies.push({ code: 'missingReview', templateKind: kind, templateId: key, detail: '审核表未提供条目' });
    if (strictReviews) throw Error(`${kind}「${key}」缺少人工分类`);
    return {
      reviewStatus: 'missing', classification: null, classificationLabel: '未分类',
      scope: '未审核', conditions: [], summary: '未审核', applicability: '尚未分类，不可作为可迁移模板。', risks: ['缺少人工分类'],
    };
  }
  const invalid = [];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) invalid.push('条目不是对象');
  else {
    if (!CLASS_BY_ID.has(entry.classification)) invalid.push('classification 不在五类中');
    for (const field of ['scope', 'summary', 'applicability']) {
      if (typeof entry[field] !== 'string' || !entry[field].trim()) invalid.push(`${field} 为空`);
    }
    for (const field of ['conditions', 'risks']) {
      if (!Array.isArray(entry[field]) || entry[field].some(item => typeof item !== 'string' || !item.trim())) {
        invalid.push(`${field} 不是非空字符串数组`);
      }
    }
    if (entry.operatorIds !== undefined && (!Array.isArray(entry.operatorIds)
      || entry.operatorIds.some(item => typeof item !== 'string' || !item.trim()))) {
      invalid.push('operatorIds 不是字符串数组');
    }
  }
  if (invalid.length) {
    anomalies.push({ code: 'invalidReview', templateKind: kind, templateId: key, detail: invalid.join('；') });
    if (strictReviews) throw Error(`${kind}「${key}」人工分类无效：${invalid.join('；')}`);
    return {
      reviewStatus: 'invalid', classification: null, classificationLabel: '无效分类',
      scope: '无效', conditions: [], summary: '审核无效', applicability: '审核字段无效。', risks: invalid,
    };
  }
  const meta = CLASS_BY_ID.get(entry.classification);
  return {
    reviewStatus: 'reviewed',
    classification: meta.id,
    classificationLabel: meta.label,
    scope: entry.scope.trim(),
    conditions: dedupeTrim(entry.conditions),
    summary: entry.summary.trim(),
    applicability: entry.applicability.trim(),
    risks: dedupeTrim(entry.risks),
  };
}

function dedupeTrim(values) {
  return [...new Set(values.map(value => value.trim()).filter(Boolean))];
}

function anomalySort(a, b) {
  return (ANOMALY_ORDER.get(a.code) ?? 999) - (ANOMALY_ORDER.get(b.code) ?? 999)
    || compareText(a.templateKind ?? '', b.templateKind ?? '')
    || compareText(a.templateId ?? '', b.templateId ?? '')
    || compareText(a.operatorId ?? '', b.operatorId ?? '')
    || compareText(a.moduleId ?? '', b.moduleId ?? '')
    || compareText(a.detail ?? '', b.detail ?? '');
}

function revisionOf(operator) {
  const value = Number(operator?.source?.revid);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function rowBase(operator, datasetVersion) {
  return {
    operatorId: operator.id,
    operatorName: operator.name,
    profession: operator.profession,
    subProfession: operator.subProfession,
    revision: revisionOf(operator),
    timestamp: operator.source?.timestamp ?? null,
    datasetVersion,
  };
}

function buildVariants(branchRows) {
  return variantsFor(
    branchRows,
    row => row.traitText,
    row => ({ traitText: row.traitText, normalizedText: normalizeTraitText(row.traitText) }),
  );
}

function buildModuleVariants(moduleRows) {
  return variantsFor(
    moduleRows,
    row => `${row.traitMode}|${row.traitText}`,
    row => ({ traitMode: row.traitMode, traitText: row.traitText, normalizedText: normalizeTraitText(row.traitText) }),
  );
}

function normalizedVariants(rows) {
  return variantsFor(
    rows,
    row => layerKey(row, 'normalized'),
    row => ({ traitMode: row.traitMode, normalizedText: normalizeTraitText(row.traitText) }),
  ).sort((a, b) => compareText(a.traitMode, b.traitMode) || compareText(a.normalizedText, b.normalizedText));
}

function summarizeLayer(groups, total, unitsKey) {
  const multi = groups.filter(group => group.operatorCount > 1);
  const multiUnits = multi.reduce((sum, group) => sum + group.operatorCount, 0);
  const layer = layerName => {
    const matched = multi.filter(group => group.layerMatch[layerName]);
    const units = matched.reduce((sum, group) => sum + group.operatorCount, 0);
    return { groups: matched.length, units, groupPct: percent(matched.length, multi.length), unitPct: percent(units, multiUnits) };
  };
  return {
    groups: groups.length,
    units: total,
    [unitsKey]: total,
    multiSample: { groups: multi.length, units: multiUnits },
    exact: layer('exact'),
    annotationRemoved: layer('annotationRemoved'),
    normalized: layer('normalized'),
  };
}

function reviewStats(groups, unitsKey) {
  const result = {};
  for (const item of [...CLASSIFICATIONS.map(classification => classification.id), 'unclassified']) {
    const matched = groups.filter(group => group.classification === item);
    if (matched.length || item !== 'unclassified') {
      result[item] = { groups: matched.length, [unitsKey]: matched.reduce((sum, group) => sum + group.operatorCount, 0) };
    }
  }
  return result;
}

function compareSets(actual, expected) {
  return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
}

/**
 * Build the offline template inventory from the intrinsic snapshot.
 * This is analysis-only data: nothing here is imported by the damage engine or web UI.
 */
export function buildTemplateInventory(operators, options = {}) {
  const {
    snapshot = null,
    reviews = { branches: {}, moduleTypes: {} },
    strictReviews = true,
    datasetVersion = DATASET_VERSION,
  } = options;
  const reviewBranches = reviews.branches ?? {};
  const reviewModules = reviews.moduleTypes ?? {};
  const anomalies = [];
  const duplicateIds = [...groupBy(operators, operator => operator.id).entries()]
    .filter(([, members]) => members.length > 1)
    .map(([id]) => id)
    .sort(compareText);
  for (const id of duplicateIds) {
    anomalies.push({ code: 'duplicateOperatorId', templateKind: 'operator', templateId: id, operatorId: id, detail: '干员 ID 重复出现' });
  }
  if (snapshot?.counts) {
    const actual = {
      operators: operators.length,
      baseTraits: operators.length,
      modules: operators.reduce((sum, operator) => sum + (operator.modules?.length ?? 0), 0),
      moduleStages: operators.reduce((sum, operator) => sum + (operator.modules ?? []).reduce((count, module) => count + (module.stages?.length ?? 0), 0), 0),
    };
    for (const [key, value] of Object.entries(actual)) {
      if (snapshot.counts[key] != null && snapshot.counts[key] !== value) {
        anomalies.push({
          code: 'snapshotCountMismatch', templateKind: 'snapshot', templateId: key,
          detail: `汇总 ${snapshot.counts[key]}，逐项 ${value}`,
        });
      }
    }
  }

  const branchGroups = [...groupBy(operators, operator => operator.subProfession || '未分类分支').entries()]
    .sort((a, b) => compareText(a[0], b[0]))
    .map(([branch, members]) => {
      const source = members[0];
      const review = reviewFieldsFor('branch', branch, reviewBranches, anomalies, strictReviews);
      if (reviewStatusHasIds(reviewBranches[branch])) {
        const actual = uniqueSorted(members.map(operator => operator.id));
        const expected = uniqueSorted(reviewBranches[branch].operatorIds);
        if (!compareSets(actual, expected)) {
          anomalies.push({
            code: 'reviewOperatorScopeMismatch', templateKind: 'branch', templateId: branch,
            detail: `清单 ${expected.length} 人，快照 ${actual.length} 人`,
          });
          if (strictReviews) throw Error(`分支「${branch}」人工审核的干员范围与快照不一致`);
        }
      }
      const operatorRows = members.map(operator => {
        const row = {
          ...rowBase(operator, datasetVersion),
          traitMode: 'base',
          traitText: String(operator.trait?.text ?? ''),
          normalizedText: normalizeTraitText(operator.trait?.text),
        };
        const revision = revisionOf(operator);
        if (!row.traitText.trim()) {
          anomalies.push({ code: 'missingTrait', templateKind: 'branch', templateId: branch, operatorId: row.operatorId, revision, moduleId: null, detail: '基础特性为空' });
        }
        if (revision == null) {
          anomalies.push({ code: 'missingRevision', templateKind: 'branch', templateId: branch, operatorId: row.operatorId, moduleId: null, detail: '基础特性缺少来源修订号' });
        }
        if (/[{}\[\]]|name=|<!--/.test(row.traitText)) {
          anomalies.push({ code: 'wikitextResidue', templateKind: 'branch', templateId: branch, operatorId: row.operatorId, revision, moduleId: null, detail: '基础特性含疑似 wikitext 残留' });
        }
        if (/plus-circle/.test(row.traitText)) {
          anomalies.push({ code: 'iconResidue', templateKind: 'branch', templateId: branch, operatorId: row.operatorId, revision, moduleId: null, detail: '基础特性含 plus-circle 占位残留' });
        }
        return row;
      });
      const rawVariants = buildVariants(operatorRows);
      const normalized = normalizedVariants(operatorRows);
      const kind = variationKind(rawVariants.length, new Set(operatorRows.map(row => layerKey(row, 'layout'))).size, normalized.length);
      const layerMatch = {
        exact: rawVariants.length === 1,
        annotationRemoved: new Set(operatorRows.map(row => layerKey(row, 'annotationRemoved'))).size === 1,
        normalized: normalized.length === 1,
      };
      if (rawVariants.length > 1) {
        anomalies.push({
          code: 'branchTextVariation', templateKind: 'branch', templateId: branch,
          detail: `${rawVariants.length} 个原文版本`, variants: rawVariants.length,
        });
      }
      if (kind === 'content_diff') {
        anomalies.push({
          code: 'branchContentVariation', templateKind: 'branch', templateId: branch,
          detail: `去注释、格式归一后仍有 ${normalized.length} 个内容版本`, variants: normalized.length,
        });
      }
      return {
        kind: 'branch',
        id: branch,
        ...review,
        operatorCount: members.length,
        operatorIds: members.map(operator => operator.id),
        professions: uniqueSorted(members.map(operator => operator.profession)),
        variation: kind,
        variationLabel: variationLabel(kind, rawVariants.length),
        rawVariantCount: rawVariants.length,
        normalizedVariantCount: normalized.length,
        layerMatch,
        rawVariants,
        normalizedVariants: normalized,
        operatorRows,
      };
    });

  const moduleGroups = [];
  const seenBranchReviewKeys = new Set(branchGroups.map(group => group.id));
  for (const key of Object.keys(reviewBranches).sort(compareText)) {
    if (!seenBranchReviewKeys.has(key)) {
      anomalies.push({ code: 'unexpectedReviewEntry', templateKind: 'branch', templateId: key, detail: '审核表存在快照中不存在的分支' });
      if (strictReviews) throw Error(`审核表包含不存在的分支「${key}」`);
    }
  }

  const allModules = operators.flatMap(operator => (operator.modules ?? []).map(module => ({ operator, module })));
  for (const [type, rows] of [...groupBy(allModules, row => row.module.type || '未分类类型').entries()].sort((a, b) => compareText(a[0], b[0]))) {
    const review = reviewFieldsFor('module', type, reviewModules, anomalies, strictReviews);
    const actualOperators = uniqueSorted(rows.map(row => row.operator.id));
    if (reviewStatusHasIds(reviewModules[type])) {
      const expected = uniqueSorted(reviewModules[type].operatorIds);
      if (!compareSets(actualOperators, expected)) {
        anomalies.push({
          code: 'reviewOperatorScopeMismatch', templateKind: 'module', templateId: type,
          detail: `清单 ${expected.length} 人，快照 ${actualOperators.length} 人`,
        });
        if (strictReviews) throw Error(`模组类型「${type}」人工审核的干员范围与快照不一致`);
      }
    }
    const perOperator = groupBy(rows, row => row.operator.id);
    for (const [operatorId, entries] of perOperator) {
      if (entries.length > 1) {
        anomalies.push({
          code: 'moduleDuplicateOnOperator', templateKind: 'module', templateId: type,
          operatorId, detail: `同一干员出现 ${entries.length} 个同型模组`,
        });
      }
    }
    const moduleRows = rows.map(({ operator, module }) => {
      const row = {
        ...rowBase(operator, datasetVersion),
        moduleId: module.id,
        moduleName: module.name,
        unlockLevel: module.unlockLevel ?? null,
        unlockCondition: module.unlockCondition ?? null,
        traitMode: module.trait?.mode ?? 'unknown',
        traitText: String(module.trait?.text ?? ''),
        normalizedText: normalizeTraitText(module.trait?.text),
        stages: (module.stages ?? []).map(stage => ({
          stage: stage.stage, hp: stage.hp, atk: stage.atk, def: stage.def, res: stage.res, aspd: stage.aspd,
        })),
        talents: (module.talents ?? []).map(talent => ({
          stage: talent.stage,
          targetTalent: talent.targetTalent ?? null,
          change: talent.change ?? 'unspecified',
          text: String(talent.text ?? ''),
          potentialText: talent.potential?.text ?? null,
        })),
      };
      const revision = revisionOf(operator);
      if (!row.traitText.trim()) {
        anomalies.push({ code: 'missingTrait', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: '模组特性为空' });
      }
      if (!['append', 'update'].includes(row.traitMode)) {
        anomalies.push({ code: 'moduleUnknownMode', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: `未知模式 ${row.traitMode}` });
      }
      if (revision == null) {
        anomalies.push({ code: 'missingRevision', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, detail: '模组缺少来源修订号' });
      }
      if (/[{}\[\]]|name=|<!--/.test(row.traitText)) {
        anomalies.push({ code: 'wikitextResidue', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: '模组特性含疑似 wikitext 残留' });
      }
      if (/plus-circle/.test(row.traitText)) {
        anomalies.push({ code: 'iconResidue', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: '模组特性含 plus-circle 占位残留' });
      }
      if (/天赋【[^】]+】(?:更新|新增)|新增天赋【/.test(row.traitText)) {
        anomalies.push({
          code: 'moduleTalentMarkerInTrait', templateKind: 'module', templateId: type,
          operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: row.traitText,
        });
      }
      const hasStage2 = row.talents.some(talent => talent.stage === 2 && talent.text.trim());
      const hasStage3 = row.talents.some(talent => talent.stage === 3 && talent.text.trim());
      if (!hasStage2 || !hasStage3) {
        anomalies.push({ code: 'moduleTalentStagesMissing', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: '需要同时存在 2 级与 3 级天赋文本' });
      }
      for (const talent of row.talents) {
        if (!talent.text.trim()) {
          anomalies.push({ code: 'moduleTalentTextMissing', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: `Lv.${talent.stage} 天赋为空` });
        }
        if (!talent.targetTalent) {
          anomalies.push({ code: 'moduleTalentTargetMissing', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: `Lv.${talent.stage} 未标注目标天赋` });
        }
        if (/[{}\[\]]|name=|<!--/.test(talent.text)) {
          anomalies.push({ code: 'moduleTalentMarkup', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: `Lv.${talent.stage} 天赋含疑似未清洗标记` });
        }
        if (/plus-circle/.test(talent.text)) {
          anomalies.push({ code: 'iconResidue', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: `Lv.${talent.stage} 天赋含 plus-circle 占位残留` });
        }
      }
      if (!Array.isArray(row.stages) || row.stages.length !== 3 || ![1, 2, 3].every(stage => row.stages.some(item => item.stage === stage))) {
        anomalies.push({ code: 'moduleStagesMalformed', templateKind: 'module', templateId: type, operatorId: row.operatorId, moduleId: row.moduleId, revision, detail: `等级数据为 ${row.stages.length} 条` });
      }
      return row;
    });
    const modes = uniqueSorted(moduleRows.map(row => row.traitMode));
    for (const mode of modes) {
      if (!['append', 'update'].includes(mode)) continue;
    }
    if (modes.length > 1) {
      anomalies.push({ code: 'moduleModeMixed', templateKind: 'module', templateId: type, detail: `同时含 ${modes.join(' / ')}` });
    }
    const rawVariants = buildModuleVariants(moduleRows);
    const normalized = normalizedVariants(moduleRows);
    const kind = variationKind(rawVariants.length, new Set(moduleRows.map(row => layerKey(row, 'layout'))).size, normalized.length);
    const layerMatch = {
      exact: rawVariants.length === 1,
      annotationRemoved: new Set(moduleRows.map(row => layerKey(row, 'annotationRemoved'))).size === 1,
      normalized: normalized.length === 1,
    };
    if (rawVariants.length > 1) {
      anomalies.push({
        code: 'moduleTextVariation', templateKind: 'module', templateId: type,
        detail: `${rawVariants.length} 个原文版本`, variants: rawVariants.length,
      });
    }
    if (kind === 'content_diff') {
      anomalies.push({
        code: 'moduleContentVariation', templateKind: 'module', templateId: type,
        detail: `去注释、格式归一后仍有 ${normalized.length} 个内容版本`, variants: normalized.length,
      });
    }
    const payloadSignatures = new Set(moduleRows.map(row => JSON.stringify({ stages: row.stages, talents: row.talents })));
    moduleGroups.push({
      kind: 'module',
      id: type,
      ...review,
      regularXY: REGULAR_MODULE_TYPE.test(type),
      operatorCount: uniqueSorted(moduleRows.map(row => row.operatorId)).length,
      moduleCount: moduleRows.length,
      operatorIds: uniqueSorted(moduleRows.map(row => row.operatorId)),
      professions: uniqueSorted(moduleRows.map(row => row.profession)),
      branches: uniqueSorted(moduleRows.map(row => row.subProfession)),
      traitModes: modes,
      variation: kind,
      variationLabel: variationLabel(kind, rawVariants.length),
      rawVariantCount: rawVariants.length,
      normalizedVariantCount: normalized.length,
      payloadIdentical: payloadSignatures.size === 1,
      layerMatch,
      rawVariants,
      normalizedVariants: normalized,
      moduleRows,
    });
  }

  const seenModuleReviewKeys = new Set(moduleGroups.map(group => group.id));
  for (const key of Object.keys(reviewModules).sort(compareText)) {
    if (!seenModuleReviewKeys.has(key)) {
      anomalies.push({ code: 'unexpectedReviewEntry', templateKind: 'module', templateId: key, detail: '审核表存在快照中不存在的模组类型' });
      if (strictReviews) throw Error(`审核表包含不存在的模组类型「${key}」`);
    }
  }

  anomalies.sort(anomalySort);
  const anomalyCounts = {};
  for (const anomaly of anomalies) anomalyCounts[anomaly.code] = (anomalyCounts[anomaly.code] ?? 0) + 1;

  const regularGroups = moduleGroups.filter(group => group.regularXY);
  const regularModuleCount = regularGroups.reduce((sum, group) => sum + group.moduleCount, 0);
  const allModuleCount = moduleGroups.reduce((sum, group) => sum + group.moduleCount, 0);
  const reviewCounts = groups => {
    const result = {};
    for (const classification of CLASSIFICATIONS) {
      const matched = groups.filter(group => group.classification === classification.id);
      result[classification.id] = matched.length;
    }
    return result;
  };
  const moduleReviewCounts = groups => {
    const result = {};
    for (const classification of CLASSIFICATIONS) {
      const matched = groups.filter(group => group.classification === classification.id);
      result[classification.id] = {
        groups: matched.length,
        modules: matched.reduce((sum, group) => sum + group.moduleCount, 0),
        operators: matched.reduce((sum, group) => sum + group.operatorCount, 0),
      };
    }
    return result;
  };
  const totalSummary = groups => summarizeLayer(groups, groups.reduce((sum, group) => sum + group.moduleCount, 0), 'modules');

  const contentAnomalyKeys = {
    branch: branchGroups.filter(group => group.variation === 'content_diff').map(group => group.id),
    module: moduleGroups.filter(group => group.variation === 'content_diff').map(group => group.id),
  };
  const formatOnlyKeys = {
    branch: branchGroups.filter(group => group.variation === 'format_only').map(group => group.id),
    module: moduleGroups.filter(group => group.variation === 'format_only').map(group => group.id),
  };
  const annotationOnlyKeys = {
    branch: branchGroups.filter(group => group.variation === 'annotation_only').map(group => group.id),
    module: moduleGroups.filter(group => group.variation === 'annotation_only').map(group => group.id),
  };

  return {
    schema: INVENTORY_SCHEMA,
    generatedBy: 'src/tools/build-template-inventory.mjs',
    status: 'offline-inventory-only',
    statusNote: '离线只读盘点；分类不是可计算承诺，本文件未被伤害引擎或网页导入。',
    snapshot: {
      datasetVersion,
      datasetFetchedAt: snapshot?.datasetFetchedAt ?? snapshot?.fetchedAt ?? null,
      intrinsicsSchema: snapshot?.schema ?? null,
      intrinsicsFetchedAt: snapshot?.fetchedAt ?? null,
      reviewedAt: reviews.reviewedAt ?? null,
      reviewMethod: reviews.method ?? null,
      counts: snapshot?.counts ? {
        operators: snapshot.counts.operators ?? null,
        modules: snapshot.counts.modules ?? null,
        moduleStages: snapshot.counts.moduleStages ?? null,
        moduleTraitAppend: snapshot.counts.moduleTraitAppend ?? null,
        moduleTraitUpdate: snapshot.counts.moduleTraitUpdate ?? null,
      } : null,
    },
    classificationLegend: CLASSIFICATIONS,
    stats: {
      operators: operators.length,
      branches: {
        ...summarizeLayer(branchGroups, operators.length, 'operators'),
      },
      modules: {
        types: moduleGroups.length,
        modules: allModuleCount,
        allTypes: totalSummary(moduleGroups),
        regularXY: {
          types: regularGroups.length,
          modules: regularModuleCount,
          ...totalSummary(regularGroups),
        },
        payloadIdenticalGroups: moduleGroups.filter(group => group.moduleCount > 1 && group.payloadIdentical).length,
      },
      classifications: {
        branches: reviewCounts(branchGroups),
        moduleTypes: moduleReviewCounts(moduleGroups),
        branchOperators: Object.fromEntries(CLASSIFICATIONS.map(classification => [
          classification.id,
          branchGroups.filter(group => group.classification === classification.id).reduce((sum, group) => sum + group.operatorCount, 0),
        ])),
        moduleUnits: Object.fromEntries(CLASSIFICATIONS.map(classification => [
          classification.id,
          {
            modules: moduleGroups.filter(group => group.classification === classification.id).reduce((sum, group) => sum + group.moduleCount, 0),
            operators: moduleGroups.filter(group => group.classification === classification.id).reduce((sum, group) => sum + group.operatorCount, 0),
          },
        ])),
      },
      anomalyCounts,
      annotations: {
        branchOperators: operators.filter(operator => /※/.test(operator.trait?.text ?? '')).length,
        moduleTypes: new Set(allModules.filter(({ module }) => /※/.test(module.trait?.text ?? '')).map(({ module }) => module.type)).size,
        modules: allModules.filter(({ module }) => /※/.test(module.trait?.text ?? '')).length,
      },
      crossProfessionTypes: moduleGroups.filter(group => group.professions.length > 1).map(group => group.id),
      crossBranchTypes: moduleGroups.filter(group => group.branches.length > 1).map(group => group.id),
      contentVariation: contentAnomalyKeys,
      formatOnlyVariation: formatOnlyKeys,
      annotationOnlyVariation: annotationOnlyKeys,
    },
    branches: branchGroups.map(group => stripInternal(group)),
    moduleTypes: moduleGroups.map(group => stripInternal(group)),
    anomalies,
  };
}

function reviewStatusHasIds(entry) {
  return Boolean(entry && Array.isArray(entry.operatorIds));
}

function stripInternal(group) {
  const { payloadIdentical, ...rest } = group;
  return rest;
}

function formatCount(detail, key) {
  return detail[key] ?? 0;
}

function tableCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

/** Render a deterministic human-readable report from the inventory. */
export function renderTemplateInventoryReport(inventory) {
  const lines = [];
  const stats = inventory.stats;
  const branch = stats.branches;
  const modules = stats.modules;
  const all = modules.allTypes;
  const regular = modules.regularXY;
  lines.push('# 分支与模组模板盘点');
  lines.push('');
  lines.push('> 本文件与 `reports/template-inventory.json` 由 `node src/tools/build-template-inventory.mjs` 从本地 PRTS 快照生成，请勿手改。');
  lines.push(`> PRTS 数据快照：${inventory.snapshot.datasetFetchedAt ?? '未知'} · 数据版本：\`${inventory.snapshot.datasetVersion}\` · 分类复核：${inventory.snapshot.reviewedAt ?? '未知'} · 结构：\`${inventory.schema}\``);
  lines.push('> 本报告汇总快照中的分支与模组文本、分类和差异，供机制整理与规则审核参考。');
  lines.push('');
  lines.push('## 口径');
  lines.push('');
  lines.push('- **74 个分支**：按 `subProfession` 分组，考察基础特性 `trait.text`。');
  lines.push('- **140 个完整模组类型**：按完整 `module.type` 分组，保留 `append`（追加）/ `update`（更新）与原文；`MAR-X`、`MAR-Y`、`ISW-A`、`ISW-α`、`SO-α`、`SO-β` 等类型分别统计。分类针对模组特性，二三级天赋、潜能强化和面板数值按干员与等级另行记录。');
  lines.push('- **update 的归类口径**：`update` 模组以相对基础特性的更新增量为准，`append` 模组按追加规则归类；更新后的完整 `trait.text` 与继承的基础规则均保存在清单中。');
  lines.push('- **原文**：快照中清洗后的 `trait.text`。每条干员 ID、修订号、版本、原文及变体都保存在 [template-inventory.json](template-inventory.json)，报告为了可读性只概括重点。');
  lines.push('- **差异层级**：`原文完全一致` → `去 ※ 注释后` → `格式归一后`。末层做 NFKC、移除空白与 `plus-circle`、统一 `/s` 与 `/秒` 及数字秒单位、去掉末尾重复句号；`※` 注释原文完整保存在 JSON，统计差异时单独分层比较。');
  lines.push('- **分类**：');
  for (const item of inventory.classificationLegend) lines.push(`  - \`${item.id}\`（${item.label}）：${item.description}`);
  lines.push('- **多样本统计**：只统计至少 2 个样本的分支/类型；单样本在完整清单中列出。`/-[XY]$/` 子集单独汇总，另列出全部 140 个类型。');
  lines.push('- **完整模组载荷**：同时比较 1–3 级面板数值与 2/3 级天赋原文，差异保存在清单中供逐类型审核。');
  lines.push('');
  lines.push('## 总览');
  lines.push('');
  lines.push(`- 干员 ${stats.operators} 人；分支 ${branch.groups} 个；模组 ${modules.modules} 个、完整类型 ${modules.types} 个。`);
  lines.push(`- 分支分类：${CLASSIFICATIONS.map(item => `${item.label} ${stats.classifications.branches[item.id]}`).join('；')}。`);
  lines.push(`- 模组类型分类：${CLASSIFICATIONS.map(item => `${item.label} ${stats.classifications.moduleTypes[item.id].groups}`).join('；')}。`);
  lines.push(`- 同型模组的 1–3 级面板与 2/3 级天赋全部一致的类型：${modules.payloadIdenticalGroups} 个。跨职业类型：${stats.crossProfessionTypes.length} 个（${stats.crossProfessionTypes.map(key => `\`${key}\``).join('、') || '无'}）。`);
  lines.push(`- 模组特性带 \`※\` 注释：${stats.annotations.modules} 个模组 / ${stats.annotations.moduleTypes} 个类型（分支 ${stats.annotations.branchOperators} 条）；注释原文完整保留在 JSON，统计归一化时才会临时去除。`);
  lines.push('');
  lines.push('### 文本一致性');
  lines.push('');
  lines.push('| 范围 | 分组 | 多样本分组 | 多样本样本 | 原文完全一致 | 去 ※ 注释后 | 格式归一后 |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  lines.push(`| 分支（人） | ${branch.groups} | ${branch.multiSample.groups} | ${branch.multiSample.units} | ${branch.exact.groups} 组 / ${branch.exact.units} 人 | ${branch.annotationRemoved.groups} 组 / ${branch.annotationRemoved.units} 人 | ${branch.normalized.groups} 组 / ${branch.normalized.units} 人 |`);
  lines.push(`| 常规模组 \`/-[XY]$/\`（个） | ${regular.types} | ${regular.multiSample.groups} | ${regular.multiSample.units} | ${regular.exact.groups} 组 / ${regular.exact.units} 个 | ${regular.annotationRemoved.groups} 组 / ${regular.annotationRemoved.units} 个 | ${regular.normalized.groups} 组 / ${regular.normalized.units} 个（${regular.normalized.unitPct}%） |`);
  lines.push(`| 全部完整类型（个） | ${all.groups} | ${all.multiSample.groups} | ${all.multiSample.units} | ${all.exact.groups} 组 / ${all.exact.units} 个 | ${all.annotationRemoved.groups} 组 / ${all.annotationRemoved.units} 个 | ${all.normalized.groups} 组 / ${all.normalized.units} 个 |`);
  lines.push('');
  lines.push(`注：常规 \`/-[XY]$/\` 的多样本集合为 109 个类型 / 467 个模组，其中原文全同 87 组 / 368 个，去 ※ 注释后 100 组 / 430 个，再做格式归一后 105 组 / 450 个；450 ÷ 467 = ${regular.normalized.unitPct}%。`);
  lines.push('');
  lines.push('### 五类分布');
  lines.push('');
  lines.push('| 分类 | 分支 | 分支涉及干员 | 完整模组类型 | 模组数 | 模组涉及干员 |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: |');
  for (const item of inventory.classificationLegend) {
    const mc = stats.classifications.moduleTypes[item.id];
    const mu = stats.classifications.moduleUnits[item.id];
    lines.push(`| ${item.label}（\`${item.id}\`） | ${stats.classifications.branches[item.id]} | ${stats.classifications.branchOperators[item.id]} | ${mc.groups} | ${mu.modules} | ${mu.operators} |`);
  }
  lines.push('');
  lines.push('## 异常与重点复核');
  lines.push('');
  lines.push('以下为按快照可重复计算的结构化信号与文本差异，供逐类型核对其机制与适用范围。');
  lines.push('');
  lines.push('| 检查项 | 命中数 | 说明 |');
  lines.push('| --- | ---: | --- |');
  for (const [code, label] of Object.entries(ANOMALY_LABELS)) {
    const count = formatCount(stats.anomalyCounts, code);
    if (count) lines.push(`| \`${code}\` | ${count} | ${label} |`);
  }
  lines.push('');
  lines.push('### 内容差异：去注释、格式归一后仍不同');
  lines.push('');
  for (const [kind, label] of [['branch', '分支'], ['module', '模组类型']]) {
    const keys = kind === 'branch' ? stats.contentVariation.branch : stats.contentVariation.module;
    const groups = (kind === 'branch' ? inventory.branches : inventory.moduleTypes).filter(group => keys.includes(group.id));
    lines.push(`#### ${label}（${groups.length}）`);
    lines.push('');
    if (!groups.length) lines.push('- 无');
    for (const group of groups) {
      const versions = group.normalizedVariants.map(variant => `${variant.traitMode === 'base' ? '' : `[${variant.traitMode}] `}「${variant.normalizedText}」（${variant.count} 个样本）`).join(' ／ ');
      lines.push(`- **${group.id}**：${versions}`);
    }
    lines.push('');
  }
  lines.push('### 仅格式差异 / 仅注释差异');
  lines.push('');
  lines.push(`- 仅格式差异：分支 ${stats.formatOnlyVariation.branch.length} 个${stats.formatOnlyVariation.branch.length ? `（${stats.formatOnlyVariation.branch.join('、')}）` : ''}；模组类型 ${stats.formatOnlyVariation.module.length} 个${stats.formatOnlyVariation.module.length ? `（${stats.formatOnlyVariation.module.join('、')}）` : ''}。原文仍保留，不合并。`);
  lines.push(`- 仅注释差异：分支 ${stats.annotationOnlyVariation.branch.length} 个${stats.annotationOnlyVariation.branch.length ? `（${stats.annotationOnlyVariation.branch.join('、')}）` : ''}；模组类型 ${stats.annotationOnlyVariation.module.length} 个${stats.annotationOnlyVariation.module.length ? `（${stats.annotationOnlyVariation.module.join('、')}）` : ''}。` + ' 这些注释可能决定范围、层数或乘区，禁止直接丢弃后当作同型模板。');
  const structural = inventory.anomalies.filter(anomaly => ![
    'branchTextVariation', 'branchContentVariation', 'moduleTextVariation', 'moduleContentVariation',
  ].includes(anomaly.code));
  lines.push('');
  lines.push('### 其它待核条目');
  lines.push('');
  if (!structural.length) lines.push('- 无');
  for (const anomaly of structural) {
    const key = `${anomaly.templateKind ?? ''} ${anomaly.templateId ?? ''}`.trim();
    const who = anomaly.operatorId ? ` · ${anomaly.operatorId}${anomaly.moduleId ? ` / ${anomaly.moduleId}` : ''}` : '';
    lines.push(`- \`${anomaly.code}\` · ${key}${who}：${anomaly.detail ?? ''}`);
  }
  lines.push('');
  lines.push('## 分支清单');
  lines.push('');
  lines.push('| 分支 | 人数 | 分类 | 文本差异 | 机制摘要 | 适用范围与条件 |');
  lines.push('| --- | ---: | --- | --- | --- | --- |');
  for (const group of inventory.branches) {
    const scope = [group.scope, ...group.conditions].join('；');
    lines.push(`| ${tableCell(group.id)} | ${group.operatorCount} | ${group.classificationLabel} | ${group.variationLabel} | ${tableCell(group.summary)} | ${tableCell(`${scope}。${group.applicability}`)} |`);
  }
  lines.push('');
  lines.push('## 完整模组类型清单');
  lines.push('');
  lines.push('| 类型 | 模组 / 干员 | 特性模式 | 分类 | 文本差异 | 机制摘要 | 适用范围与条件 |');
  lines.push('| --- | ---: | --- | --- | --- | --- | --- |');
  for (const group of inventory.moduleTypes) {
    const scope = [group.scope, ...group.conditions].join('；');
    lines.push(`| \`${tableCell(group.id)}\` | ${group.moduleCount} / ${group.operatorCount} | ${group.traitModes.join(' / ')} | ${group.classificationLabel} | ${group.variationLabel} | ${tableCell(group.summary)} | ${tableCell(`${scope}。${group.applicability}`)} |`);
  }
  lines.push('');
  lines.push('## 使用方式');
  lines.push('');
  lines.push('- 复核单个类型：在 [template-inventory.json](template-inventory.json) 按 `moduleTypes[].id` 或 `branches[].id` 查找，可看到全部干员记录、快照修订号、原文、归一化差异、`risks` 与分类；`anomalies` 提供机器可读的信号。');
  lines.push('- 复核时，原文一致或仅格式差异的类型可结合机制逐类核对；内容差异按干员与变体确认适用范围。`special_review` 与 `contentVariation` 类型在确认机制后录入规则。');
  lines.push('- 本脚本读取本地快照生成 JSON 与 Markdown。规则接入时按模组类型登记审核，核对乘区、触发条件与逐人规则，并补充回归测试。');
  lines.push('');
  lines.push('```powershell');
  lines.push('npm run data:templates');
  lines.push('npm run data:templates:check');
  lines.push('```');
  lines.push('');
  return lines.join('\n');
}

export async function loadTemplateReviews() {
  const url = new URL('./template-reviews.json', import.meta.url);
  return JSON.parse(await readFile(url, 'utf8'));
}

export function generateFromShippedSnapshot(reviews) {
  return buildTemplateInventory(PRTS_INTRINSICS, {
    snapshot: {
      ...INTRINSICS_SNAPSHOT,
      datasetVersion: DATASET_VERSION,
      datasetFetchedAt: PRTS_SNAPSHOT.fetchedAt,
    },
    reviews,
  });
}

export async function saveTemplateInventory(output, check = false) {
  const json = `${JSON.stringify(output.inventory, null, 2)}\n`;
  const markdown = `${output.report.trimEnd()}\n`;
  for (const [relative, text] of [
    ['../../reports/template-inventory.json', json],
    ['../../reports/template-inventory.md', markdown],
  ]) {
    const url = new URL(relative, import.meta.url);
    if (check) {
      const current = (await readFile(url, 'utf8')).replaceAll('\r\n', '\n');
      if (current !== text) throw Error(`${relative} 已过期，请运行 npm run data:templates`);
    } else {
      await writeReport(url, text, 'utf8');
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  installStagingDataPackage();
  const reviews = await loadTemplateReviews();
  const inventory = generateFromShippedSnapshot(reviews);
  const report = renderTemplateInventoryReport(inventory);
  await saveTemplateInventory({ inventory, report }, process.argv.includes('--check'));
  console.log(`分支 ${inventory.stats.branches.groups}，完整模组类型 ${inventory.stats.modules.types}，模组 ${inventory.stats.modules.modules}，异常 ${inventory.anomalies.length}。`);
  console.log(`分支分类：${CLASSIFICATIONS.map(item => `${item.label} ${inventory.stats.classifications.branches[item.id]}`).join('；')}`);
  console.log(`类型分类：${CLASSIFICATIONS.map(item => `${item.label} ${inventory.stats.classifications.moduleTypes[item.id].groups}`).join('；')}`);
}
