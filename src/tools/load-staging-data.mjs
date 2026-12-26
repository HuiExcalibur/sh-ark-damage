/**
 * Build/test helpers that explicitly install the working generated tables
 * before calling runtime code. Never used by the browser runtime.
 */
import { installDataPackage } from '../runtime/data/active-data.js';
import { DATASET_VERSION, ENGINE_VERSION } from '../runtime/data/versions.js';
import { PRTS_OPERATORS, PRTS_SNAPSHOT } from '../runtime/data/prts-operators.js';
import { SKILL_FIELDS, SKILL_FIELDS_META } from '../runtime/data/skill-fields.generated.js';
import { SKILL_RULES, ZERO_RULES } from '../runtime/data/skill-rules.generated.js';
import {
  ATTACK_PROCS, DRONE_BLAST, DRONE_TALENTS, HP_RULES, PASSIVES, PASSIVES_V2,
  PENETRATION, PHYSICAL_BONUSES, TALENT_CATALOG, TALENT_RULES, TALENT_TEMPLATES,
} from '../runtime/data/passives.generated.js';
import { MODULE_RULES, MODULE_TEMPLATES } from '../runtime/data/mechanics.generated.js';

export function installStagingDataPackage() {
  installDataPackage({
    operators: PRTS_OPERATORS,
    snapshot: PRTS_SNAPSHOT,
    skillFields: SKILL_FIELDS,
    skillFieldsMeta: SKILL_FIELDS_META,
    skillRules: SKILL_RULES,
    zeroRules: ZERO_RULES,
    passives: {
      ATTACK_PROCS, DRONE_BLAST, DRONE_TALENTS, HP_RULES, PASSIVES, PASSIVES_V2,
      PENETRATION, PHYSICAL_BONUSES, TALENT_CATALOG, TALENT_RULES, TALENT_TEMPLATES,
    },
    mechanics: { MODULE_RULES, MODULE_TEMPLATES },
  }, { datasetVersion: DATASET_VERSION, engineVersion: ENGINE_VERSION });
}
