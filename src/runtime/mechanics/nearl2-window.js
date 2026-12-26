import { SKILL_RULES } from '../data/active-data.js';

export const nearl2Window = context => context.skillId === 'sk3' && SKILL_RULES.get('char_1014_nearl2:sk3')?.kind === 'steady';
