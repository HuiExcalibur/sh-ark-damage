const STORAGE_KEY = 'sh-ark-damage:panel-folds:v1';

const SHORT_TITLES = {
  'quick-calc': '快速计算',
  'mode-fields': '模式',
  'module-operator': '干员',
  'module-talents': '天赋',
  'module-skill': '技能',
  'module-offense': '增益',
  'module-enemy': '敌方',
};

const installedRoots = new WeakSet();
const handledEvents = new WeakSet();
const collapsedKeys = new Set();
let storageLoaded = false;

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function clipText(value, max = 180) {
  const text = cleanText(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function getStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function ensureStateLoaded() {
  if (storageLoaded) return;
  storageLoaded = true;
  const storage = getStorage();
  if (!storage) return;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.collapsed)
        ? data.collapsed
        : data && typeof data === 'object'
          ? Object.keys(data).filter((key) => data[key] === true)
          : [];
    for (const key of list) {
      if (typeof key === 'string' && key) collapsedKeys.add(key);
    }
  } catch {
    /* 旧值或 localStorage 不可用：保持默认展开 */
  }
}

function persistState() {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ collapsed: Array.from(collapsedKeys) }));
  } catch {
    /* 存储不可用时仅保留当前页面内状态 */
  }
}

function cardKey(card) {
  if (card.dataset.panelFoldKey) return card.dataset.panelFoldKey;
  const title = cleanText(card.dataset.panelFoldTitle || card.querySelector('header.card-head h2')?.textContent);
  const key = card.id || `card-${title || 'panel'}`;
  card.dataset.panelFoldKey = key;
  return key;
}

function shortTitleFor(key, fullTitle) {
  if (SHORT_TITLES[key]) return SHORT_TITLES[key];
  return fullTitle.length > 8 ? `${fullTitle.slice(0, 8)}…` : fullTitle;
}

function findBind(card, bind) {
  return Array.from(card.querySelectorAll('[data-bind]')).find((el) => el.dataset.bind === bind) || null;
}

function selectedOptionText(select) {
  if (!select) return '';
  const option = select.options?.[select.selectedIndex];
  return cleanText(option?.textContent || option?.label || '');
}

function isPlaceholderSelect(select) {
  if (!select) return true;
  const value = cleanText(select.value);
  const text = selectedOptionText(select);
  return value === 'none' || !text || text.startsWith('选择') || text.startsWith('无（');
}

function checkboxLabel(input) {
  const row = input.closest('label');
  if (!row) return cleanText(input.getAttribute('aria-label'));
  const text = row.querySelector('.check-text') || row;
  return cleanText(text.textContent);
}

function fieldSummaryText(input) {
  const raw = cleanText(input.value);
  if (!raw) return '';
  const field = input.closest('.field');
  const label = cleanText(field?.querySelector('.field-label')?.textContent);
  const unitText = cleanText(field?.querySelector('.unit')?.textContent);
  return [label, `${raw}${unitText}`].filter(Boolean).join(' ');
}

function summarizeQuick(card) {
  const picker = card.querySelector('[data-operator-combobox]');
  const operator = cleanText(picker?.dataset.selectedName)
    || cleanText(card.querySelector('[data-operator-input]')?.value);
  const disabled = cleanText(card.querySelector('.disabled-note')?.textContent);
  if (disabled && !operator) return disabled;
  const skill = selectedOptionText(card.querySelector('#quick-skill-select'));
  const levelRaw = selectedOptionText(card.querySelector('#quick-skill-level-select'));
  const level = levelRaw === '—' ? '' : levelRaw;
  const target = card.querySelector('.lab-target');
  const restoreText = cleanText(target?.querySelector('[data-action="restore-target"]')?.textContent);
  let targetText = restoreText;
  if (!targetText && target) {
    const defense = cleanText(findBind(target, 'enemy.defense')?.value);
    const resistance = cleanText(findBind(target, 'enemy.resistance')?.value);
    targetText = `防御 ${defense || '0'} · 法抗 ${resistance || '0'}`;
  }
  return [operator, skill, level, targetText].filter(Boolean).join(' · ') || '快速计算';
}

