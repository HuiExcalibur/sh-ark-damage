import { covenants as WEISHU_COVENANTS } from '../data/covenants.js';
import { esc } from './html.js';
import { icon } from './icons.js';

const installedRoots = new WeakSet();
const installedDocuments = new WeakSet();
const pickerStates = new WeakMap();
let openContainer = null;

function stateFor(container) {
  let state = pickerStates.get(container);
  if (!state) {
    state = { composing: false, pressing: false };
    pickerStates.set(container, state);
  }
  return state;
}

function optionMeta(value, option) {
  const meta = Object.hasOwn(WEISHU_COVENANTS, value) ? WEISHU_COVENANTS[value] : null;
  const fallbackLabel = String(option?.label ?? value).replace(/（.*$/, '').trim();
  const label = meta?.label ?? (fallbackLabel || value);
  const activate = Number.isFinite(Number(meta?.activate)) ? Number(meta.activate) : null;
  const isReference = !meta?.calc;
  const searchText = [
    option?.label,
    value,
    label,
    meta?.group,
    meta?.formula,
    meta?.detail,
    meta?.calc,
    isReference ? '仅参考 仅供参考 不计入伤害 不参与计算' : '计入伤害 参与计算 可用',
  ].filter(Boolean).join(' ').toLowerCase();
  return { meta, label, activate, isReference, searchText };
}

function selectableOptions(field) {
  const options = Array.isArray(field.options) ? field.options : [];
  return options.filter((option) => option
    && option.value !== 'none'
    && Object.hasOwn(WEISHU_COVENANTS, option.value));
}

function renderOptions(field, inputId) {
  const options = selectableOptions(field);
  if (!options.length) return '';
  return options.map((option) => {
    const { meta, label, activate, isReference, searchText } = optionMeta(option.value, option);
    const count = activate == null ? '' : `${activate} 人激活`;
    return `<button type="button" class="covenant-option${isReference ? ' is-reference' : ''}" role="option" id="${esc(inputId)}-option-${esc(option.value)}" aria-selected="false" data-covenant-option data-value="${esc(option.value)}" data-covenant-search="${esc(searchText)}" tabindex="-1">
      <span class="covenant-option-main">
        <span class="covenant-option-title"><strong>${esc(label)}</strong>${meta?.group ? `<small>${esc(meta.group)}</small>` : ''}</span>
        ${meta?.formula ? `<span class="covenant-option-effect">${esc(meta.formula)}</span>` : ''}
      </span>
      <span class="covenant-option-side">
        ${count ? `<span class="covenant-option-count">${esc(count)}</span>` : ''}
        <span class="covenant-option-tag${isReference ? ' is-reference' : ''}">${isReference ? '仅参考' : '计入伤害'}</span>
      </span>
    </button>`;
  }).join('');
}

export function renderCovenantPicker(field, id) {
  const options = selectableOptions(field);
  const hint = String(field.hint ?? '').trim();
  const hintId = `${id}-hint`;
  const describedBy = hint ? ` aria-describedby="${esc(hintId)}"` : '';
  const nativeOptions = (Array.isArray(field.options) ? field.options : [])
    .map((option) => `<option value="${esc(option.value)}"${String(option.value) === 'none' ? ' selected' : ''}>${esc(option.label)}</option>`)
    .join('');
  return `<div class="field covenant-picker-field" data-covenant-picker>
    <label class="field-label" for="${esc(id)}">${esc(field.label)}</label>
    <div class="covenant-picker-control">
      <span class="input-shell covenant-search-shell">
        ${icon('search', 15)}
        <input id="${esc(id)}" class="input covenant-combobox-input" type="text" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="${esc(id)}-panel"${describedBy} autocomplete="off" spellcheck="false" placeholder="搜索盟约名称或效果…" value="" data-covenant-input>
      </span>
      <button type="button" class="covenant-combobox-toggle" data-covenant-toggle tabindex="-1" aria-label="展开盟约列表" title="展开盟约列表"><span class="covenant-combobox-chevron" aria-hidden="true"></span></button>
      <div class="covenant-combobox-panel" id="${esc(id)}-panel" data-covenant-panel hidden>
        <div class="covenant-combobox-head">
          <span class="covenant-filter-status" data-covenant-status>${options.length ? `${options.length} 个可选盟约` : '没有可添加的盟约'}</span>
          <span class="covenant-combobox-keyhint">↑↓ 选择 · Enter 添加 · Esc 关闭</span>
        </div>
        <div class="covenant-options" id="${esc(id)}-options" data-covenant-options role="listbox" aria-label="可添加盟约">${renderOptions(field, id)}</div>
        <div class="covenant-combobox-empty" data-covenant-empty${options.length ? ' hidden' : ''}>${options.length ? '没有匹配的盟约' : '没有可添加的盟约'}</div>
      </div>
    </div>
    <select id="${esc(id)}-native" class="covenant-native-select" data-covenant-native data-mode-field="${esc(field.key)}" hidden aria-hidden="true" tabindex="-1">${nativeOptions}</select>
    ${hint ? `<span class="field-hint" id="${esc(hintId)}">${esc(hint)}</span>` : ''}
  </div>`;
}

