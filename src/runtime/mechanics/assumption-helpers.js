import { getActiveDatasetVersion } from '../data/active-data.js';
import { DATASET_VERSION } from '../data/versions.js';

export const levelValue = (level, values) => values[Math.max(0, Math.min(values.length - 1, Math.trunc(level) - 1))] ?? values.at(-1);
export const fixed = value => Array(10).fill(value);
export const number = value => Number(value.toFixed(10));
export const percent = value => `${number(value * 100)}%`;
export const isCurrentPackage = () => (getActiveDatasetVersion() ?? DATASET_VERSION) === DATASET_VERSION;