function summarizeModeFields(card) {
  const parts = [];
  const groups = Array.from(card.querySelectorAll('fieldset.mode-group'));
  for (const group of groups) {
    const legend = cleanText(group.querySelector('legend')?.textContent);
    const enableInput = Array.from(group.querySelectorAll('input[data-mode-field]'))
      .find((input) => input.type === 'checkbox' && /:enabled$/.test(input.dataset.modeField || ''));
    if (enableInput && !enableInput.checked) {
      if (legend) parts.push(`${legend}（已停用）`);
      continue;
    }
    const values = [];
    group.querySelectorAll('select[data-mode-field]').forEach((select) => {
      const text = selectedOptionText(select);
      if (text && !isPlaceholderSelect(select)) values.push(text);
    });
    group.querySelectorAll('input[data-mode-field]').forEach((input) => {
      if (input.type === 'checkbox') {
        if (!input.checked) return;
        const label = checkboxLabel(input);
        if (label && label !== '启用') values.push(label);
        return;
      }
      const text = fieldSummaryText(input);
      if (text) values.push(text);
    });
    const text = [legend, values.join(' / ')].filter(Boolean).join(' ');
    if (text) parts.push(text);
  }
  card.querySelectorAll('select[data-mode-field], input[data-mode-field]').forEach((el) => {
    if (el.closest('fieldset.mode-group')) return;
    if (el.type === 'checkbox') {
      if (!el.checked) return;
      const label = checkboxLabel(el);
      if (label) parts.push(label);
      return;
    }
    if (el.tagName === 'SELECT') {
      const text = selectedOptionText(el);
      if (text && !isPlaceholderSelect(el)) parts.push(text);
      return;
    }
    const text = fieldSummaryText(el);
    if (text) parts.push(text);
  });
  return parts.join('；')
    || cleanText(card.querySelector('.card-head-right .pill')?.textContent)
    || '默认配置';
}

function summarizeOperator(card) {
  const disabled = cleanText(card.querySelector('.disabled-note')?.textContent);
  if (disabled) return disabled;
  const name = cleanText(card.querySelector('.entity-title strong')?.textContent)
    || cleanText(card.querySelector('[data-operator-combobox]')?.dataset.selectedName);
  const potential = selectedOptionText(card.querySelector('#potential-select'));
  const module = selectedOptionText(card.querySelector('#module-select'));
  const stage = selectedOptionText(card.querySelector('#module-stage-select'));
  return [name, potential, module, stage].filter(Boolean).join(' · ') || '干员配置';
}

function summarizeTalents(card) {
  const pill = cleanText(card.querySelector('.card-head-right .pill')?.textContent);
  const disabled = cleanText(card.querySelector('.disabled-note')?.textContent);
  if (disabled && !pill) return disabled;
  const operator = cleanText(card.dataset.operatorName);
  const count = card.querySelectorAll('.talent-item input[type="checkbox"]').length;
  const details = cleanText(card.querySelector('.talent-details > summary')?.textContent);
  return [operator, pill, count ? `条件项 ${count}` : ''].filter(Boolean).join(' · ')
    || details
    || '干员天赋';
}

function summarizeSkill(card) {
  const disabled = cleanText(card.querySelector('.disabled-note')?.textContent);
  if (disabled) return disabled;
  const skill = selectedOptionText(card.querySelector('#skill-select'));
  const level = selectedOptionText(card.querySelector('#skill-level-select'));
  const measure = cleanText(card.querySelector('.segmented .seg.is-active')?.textContent);
  const windowInput = findBind(card, 'skill.windowDuration');
  let windowText = '';
  if (windowInput) {
    const raw = cleanText(windowInput.value);
    if (raw) {
      const unitText = cleanText(windowInput.closest('.field')?.querySelector('.unit')?.textContent);
      windowText = `窗口 ${raw}${unitText}`;
    }
  }
  const basisInput = findBind(card, 'skill.basisValue');
  let basisText = '';
  if (basisInput) {
    const raw = cleanText(basisInput.value);
    if (raw) {
      const field = basisInput.closest('.field');
      const label = cleanText(field?.querySelector('.field-label')?.textContent);
      const unitText = cleanText(field?.querySelector('.unit')?.textContent);
      basisText = [label, `${raw}${unitText}`].filter(Boolean).join(' ');
    }
  }
  return [skill, level, measure, windowText, basisText].filter(Boolean).join(' · ') || '技能配置';
}

function summarizeOffense(card) {
  const override = cleanText(card.querySelector('.override-banner-text')?.textContent);
  if (override) return override;
  const switchInput = findBind(card, 'offense.enabled');
  const enabled = switchInput ? switchInput.checked : !card.classList.contains('is-off');
  if (!enabled) return '已关闭 · 忽略外部增益与附伤';
  const rows = Array.from(card.querySelectorAll('.effect-row'));
  const preview = rows
    .map((row) => cleanText(row.querySelector('.row-label')?.value))
    .filter(Boolean)
    .slice(0, 2)
    .join('、');
  if (!rows.length) return '已启用 · 暂无增益或附伤';
  return `已启用 · ${rows.length} 条${preview ? `（${preview}${rows.length > 2 ? ' 等' : ''}）` : ''}`;
}

