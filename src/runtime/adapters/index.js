import { standardAdapter } from './standard.js';
import { weishuAdapter } from './weishu.js';

/** 模式注册表。接入新玩法时，只需在此注册一个实现相同接口的 adapter。 */
export const ADAPTERS = {
  standard: standardAdapter,
  weishu: weishuAdapter,
};

export const ADAPTER_LIST = Object.values(ADAPTERS);

export function getAdapter(id) {
  return ADAPTERS[id] ?? standardAdapter;
}
