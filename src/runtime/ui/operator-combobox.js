import { renderOperatorOptions } from './controls.js';

function syncOperatorToggleLabel(container, open) {
  const toggle = container.querySelector('.operator-combobox-toggle');
  if (!toggle) return;
  const label = open ? '收起干员列表' : '展开干员列表';
  toggle.setAttribute('aria-label', label);
  toggle.setAttribute('title', label);
}

export function updateOperatorComboboxStatus(container) {
  const input = container.querySelector('[data-operator-input]');
  const status = container.querySelector('[data-operator-status]');
  if (!input || !status) return;
  const count = container.querySelectorAll('.operator-option').length;
  const query = input.value.trim();
  status.textContent = query
    ? (count ? `${count} 名匹配` : '没有匹配的干员')
    : `${count} 名干员`;
}

export function openOperatorCombobox(container, { clear = true, focus = false } = {}) {
  if (!container) return;
  const input = container.querySelector('[data-operator-input]');
  const panel = container.querySelector('[data-operator-panel]');
  const options = container.querySelector('[data-operator-options]');
  if (!input || !panel || !options) return;
  if (clear) {
    input.value = '';
    options.innerHTML = renderOperatorOptions(
      container.dataset.selectedOperator ?? '',
      '',
      container.dataset.prefix || 'quick',
    );
    updateOperatorComboboxStatus(container);
  }
  panel.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  input.removeAttribute('aria-activedescendant');
  container.classList.add('is-open');
  syncOperatorToggleLabel(container, true);
  if (focus) input.focus({ preventScroll: true });
}

export function closeOperatorCombobox(container) {
  if (!container) return;
  const input = container.querySelector('[data-operator-input]');
  const panel = container.querySelector('[data-operator-panel]');
  if (!input || !panel) return;
  input.value = container.dataset.selectedName || '';
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  panel.hidden = true;
  container.classList.remove('is-open');
  syncOperatorToggleLabel(container, false);
}

export function moveOperatorActive(container, delta) {
  const options = [...container.querySelectorAll('.operator-option')];
  if (!options.length) return;
  let index = options.findIndex((option) => option.classList.contains('is-active'));
  if (index < 0) index = delta > 0 ? 0 : options.length - 1;
  else index = Math.min(options.length - 1, Math.max(0, index + delta));
  options.forEach((option, i) => option.classList.toggle('is-active', i === index));
  const input = container.querySelector('[data-operator-input]');
  input?.setAttribute('aria-activedescendant', options[index].id);
  options[index].scrollIntoView({ block: 'nearest' });
}
