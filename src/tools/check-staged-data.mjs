import { checkDataVersionFiles, DATA_VERSION_UPDATE_HINT } from './build-data-version.mjs';
import { DATASET_VERSION } from '../runtime/data/versions.js';

try {
  await checkDataVersionFiles();
  console.log(`分步数据已同步：生成表与冻结包 ${DATASET_VERSION} 一致`);
} catch (error) {
  console.error(`分步数据尚未固化：${error.message}`);
  if (!error.message.includes(DATA_VERSION_UPDATE_HINT)) {
    console.error(`如需保留这批数据改动，${DATA_VERSION_UPDATE_HINT}`);
  }
  process.exitCode = 1;
}
