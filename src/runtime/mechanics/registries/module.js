import { createTemplateRegistry } from '../factories/template-registry.js';
import { registerModules } from '../templates/modules.js';

export const moduleTemplates = createTemplateRegistry('module', builder => {
  registerModules(builder);
});
