import { DATASET_VERSION } from '../runtime/data/versions.js';
import { loadDataPackageSync, verifyDataVersionsSync } from './node-data.mjs';

const verified = verifyDataVersionsSync();
if (verified.index.defaultVersion !== DATASET_VERSION) {
  throw new Error(`默认数据版本 ${verified.index.defaultVersion} 与 DATASET_VERSION ${DATASET_VERSION} 不一致`);
}
const current = verified.entries.find(entry => entry.version === verified.index.defaultVersion);
if (!current?.compatible) {
  throw new Error(`默认数据版本 ${verified.index.defaultVersion} 与当前引擎不兼容`);
}
loadDataPackageSync();
const totalBytes = verified.entries.reduce((sum, entry) => sum + entry.bytes, 0);
console.log(`数据版本检查：${verified.entries.length} 个版本 / ${totalBytes} 字节通过 manifest、SHA-256 与 schema 校验；默认 ${verified.index.defaultVersion}`);
