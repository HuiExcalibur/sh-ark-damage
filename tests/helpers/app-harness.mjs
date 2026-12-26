import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STATE_STORAGE_KEY } from '../../src/runtime/data/versions.js';

function createStubElement(tagName = 'div', id = '') {
  const classes = new Set();
  const attributes = new Map();
  const element = {
    nodeType: 1,
    tagName: String(tagName).toUpperCase(),
    id,
    textContent: '',
    innerHTML: '',
    value: '',
    type: '',
    hidden: false,
    checked: false,
    disabled: false,
    options: [],
    selectedIndex: 0,
    dataset: {},
    style: {},
    children: [],
    childNodes: [],
    parentNode: null,
    ownerDocument: null,
    addEventListener() {},
    removeEventListener() {},
    setAttribute(name, value) {
      const key = String(name);
      attributes.set(key, String(value));
      if (key === 'class') element.className = value;
    },
    getAttribute(name) {
      const key = String(name);
      return attributes.has(key) ? attributes.get(key) : null;
    },
    removeAttribute(name) { attributes.delete(String(name)); },
    hasAttribute(name) { return attributes.has(String(name)); },
    append(...nodes) {
      for (const node of nodes) element.appendChild(node);
    },
    appendChild(node) {
      element.children.push(node);
      element.childNodes.push(node);
      if (node && typeof node === 'object') node.parentNode = element;
      return node;
    },
    insertBefore(node, reference) {
      const index = reference ? element.children.indexOf(reference) : -1;
      if (index < 0) element.children.unshift(node);
      else element.children.splice(index, 0, node);
      element.childNodes = [...element.children];
      if (node && typeof node === 'object') node.parentNode = element;
      return node;
    },
    insertAdjacentElement(position, node) {
      const parent = element.parentNode;
      if (!parent) return null;
      const siblings = parent.children;
      const index = siblings.indexOf(element);
      if (position === 'beforebegin') siblings.splice(index, 0, node);
      else if (position === 'afterend') siblings.splice(index + 1, 0, node);
      else if (position === 'afterbegin') element.children.unshift(node);
      else if (position === 'beforeend') element.children.push(node);
      else return null;
      parent.childNodes = [...parent.children];
      if (node && typeof node === 'object') node.parentNode = position === 'beforebegin' || position === 'afterend' ? parent : element;
      return node;
    },
    remove() {
      const parent = element.parentNode;
      if (!parent) return;
      const index = parent.children.indexOf(element);
      if (index >= 0) parent.children.splice(index, 1);
      parent.childNodes = [...parent.children];
      element.parentNode = null;
    },
    replaceChildren(...nodes) {
      for (const child of element.children) {
        if (child && typeof child === 'object' && child.parentNode === element) child.parentNode = null;
      }
      element.children = [];
      element.childNodes = [];
      element.append(...nodes);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    matches() { return false; },
    closest() { return null; },
    contains(other) { return other === element; },
    focus() {},
    click() {},
    select() {},
    scrollIntoView() {},
    getBoundingClientRect() {
      return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
    },
  };
  Object.defineProperties(element, {
    className: {
      get() { return [...classes].join(' '); },
      set(value) {
        classes.clear();
        String(value ?? '').split(/\s+/).filter(Boolean).forEach(name => classes.add(name));
      },
    },
    firstChild: { get() { return element.children[0] ?? null; } },
    classList: {
      get() {
        return {
          add(...names) { names.forEach(name => { if (name) classes.add(String(name)); }); },
          remove(...names) { names.forEach(name => classes.delete(String(name))); },
          toggle(name, force) {
            if (force === undefined) {
              if (classes.has(name)) { classes.delete(name); return false; }
              classes.add(name);
              return true;
            }
            if (force) classes.add(name);
            else classes.delete(name);
            return Boolean(force);
          },
          contains(name) { return classes.has(name); },
          replace(from, to) {
            if (!classes.delete(from)) return;
            classes.add(to);
          },
        };
      },
    },
  });
  return element;
}

/** Minimal browser harness for driving app.js event handlers without a real DOM. */
export function createAppHarness({ token = null, url = 'http://localhost:4173/' } = {}) {
  const event = {};
  const listeners = new Map();
  const elements = {};
  const store = new Map();
  if (token) store.set(STATE_STORAGE_KEY, token);

  const refreshEvent = type => {
    event[type] = (...args) => {
      const results = [];
      for (const target of [app, document, window]) {
        const list = listeners.get(target)?.get(type) ?? [];
        for (const listener of [...list]) results.push(listener(args[0]));
      }
      return results;
    };
  };
  const addListener = (target, type, fn) => {
    if (typeof fn !== 'function') return;
    let bucket = listeners.get(target);
    if (!bucket) {
      bucket = new Map();
      listeners.set(target, bucket);
    }
    const list = bucket.get(type) ?? [];
    list.push(fn);
    bucket.set(type, list);
    refreshEvent(type);
  };
  const removeListener = (target, type, fn) => {
    const bucket = listeners.get(target);
    const list = bucket?.get(type);
    if (!list) return;
    const index = list.indexOf(fn);
    if (index >= 0) list.splice(index, 1);
    if (!list.length) bucket.delete(type);
  };

  function elementFor(id) {
    const key = String(id);
    if (key === 'app') return app;
    if (!elements[key]) elements[key] = createStubElement('div', key);
    return elements[key];
  }

  const app = createStubElement('div', 'app');
  let appHtml = '';
  Object.defineProperty(app, 'innerHTML', {
    get() { return appHtml; },
    set(value) {
      appHtml = String(value ?? '');
      for (const key of Object.keys(elements)) delete elements[key];
    },
  });
  app.addEventListener = (type, fn) => addListener(app, type, fn);
  app.removeEventListener = (type, fn) => removeListener(app, type, fn);

  const document = {
    getElementById: elementFor,
    createElement(tag) {
      const element = createStubElement(tag);
      element.ownerDocument = document;
      return element;
    },
    createTextNode(text) {
      const node = createStubElement('#text');
      node.textContent = String(text ?? '');
      node.ownerDocument = document;
      return node;
    },
    querySelector(selector) {
      const match = /^#([\w-]+)$/.exec(String(selector).trim());
      return match ? elementFor(match[1]) : null;
    },
    querySelectorAll() { return []; },
    addEventListener: (type, fn) => addListener(document, type, fn),
    removeEventListener: (type, fn) => removeListener(document, type, fn),
    title: '',
    activeElement: null,
    execCommand() { return false; },
  };
  document.body = document.createElement('body');
  document.head = document.createElement('head');
  document.documentElement = document.createElement('html');
  app.ownerDocument = document;

  const location = new URL(url);
  const history = {
    replaceState: (a, b, next) => { location.href = new URL(next, location).href; },
  };
  const fileFetch = async input => new Response(readFileSync(fileURLToPath(input)));
  const localStorage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: key => { store.delete(key); },
    clear: () => { store.clear(); },
    key: index => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  const window = {
    location, history, scrollY: 0,
    innerWidth: 1280, innerHeight: 800,
    document, localStorage,
    scrollTo() {},
    addEventListener: (type, fn) => addListener(window, type, fn),
    removeEventListener: (type, fn) => removeListener(window, type, fn),
    matchMedia: query => ({
      matches: false,
      media: String(query ?? ''),
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }),
  };
  document.defaultView = window;
  const globals = {
    document,
    localStorage,
    location,
    history,
    fetch: fileFetch,
    window,
    requestAnimationFrame: callback => setTimeout(() => callback(0), 0),
    cancelAnimationFrame: id => clearTimeout(id),
  };
  let original = null;
  let originalSetTimeout = null;
  let originalClearTimeout = null;
  const pendingTimers = new Set();

  return {
    app, store, location, globals, event, elements,
    install() {
      if (original) return;
      original = Object.getOwnPropertyDescriptors(globalThis);
      originalSetTimeout = globalThis.setTimeout;
      originalClearTimeout = globalThis.clearTimeout;
      const trackedSetTimeout = (callback, delay, ...args) => {
        let fired = false;
        const id = originalSetTimeout((...callbackArgs) => {
          fired = true;
          pendingTimers.delete(id);
          if (typeof callback === 'function') callback(...callbackArgs);
        }, delay, ...args);
        if (!fired) pendingTimers.add(id);
        return id;
      };
      const trackedClearTimeout = id => {
        pendingTimers.delete(id);
        originalClearTimeout(id);
      };
      globals.setTimeout = trackedSetTimeout;
      globals.clearTimeout = trackedClearTimeout;
      Object.assign(globalThis, globals);
    },
    restore() {
      if (!original) return;
      for (const id of [...pendingTimers]) {
        pendingTimers.delete(id);
        try { originalClearTimeout(id); } catch { /* 环境可能已清理该定时器 */ }
      }
      for (const key of Object.keys(globals)) {
        if (original[key]) Object.defineProperty(globalThis, key, original[key]);
        else delete globalThis[key];
      }
      original = null;
      originalSetTimeout = null;
      originalClearTimeout = null;
    },
    click(action, dataset = {}) {
      const data = { action, ...dataset };
      const attributeValue = name => {
        if (!name.startsWith('data-')) return null;
        const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        return Object.prototype.hasOwnProperty.call(data, key) ? String(data[key]) : null;
      };
      const matches = selector => String(selector).split(',').some(part => {
        const match = /^\[(data-[\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\]$/.exec(part.trim());
        if (!match) return false;
        const value = attributeValue(match[1]);
        const expected = match[2] ?? match[3] ?? match[4];
        return value !== null && (expected === undefined || value === expected);
      });
      const target = {
        dataset: data,
        matches,
        closest: selector => (matches(selector) ? target : null),
      };
      event.click({ target, preventDefault() {} });
    },
    input(target) {
      event.input({ target });
    },
    async mount(query = '') {
      this.install();
      await import(`../../src/runtime/ui/app.js${query ? `?${query}` : ''}`);
      for (let i = 0; i < 100 && !app.innerHTML; i += 1) {
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      return app;
    },
  };
}