function summarizeEnemy(card) {
  const override = cleanText(card.querySelector('.override-banner-text')?.textContent);
  if (override) return override;
  const switchInput = findBind(card, 'enemy.enabled');
  const enabled = switchInput ? switchInput.checked : !card.classList.contains('is-off');
  if (!enabled) return '已关闭 · 按 0 防 0 抗木桩结算';
  const defense = cleanText(findBind(card, 'enemy.defense')?.value);
  const resistance = cleanText(findBind(card, 'enemy.resistance')?.value);
  const fragileCount = card.querySelectorAll('.fragile-row').length;
  const parts = ['已启用'];
  if (defense !== '') parts.push(`防御 ${defense}`);
  if (resistance !== '') parts.push(`法抗 ${resistance}`);
  if (fragileCount) parts.push(`脆弱 ${fragileCount} 条`);
  if (parts.length === 1) parts.push('目标参数');
  return parts.join(' · ');
}

function summarizeGeneric(card) {
  const pill = cleanText(card.querySelector('.card-head-right .pill')?.textContent);
  const disabled = cleanText(card.querySelector('.disabled-note')?.textContent);
  const selected = Array.from(card.querySelectorAll('select')).map(selectedOptionText).filter(Boolean);
  const checked = Array.from(card.querySelectorAll('input[type="checkbox"]:checked')).map(checkboxLabel).filter(Boolean);
  return [pill, disabled, ...selected, ...checked].filter(Boolean).slice(0, 3).join(' · ') || '配置已收起';
}

function summarizeCard(card) {
  const key = cardKey(card);
  switch (key) {
    case 'quick-calc': return summarizeQuick(card);
    case 'mode-fields': return summarizeModeFields(card);
    case 'module-operator': return summarizeOperator(card);
    case 'module-talents': return summarizeTalents(card);
    case 'module-skill': return summarizeSkill(card);
    case 'module-offense': return summarizeOffense(card);
    case 'module-enemy': return summarizeEnemy(card);
    default: return summarizeGeneric(card);
  }
}

function updateSummary(card) {
  const summary = Array.from(card.children).find((child) => child.classList?.contains('panel-fold-summary'));
  if (!summary) return;
  const text = clipText(summarizeCard(card));
  if (summary.textContent !== text) summary.textContent = text;
  summary.title = text;
}

function applyCardState(card, collapsed) {
  const key = cardKey(card);
  const button = card.querySelector('[data-panel-fold-toggle]');
  const label = button?.querySelector('.panel-fold-title');
  const fullTitle = card.dataset.panelFoldTitle || '';
  if (label) label.textContent = collapsed ? shortTitleFor(key, fullTitle) : fullTitle;
  if (button) button.setAttribute('aria-expanded', String(!collapsed));
  card.classList.toggle('is-panel-collapsed', collapsed);
  if (collapsed) {
    card.dataset.panelFoldCollapsed = '1';
    updateSummary(card);
  } else {
    delete card.dataset.panelFoldCollapsed;
  }
}

function ensureCard(card) {
  if (!card || typeof card.matches !== 'function') return null;
  if (card.dataset.panelFoldReady === '1') return card;
  const header = Array.from(card.children).find((child) => child.matches?.('header.card-head'))
    || card.querySelector('header.card-head');
  if (!header) return null;
  const h2 = header.querySelector('.card-title-wrap h2') || header.querySelector('h2');
  if (!h2) return null;
  const fullTitle = cleanText(h2.textContent);
  if (!fullTitle) return null;
  card.dataset.panelFoldTitle = fullTitle;
  const key = cardKey(card);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'panel-fold-toggle';
  button.dataset.panelFoldToggle = key;
  button.setAttribute('aria-expanded', 'true');
  if (card.id) {
    button.id = `${card.id}-fold-toggle`;
    button.setAttribute('aria-controls', card.id);
  }
  button.title = `折叠或展开：${fullTitle}`;
  const arrow = document.createElement('span');
  arrow.className = 'panel-fold-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  const title = document.createElement('span');
  title.className = 'panel-fold-title';
  title.textContent = fullTitle;
  button.append(arrow, title);
  h2.textContent = '';
  h2.append(button);
  if (!Array.from(card.children).some((child) => child.classList?.contains('panel-fold-summary'))) {
    const summary = document.createElement('p');
    summary.className = 'panel-fold-summary';
    header.insertAdjacentElement('afterend', summary);
  }
  card.dataset.panelFoldReady = '1';
  return card;
}

function setCollapsed(card, collapsed, save = true) {
  const ready = ensureCard(card);
  if (!ready) return false;
  const key = cardKey(ready);
  if (collapsed) collapsedKeys.add(key);
  else collapsedKeys.delete(key);
  applyCardState(ready, collapsed);
  if (save) persistState();
  return true;
}