function pickerOptions(container) {
  return [...container.querySelectorAll('[data-covenant-option]')];
}

function syncToggleLabel(container, open) {
  const toggle = container.querySelector('[data-covenant-toggle]');
  if (!toggle) return;
  const label = open ? '收起盟约列表' : '展开盟约列表';
  toggle.setAttribute('aria-label', label);
  toggle.setAttribute('title', label);
}

function visibleOptions(container) {
  return pickerOptions(container).filter((option) => !option.hidden);
}

function clearActive(container) {
  pickerOptions(container).forEach((option) => option.classList.remove('is-active'));
  container.querySelector('[data-covenant-input]')?.removeAttribute('aria-activedescendant');
}

function updateStatus(container, query = '') {
  const all = pickerOptions(container);
  const visible = all.filter((option) => !option.hidden);
  const status = container.querySelector('[data-covenant-status]');
  const empty = container.querySelector('[data-covenant-empty]');
  const trimmed = String(query).trim();
  if (status) {
    status.textContent = !all.length
      ? '没有可添加的盟约'
      : trimmed ? `匹配 ${visible.length} / ${all.length} 个盟约` : `${all.length} 个可选盟约`;
  }
  if (empty) {
    empty.hidden = visible.length > 0;
    empty.textContent = trimmed ? '没有匹配的盟约' : '没有可添加的盟约';
  }
}

function filterOptions(container, query = '') {
  const tokens = String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
  for (const option of pickerOptions(container)) {
    const haystack = option.dataset.covenantSearch ?? '';
    option.hidden = tokens.length > 0 && !tokens.every((token) => haystack.includes(token));
  }
  clearActive(container);
  updateStatus(container, query);
}

function openPicker(container) {
  if (!container || !container.isConnected) return;
  if (openContainer && openContainer !== container && openContainer.isConnected) closePicker(openContainer);
  const input = container.querySelector('[data-covenant-input]');
  const panel = container.querySelector('[data-covenant-panel]');
  if (!input || !panel) return;
  filterOptions(container, input.value);
  panel.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  container.classList.add('is-open');
  syncToggleLabel(container, true);
  openContainer = container;
}

function closePicker(container, { reset = true } = {}) {
  if (!container) return;
  const input = container.querySelector('[data-covenant-input]');
  const panel = container.querySelector('[data-covenant-panel]');
  if (input) {
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    if (reset) input.value = '';
  }
  if (panel) panel.hidden = true;
  container.classList.remove('is-open');
  syncToggleLabel(container, false);
  clearActive(container);
  if (reset) filterOptions(container, '');
  if (openContainer === container) openContainer = null;
}

function moveActive(container, delta) {
  const options = visibleOptions(container);
  if (!options.length) return;
  let index = options.findIndex((option) => option.classList.contains('is-active'));
  if (index < 0) index = delta > 0 ? 0 : options.length - 1;
  else index = Math.min(options.length - 1, Math.max(0, index + delta));
  options.forEach((option, i) => option.classList.toggle('is-active', i === index));
  const active = options[index];
  const input = container.querySelector('[data-covenant-input]');
  input?.setAttribute('aria-activedescendant', active.id);
  active.scrollIntoView?.({ block: 'nearest' });
}

function chooseOption(container, option) {
  if (!container || !option || option.hidden) return;
  const value = option.dataset.value;
  if (!value || value === 'none' || !Object.hasOwn(WEISHU_COVENANTS, value)) return;
  const native = container.querySelector('[data-covenant-native]');
  if (!native || ![...native.options].some((item) => item.value === value)) return;
  closePicker(container);
  native.value = value;
  const EventCtor = container.ownerDocument?.defaultView?.Event ?? Event;
  native.dispatchEvent(new EventCtor('change', { bubbles: true }));
}

function closestPickerElement(target, selector) {
  return target?.closest?.(selector) ?? null;
}

