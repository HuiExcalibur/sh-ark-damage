import { computeOperatorPanel } from '../data/prts-dataset.js';
import { validBasis } from './skills.js';

/**
 * Resolve a condition-based skill input. Explicit values always win; only an
 * unset defense basis falls back to the generic operator numeric provider.
 */
export function resolveBasisValue(operator, rule, selection, rawValue, panel) {
  const unset = rawValue === null || rawValue === undefined || rawValue === '';
  if (unset) {
    if (rule?.basis !== 'defense' || !operator) return null;
    const value = (panel ?? computeOperatorPanel(operator, selection)).baseDefense;
    return Number.isFinite(value) && value >= 0 ? { value, source: 'operator-panel' } : null;
  }
  return validBasis(rawValue) ? { value: rawValue, source: 'explicit' } : null;
}
