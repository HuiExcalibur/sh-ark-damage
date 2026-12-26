import { createTemplateRegistry } from '../factories/template-registry.js';
import { registerSkills } from '../templates/skills.js';
import { decorateSkillCoverage } from '../templates/skill-coverage.js';

export const skillTemplates = createTemplateRegistry('skill', builder => {
  registerSkills(builder);
  decorateSkillCoverage(builder);
});