export function installCovenantPicker(root) {
  if (!root || installedRoots.has(root)) return;
  installedRoots.add(root);
  const doc = root.ownerDocument ?? root;
  const view = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  const schedule = (callback) => (view?.setTimeout ? view.setTimeout(callback, 0) : setTimeout(callback, 0));

  root.addEventListener('input', (event) => {
    const input = closestPickerElement(event.target, '[data-covenant-input]');
    if (!input) return;
    const container = input.closest('[data-covenant-picker]');
    if (!container) return;
    if (stateFor(container).composing) return;
    if (!container.classList.contains('is-open')) openPicker(container);
    filterOptions(container, input.value);
  });

  root.addEventListener('compositionstart', (event) => {
    const input = closestPickerElement(event.target, '[data-covenant-input]');
    const container = input?.closest('[data-covenant-picker]');
    if (container) stateFor(container).composing = true;
  });

  root.addEventListener('compositionend', (event) => {
    const input = closestPickerElement(event.target, '[data-covenant-input]');
    const container = input?.closest('[data-covenant-picker]');
    if (!container) return;
    stateFor(container).composing = false;
    if (!container.classList.contains('is-open')) openPicker(container);
    filterOptions(container, input.value);
  });

  root.addEventListener('keydown', (event) => {
    const input = closestPickerElement(event.target, '[data-covenant-input]');
    if (!input) return;
    const container = input.closest('[data-covenant-picker]');
    if (!container) return;
    const state = stateFor(container);
    if (event.isComposing || event.keyCode === 229 || state.composing) return;
    const isOpen = container.classList.contains('is-open');
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) openPicker(container);
      moveActive(container, event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Enter') {
      if (!isOpen) return;
      event.preventDefault();
      const active = container.querySelector('.covenant-option.is-active');
      if (active && !active.hidden) chooseOption(container, active);
      return;
    }
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      closePicker(container);
      input.focus({ preventScroll: true });
      return;
    }
    if (event.key === 'Tab' && isOpen) closePicker(container);
  });

  root.addEventListener('mousedown', (event) => {
    const option = closestPickerElement(event.target, '[data-covenant-option]');
    const toggle = closestPickerElement(event.target, '[data-covenant-toggle]');
    if (option || toggle) event.preventDefault();
  });

  root.addEventListener('pointerdown', (event) => {
    const container = closestPickerElement(event.target, '[data-covenant-picker]');
    if (!container) return;
    stateFor(container).pressing = true;
  });

  root.addEventListener('focusout', (event) => {
    const container = closestPickerElement(event.target, '[data-covenant-picker]');
    if (!container) return;
    const related = event.relatedTarget;
    if (related && container.contains(related)) return;
    const state = stateFor(container);
    if (state.pressing) return;
    schedule(() => {
      if (!container.isConnected) return;
      const active = doc.activeElement;
      if (active && container.contains(active)) return;
      if (stateFor(container).pressing) return;
      closePicker(container);
    });
  });

  root.addEventListener('click', (event) => {
    const option = closestPickerElement(event.target, '[data-covenant-option]');
    if (option) {
      const container = option.closest('[data-covenant-picker]');
      if (!container) return;
      event.preventDefault();
      chooseOption(container, option);
      return;
    }
    const toggle = closestPickerElement(event.target, '[data-covenant-toggle]');
    if (toggle) {
      const container = toggle.closest('[data-covenant-picker]');
      if (!container) return;
      event.preventDefault();
      if (container.classList.contains('is-open')) closePicker(container);
      else {
        openPicker(container);
        container.querySelector('[data-covenant-input]')?.focus({ preventScroll: true });
      }
      return;
    }
    const input = closestPickerElement(event.target, '[data-covenant-input]');
    if (!input) return;
    const container = input.closest('[data-covenant-picker]');
    if (!container) return;
    if (!container.classList.contains('is-open')) openPicker(container);
    input.focus({ preventScroll: true });
  });

  if (installedDocuments.has(doc)) return;
  installedDocuments.add(doc);

  doc.addEventListener('pointerdown', (event) => {
    if (!openContainer) return;
    if (openContainer.contains(event.target)) return;
    closePicker(openContainer);
  }, true);

  doc.addEventListener('click', (event) => {
    if (!openContainer) return;
    if (openContainer.contains(event.target)) return;
    closePicker(openContainer);
  }, true);

  const releasePress = () => {
    if (!openContainer) return;
    const container = openContainer;
    stateFor(container).pressing = false;
    schedule(() => {
      if (!container.isConnected || !container.classList.contains('is-open')) return;
      const active = doc.activeElement;
      if (active && container.contains(active)) return;
      closePicker(container);
    });
  };
  doc.addEventListener('pointerup', releasePress);
  doc.addEventListener('pointercancel', releasePress);
  doc.addEventListener('touchend', releasePress, { passive: true });
}