function ensureToolbar(controlsRoot) {
  const existing = Array.from(controlsRoot.children)
    .find((child) => child.classList?.contains('panel-folds-toolbar'));
  if (existing) {
    if (controlsRoot.firstChild !== existing) controlsRoot.insertBefore(existing, controlsRoot.firstChild);
    return existing;
  }
  const toolbar = document.createElement('div');
  toolbar.className = 'panel-folds-toolbar';
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', '配置板块折叠控制');
  toolbar.innerHTML = '<span class="panel-folds-toolbar-label">配置板块</span>'
    + '<button type="button" class="panel-folds-bulk-btn" data-panel-fold-bulk="expand">全部展开</button>'
    + '<button type="button" class="panel-folds-bulk-btn" data-panel-fold-bulk="collapse">全部收起</button>';
  controlsRoot.insertBefore(toolbar, controlsRoot.firstChild);
  return toolbar;
}

function setAllInRoot(controlsRoot, collapsed) {
  const cards = Array.from(controlsRoot.querySelectorAll('.control-card'))
    .filter((card) => card.dataset.panelFoldReady === '1');
  for (const card of cards) {
    const key = cardKey(card);
    if (collapsed) collapsedKeys.add(key);
    else collapsedKeys.delete(key);
    applyCardState(card, collapsed);
  }
  if (cards.length) persistState();
}

function handleDelegatedClick(event) {
  const target = event.target;
  if (!target || typeof target.closest !== 'function') return;
  // 折叠只响应显式按钮；开关、表单、label、说明文字和留白一律不切换。
  if (target.closest('input, select, textarea, label, .switch, .check-row, summary, a')) return;
  const toggle = target.closest('[data-panel-fold-toggle]');
  if (toggle) {
    const card = toggle.closest('.control-card');
    if (!card) return;
    const nextCollapsed = !card.classList.contains('is-panel-collapsed');
    setCollapsed(card, nextCollapsed, true);
    return;
  }
  const bulk = target.closest('[data-panel-fold-bulk]');
  if (bulk) {
    const controlsRoot = bulk.closest('#controls-root');
    if (!controlsRoot) return;
    setAllInRoot(controlsRoot, bulk.dataset.panelFoldBulk === 'collapse');
  }
}

function onDelegatedClick(event) {
  if (handledEvents.has(event)) return;
  handledEvents.add(event);
  handleDelegatedClick(event);
}

function queryControlRoots(scope) {
  const roots = [];
  if (!scope || typeof scope.querySelectorAll !== 'function') return roots;
  if (scope.matches?.('#controls-root')) roots.push(scope);
  else scope.querySelectorAll('#controls-root').forEach((root) => roots.push(root));
  return roots;
}

export function syncPanelFolds(root) {
  ensureStateLoaded();
  const doc = root?.ownerDocument
    || (root?.nodeType === 9 ? root : null)
    || (typeof document !== 'undefined' ? document : null);
  const scope = root && typeof root.querySelectorAll === 'function' ? root : doc;
  if (!scope) return;
  for (const controlsRoot of queryControlRoots(scope)) {
    const readyCards = [];
    for (const card of Array.from(controlsRoot.querySelectorAll('.control-card'))) {
      const ready = ensureCard(card);
      if (!ready) continue;
      readyCards.push(ready);
      applyCardState(ready, collapsedKeys.has(cardKey(ready)));
    }
    if (readyCards.length > 1) ensureToolbar(controlsRoot);
    else {
      const toolbar = Array.from(controlsRoot.children)
        .find((child) => child.classList?.contains('panel-folds-toolbar'));
      toolbar?.remove();
    }
  }
}

export function installPanelFolds(root) {
  if (!root || typeof root.addEventListener !== 'function') return;
  if (installedRoots.has(root)) {
    syncPanelFolds(root);
    return;
  }
  installedRoots.add(root);
  root.addEventListener('click', onDelegatedClick);
  syncPanelFolds(root);
}

export function expandPanel(section) {
  ensureStateLoaded();
  if (!section) return null;
  let target = section;
  if (typeof section === 'string') {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc) return null;
    const id = section.replace(/^#/, '');
    target = doc.getElementById(id);
    if (!target) {
      try {
        target = doc.querySelector(section);
      } catch {
        target = null;
      }
    }
  }
  if (!target || typeof target.closest !== 'function') return null;
  const card = target.closest('.control-card')
    || (target.matches?.('.control-card') ? target : null)
    || target.querySelector?.('.control-card');
  if (!card) return null;
  if (!setCollapsed(card, false, true)) return null;
  return card;
}
