import { createTemplateRegistry } from '../factories/template-registry.js';
import { registerOperator } from '../templates/operator.js';

export { OPERATOR_TEMPLATE, describeOperatorPanel } from '../templates/operator.js';

export const operatorTemplates = createTemplateRegistry('operator', builder => {
  registerOperator(builder);
});
