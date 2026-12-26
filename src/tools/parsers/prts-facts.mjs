/**
 * PRTS 事实解析：从本地缓存三表构建标准化事实快照。
 * 只保留页面原文、模板参数、Cargo 字段与直接解析出的数值，
 * 不补全缺失效果，不生成占位条目，也不依赖固定的干员人数。
 */
import { isDeepStrictEqual } from 'node:util';
import { cleanInline, parsePageTemplates, scanTopLevelTemplates, splitTopLevel } from './wikitext.mjs';

export const FACTS_SCHEMA = 'sh-ark-damage.prts-facts/v1';
export const DIFF_SCHEMA = 'sh-ark-damage.prts-facts-diff/v1';

const LEVEL_DEFS = [
  [1, 'Lv.1', '1'],
  [2, 'Lv.2', '2'],
  [3, 'Lv.3', '3'],
  [4, 'Lv.4', '4'],
  [5, 'Lv.5', '5'],
  [6, 'Lv.6', '6'],
  [7, 'Lv.7', '7'],
  [8, '专精一', '专精1'],
  [9, '专精二', '专精2'],
  [10, '专精三', '专精3'],
];

const MARKER_SYMBOLS = new Set(['*', '+', '**', '++', '±']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseNumberFact(raw, reportInvalid) {
  if (raw === null || raw === undefined) return { raw: null, value: null };
  const text = String(raw);
  const trimmed = text.trim();
  if (
    trimmed === ''
    || trimmed === '—'
    || trimmed === '-'
    || trimmed === '–'
    || trimmed === '无限'
    || trimmed === '∞'
    || trimmed === '无'
  ) {
    return { raw: text, value: null };
  }
  const match = trimmed.match(/[-+]?\d+(?:\.\d+)?/);
  if (!match) {
    reportInvalid?.(text);
    return { raw: text, value: null };
  }
  const value = Number(match[0]);
  if (!Number.isFinite(value)) {
    reportInvalid?.(text);
    return { raw: text, value: null };
  }
  return { raw: text, value };
}

function parseNumberOrNull(raw) {
  return parseNumberFact(raw).value;
}

function parseTripleNumeric(raw, reportInvalid) {
  const parts = String(raw ?? '').split(';').slice(0, 3);
  const values = [];
  for (let index = 0; index < 3; index += 1) {
    if (index < parts.length && String(parts[index]).trim() !== '') {
      values.push(parseNumberFact(parts[index], reportInvalid).value);
    } else {
      values.push(null);
    }
  }
  return values;
}

function parseTrust(raw, reportInvalid) {
  const values = String(raw ?? '').split(',');
  const result = {};
  for (const [index, key] of ['hp', 'atk', 'def'].entries()) {
    result[key] = parseNumberFact(values[index], reportInvalid).value;
  }
  return result;
}

function extractPotentialLabels(templates) {
  const template = templates.find((item) => item.parsed.name === '潜能提升');
  if (!template) return [];
  return [2, 3, 4, 5, 6].map((step) => template.parsed.params[`潜能${step}`] ?? null);
}

function buildPotential(raw, labels, reportInvalid) {
  const [rawTypes = '', rawValues = ''] = String(raw ?? '').split('`');
  const typeText = rawTypes.trim();
  if (typeText === '') {
    const last = labels.findLastIndex((label) => String(label ?? '').trim());
    if (last < 0) return [];
    return labels.slice(0, last + 1).map((label, index) => ({
      step: index + 2,
      label: cleanInline(label || `潜能${index + 2}效果`),
      labelSource: label ?? '',
      type: '',
      value: null,
    }));
  }
  const types = typeText.split(',').map((type) => type.trim());
  const values = String(rawValues).split(',');
  return types.map((type, index) => {
    const value = parseNumberFact(values[index], (text) => {
      reportInvalid(`potential[${index + 2}]`, text);
    }).value;
    const label = labels[index] ?? '';
    return {
      step: index + 2,
      label: cleanInline(label || `潜能${index + 2}效果`),
      labelSource: label,
      type,
      value,
    };
  });
}

/** 读取描述中的原始算法标记，只记录符号、算法参数与显示文本。 */
export function extractMarkers(raw) {
  const source = String(raw ?? '');
  const result = [];
  for (const block of scanTopLevelTemplates(source)) {
    const [symbol = '', algorithm = '', display = ''] = splitTopLevel(block.raw.slice(2, -2))
      .map((part) => part.trim());
    if (MARKER_SYMBOLS.has(symbol)) {
      result.push({
        symbol,
        algorithm,
        display: cleanInline(display),
        before: source.slice(0, block.start).slice(-16),
        raw: block.raw,
      });
    }
    result.push(...extractMarkers(block.raw.slice(2, -2)));
  }
  return result;
}

function findUnclosedTemplate(text) {
  let index = 0;
  while (index < text.length - 1) {
    if (text.startsWith('{{', index)) {
      let depth = 0;
      let cursor = index;
      let closed = false;
      while (cursor < text.length - 1) {
        if (text.startsWith('{{', cursor)) {
          depth += 1;
          cursor += 2;
          continue;
        }
        if (text.startsWith('}}', cursor)) {
          depth -= 1;
          cursor += 2;
          if (depth === 0) {
            closed = true;
            break;
          }
          continue;
        }
        cursor += 1;
      }
      if (!closed) return index;
      index = cursor;
      continue;
    }
    index += 1;
  }
  return -1;
}

function findVariantParam(params, variant, suffix) {
  const pattern = new RegExp(`^(?:第[一二三四五六七八九十]天赋|天赋)${variant}${suffix}$`);
  return Object.keys(params).find((key) => pattern.test(key)) ?? null;
}

function buildTalent(item, order, reportAnomaly, unparsed) {
  const parsed = item.parsed;
  const params = parsed.params;
  const labelSource = params['天赋'] ?? '';
  const label = cleanInline(labelSource);
  if (!label) {
    reportAnomaly('missingTalentLabel', '天赋模板缺少显示名称', {
      field: `talents[${order}].label`,
      talent: order,
    });
  }
  const potentialEnhanceAt = parseNumberFact(params['潜能增强'], (text) => {
    reportAnomaly('invalidNumber', '天赋潜能门槛不是可解析数值', {
      field: `talents[${order}].potentialEnhanceAt`,
      talent: order,
      raw: text,
    });
  }).value;
  const variantNumbers = new Set();
  for (const key of Object.keys(params)) {
    const match = key.match(/^(?:第[一二三四五六七八九十]天赋|天赋)(\d+)(?:条件|效果)?$/);
    if (match) variantNumbers.add(Number(match[1]));
  }
  const variants = [...variantNumbers].sort((a, b) => a - b).map((variant) => {
    const nameKey = findVariantParam(params, variant, '');
    const conditionKey = findVariantParam(params, variant, '条件');
    const effectKey = findVariantParam(params, variant, '效果');
    const nameSource = nameKey ? (params[nameKey] ?? '') : '';
    const conditionSource = conditionKey ? (params[conditionKey] ?? '') : '';
    const source = effectKey ? (params[effectKey] ?? '') : '';
    const text = cleanInline(source);
    if (!String(source).trim()) {
      reportAnomaly('missingTalentEffect', '天赋版本缺少效果原文', {
        field: `talents[${order}].variants[${variant}].source`,
        talent: order,
        variant,
      });
    } else if (/\{\{|\[\[/.test(text)) {
      reportAnomaly('unresolvedTalentMarkup', '天赋效果中仍有未解析标记', {
        field: `talents[${order}].variants[${variant}].source`,
        talent: order,
        variant,
        raw: source,
      });
    }
    const enhancedSource = params[`潜能增强_天赋${variant}效果`];
    let enhanced = null;
    if (String(enhancedSource ?? '').trim()) {
      const enhancedNameSource = params[`潜能增强_天赋${variant}`] ?? '';
      const enhancedConditionSource = params[`潜能增强_天赋${variant}条件`] ?? conditionSource;
      enhanced = {
        name: cleanInline(enhancedNameSource) || cleanInline(nameSource) || label,
        nameSource: enhancedNameSource,
        condition: {
          source: enhancedConditionSource,
          text: cleanInline(enhancedConditionSource),
        },
        source: enhancedSource,
        text: cleanInline(enhancedSource),
        markers: extractMarkers(enhancedSource),
      };
    } else if (potentialEnhanceAt !== null) {
      reportAnomaly('missingEnhancedTalent', '天赋标明潜能增强但缺少强化效果原文', {
        field: `talents[${order}].variants[${variant}].enhanced`,
        talent: order,
        variant,
      });
    }
    return {
      index: variant,
      name: cleanInline(nameSource) || label,
      nameSource,
      condition: {
        source: conditionSource,
        text: cleanInline(conditionSource),
      },
      source,
      text,
      markers: extractMarkers(source),
      enhanced,
    };
  });
  if (!variants.length) {
    reportAnomaly('missingTalentVariants', '天赋模板缺少版本字段', {
      field: `talents[${order}].variants`,
      talent: order,
      raw: item.raw,
    });
    unparsed.push({ kind: 'talentTemplate', reason: 'no-variants', raw: item.raw, params });
  }
  return {
    order,
    label,
    labelSource,
    potentialEnhanceAt,
    note: cleanInline(params['备注'] ?? ''),
    noteSource: params['备注'] ?? '',
    variants,
    source: {
      templateName: parsed.name,
      raw: item.raw,
      params,
    },
  };
}

function buildSkill(item, index, pageText, reportAnomaly, unparsed) {
  const parsed = item.parsed;
  const params = parsed.params;
  const nameSource = params['技能名'] ?? '';
  const name = cleanInline(nameSource);
  const before = pageText.slice(Math.max(0, item.start - 180), item.start);
  const unlockMatch = before.match(/技能\s*\d+\s*[（(]([^）)]+)[）)]/);
  const levels = [];
  for (const [level, label, key] of LEVEL_DEFS) {
    const descKey = `技能${key}描述`;
    const initKey = `技能${key}初始`;
    const costKey = `技能${key}消耗`;
    const durationKey = `技能${key}持续`;
    const rawDesc = params[descKey];
    const rawInit = params[initKey];
    const rawCost = params[costKey];
    const rawDuration = params[durationKey];
    const hasAny = [rawDesc, rawInit, rawCost, rawDuration]
      .some((value) => value !== undefined && String(value).trim() !== '');
    if (!hasAny) continue;
    const source = rawDesc === undefined ? '' : String(rawDesc);
    const text = cleanInline(source);
    if (!String(source).trim()) {
      reportAnomaly('skillLevelMissingDescription', '技能等级缺少描述原文', {
        field: `skills[${name}].levels[${level}].source`,
        skill: name,
        level,
      });
    } else if (/\{\{|\[\[/.test(text)) {
      reportAnomaly('unresolvedSkillMarkup', '技能描述中仍有未解析标记', {
        field: `skills[${name}].levels[${level}].source`,
        skill: name,
        level,
        raw: source,
      });
    }
    const reportInvalid = (field, textValue) => {
      reportAnomaly('invalidNumber', `无法解析数值字段：${field}`, {
        field: `skills[${name}].levels[${level}].${field}`,
        skill: name,
        level,
        raw: textValue,
      });
    };
    const init = parseNumberFact(rawInit, (value) => reportInvalid('init', value));
    const spCost = parseNumberFact(rawCost, (value) => reportInvalid('spCost', value));
    const duration = parseNumberFact(rawDuration, (value) => reportInvalid('duration', value));
    levels.push({
      level,
      label,
      key,
      source,
      desc: text,
      init: init.value,
      initRaw: init.raw,
      spCost: spCost.value,
      spCostRaw: spCost.raw,
      duration: duration.value,
      durationRaw: duration.raw,
      markers: extractMarkers(source),
    });
  }
  if (!levels.length) {
    reportAnomaly('skillWithoutLevels', '技能模板没有可用等级字段', {
      field: `skills[${name}].levels`,
      skill: name,
      raw: item.raw,
    });
    unparsed.push({ kind: 'skillTemplate', reason: 'no-levels', raw: item.raw, params });
  }
  return {
    id: `sk${index}`,
    index,
    name,
    nameSource,
    spType: cleanInline(params['技能类型1'] ?? ''),
    spTypeSource: params['技能类型1'] ?? '',
    trigger: cleanInline(params['技能类型2'] ?? ''),
    triggerSource: params['技能类型2'] ?? '',
    unlock: unlockMatch ? cleanInline(unlockMatch[1]) : '',
    note: cleanInline(params['备注'] ?? ''),
    noteSource: params['备注'] ?? '',
    noteMarkers: extractMarkers(params['备注'] ?? ''),
    levels,
    source: {
      templateName: parsed.name,
      raw: item.raw,
      params,
    },
  };
}

function buildModules(operatorId, moduleRows, pageTemplates, reportAnomaly, unparsed) {
  const pageModuleMap = new Map();
  for (const item of pageTemplates.filter(({ parsed }) => parsed.name === '模组')) {
    const params = item.parsed.params;
    if (params['基础证章'] === 'yes') continue;
    const name = cleanInline(params['名称'] ?? '');
    const type = cleanInline(params['类型'] ?? '');
    if (!name) {
      reportAnomaly('moduleTemplateMissingName', '模组模板缺少名称', {
        field: 'modules',
        raw: item.raw,
      });
      unparsed.push({ kind: 'moduleTemplate', reason: 'missing-name', raw: item.raw, params });
      continue;
    }
    const key = `${name}|${type}`;
    if (pageModuleMap.has(key)) {
      throw new Error(`干员 ${operatorId} 页面模组身份重复：${key}`);
    }
    pageModuleMap.set(key, { item, params, name, type });
  }

  const usedPageModules = new Set();
  const orderedRows = [...moduleRows].sort((a, b) =>
    String(cleanInline(a.type ?? '')).localeCompare(String(cleanInline(b.type ?? '')))
    || String(cleanInline(a.name ?? '')).localeCompare(String(cleanInline(b.name ?? ''))));
  const modules = orderedRows.map((row, index) => {
    const name = cleanInline(row.name ?? '');
    const type = cleanInline(row.type ?? '');
    const key = `${name}|${type}`;
    let matched = pageModuleMap.get(key) ?? null;
    if (!matched) {
      const candidates = [...pageModuleMap.entries()].filter(([candidateKey]) =>
        candidateKey.split('|')[0] === name);
      if (candidates.length === 1) matched = candidates[0][1];
    }
    if (matched) {
      const matchedKey = `${matched.name}|${matched.type}`;
      usedPageModules.add(matchedKey);
    } else {
      reportAnomaly('missingModuleTemplate', `模组缺少页面模板：${name}`, {
        field: `modules[${name}].source.pageTemplate`,
        module: name,
      });
    }
    const params = matched?.params ?? null;
    const reportInvalid = (field, rawValue) => {
      reportAnomaly('invalidNumber', `无法解析模组数值字段：${field}`, {
        field: `modules[${name}].${field}`,
        module: name,
        raw: rawValue,
      });
    };
    const hp = parseTripleNumeric(row.hp, (value) => reportInvalid('stages.hp', value));
    const atk = parseTripleNumeric(row.atk, (value) => reportInvalid('stages.atk', value));
    const def = parseTripleNumeric(row.def, (value) => reportInvalid('stages.def', value));
    const res = parseTripleNumeric(row.res, (value) => reportInvalid('stages.res', value));
    const aspd = parseTripleNumeric(row.atkspd, (value) => reportInvalid('stages.aspd', value));
    const redeployTime = parseTripleNumeric(row.time, (value) => reportInvalid('stages.redeployTime', value));
    const deployCost = parseTripleNumeric(row.cost, (value) => reportInvalid('stages.deployCost', value));
    const block = parseTripleNumeric(row.block, (value) => reportInvalid('stages.block', value));
    const stages = [0, 1, 2].map((stageIndex) => ({
      stage: stageIndex + 1,
      hp: hp[stageIndex],
      atk: atk[stageIndex],
      def: def[stageIndex],
      res: res[stageIndex],
      aspd: aspd[stageIndex],
      redeployTime: redeployTime[stageIndex],
      deployCost: deployCost[stageIndex],
      block: block[stageIndex],
    }));
    const traitSource = params?.['特性'] ?? '';
    const additionSource = params?.['特性追加'] ?? null;
    const pageAddition = params ? params['特性追加'] === 'yes' : null;
    const cargoAddition = String(row.traitadd ?? '') === 'yes';
    if (matched && pageAddition !== cargoAddition) {
      reportAnomaly('moduleFlagMismatch', '模组特性追加标记在页面与条目中不一致', {
        field: `modules[${name}].traitAdd`,
        module: name,
        raw: { page: additionSource, cargo: row.traitadd ?? null },
      });
    }
    const talents = [];
    for (const stage of [2, 3]) {
      const source = params?.[`天赋${stage}`] ?? '';
      const potentialSource = params?.[`潜能天赋${stage}`] ?? '';
      if (!String(source).trim()) {
        reportAnomaly('missingModuleTalent', `模组缺少 ${stage} 级天赋原文`, {
          field: `modules[${name}].talents[${stage}].source`,
          module: name,
          stage,
        });
      }
      talents.push({
        stage,
        source,
        text: cleanInline(source),
        markers: extractMarkers(source),
        potential: String(potentialSource).trim()
          ? {
            source: potentialSource,
            text: cleanInline(potentialSource),
            markers: extractMarkers(potentialSource),
          }
          : null,
      });
    }
    const unlockLevel = parseNumberFact(row.lv, (text) => {
      reportInvalid('unlockLevel', text);
    }).value;
    return {
      id: `mod${index + 1}`,
      index: index + 1,
      name,
      type,
      unlockLevel,
      unlockCondition: String(row.cond ?? '').trim() ? cleanInline(row.cond) : null,
      unlockConditionSource: row.cond ?? null,
      traitAdd: cargoAddition,
      stages,
      trait: {
        source: traitSource,
        text: cleanInline(traitSource),
        additionSource,
        addition: pageAddition,
      },
      talents,
      source: {
        cargo: row,
        pageTemplate: matched
          ? {
            name: matched.item.parsed.name,
            raw: matched.item.raw,
            params: matched.params,
          }
          : null,
      },
    };
  });

  for (const [key, entry] of pageModuleMap.entries()) {
    if (usedPageModules.has(key)) continue;
    reportAnomaly('moduleTemplateWithoutCargo', `页面模组模板缺少对应模组条目：${entry.name}`, {
      field: `modules[${entry.name}].source.cargo`,
      module: entry.name,
      raw: entry.item.raw,
    });
    unparsed.push({
      kind: 'moduleTemplate',
      reason: 'missing-cargo',
      raw: entry.item.raw,
      params: entry.params,
    });
  }
  return modules;
}

function buildOperator(row, page, pageTemplates, moduleRows, title) {
  const id = row.id;
  const pageName = row.page;
  const wikitext = String(page.wikitext ?? '');
  const commentFree = wikitext.replace(/<!--[\s\S]*?-->/g, '');
  const anomalies = [];
  const unparsed = [];
  const reportAnomaly = (code, message, extra = {}) => {
    anomalies.push({ code, message, ...extra });
  };

  const scanText = commentFree.replace(/<nowiki>[\s\S]*?<\/nowiki>/gi, '');
  const unclosedStart = findUnclosedTemplate(scanText);
  if (unclosedStart >= 0) {
    const lineEnd = scanText.indexOf('\n', unclosedStart);
    const line = scanText.slice(unclosedStart, lineEnd < 0 ? undefined : lineEnd);
    const raw = line.length > 500 ? `${line.slice(0, 500)}…` : line;
    reportAnomaly('unclosedTemplate', '页面存在未闭合模板标记', { field: 'unparsed', raw });
    unparsed.push({ kind: 'unclosedTemplate', raw });
  }

  const info = pageTemplates.find(({ parsed }) =>
    parsed.name === 'CharinfoV2' || parsed.name === '干员信息');
  const traitSource = info?.parsed.params['特性'] ?? '';
  if (!String(traitSource).trim()) {
    reportAnomaly('missingTrait', '缺少特性原文', { field: 'trait.source' });
  }
  const trait = {
    source: traitSource,
    text: cleanInline(traitSource),
  };

  const talentItems = pageTemplates.filter(({ parsed }) => parsed.name.startsWith('天赋列表'));
  const talents = talentItems.map((item, index) =>
    buildTalent(item, index + 1, reportAnomaly, unparsed));

  const skillItems = pageTemplates.filter(({ parsed }) => /^技能\d*$/.test(parsed.name));
  const skills = [];
  const skillNames = new Set();
  for (const item of skillItems) {
    const params = item.parsed.params;
    const name = cleanInline(params['技能名'] ?? '');
    if (!name) {
      reportAnomaly('skillTemplateMissingName', '技能模板缺少技能名', {
        field: 'skills',
        raw: item.raw,
        template: item.parsed.name,
      });
      unparsed.push({
        kind: 'skillTemplate',
        reason: 'missing-name',
        raw: item.raw,
        params,
      });
      continue;
    }
    if (skillNames.has(name)) throw new Error(`干员 ${id} 技能身份重复：${name}`);
    skillNames.add(name);
    skills.push(buildSkill(item, skills.length + 1, commentFree, reportAnomaly, unparsed));
  }

  const reportPotentialInvalid = (field, rawValue) => {
    reportAnomaly('invalidNumber', '无法解析潜能数值字段', {
      field: `panel.${field}`,
      raw: rawValue,
    });
  };
  const labels = extractPotentialLabels(pageTemplates);
  const potential = buildPotential(row.potential, labels, reportPotentialInvalid);
  const trust = parseTrust(row.trust, (text) => {
    reportAnomaly('invalidNumber', '无法解析信赖数值字段', {
      field: 'panel.trust',
      raw: text,
    });
  });
  const blockSource = String(row.block ?? '').split('→').pop();
  const rarity = parseNumberOrNull(row.rarity);
  const panel = {
    maxStats: {
      hp: parseNumberOrNull(row.hp),
      atk: parseNumberOrNull(row.atk),
      def: parseNumberOrNull(row.def),
      res: parseNumberOrNull(row.res),
      interval: parseNumberOrNull(row.atkSpeed),
      block: parseNumberOrNull(blockSource),
    },
    trust,
    potential,
  };
  const modules = buildModules(id, moduleRows, pageTemplates, reportAnomaly, unparsed);

  return {
    id,
    page: pageName,
    name: pageName,
    stars: rarity === null ? null : Math.min(6, Math.max(1, rarity + 1)),
    rarity,
    profession: row.profession ?? '',
    subProfession: row.sub ?? '',
    position: row.position ?? '',
    order: parseNumberOrNull(row.idx) ?? 0,
    panel,
    trait,
    talents,
    skills,
    modules,
    anomalies,
    unparsed,
    source: {
      pageTitle: title,
      requestedPage: pageName,
      revid: page.revid ?? null,
      timestamp: page.timestamp ?? null,
      cargo: row,
    },
  };
}

function computeCounts(operators) {
  const counts = {
    operators: operators.length,
    operatorsWithoutSkills: 0,
    skills: 0,
    skillLevels: 0,
    talents: 0,
    talentVariants: 0,
    modules: 0,
    moduleStages: 0,
    potentialSteps: 0,
    unparsed: 0,
    anomalies: 0,
  };
  for (const operator of operators) {
    if (!operator.skills.length) counts.operatorsWithoutSkills += 1;
    counts.skills += operator.skills.length;
    counts.skillLevels += operator.skills.reduce((total, skill) => total + skill.levels.length, 0);
    counts.talents += operator.talents.length;
    counts.talentVariants += operator.talents.reduce((total, talent) => total + talent.variants.length, 0);
    counts.modules += operator.modules.length;
    counts.moduleStages += operator.modules.reduce((total, module) => total + module.stages.length, 0);
    counts.potentialSteps += operator.panel.potential.length;
    counts.unparsed += operator.unparsed.length;
    counts.anomalies += operator.anomalies.length;
  }
  return counts;
}

/** Build a normalized fact snapshot from the three local cache tables. */
export function buildFactsSnapshot(cache) {
  if (!isPlainObject(cache)) throw new Error('缓存输入必须是对象');
  const operatorRows = cache.operators;
  const moduleRows = cache.modules;
  const pageCache = cache.pages;
  if (!Array.isArray(operatorRows)) throw new Error('干员缓存必须是数组');
  if (!Array.isArray(moduleRows)) throw new Error('模组缓存必须是数组');
  if (!operatorRows.length) throw new Error('干员缓存为空，拒绝生成事实快照');
  if (!isPlainObject(pageCache) || !isPlainObject(pageCache.pages)) {
    throw new Error('页面缓存缺少 pages 映射');
  }
  const pageCacheNormalized = pageCache.normalized ?? {};
  const pageCacheRedirects = pageCache.redirects ?? {};
  const resolveTitleLocal = (title) => {
    let current = String(title ?? '');
    for (let i = 0; i < 3; i += 1) {
      const next = pageCacheNormalized[current] ?? pageCacheRedirects[current];
      if (!next || next === current) break;
      current = next;
    }
    return current;
  };

  const seenIds = new Set();
  const seenPages = new Set();
  const seenTitles = new Set();
  const prepared = [];
  const missingPages = [];
  for (const row of operatorRows) {
    if (!isPlainObject(row)) throw new Error('干员缓存条目必须是对象');
    const id = row.id;
    if (id === null || id === undefined || String(id).trim() === '') {
      throw new Error('干员条目缺少 id');
    }
    if (row.page === null || row.page === undefined || String(row.page).trim() === '') {
      throw new Error(`干员 ${id} 缺少页面身份`);
    }
    if (seenIds.has(id)) throw new Error(`干员身份重复：${id}`);
    if (seenPages.has(row.page)) throw new Error(`干员页面身份重复：${row.page}`);
    seenIds.add(id);
    seenPages.add(row.page);
    const title = resolveTitleLocal(row.page);
    if (seenTitles.has(title)) throw new Error(`干员页面身份重复：${title}`);
    seenTitles.add(title);
    const page = pageCache.pages[title] ?? pageCache.pages[row.page];
    if (!page || page.missing || !String(page.wikitext ?? '').trim()) {
      missingPages.push(`${id} ${row.page}${title !== row.page ? `→${title}` : ''}`);
      continue;
    }
    prepared.push({ row, page, title });
  }
  if (missingPages.length) {
    throw new Error(`干员页缺失（${missingPages.length}）：${missingPages.join('、')}`);
  }

  const moduleRowsByPage = new Map();
  for (const row of moduleRows) {
    if (!isPlainObject(row)) throw new Error('模组缓存条目必须是对象');
    if (row.page === null || row.page === undefined || String(row.page).trim() === '') {
      throw new Error('模组条目缺少页面身份');
    }
    const name = cleanInline(row.name ?? '');
    if (!name) throw new Error(`模组条目缺少名称：${row.page}`);
    const type = cleanInline(row.type ?? '');
    const key = `${type}|${name}`;
    const pageKey = resolveTitleLocal(row.page);
    if (!moduleRowsByPage.has(pageKey)) moduleRowsByPage.set(pageKey, []);
    const pageRows = moduleRowsByPage.get(pageKey);
    if (pageRows.some((existing) =>
      `${cleanInline(existing.type ?? '')}|${cleanInline(existing.name ?? '')}` === key)) {
      throw new Error(`模组身份重复：${row.page} ${key}`);
    }
    pageRows.push(row);
  }
  const operatorPageTitles = new Set(prepared.map(({ title }) => title));
  const unmatchedModules = [];
  for (const [pageKey, pageRows] of moduleRowsByPage.entries()) {
    if (operatorPageTitles.has(pageKey)) continue;
    for (const row of pageRows) {
      unmatchedModules.push(`${row.page} ${cleanInline(row.name ?? '')}`.trim());
    }
  }
  if (unmatchedModules.length) {
    throw new Error(`模组缓存条目找不到对应干员（${unmatchedModules.length}）：${unmatchedModules.join('、')}`);
  }

  const operators = prepared.map(({ row, page, title }) => {
    const pageTemplates = parsePageTemplates(page.wikitext);
    const modules = moduleRowsByPage.get(title) ?? [];
    return buildOperator(row, page, pageTemplates, modules, title);
  });
  operators.sort((a, b) =>
    (a.order - b.order)
    || String(a.id).localeCompare(String(b.id)));

  const counts = computeCounts(operators);
  const anomalies = operators.flatMap((operator) =>
    operator.anomalies.map((anomaly) => ({
      operatorId: operator.id,
      operator: operator.name,
      ...anomaly,
    })));
  counts.anomalies = anomalies.length;
  const anomalyCounts = {};
  for (const anomaly of anomalies) {
    anomalyCounts[anomaly.code] = (anomalyCounts[anomaly.code] ?? 0) + 1;
  }
  const sortedAnomalyCounts = Object.fromEntries(
    Object.entries(anomalyCounts).sort(([left], [right]) => left.localeCompare(right)),
  );
  return {
    schema: FACTS_SCHEMA,
    source: {
      kind: 'local-cache',
      tables: ['operators-cargo.json', 'modules-cargo.json', 'pages-cache.json'],
    },
    counts,
    anomalyCounts: sortedAnomalyCounts,
    anomalies,
    operators,
  };
}

function assertSnapshot(value, label) {
  if (!isPlainObject(value) || !Array.isArray(value.operators)) {
    throw new Error(`${label}快照格式无效`);
  }
  if (value.schema !== FACTS_SCHEMA) {
    throw new Error(`${label}快照 schema 不受支持：${value.schema ?? '缺失'}`);
  }
  if (!value.operators.length) {
    throw new Error(`${label}快照干员表为空`);
  }
}

function revisionMeta(operator) {
  return {
    revid: operator?.source?.revid ?? null,
    timestamp: operator?.source?.timestamp ?? null,
  };
}

function withoutRevisionMeta(operator) {
  const { revid, timestamp, ...sourceRest } = operator?.source ?? {};
  return { ...operator, source: sourceRest };
}

function arrayItemKey(path, item, index) {
  const field = path.at(-1);
  if (!isPlainObject(item)) return String(index);
  if (field === 'skills' && item.name !== undefined) return String(item.name);
  if (field === 'modules' && (item.type !== undefined || item.name !== undefined)) {
    return `${item.type ?? ''}|${item.name ?? ''}`;
  }
  if (field === 'levels' && item.level !== undefined) return String(item.level);
  if (field === 'stages' && item.stage !== undefined) return String(item.stage);
  if (field === 'talents') {
    if (item.order !== undefined) return String(item.order);
    if (item.stage !== undefined) return String(item.stage);
  }
  if (field === 'variants' && item.index !== undefined) return String(item.index);
  if (field === 'potential' && item.step !== undefined) return String(item.step);
  if (field === 'anomalies') {
    return [
      item.code ?? '',
      item.field ?? '',
      item.skill ?? '',
      item.module ?? '',
      item.stage ?? '',
      item.talent ?? '',
      item.level ?? '',
    ].join('|');
  }
  return String(index);
}

function keyedArray(items, path) {
  const map = new Map();
  const seen = new Map();
  items.forEach((item, index) => {
    const base = arrayItemKey(path, item, index);
    const count = seen.get(base) ?? 0;
    const key = count === 0 ? base : `${base}#${count}`;
    seen.set(base, count + 1);
    map.set(key, item);
  });
  return map;
}

function diffValue(before, after, path, emit) {
  if (isDeepStrictEqual(before, after)) return;
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    for (const key of keys) {
      const keyPath = [...path, key];
      if (!Object.hasOwn(before, key)) {
        emit({ kind: 'added', path: keyPath, before: null, after: after[key] });
      } else if (!Object.hasOwn(after, key)) {
        emit({ kind: 'removed', path: keyPath, before: before[key], after: null });
      } else {
        diffValue(before[key], after[key], keyPath, emit);
      }
    }
    return;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const beforeMap = keyedArray(before, path);
    const afterMap = keyedArray(after, path);
    const keys = [...afterMap.keys()];
    for (const key of beforeMap.keys()) {
      if (!afterMap.has(key)) keys.push(key);
    }
    for (const key of keys) {
      const keyPath = [...path, key];
      if (!beforeMap.has(key)) {
        emit({ kind: 'added', path: keyPath, before: null, after: afterMap.get(key) });
      } else if (!afterMap.has(key)) {
        emit({ kind: 'removed', path: keyPath, before: beforeMap.get(key), after: null });
      } else {
        diffValue(beforeMap.get(key), afterMap.get(key), keyPath, emit);
      }
    }
    return;
  }
  emit({ kind: 'changed', path, before, after });
}

/** Compare two fact snapshots and return exact per-operator/per-field changes. */
export function diffFactsSnapshots(baseline, current) {
  assertSnapshot(baseline, '基线');
  assertSnapshot(current, '当前');
  const beforeById = new Map();
  const afterById = new Map();
  for (const operator of baseline.operators) {
    if (!operator || beforeById.has(operator.id)) {
      throw new Error(`基线快照干员身份重复：${operator?.id ?? '未知'}`);
    }
    beforeById.set(operator.id, operator);
  }
  for (const operator of current.operators) {
    if (!operator || afterById.has(operator.id)) {
      throw new Error(`当前快照干员身份重复：${operator?.id ?? '未知'}`);
    }
    afterById.set(operator.id, operator);
  }
  const ids = [...new Set([...beforeById.keys(), ...afterById.keys()])]
    .sort((left, right) => String(left).localeCompare(String(right)));
  const changes = [];
  const stats = {
    addedOperators: 0,
    removedOperators: 0,
    changedOperators: 0,
    revisionOnlyOperators: 0,
    mixedRevisionOperators: 0,
  };
  for (const id of ids) {
    const before = beforeById.get(id);
    const after = afterById.get(id);
    if (!before) {
      stats.addedOperators += 1;
      changes.push({
        kind: 'added',
        operatorId: after.id,
        operatorName: after.name ?? '',
        path: ['operator'],
        field: 'operator',
        before: null,
        after,
      });
      continue;
    }
    if (!after) {
      stats.removedOperators += 1;
      changes.push({
        kind: 'removed',
        operatorId: before.id,
        operatorName: before.name ?? '',
        path: ['operator'],
        field: 'operator',
        before,
        after: null,
      });
      continue;
    }
    const operatorId = after.id ?? before.id;
    const operatorName = after.name ?? before.name ?? '';
    const push = (entry) => {
      changes.push({
        kind: entry.kind,
        operatorId,
        operatorName,
        path: entry.path,
        field: entry.path.join('.'),
        before: entry.before,
        after: entry.after,
      });
    };
    const beforeRevision = revisionMeta(before);
    const afterRevision = revisionMeta(after);
    const revisionChanged = !isDeepStrictEqual(beforeRevision, afterRevision);
    const beforeContent = withoutRevisionMeta(before);
    const afterContent = withoutRevisionMeta(after);
    if (isDeepStrictEqual(beforeContent, afterContent)) {
      if (revisionChanged) {
        stats.revisionOnlyOperators += 1;
        push({
          kind: 'revision-only',
          path: ['source', 'revision'],
          before: beforeRevision,
          after: afterRevision,
        });
      }
      continue;
    }
    stats.changedOperators += 1;
    diffValue(beforeContent, afterContent, [], push);
    if (revisionChanged) {
      stats.mixedRevisionOperators += 1;
      push({
        kind: 'revision',
        path: ['source', 'revision'],
        before: beforeRevision,
        after: afterRevision,
      });
    }
  }
  const byKind = {
    added: 0,
    removed: 0,
    changed: 0,
    'revision-only': 0,
    revision: 0,
  };
  for (const change of changes) byKind[change.kind] += 1;
  return {
    schema: DIFF_SCHEMA,
    baseline: { schema: baseline.schema, operators: baseline.operators.length },
    current: { schema: current.schema, operators: current.operators.length },
    summary: {
      baselineOperators: baseline.operators.length,
      currentOperators: current.operators.length,
      totalChanges: changes.length,
      byKind,
      ...stats,
    },
    changes,
  };
}

function previewValue(value, limit = 200) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') {
    if (value.length <= limit) return JSON.stringify(value);
    return `${JSON.stringify(value.slice(0, limit))}…（共 ${value.length} 字符）`;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `[${value.length} 项]`;
  if (isPlainObject(value)) {
    const bits = [];
    if (value.id !== undefined) bits.push(String(value.id));
    if (value.name !== undefined) bits.push(`「${value.name}」`);
    if (value.type !== undefined) bits.push(`[${value.type}]`);
    if (value.code !== undefined) bits.push(String(value.code));
    if (bits.length) return bits.join(' ');
    return `{${Object.keys(value).length} 字段}`;
  }
  return String(value);
}

function previewRevision(meta) {
  const revid = meta?.revid ?? '无';
  const timestamp = meta?.timestamp ? ` @ ${meta.timestamp}` : '';
  return `${revid}${timestamp}`;
}

/** Format a readable per-operator/per-field difference list. */
export function renderFactsDiff(diff) {
  const summary = diff.summary;
  const byKind = summary.byKind;
  const labels = {
    added: '新增',
    removed: '删除',
    changed: '修改',
    'revision-only': '仅修订',
    revision: '修订',
  };
  const lines = [
    `差异摘要：基线 ${summary.baselineOperators} 干员 → 当前 ${summary.currentOperators} 干员；共 ${summary.totalChanges} 项`
      + `（新增 ${byKind.added} / 删除 ${byKind.removed} / 修改 ${byKind.changed} / 仅修订 ${byKind['revision-only']} / 修订 ${byKind.revision}）`,
    `干员统计：新增 ${summary.addedOperators} / 删除 ${summary.removedOperators} / 修改 ${summary.changedOperators}`
      + ` / 仅修订 ${summary.revisionOnlyOperators} / 修订混合 ${summary.mixedRevisionOperators}`,
  ];
  if (!diff.changes.length) {
    lines.push('无差异');
    return `${lines.join('\n')}\n`;
  }
  for (const change of diff.changes) {
    const label = labels[change.kind] ?? change.kind;
    const who = `${change.operatorId}${change.operatorName ? ` ${change.operatorName}` : ''}`;
    const field = change.path.length ? change.path.join('.') : 'operator';
    let detail;
    if (change.kind === 'added') {
      detail = `：${previewValue(change.after)}`;
    } else if (change.kind === 'removed') {
      detail = `：${previewValue(change.before)}`;
    } else if (change.kind === 'revision-only') {
      detail = `：${previewRevision(change.before)} → ${previewRevision(change.after)}（内容未变）`;
    } else if (change.kind === 'revision') {
      detail = `：${previewRevision(change.before)} → ${previewRevision(change.after)}`;
    } else {
      detail = `：${previewValue(change.before)} → ${previewValue(change.after)}`;
    }
    lines.push(`- [${label}] ${who} · ${field}${detail}`);
  }
  return `${lines.join('\n')}\n`;
}
