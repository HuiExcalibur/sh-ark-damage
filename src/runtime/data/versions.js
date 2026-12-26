export const APP_VERSION = '1.0.0';
// 干员包 PRTS 游戏更新日，依据 PRTS 干员上线时间一览与鹰角公告：
// https://ak.hypergryph.com/news/6239
export const GAME_DATA_UPDATE_DATE = '2026-12-02';
export const DATASET_REVISION = 0;
export const DATASET_VERSION =
  DATASET_REVISION === 0 ? GAME_DATA_UPDATE_DATE : `${GAME_DATA_UPDATE_DATE}.${DATASET_REVISION}`;
export const ENGINE_VERSION = '1.27.0';
export const SHARE_VERSION = 3;
export const STATE_STORAGE_KEY = `sh-ark-damage:state:v${SHARE_VERSION}`;
