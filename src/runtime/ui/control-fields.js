import { replaceableModuleMeta } from '../engine/module-overrides.js';
import { icon } from './icons.js';
import { esc, fieldId } from './html.js';

export function unit(unitText) {
  return unitText ? `<span class="unit">${esc(unitText)}</span>` : '';
}

export function numberField(label, path, value, opts = {}) {
  const id = fieldId('num', path);
  const min = opts.min !== undefined ? ` min="${esc(opts.min)}"` : '';
  const max = opts.max !== undefined ? ` max="${esc(opts.max)}"` : '';
  return `<label class="field" for="${id}">
    <span class="field-label">${esc(label)}</span>
    <span class="input-shell">
      <input id="${id}" class="input" type="number" inputmode="decimal" autocomplete="off" data-bind="${esc(path)}" value="${esc(value)}" step="${esc(opts.step ?? 1)}"${min}${max}>
      ${unit(opts.unit)}
    </span>
    ${opts.hint ? `<span class="field-hint">${esc(opts.hint)}</span>` : ''}
  </label>`;
}

export function textField(label, path, value, opts = {}) {
  const id = fieldId('txt', path);
  return `<label class="field" for="${id}">
    <span class="field-label">${esc(label)}</span>
    <span class="input-shell">
      <input id="${id}" class="input" type="text" autocomplete="off" maxlength="${esc(opts.maxlength ?? 80)}" data-bind="${esc(path)}" value="${esc(value)}">
    </span>
  </label>`;
}

export function selectField(label, path, value, options, opts = {}) {
  const id = fieldId('sel', path);
  const body = options
    .map((option) => `<option value="${esc(option.value)}" ${String(option.value) === String(value) ? 'selected' : ''}>${esc(option.label)}</option>`)
    .join('');
  return `<label class="field" for="${id}">
    <span class="field-label">${esc(label)}</span>
    <span class="select-shell"><select id="${id}" data-bind="${esc(path)}">${body}</select></span>
    ${opts.hint ? `<span class="field-hint">${esc(opts.hint)}</span>` : ''}
  </label>`;
}

export function switchField(path, checked, label = '启用') {
  const id = fieldId('switch', path);
  return `<label class="switch" for="${id}">
    <input id="${id}" type="checkbox" data-bind="${esc(path)}" ${checked ? 'checked' : ''}>
    <span class="switch-track" aria-hidden="true"></span>
    <span class="switch-label">${esc(label)}</span>
  </label>`;
}

export function cardHead({ index, title, subtitle, pill, right = '' }) {
  return `<header class="card-head">
    <div class="card-heading">
      <span class="card-index">${esc(index)}</span>
      <div class="card-title-wrap">
        <h2>${esc(title)}</h2>
        ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
      </div>
    </div>
    <div class="card-head-right">${pill ?? ''}${right}</div>
  </header>`;
}

export function renderLayerInput(input, id) {
  return `<label class="field talent-number" for="${esc(id)}">
    <span class="field-label">${esc(input.label)}</span>
    <span class="input-shell"><input id="${esc(id)}" class="input" type="number" inputmode="numeric" autocomplete="off" data-talent-number="${esc(input.key)}" value="${esc(input.value)}" step="${esc(input.step)}" min="${esc(input.min)}" max="${esc(input.max)}">${unit(input.unit)}</span>
    ${input.hint ? `<span class="field-hint">${esc(input.hint)}</span>` : ''}
  </label>`;
}

// ---------------------------------------------------------------------------
// module replacement UI (per module)
// ---------------------------------------------------------------------------

function metaFor(moduleId) {
  return replaceableModuleMeta(moduleId) ?? { label: moduleId };
}

export function renderOverrideActive(moduleId, override) {
  const meta = metaFor(moduleId);
  const source = override.sourceUrl
    ? `<a class="inline-link" href="${esc(override.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看来源 ${icon('external', 12)}</a>`
    : '';
  const payload = {
    name: override.name,
    description: override.description,
    effects: override.effects,
    ...(override.damageComponents?.length ? { damageComponents: override.damageComponents } : {}),
    warnings: override.warnings,
    notes: override.notes,
  };
  return `<div class="override-active">
    <div class="override-banner">
      ${icon('external', 18)}
      <div class="override-banner-text">
        <strong>${esc(override.name)}</strong>
        <span>外部配置生效中：替换「${esc(meta.label)}」模块 · ${(override.effects ?? []).length} 条效果${override.damageComponents?.length ? ` · ${override.damageComponents.length} 项直接附伤` : ''}</span>
      </div>
      <button type="button" class="btn btn-ghost small" data-action="clear-module-override" data-module="${esc(moduleId)}">${icon('reset', 13)} 恢复本地设置</button>
    </div>
    ${override.description ? `<p class="card-lead override-desc">${esc(override.description)}</p>` : ''}
    <div class="override-links">${source}</div>
    <details class="override-payload">
      <summary>${icon('code', 14)} 查看替换内容</summary>
      <pre class="schema-pre">${esc(JSON.stringify(payload, null, 2))}</pre>
    </details>
  </div>`;
}
