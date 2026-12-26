import { getOperatorById } from '../data/prts-dataset.js';
import { PRTS_OPERATORS, onDataPackageChange } from '../data/active-data.js';
import { icon } from './icons.js';
import { esc } from './html.js';
import { readRecentOperators } from './operator-recents.js';

const ORDERED_OPERATORS = [];
function rebuildOrderedOperators() {
  const groups = new Map();
  for (const operator of PRTS_OPERATORS) {
    if (!groups.has(operator.stars)) groups.set(operator.stars, []);
    groups.get(operator.stars).push(operator);
  }
  ORDERED_OPERATORS.splice(0, ORDERED_OPERATORS.length, ...[...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .flatMap(([stars, list]) => [...list]
      .sort((a, b) => a.order - b.order)
      .map((operator) => ({ operator, stars }))));
}
rebuildOrderedOperators();
onDataPackageChange(rebuildOrderedOperators);

function operatorSearchText(operator) {
  return `${operator.name} ${operator.page} ${operator.profession} ${operator.subProfession} ${operator.stars}★ ${operator.stars}星 ${operator.id}`.toLowerCase();
}

function matchingOperators(query = '') {
  const tokens = String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
  return ORDERED_OPERATORS.filter(({ operator }) => {
    if (!tokens.length) return true;
    const haystack = operatorSearchText(operator);
    return tokens.every((token) => haystack.includes(token));
  });
}

function operatorOptionMarkup(operator, selectedId, prefix, recent = false) {
  const selected = operator.id === selectedId;
  return `<button type="button" class="operator-option${selected ? ' is-selected' : ''}${recent ? ' is-recent' : ''}" role="option" id="${prefix}-operator-option-${esc(operator.id)}" aria-selected="${selected}" data-action="choose-operator" data-operator-id="${esc(operator.id)}" tabindex="-1" data-operator-match="1">
    <span class="operator-star-badge" data-stars="${operator.stars}" aria-label="${operator.stars} 星">${operator.stars}★</span>
    <span class="operator-option-main"><strong>${esc(operator.name)}</strong><small>${esc(operator.profession)} / ${esc(operator.subProfession)}</small></span>
    <span class="operator-option-side">${recent ? '<span class="operator-option-tag">最近</span>' : ''}${selected ? icon('check', 14) : ''}</span>
  </button>`;
}

/** 自定义下拉列表：query 只决定显示哪些行；选中哪一项仍由 data-action=choose-operator 决定。 */
export function renderOperatorOptions(selectedId, query = '', prefix = 'quick') {
  const trimmed = String(query).trim();
  const matched = matchingOperators(query);
  const recents = trimmed
    ? []
    : readRecentOperators().map((id) => getOperatorById(id)).filter(Boolean);
  const recentIds = new Set(recents.map((operator) => operator.id));
  let html = recents.map((operator) => operatorOptionMarkup(operator, selectedId, prefix, true)).join('');
  html += matched
    .filter(({ operator }) => !recentIds.has(operator.id))
    .map(({ operator }) => operatorOptionMarkup(operator, selectedId, prefix, false))
    .join('');
  return html || '<div class="operator-combobox-empty">没有匹配的干员</div>';
}

export function operatorPicker(state, prefix, step = '') {
  const operator = getOperatorById(state.operator?.id);
  const selectedId = operator?.id ?? '';
  return `<div class="field operator-picker-field" id="${prefix}-operator-combobox" data-operator-combobox data-prefix="${prefix}" data-selected-operator="${esc(selectedId)}" data-selected-name="${esc(operator?.name ?? '')}">
    <label class="field-label" for="${prefix}-operator-input">${step ? `<span class="quick-step">${esc(step)}</span> ` : ''}${step ? '干员' : '选择干员'}</label>
    <div class="operator-combobox-control">
      <span class="input-shell operator-search-shell">
        ${icon('search', 15)}
        <input id="${prefix}-operator-input" class="input operator-search operator-combobox-input" type="text" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="${prefix}-operator-panel" autocomplete="off" spellcheck="false" placeholder="搜索干员名、职业或星级…" value="${esc(operator?.name ?? '')}" data-operator-input>
      </span>
      <button type="button" class="operator-combobox-toggle" data-action="toggle-operator" data-prefix="${prefix}" tabindex="-1" aria-label="展开干员列表" title="展开干员列表"><span class="operator-combobox-chevron" aria-hidden="true"></span></button>
      <div class="operator-combobox-panel" id="${prefix}-operator-panel" data-operator-panel hidden>
        <div class="operator-combobox-head">
          <span class="operator-filter-status" data-operator-status>${PRTS_OPERATORS.length} 名干员</span>
          <span class="operator-combobox-keyhint">↑↓ 选择 · Enter 确认 · Esc 关闭</span>
        </div>
        <div class="operator-options" id="${prefix}-operator-options" data-operator-options role="listbox" aria-label="干员列表">${renderOperatorOptions(selectedId, '', prefix)}</div>
      </div>
    </div>
    <span class="field-hint operator-picker-hint">输入可筛选干员，从列表中选中后才会切换。</span>
  </div>`;
}
