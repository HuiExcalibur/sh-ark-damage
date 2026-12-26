import { createTemplateRegistry } from '../factories/template-registry.js';
import { registerTalents } from '../templates/talents.js';

export const talentTemplates = createTemplateRegistry('talent', builder => {
  registerTalents(builder);
});
