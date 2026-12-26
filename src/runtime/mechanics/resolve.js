import { MODULE_RULES, MODULE_TEMPLATES } from '../data/active-data.js';
import { moduleTemplates } from './registries/module.js';

export function resolveTrait(id, panel, context = {}) {
  const key = panel.module?.type;
  const empty = { effect: null, missing: [], feature: null };
  if (!key || ![1, 2, 3].includes(panel.moduleStage)) return empty;
  const templateId = MODULE_TEMPLATES.get(key) ?? 'module.trait.unmodeled';
  const template = moduleTemplates.get(templateId);
  if (!template?.resolve) return empty;
  const rule = MODULE_RULES.get(key);
  if (!rule?.members.includes(id)) return empty;
  const result = template.resolve({ id, key, panel, rule, context }) ?? {};
  if (result.empty) return empty;
  if (result.missing) return { ...empty, missing: [result.missing] };
  return { effect: result.effect ?? null, missing: [], feature: result.feature ?? null };
}
