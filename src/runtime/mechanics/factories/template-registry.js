/**
 * Create a domain template registry whose templates are installed synchronously
 * and then locked. The public facade and any leaked builder reject writes.
 */
const isPlainObject = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

const readOnlySnapshot = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(readOnlySnapshot));
  if (!isPlainObject(value)) return value;
  return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, readOnlySnapshot(item)]),
  ));
};

export function createTemplateRegistry(domain, install) {
  if (typeof domain !== 'string' || !/^[a-z][a-z0-9-]*$/.test(domain)) {
    throw new Error(`模板域无效：${String(domain)}`);
  }
  if (typeof install !== 'function') {
    throw new Error(`${domain} 模板注册表缺少安装函数`);
  }

  const entries = new Map();
  let locked = false;
  let builder;
  const validId = id => typeof id === 'string' && id.startsWith(`${domain}.`)
    && id.slice(domain.length + 1).trim().length > 0;
  const hasId = value => Object.prototype.hasOwnProperty.call(value, 'id');

  const rejectLocked = (method) => {
    throw new Error(`${domain} 模板注册表已锁定，不能调用 ${method}`);
  };

  const register = (id, template) => {
    if (locked) rejectLocked('register');
    if (!validId(id)) throw new Error(`${domain} 模板 id 无效：${id}`);
    if (Array.isArray(template)) throw new Error(`${domain} 模板缺少定义（不能是数组）：${id}`);
    if (!isPlainObject(template)) throw new Error(`${domain} 模板缺少定义：${id}`);
    if (hasId(template)) throw new Error(`${domain} 模板 id 不可篡改：${id}`);
    if (entries.has(id)) throw new Error(`${domain} 模板重复注册：${id}`);
    entries.set(id, readOnlySnapshot({ ...template, id }));
    return builder;
  };

  const decorate = (id, patch) => {
    if (locked) rejectLocked('decorate');
    if (!validId(id)) throw new Error(`${domain} 模板 id 无效：${id}`);
    if (Array.isArray(patch)) throw new Error(`${domain} 模板非法 patch（不能是数组）：${id}`);
    if (!isPlainObject(patch)) throw new Error(`${domain} 模板非法 patch：${id}`);
    if (hasId(patch)) throw new Error(`${domain} 模板 id 不可篡改：${id}`);
    const template = entries.get(id);
    if (!template) throw new Error(`无法扩展未注册的 ${domain} 模板：${id}`);
    entries.set(id, readOnlySnapshot({ ...template, ...patch }));
    return builder;
  };

  builder = Object.freeze({ register, decorate });

  let result;
  try {
    result = install(builder);
  } finally {
    locked = true;
  }
  if (result && typeof result.then === 'function') {
    result.catch?.(() => {});
    throw new Error(`${domain} 模板注册表拒绝异步安装器：安装函数必须同步`);
  }

  return Object.freeze({
    domain,
    register,
    decorate,
    has(id) {
      return entries.has(id);
    },
    get(id) {
      return entries.get(id) ?? null;
    },
    require(id) {
      const template = entries.get(id);
      if (!template) throw new Error(`未注册的 ${domain} 模板：${id}`);
      return template;
    },
    ids() {
      return Object.freeze([...entries.keys()].sort());
    },
    entries() {
      return Object.freeze([...entries.entries()]);
    },
    get size() {
      return entries.size;
    },
  });
}
