import { getActiveDatasetVersion } from '../../src/runtime/data/active-data.js';
import { loadDataPackageSync } from '../../src/tools/node-data.mjs';
import { setConditionDefaultMode } from '../../src/runtime/mechanics/condition-inputs.js';

if (!getActiveDatasetVersion()) loadDataPackageSync();
// Legacy mechanics tests use explicit conservative states. Default-full
// behavior has dedicated coverage in conditional-assumptions.test.mjs.
setConditionDefaultMode('conservative');
