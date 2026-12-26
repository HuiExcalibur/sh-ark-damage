/**
 * Domain-specific template registries. A binding in generated data names a
 * template; special cases register a narrower handler under the same contract.
 * Registries are created and locked by their domain registry modules.
 */
export { operatorTemplates } from './registries/operator.js';
export { skillTemplates } from './registries/skill.js';
export { talentTemplates } from './registries/talent.js';
export { moduleTemplates } from './registries/module.js';
