import {
  COVERAGE_COMPONENT_RULES, COVERAGE_HINT_RULES, COVERAGE_MISSING_RULES,
  COVERAGE_MODULE_MISSING_RULES, COVERAGE_NORMAL_RULES, LEGACY_COVERAGE_HINTS,
} from './rules/coverage.js';

const lookup = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : null);

export function normalizeCoverageHints(key, hints, currentPackage) {
  if (!currentPackage) return hints;
  const legacy = lookup(LEGACY_COVERAGE_HINTS, key);
  if (!legacy) return hints;
  return (hints ?? []).filter(hint => !legacy.includes(hint));
}

export function resolveCoverageMissing(
  { key, ruleKind, currentPackage = false, moduleType, proc },
  intrinsicMissing = [],
  assumptionMissing = [],
) {
  const keyed = lookup(COVERAGE_MISSING_RULES, key);
  const rule = keyed
    && (keyed.ruleKind == null || keyed.ruleKind === ruleKind)
    && (!keyed.currentPackageOnly || currentPackage)
    ? keyed : null;
  const removeIntrinsic = rule?.removeIntrinsic ?? [];
  const remove = rule?.remove ?? [];
  let missing = intrinsicMissing.filter(note => !removeIntrinsic.includes(note));
  missing = [...missing, ...assumptionMissing];
  if (remove.length) missing = missing.filter(note => !remove.includes(note));
  const moduleRule = lookup(COVERAGE_MODULE_MISSING_RULES, moduleType);
  if (moduleRule && (!moduleRule.requiresProc || proc)) {
    const moduleRemove = moduleRule.remove ?? [];
    if (moduleRemove.length) missing = missing.filter(note => !moduleRemove.includes(note));
    if (moduleRule.add?.length) missing = [...missing, ...moduleRule.add];
  }
  return missing;
}

export function applyCoverageHintRules(hints, components = []) {
  let active = hints;
  for (const [componentId, transform] of Object.entries(COVERAGE_HINT_RULES)) {
    if (!Array.isArray(components) || !components.some(item => item?.id === componentId)) continue;
    active = active.map(transform);
  }
  return active;
}

export function coverageNormalReason(operatorId, skillId, description) {
  const rule = lookup(COVERAGE_NORMAL_RULES, `${operatorId}:${skillId}`);
  return description + (rule?.appendReason ?? '');
}

export function coverageComponentReason({ skillId, measure, components = [], ammo } = {}) {
  const component = components.find(item => lookup(COVERAGE_COMPONENT_RULES, item?.id));
  if (!component) return null;
  const rule = lookup(COVERAGE_COMPONENT_RULES, component.id);
  if (rule.measure && measure !== rule.measure) return null;
  return rule.reason({ skillId, component, ammo });
}
