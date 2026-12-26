/** Pure skill-shape helpers shared by runtime templates and coverage. */
export function droneProfile(rule, moduleType) {
  const [initial, cap] = rule.profiles[moduleType ?? 'none'];
  return { initial, cap, step: 15, count: rule.data.count, locked: rule.data.locked };
}

export function scatterScale(data, moduleType) {
  return (moduleType === 'RPR-X' ? data.moduleScale : data.baseScale) ?? 1;
}

export function shockCount(data, moduleType) {
  return (moduleType === 'BOM-X' ? 2 : 1) + data.extra;
}
