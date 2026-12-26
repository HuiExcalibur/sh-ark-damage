import { FORMULAS, FORMULA_CATEGORIES, STATUS_META, formulaStats } from '../data/formulas.js';
import { esc } from './html.js';
import { icon } from './icons.js';

export function filterFormulas({ formulaCategory = '全部', formulaQuery = '' } = {}) {
  const query = String(formulaQuery ?? '').trim().toLowerCase();
  return FORMULAS.filter((item) => {
    if (formulaCategory && formulaCategory !== '全部' && item.category !== formulaCategory) return false;
    if (!query) return true;
    const haystack = [
      item.title,
      item.category,
      item.formula,
      item.summary,
      ...(item.notes ?? []),
      STATUS_META[item.status]?.label ?? '',
    ]
      .join('\n')
      .toLowerCase();
    return haystack.includes(query);
  });
}

function renderFormulaCard(item) {
  const status = STATUS_META[item.status] ?? { label: item.status, tone: 'muted' };
  const notes = item.notes?.length
    ? `<ul class="formula-notes">${item.notes.map((note) => `<li>${esc(note)}</li>`).join('')}</ul>`
    : '';
  return `<article class="card formula-card formula-status-${esc(item.status)}">
    <header class="formula-head">
      <div class="formula-cat"><span class="formula-cat-dot"></span>${esc(item.category)}</div>
      <span class="pill pill-status-${esc(status.tone)}">${esc(status.label)}</span>
    </header>
    <h3>${esc(item.title)}</h3>
    <pre class="formula-code">${esc(item.formula)}</pre>
    <p class="formula-summary">${esc(item.summary)}</p>
    ${notes}
  </article>`;
}

/** 仅列表部分（搜索时只替换这个容器，保持搜索框焦点）。 */
export function renderFormulaList(ui) {
  const items = filterFormulas(ui);
  if (items.length === 0) {
    return `<div class="formula-empty card">
      ${icon('search', 24)}
      <strong>没有匹配的公式</strong>
      <span>换一个关键词，或清空分类筛选。</span>
    </div>`;
  }
  return `<div class="formula-count">显示 <strong>${items.length}</strong> / ${FORMULAS.length} 条公式</div>
    <div class="formula-grid">${items.map(renderFormulaCard).join('')}</div>`;
}

export function renderFormulasView(ui) {
  const stats = formulaStats();
  const categories = ['全部', ...FORMULA_CATEGORIES];
  const categoryButtons = categories
    .map((category) => {
      const count = category === '全部' ? stats.total : stats.categories[category] ?? 0;
      if (!count) return '';
      const active = (ui.formulaCategory ?? '全部') === category;
      return `<button type="button" class="chip-btn category-chip ${active ? 'is-active' : ''}" data-action="formula-category" data-category="${esc(category)}">${esc(category)}<span>${count}</span></button>`;
    })
    .join('');
  return `<div class="formula-view">
    <h1 class="sr-only">公式手册</h1>
    <section class="card formula-toolbar">
      <label class="search-shell" for="formula-search">
        ${icon('search', 17)}
        <input id="formula-search" type="search" autocomplete="off" spellcheck="false" placeholder="搜索公式或关键词……" data-formula-search value="${esc(ui.formulaQuery ?? '')}">
      </label>
      <div class="category-chips">${categoryButtons}</div>
    </section>
    <div id="formula-list">${renderFormulaList(ui)}</div>
  </div>`;
}
