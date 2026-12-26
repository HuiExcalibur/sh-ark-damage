import { ADAPTERS, getAdapter } from '../adapters/index.js';
import { BUFF_TEMPLATES, BUFF_TYPES } from '../state/buff-types.js';
import {
  createInitialState, newId, setOperatorSelection, setSkillSelection,
  setSkillLevelSelection, setPotentialSelection, setModuleSelection, setModuleStageSelection,
  setModeSelection, setTalentInput, cloneState,
} from '../state/defaults.js';
import { getOperatorById } from '../data/prts-dataset.js';
import { getActiveDatasetVersion } from '../data/active-data.js';
import { loadDataVersion } from '../data/version-loader.js';
import { datasetVersionFromToken, requestedDataVersion } from './data-version.js';
import { calculate } from '../application/calculate.js';
import { CURVE_LIMIT_BOUNDS, DEFAULT_CURVE_LIMITS } from '../application/resistance-curve.js';
import { fmt } from '../engine/format.js';
import {
  isReplaceableModule, replaceableModuleMeta,
} from '../engine/module-overrides.js';
import {
  renderControls, renderModeBar, renderQuickCard, renderAdvancedNav, renderUndoDock, effectiveTarget,
  renderOperatorOptions,
} from './controls.js';
import {
  updateOperatorComboboxStatus, openOperatorCombobox, closeOperatorCombobox, moveOperatorActive,
} from './operator-combobox.js';
import { isDialogOpen, createResultDetail } from './result-detail.js';
import { renderFormulasView, renderFormulaList } from './formulas-view.js';
import { esc } from './html.js';
import { icon } from './icons.js';
import { buildJsonPayload, renderResultPanel, renderResistanceCurveBody } from './results.js';
import { renderDockMarkup } from './result-dock.js';
import { readShare, encodeState, writeHashState } from '../application/share.js';
import { openShareImage } from './share-image.js';
import { damageSummary, describeSelection, makePin, renderCoverage, renderPin, renderSources, versions,
  isSingleNoCycle, skillOutputTrigger, isIndependentReference } from './workbench.js';
import { STATE_STORAGE_KEY as STORAGE_KEY } from '../data/versions.js';
import { rememberOperator } from './operator-recents.js';
import { automaticCounts } from '../mechanics/condition-inputs.js';
import { needsSkillTimeInput } from '../application/skill-output-status.js';
import { installCovenantPicker } from './covenant-picker.js';
import { installPanelFolds, syncPanelFolds, expandPanel } from './panel-folds.js';

const UI_STORAGE_KEY = 'sh-ark-damage:ui:v1';
const CURVE_STORAGE_KEY = 'sh-ark-damage:curve:v1';
const root = document.getElementById('app');

let state;
let ui;
let lastResult = null;
let pending = null;
let dataNotice = '';
let persistUpdated = false;
let dataVersionFallback = null;
let pin = null;
let toastTimer = null;
const UNDO_DOCK_AUTO_CLEAR_MS = 6000;
let undoDockTimer = null;
let undoDockTimerSeq = 0;
let undoDockDeadline = 0;
let undoDockTimeLeft = UNDO_DOCK_AUTO_CLEAR_MS;
let undoDockHold = false;
let undoDockHovering = false;
let undoDockFocused = false;

function defaultCurveLimits() {
  return { ...DEFAULT_CURVE_LIMITS };
}

function clampCurveLimit(key, value) {
  const bounds = CURVE_LIMIT_BOUNDS[key];
  if (!bounds || !Number.isFinite(value)) return null;
  return Math.min(bounds[1], Math.max(bounds[0], Math.round(value)));
}

function readCurveLimits() {
  const limits = defaultCurveLimits();
  try {
    const raw = localStorage.getItem(CURVE_STORAGE_KEY);
    const saved = JSON.parse(raw || 'null');
    if (saved && typeof saved === 'object') {
      for (const key of Object.keys(limits)) {
        const value = clampCurveLimit(key, Number(saved[key]));
        if (value !== null) limits[key] = value;
      }
    }
  } catch {
    /* localStorage 或旧值不可用：使用默认范围 */
  }
  return limits;
}

function persistCurveLimits() {
  try {
    localStorage.setItem(CURVE_STORAGE_KEY, JSON.stringify(ui.curve));
  } catch {
    /* ignore */
  }
}

function applyCurveLimit(el, { normalize = false } = {}) {
  if (!el || el.type !== 'number') return;
  const key = el.dataset.curveLimit;
  const fallback = ui.curve?.[key] ?? defaultCurveLimits()[key];
  if (el.value.trim() === '') {
    if (normalize) el.value = fallback;
    return;
  }
  const raw = parseNumberInput(el.value);
  const value = clampCurveLimit(key, raw);
  if (value === null) {
    if (normalize) el.value = fallback;
    return;
  }
  ui.curve = ui.curve ?? defaultCurveLimits();
  if (ui.curve[key] !== value) {
    ui.curve[key] = value;
    persistCurveLimits();
  }
  if (el.value !== String(value)) el.value = value;
  lastResult = recalc();
  const body = document.getElementById('resistance-curve-body');
  if (body && lastResult?.resistanceCurve) {
    body.innerHTML = renderResistanceCurveBody(lastResult.resistanceCurve);
  }
}

function defaultUi() {
  return {
    view: 'calc',
    experience: 'quick',
    formulaCategory: '全部',
    formulaQuery: '',
    undo: null,
    curve: defaultCurveLimits(),
  };
}

function readExperiencePreference() {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('ui');
    if (fromUrl === 'quick' || fromUrl === 'advanced') return fromUrl;
  } catch {
    /* ignore */
  }
  try {
    const saved = localStorage.getItem(UI_STORAGE_KEY);
    if (saved === 'quick' || saved === 'advanced') return saved;
  } catch {
    /* localStorage 不可用：默认快速计算 */
  }
  return 'quick';
}

function syncExperienceInUrl(experience) {
  try {
    const url = new URL(window.location.href);
    if (experience === 'advanced') url.searchParams.set('ui', 'advanced');
    else url.searchParams.delete('ui');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* ignore */
  }
}

function persistExperience(experience) {
  try {
    localStorage.setItem(UI_STORAGE_KEY, experience);
  } catch {
    /* 忽略 */
  }
  syncExperienceInUrl(experience);
}

// ---------------------------------------------------------------------------
// state & persistence
// ---------------------------------------------------------------------------

function loadLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return readShare(`#cfg=${raw}`);
  } catch {
    return { error: '浏览器本地存储不可用' };
  }
  return null;
}

function autoUpdateNotice(stateNotice = '') {
  const parts = [];
  if (stateNotice) parts.push(stateNotice);
  const fallback = dataVersionFallback;
  if (fallback?.from && fallback?.to && !stateNotice.includes(String(fallback.from))) {
    parts.push(`数据版本 ${fallback.from} 已不可用，已改用当前版本 ${fallback.to}。`);
  }
  return parts.length ? `已自动按当前版本重算：${parts.join(' ')}` : '';
}

function cleanupRequestedDataParam() {
  if (!dataVersionFallback) return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('data')) {
      url.searchParams.delete('data');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    /* ignore */
  }
}

function loadInitialState() {
  const local = loadLocal();
  const share = readShare();
  const saved = local?.state ?? createInitialState();
  const same = Boolean(share?.state && local?.state && encodeState(share.state) === encodeState(saved));
  if (share) {
    if (share.state && same) {
      dataNotice = autoUpdateNotice(share.notice || local?.notice || '');
      persistUpdated = persistUpdated || Boolean(dataNotice);
      pending = null;
      return share.state;
    }
    pending = share;
    dataNotice = local?.state && local.notice ? autoUpdateNotice(local.notice) : '';
    return saved;
  }
  if (local?.state) {
    dataNotice = autoUpdateNotice(local.notice || '');
    persistUpdated = persistUpdated || Boolean(dataNotice);
    pending = null;
    return local.state;
  }
  if (local) {
    const fallbackText = dataVersionFallback?.from ? `数据版本 ${dataVersionFallback.from} 已不可用。` : '';
    const reason = local.error ? String(local.error).replace(/[。.!！]+$/, '') : '';
    dataNotice = `${fallbackText}本地保存的配置无法还原${reason ? `：${reason}` : ''}。已改用初始配置。`;
    persistUpdated = true;
    pending = null;
    return createInitialState();
  }
  dataNotice = autoUpdateNotice('');
  pending = null;
  return saved;
}

function renderPending() {
  const details = pending.state ? describeSelection(pending.state) : '无法还原配置';
  return `<main class="page"><section class="card lab-pending"><span class="eyebrow">配置确认</span><h2>${esc(details)}</h2>
    <p>${esc(pending.error || pending.notice || '收到一份分享配置。采用后会替换当前配置，之后可以撤销。')}</p>
    ${pending.state?.manualModel ? '<p>这份配置按手动假设计算，结果作为假设条件下的伤害参考；技能行为限制按常规计算处理。</p>' : ''}
    <div class="lab-buttons">${pending.state ? '<button class="btn btn-primary" data-action="accept-share">采用并按当前版本计算</button>' : ''}
    <button class="btn btn-ghost" data-action="ignore-share">暂不采用，返回计算台</button></div></section></main>`;
}

function calculationState() {
  return ui.experience === 'quick' ? automaticCounts(state) : state;
}

function shareLink() {
  const url = new URL(window.location.pathname, window.location.origin);
  if (ui.experience === 'advanced') url.searchParams.set('ui', 'advanced');
  url.hash = `cfg=${encodeState(calculationState())}`;
  return url.href;
}

function persist() {
  if (pending) return;
  try {
    localStorage.setItem(STORAGE_KEY, encodeState(state));
  } catch {
    /* 忽略：不影响计算 */
  }
  writeHashState(state);
}

function stopUndoDockTimer() {
  if (undoDockTimer != null) clearTimeout(undoDockTimer);
  undoDockTimerSeq += 1;
  undoDockTimer = null;
  undoDockDeadline = 0;
}

function scheduleUndoDockTimeout() {
  stopUndoDockTimer();
  if (!ui?.undo || undoDockHold) return;
  if (undoDockTimeLeft <= 0) {
    clearUndo();
    return;
  }
  const seq = undoDockTimerSeq;
  undoDockDeadline = Date.now() + undoDockTimeLeft;
  undoDockTimer = setTimeout(() => {
    if (seq !== undoDockTimerSeq) return;
    undoDockTimer = null;
    undoDockTimeLeft = 0;
    clearUndo();
  }, undoDockTimeLeft);
}

function resetUndoDockTimer() {
  stopUndoDockTimer();
  undoDockHold = false;
  undoDockHovering = false;
  undoDockFocused = false;
  undoDockTimeLeft = UNDO_DOCK_AUTO_CLEAR_MS;
  scheduleUndoDockTimeout();
}

function pauseUndoDockTimer() {
  if (!ui?.undo || undoDockHold) return;
  undoDockHold = true;
  if (undoDockTimer == null) return;
  clearTimeout(undoDockTimer);
  undoDockTimer = null;
  undoDockTimerSeq += 1;
  undoDockTimeLeft = Math.max(0, undoDockDeadline - Date.now());
}

function resumeUndoDockTimer() {
  if (!ui?.undo) return;
  undoDockHold = false;
  scheduleUndoDockTimeout();
}

function setUndoDockHold(kind, active) {
  if (kind === 'hover') undoDockHovering = active;
  else undoDockFocused = active;
  const hold = undoDockHovering || undoDockFocused;
  if (hold === undoDockHold) return;
  if (hold) pauseUndoDockTimer();
  else resumeUndoDockTimer();
}

function bindUndoDock() {
  const dock = document.getElementById('undo-dock');
  if (!dock) return;
  if (undoDockHold) {
    undoDockHovering = false;
    undoDockFocused = false;
    resumeUndoDockTimer();
  }
  dock.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch') setUndoDockHold('hover', true);
  });
  dock.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'touch') setUndoDockHold('hover', false);
  });
  dock.addEventListener('focusin', () => setUndoDockHold('focus', true));
  dock.addEventListener('focusout', (event) => {
    if (!dock.contains(event.relatedTarget)) setUndoDockHold('focus', false);
  });
}

function rememberUndo(label) {
  ui.undo = { state: cloneState(state), label };
  resetUndoDockTimer();
}

function clearUndo() {
  stopUndoDockTimer();
  undoDockTimeLeft = UNDO_DOCK_AUTO_CLEAR_MS;
  undoDockHold = false;
  undoDockHovering = false;
  undoDockFocused = false;
  if (!ui.undo) return;
  ui.undo = null;
  document.getElementById('undo-dock')?.remove();
}

function parseNumberInput(value) {
  if (typeof value !== 'string' || value.trim() === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function setDeep(object, path, value) {
  const keys = path.split('.');
  let target = object;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const key = /^\d+$/.test(keys[i]) ? Number(keys[i]) : keys[i];
    if (target == null || typeof target !== 'object') return false;
    target = target[key];
  }
  if (target == null || typeof target !== 'object') return false;
  const last = /^\d+$/.test(keys[keys.length - 1]) ? Number(keys[keys.length - 1]) : keys[keys.length - 1];
  target[last] = value;
  return true;
}

// ---------------------------------------------------------------------------
// result shell: detail dialog, pinned curve, compact dock
// ---------------------------------------------------------------------------

function isCompactViewport() {
  try {
    if (typeof window.matchMedia === 'function') return window.matchMedia('(max-width: 1060px)').matches;
  } catch {
    /* fall through */
  }
  return window.innerWidth <= 1060;
}

function hasResultDetail() {
  const resultRoot = document.getElementById('result-root');
  if (!resultRoot) return false;
  const dialog = resultRoot.querySelector('.ux-detail');
  const body = dialog?.querySelector('.ux-detail-body');
  return Boolean(dialog && body && body.childElementCount > 0);
}

function syncDock() {
  if (!root) return;
  const existing = [...root.querySelectorAll('.ux-dock')];
  const visible = isCompactViewport()
    && ui?.view === 'calc'
    && !pending
    && Boolean(lastResult?.ok)
    && hasResultDetail();
  if (!visible) {
    for (const el of existing) el.remove();
    return;
  }
  let html = '';
  try {
    html = renderDockMarkup(lastResult, state);
  } catch (error) {
    console.error(error);
    html = '';
  }
  if (!html) {
    for (const el of existing) el.remove();
    return;
  }
  const dialog = root.querySelector('.ux-detail');
  const dialogOpen = isDialogOpen(dialog);
  let dock = existing[0] ?? null;
  if (dock) {
    const holder = document.createElement('div');
    holder.innerHTML = html;
    const next = holder.firstElementChild;
    for (const extra of existing.slice(1)) extra.remove();
    if (next && dock.outerHTML !== next.outerHTML) {
      dock.replaceWith(next);
      dock = next;
    }
  } else {
    root.insertAdjacentHTML('beforeend', html);
    dock = root.querySelector('.ux-dock');
  }
  if (dock) {
    dock.hidden = dialogOpen;
    dock.style.display = dialogOpen ? 'none' : '';
  }
}

const {
  captureFocusState, restoreFocusState, captureDetailState, restoreDetailState,
  reconcileCurvePanel, openUxDetail, closeUxDetail, toggleCurvePin,
} = createResultDetail(root, syncDock);

// ---------------------------------------------------------------------------
// calculation & rendering
// ---------------------------------------------------------------------------

function recalc() {
  try {
    lastResult = calculate(calculationState(), {
      adapter: getAdapter(state.mode),
      manual: state.manualModel === true,
      withCurve: true,
      curveLimits: ui?.curve ?? defaultCurveLimits(),
    });
  } catch (error) {
    console.error(error);
    lastResult = {
      ok: false,
      error: error?.message ?? String(error),
      executions: [],
      modules: [],
      effects: [],
      warnings: [],
      notes: [],
    };
  }
  return lastResult;
}

function resultPayload(result, state) {
  const payload = buildJsonPayload(result, state);
  return { ...payload, skillOutput: result?.skillOutput ?? null };
}

function renderFatalError(result) {
  return `<section class="card error-card">${icon('warning', 22)}<div><h2>暂时无法计算</h2><p>${esc(result.error ?? '未知错误')}</p><p class="fineprint">可以先点右上角「重置」恢复初始配置；如果是从分享链接打开的，链接里的配置可能已损坏。</p></div></section>`;
}

function renderResultOrError(result) {
  const fixed = renderPin(pin, result);
  if (!result.ok && result.coverage) return `${fixed}<section class="card lab-pending"><span class="eyebrow">${esc(describeSelection(state))}</span>
    ${result.coverage.status === 'unsupported' && !result.coverage.invalid && !result.facts.subject ? `<h2>基础攻击力 ${esc(String(result.facts.baseAttack))}</h2><p>按满级满信赖、含潜能和模组的面板属性计算基础攻击力；命中伤害另按天赋、特性、技能和外部增益计算。</p>` : ''}${renderCoverage(result, state)}
    ${result.facts.subject?'':'<button class="btn btn-ghost small" data-action="manual-model">仅按手动假设计算</button>'}</section>`;
  if (!result.ok) return renderFatalError(result);
  const comparison = `<div class="ux-comparison">${fixed}${state.manualModel ? '<button type="button" class="btn btn-ghost small" data-action="manual-model">退出手动假设，恢复常规计算</button>' : ''}</div>`;
  return `<div class="ux-result">${renderResultPanel(result, calculationState(), getAdapter(state.mode))}${comparison}</div>`;
}

function renderHeader() {
  const tab = (view, label, iconName) =>
    `<button type="button" role="tab" class="tab ${ui.view === view ? 'is-active' : ''}" aria-selected="${ui.view === view}" data-action="set-view" data-view="${view}">${icon(iconName, 16)}<span>${label}</span></button>`;
  return `<header class="topbar">
    <div class="topbar-inner">
      <button type="button" class="brand" data-action="set-view" data-view="calc" aria-label="返回计算台">
        <span class="brand-mark">${icon('logo', 26)}</span>
        <span class="brand-text"><strong>鲨戈尔演算台</strong><small>sh-ark-damage</small></span>
      </button>
      <nav class="tabs" role="tablist" aria-label="主导航">
        ${tab('calc', '计算台', 'calculator')}
        ${tab('formulas', '公式手册', 'book')}
        ${tab('sources', '来源与致谢', 'info')}
      </nav>
      <div class="top-actions">
        <button type="button" class="btn btn-ghost btn-top" data-action="share" aria-label="复制配置链接" title="复制配置链接">${icon('share', 16)}<span>复制链接</span></button>
        <button type="button" class="btn btn-ghost btn-top" data-action="reset" aria-label="重置为初始配置" title="重置为初始配置">${icon('reset', 16)}<span>重置</span></button>
      </div>
    </div>
  </header>`;
}

function renderFooter() {
  return `<footer class="site-footer">
    <div class="footer-inner">
      <span>非官方玩家工具 · 与鹰角网络无关 · 干员、技能、模组与潜能数据来自 PRTS Wiki · 仅作理论计算</span>
      <span>数据 ${versions.datasetVersion} · 引擎 ${versions.engineVersion} · v${versions.appVersion} · 原创代码 MIT</span>
    </div>
  </footer>`;
}

function renderCalcHead(quick) {
  const expButton = (value, label, iconName) => `<button type="button" role="tab" class="exp-tab ${ui.experience === value ? 'is-active' : ''}" aria-selected="${ui.experience === value}" data-action="set-experience" data-experience="${value}">${icon(iconName, 15)}<span>${label}</span></button>`;
  return `<h1 class="sr-only">${quick ? '快速计算' : '高级配置'}</h1>
    <div class="experience-switch" role="tablist" aria-label="计算方式">
      ${expButton('quick', '快速计算', 'pulse')}
      ${expButton('advanced', '高级配置', 'calculator')}
    </div>`;
}

function renderCalcPage() {
  const adapter = getAdapter(state.mode);
  const result = recalc();
  const quick = ui.experience !== 'advanced';
  const migration = dataNotice
    ? `<div class="notice data-update-notice" role="status">${icon('info', 16)}<div>${esc(dataNotice)}</div><button type="button" class="chip-btn" data-action="dismiss-data-notice">知道了</button></div>`
    : '';
  return `<main class="page calc-page">
    ${renderCalcHead(quick)}
    ${migration}
    ${quick ? '' : `${renderModeBar(state, adapter)}${renderAdvancedNav(state, adapter)}`}
    <div class="workspace ${quick ? 'is-quick' : 'is-advanced'}">
      <div class="controls" id="controls-root">${quick ? renderQuickCard(calculationState(), adapter, result) : renderControls(state, adapter, ui)}</div>
      <div class="results" id="result-root" role="region" aria-label="计算结果" tabindex="-1">${renderResultOrError(result)}</div>
    </div>
    <div id="ux-curve-host"></div>
  </main>`;
}

function renderFormulaPage() {
  return `<main class="page calc-page">${renderFormulasView(ui)}</main>`;
}

function announceResult() {
  const region = document.getElementById('calc-announcer');
  if (!region) return;
  if (pending || ui.view !== 'calc' || !lastResult?.ok) {
    region.textContent = !pending && ui.view === 'calc' ? lastResult?.coverage?.reason || '' : '';
    return;
  }
  const m = lastResult.summary;
  const output = lastResult.skillOutput ?? null;
  if (output) {
    const label = output.label || (output.type === 'permanent' ? '永续' : '技能输出');
    if (isIndependentReference(lastResult, state)) {
      const note = output.note;
      region.textContent = `${lastResult.coverage?.label ?? ''}：${lastResult.operatorName ?? ''}，${lastResult.skillName ?? ''}，${label}，本体总伤/DPS 不适用。${note ? `${note}。` : ''}`;
      return;
    }
    const noCycle = isSingleNoCycle(output);
    const totalLabel = output.type === 'single' ? '本次伤害' : '总伤';
    const dpsLabel = output.dpsLabel || 'DPS';
    const pendingInput = needsSkillTimeInput(output);
    const pendingText = pendingInput ? '待输入' : '待补';
    const metric = output.type === 'permanent'
      ? (output.dps == null ? `${output.dpsLabel || '稳定 DPS'} 待补` : `${fmt(output.dps)} ${output.dpsLabel || '稳定 DPS'}`)
      : noCycle
        ? (output.totalDamage == null ? `${totalLabel}${pendingText}` : `${totalLabel} ${fmt(output.totalDamage)}`)
        : output.totalDamage == null
          ? `${totalLabel}${pendingText}${pendingInput ? `，${dpsLabel} ${pendingText}` : output.dps == null ? '' : `，${dpsLabel} ${fmt(output.dps)}`}`
          : `${totalLabel} ${fmt(output.totalDamage)}${output.dps == null ? `，${dpsLabel} ${pendingText}` : `，${dpsLabel} ${fmt(output.dps)}`}`;
    const note = output.note;
    const trigger = skillOutputTrigger(output);
    const triggerText = trigger
      ? `，独立触发 ${trigger.label} ${fmt(trigger.value)}（${fmt(trigger.count, 0)} ${trigger.unit}）` : '';
    region.textContent = `${lastResult.coverage?.label ?? ''}：${lastResult.operatorName ?? ''}，${lastResult.skillName ?? ''}，${label}，${metric}${triggerText}。${note ? `${note}。` : ''}`;
    return;
  }
  const { rows, hit, round, byRound } = damageSummary(lastResult);
  const headline = `${m.primary.label} ${fmt(m.primary.value)}`;
  const detail = rows.length ? `主伤单段 ${fmt(m.finalDamage)}，另有 ${rows.length - 1} 项附伤。${byRound ? '单次命中按主命中结算，按轮触发的附伤计入每轮合计。' : ''}` : '';
  region.textContent = `${lastResult.coverage?.label ?? ''}：${lastResult.operatorName ?? ''}，${lastResult.skillName ?? ''}，${headline}。${detail}`;
}

function renderAll({ keepScroll = true, restoreFocus = false } = {}) {
  const y = keepScroll ? window.scrollY : 0;
  const detailSnapshot = captureDetailState();
  const focusSnapshot = restoreFocus ? captureFocusState() : null;
    document.title = ui.view === 'formulas' ? '公式手册 · 鲨戈尔演算台' : '鲨戈尔演算台 · sh-ark-damage';
    if (ui.view === 'sources') document.title = '来源与致谢 · 鲨戈尔演算台';
  const page = pending ? renderPending() : ui.view === 'calc' ? renderCalcPage() : ui.view === 'sources' ? renderSources(state) : renderFormulaPage();
  root.innerHTML = `${pending ? '' : renderHeader()}${page}${renderFooter()}${!pending && ui.view === 'calc' ? renderUndoDock(ui) : ''}<div id="toast" class="toast" role="status" aria-live="polite"></div>`;
  bindUndoDock();
  syncPanelFolds(root);
  reconcileCurvePanel();
  if (!keepScroll) window.scrollTo(0, 0);
  else window.scrollTo(0, y);
  if (detailSnapshot) restoreDetailState(detailSnapshot);
  else restoreFocusState(focusSnapshot);
  syncDock();
  announceResult();
}

function updateResultsOnly() {
  if (ui.view !== 'calc') return;
  const y = window.scrollY;
  const detailSnapshot = captureDetailState();
  const focusSnapshot = captureFocusState();
  const result = recalc();
  const resultRoot = document.getElementById('result-root');
  if (resultRoot) resultRoot.innerHTML = renderResultOrError(result);
  if (ui.experience === 'quick') {
    const effective = document.getElementById('quick-effective');
    if (effective) effective.textContent = effectiveTarget(result);
    const status = document.getElementById('quick-status');
    if (status) {
      status.className = `quick-status${result.ok ? '' : ' is-pending'}`;
      status.textContent = result.ok ? '' : result.coverage?.label ?? '请检查选择';
    }
  }
  syncPanelFolds(root);
  reconcileCurvePanel();
  window.scrollTo(0, y);
  if (detailSnapshot) restoreDetailState(detailSnapshot);
  else restoreFocusState(focusSnapshot);
  syncDock();
  announceResult();
}

function afterValueEdit() {
  clearUndo();
  persist();
  updateResultsOnly();
}

function showToast(text, tone = 'ok') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.dataset.tone = tone;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2800);
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// event handlers
// ---------------------------------------------------------------------------

function switchMode(nextId) {
  if (!Object.prototype.hasOwnProperty.call(ADAPTERS, nextId)) return;
  const adapter = ADAPTERS[nextId];
  rememberUndo(`已切换模式：${adapter.name}`);
  state = setModeSelection(state, nextId);
  persist();
  renderAll({ restoreFocus: true });
  showToast(`已切换到「${adapter.name}」`);
}

function updateModeField(key, value) {
  const adapter = getAdapter(state.mode);
  const current = state.modeState[adapter.id];
  const next = { ...current, [key]: value };
  state.modeState[adapter.id] = adapter.afterFieldChange?.(next, key, value) ?? next;
}

function handleInput(event) {
  const el = event.target;
  if (!el || typeof el.matches !== 'function') return;

  if (el.matches('[data-formula-search]')) {
    ui.formulaQuery = el.value;
    const list = document.getElementById('formula-list');
    if (list) list.innerHTML = renderFormulaList(ui);
    return;
  }
  if (el.matches('[data-operator-input]')) {
    const container = el.closest('[data-operator-combobox]');
    if (!container) return;
    if (!container.classList.contains('is-open')) openOperatorCombobox(container, { clear: false });
    const options = container.querySelector('[data-operator-options]');
    if (options) {
      options.innerHTML = renderOperatorOptions(
        container.dataset.selectedOperator ?? '',
        el.value,
        container.dataset.prefix || 'quick',
      );
    }
    el.removeAttribute('aria-activedescendant');
    updateOperatorComboboxStatus(container);
    return;
  }
  if (el.matches('[data-mode-field]')) {
    if (el.tagName === 'SELECT' || el.type === 'checkbox') return;
    let raw = el.type === 'number' ? parseNumberInput(el.value) : el.value;
    if (raw === null) return;
    if (el.type === 'number') {
      if (el.min !== '') raw = Math.max(Number(el.min), raw);
      if (el.max !== '') raw = Math.min(Number(el.max), raw);
      if (el.step === '1') raw = Math.floor(raw);
      if (el.value && Number(el.value) !== raw) el.value = raw;
    }
    updateModeField(el.dataset.modeField, raw);
    afterValueEdit();
    return;
  }
  if (el.matches('[data-talent-input]')) {
    if (el.type !== 'checkbox') return;
    rememberUndo('已更改条件假设');
    state = setTalentInput(state, el.dataset.talentInput, el.checked);
    persist();
    renderAll({restoreFocus:true});
    return;
  }
  if (el.matches('[data-talent-number]')) {
    if (el.type !== 'number') return;
    let value = parseNumberInput(el.value);
    if (value === null) return;
    if (el.min !== '') value = Math.max(Number(el.min), value);
    if (el.max !== '') value = Math.min(Number(el.max), value);
    if (el.step === '1') value = Math.floor(value);
    const field = el.dataset.talentNumber.split(':').pop();
    const undoLabels = {
      explicitCount: '已更改触发次数',
      ammoSeconds: '已更改整匣实际耗时',
      durationSeconds: '已更改技能持续时长',
    };
    rememberUndo(undoLabels[field] ?? '已更改层数');
    state = setTalentInput(state, el.dataset.talentNumber, value);
    persist();
    renderAll({restoreFocus:true});
    return;
  }
  if (el.matches('[data-talent-select]')) {
    rememberUndo('已更改条件状态');
    state = setTalentInput(state, el.dataset.talentSelect, el.value);
    persist();
    renderAll({restoreFocus:true});
    return;
  }
  if (el.matches('[data-curve-limit]')) {
    applyCurveLimit(el);
    return;
  }
  if (el.matches('[data-mode-select]') || el.matches('[data-skill-select]')
    || el.matches('[data-skill-level-select]') || el.matches('[data-potential-select]') || el.matches('[data-module-select]')
    || el.matches('[data-module-stage-select]')) return;
  const path = el.dataset.bind;
  if (!path) return;
  if (el.tagName === 'SELECT' || el.type === 'checkbox') return;
  let value;
  if (el.type === 'number') {
    if(path==='skill.basisValue' && el.value==='') {
      setDeep(state,path,null);
      afterValueEdit();
      return;
    }
    value = parseNumberInput(el.value);
    if (value === null) return;
    if (path === 'enemy.defense' || path === 'enemy.resistance') {
      value = Math.max(0, Math.min(value, path === 'enemy.defense' ? 10000000 : 100));
      if (el.value && Number(el.value) !== value) el.value = value;
    }
  } else {
    value = el.value;
  }
  if (setDeep(state, path, value)) afterValueEdit();
}

function handleChange(event) {
  const el = event.target;
  if (!el || typeof el.matches !== 'function') return;

  if (el.matches('[data-curve-limit]')) {
    applyCurveLimit(el, { normalize: true });
    return;
  }
  if (el.matches('[data-talent-select]')) {
    rememberUndo('已更改条件状态');
    state = setTalentInput(state, el.dataset.talentSelect, el.value);
    persist();
    renderAll({ restoreFocus: true });
    return;
  }
  if (el.matches('[data-mode-select]')) {
    switchMode(el.value);
    return;
  }
  if (el.matches('[data-skill-select]')) {
    rememberUndo('已切换技能，保留可用等级');
    state = setSkillSelection(state, el.value);
    delete state.manualModel;
    persist();
    renderAll({ restoreFocus: true });
    return;
  }
  if (el.matches('[data-skill-level-select]')) {
    rememberUndo('已切换技能等级');
    state = setSkillLevelSelection(state, Number(el.value));
    delete state.manualModel;
    persist();
    renderAll({ restoreFocus: true });
    return;
  }
  if (el.matches('[data-potential-select]')) {
    rememberUndo('已更改潜能');
    state = setPotentialSelection(state, Number(el.value));
    persist();
    renderAll({ restoreFocus: true });
    return;
  }
  if (el.matches('[data-module-select]')) {
    rememberUndo('已切换模组，模组等级已重置');
    state = setModuleSelection(state, el.value);
    persist();
    renderAll({ restoreFocus: true });
    return;
  }
  if (el.matches('[data-module-stage-select]')) {
    rememberUndo('已更改模组等级');
    state = setModuleStageSelection(state, Number(el.value));
    persist();
    renderAll({ restoreFocus: true });
    return;
  }
  if (el.matches('[data-mode-field]')) {
    if (el.tagName === 'INPUT' && (el.type === 'number' || el.type === 'text')) return;
    const key = el.dataset.modeField;
    const value = el.type === 'checkbox' ? el.checked : el.value;
    rememberUndo('已更改模式参数');
    updateModeField(key, value);
    persist();
    renderAll({ restoreFocus: true });
    return;
  }
  if (el.matches('[data-bind]')) {
    if (el.tagName === 'INPUT' && (el.type === 'number' || el.type === 'text')) return;
    if (el.tagName === 'TEXTAREA') return;
    const path = el.dataset.bind;
    const value = el.type === 'checkbox' ? el.checked : el.value;
    const previousState = cloneState(state);
    if (setDeep(state, path, value)) {
      ui.undo = { state: previousState, label: '已更改设置' };
      resetUndoDockTimer();
      persist();
      renderAll({ restoreFocus: true });
    }
  }
}

function handleFocusIn(event) {
  const el = event.target;
  if (el?.matches?.('[data-operator-input]')) el.select();
}

function handleKeyDown(event) {
  const el = event.target;
  if (!el?.matches?.('[data-operator-input]')) return;
  const container = el.closest('[data-operator-combobox]');
  if (!container) return;
  const open = container.classList.contains('is-open');

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!open) openOperatorCombobox(container, { clear: true });
    moveOperatorActive(container, event.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    if (!open) {
      openOperatorCombobox(container, { clear: true });
      return;
    }
    const active = container.querySelector('.operator-option.is-active');
    if (active) active.click();
    return;
  }
  if (event.key === 'Escape' && open) {
    event.preventDefault();
    closeOperatorCombobox(container);
    return;
  }
  if (event.key === 'Tab' && open) closeOperatorCombobox(container);
}

function handleDocumentKeyDown(event) {
  if (event.key !== 'Escape') return;
  const dialog = root.querySelector('.ux-detail');
  if (!isDialogOpen(dialog)) return;
  event.preventDefault();
  closeUxDetail();
}

function handleDocumentClick(event) {
  document.querySelectorAll('[data-operator-combobox].is-open').forEach((container) => {
    if (!container.contains(event.target)) closeOperatorCombobox(container);
  });
}

function templateRowFromButton(button) {
  const index = button.dataset.templateIndex;
  if (index !== undefined) {
    const template = BUFF_TEMPLATES[Number(index)];
    if (!template) return null;
    return {
      id: newId('fx'), enabled: true, label: template.label, type: template.type, value: template.value,
      ...(template.groupKey ? { groupKey: template.groupKey } : {}),
    };
  }
  return { id: newId('fx'), enabled: true, label: '自定义增益', type: 'atkPct', value: BUFF_TYPES.atkPct.defaultValue };
}

async function handleAction(action, target) {
  switch (action) {
    case 'set-view': {
      const view = ['sources', 'formulas'].includes(target.dataset.view) ? target.dataset.view : 'calc';
      if (ui.view === view) return;
      ui.view = view;
      syncViewInUrl(view);
      persist();
      renderAll({ keepScroll: false });
      return;
    }
    case 'dismiss-data-notice': {
      dataNotice = '';
      renderAll();
      return;
    }
    case 'set-experience': {
      const experience = target.dataset.experience === 'advanced' ? 'advanced' : 'quick';
      if (ui.experience === experience) return;
      ui.experience = experience;
      persistExperience(experience);
      renderAll({ keepScroll: false });
      showToast(experience === 'quick' ? '已切换到快速计算' : '已切换到高级配置');
      return;
    }
    case 'scroll-results': {
      const result = document.getElementById('result-root');
      if (!result) return;
      result.focus({ preventScroll: true });
      result.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    case 'scroll-section': {
      const section = document.getElementById(target.dataset.target ?? '');
      if (!section) return;
      expandPanel(section);
      section.setAttribute('tabindex', '-1');
      section.focus({ preventScroll: true });
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    case 'ux-details': {
      openUxDetail(target);
      return;
    }
    case 'ux-close': {
      closeUxDetail();
      return;
    }
    case 'ux-curve': {
      toggleCurvePin();
      return;
    }
    case 'ux-detail-jump': {
      const dialog = root.querySelector('.ux-detail');
      if (!isDialogOpen(dialog)) return;
      const body = dialog.querySelector('.ux-detail-body');
      const sectionId = target.dataset.uxSection;
      if (!body || !sectionId) return;
      const section = [...dialog.querySelectorAll('[id]')].find((el) => el.id === sectionId);
      if (!section) return;
      if (section.matches('details')) section.open = true;
      else if (section.matches('.json-card')) { const details = section.querySelector(':scope > details'); if (details) details.open = true; }
      if (!section.hasAttribute('tabindex')) section.setAttribute('tabindex', '-1');
      section.focus({ preventScroll: true });
      const offset = section.getBoundingClientRect().top - body.getBoundingClientRect().top;
      body.scrollTop += offset;
      return;
    }
    case 'undo-state': {
      if (!ui.undo) return;
      state = ui.undo.state;
      ui.undo = null;
      stopUndoDockTimer();
      undoDockTimeLeft = UNDO_DOCK_AUTO_CLEAR_MS;
      undoDockHold = false;
      undoDockHovering = false;
      undoDockFocused = false;
      persist();
      renderAll();
      const prefix = ui.experience === 'advanced' ? 'advanced' : 'quick';
      document.getElementById(`${prefix}-operator-input`)?.focus({ preventScroll: true });
      showToast('已撤销上一步，恢复之前的配置');
      return;
    }
    case 'dismiss-undo': {
      clearUndo();
      return;
    }
    case 'toggle-operator': {
      const prefix = target.dataset.prefix === 'advanced' ? 'advanced' : 'quick';
      const container = document.getElementById(`${prefix}-operator-combobox`);
      if (!container) return;
      if (container.classList.contains('is-open')) closeOperatorCombobox(container);
      else openOperatorCombobox(container, { clear: true, focus: true });
      return;
    }
    case 'choose-operator': {
      const operator = getOperatorById(target.dataset.operatorId);
      if (!operator) return;
      if (operator.id === state.operator?.id) {
        const container = target.closest('[data-operator-combobox]');
        closeOperatorCombobox(container);
        container?.querySelector('[data-operator-input]')?.focus({ preventScroll: true });
        return;
      }
      rememberUndo('已切换干员，相关选择已更新');
      state = setOperatorSelection(state, operator.id);
      delete state.manualModel;
      rememberOperator(operator.id);
      persist();
      renderAll();
      const prefix = ui.experience === 'advanced' ? 'advanced' : 'quick';
      document.getElementById(`${prefix}-operator-input`)?.focus({ preventScroll: true });
      return;
    }
    case 'set-measure': {
      const next = target.dataset.value === 'hit' ? 'hit' : 'window';
      rememberUndo('已切换计算方式');
      state.skill.measure = next;
      persist();
      renderAll();
      return;
    }
    case 'add-effect': {
      if (!Array.isArray(state.offense.effects)) state.offense.effects = [];
      if (state.offense.effects.length >= 30) {
        showToast('最多添加 30 条增益', 'error');
        return;
      }
      const row = templateRowFromButton(target);
      if (!row) return;
      rememberUndo('已添加一条增益');
      state.offense.effects.push(row);
      persist();
      renderAll();
      return;
    }
    case 'remove-effect': {
      const id = target.dataset.id;
      rememberUndo('已删除一条增益');
      state.offense.effects = state.offense.effects.filter((row) => row.id !== id);
      persist();
      renderAll();
      return;
    }
    case 'add-fragile': {
      if (!Array.isArray(state.enemy.fragile)) state.enemy.fragile = [];
      if (state.enemy.fragile.length >= 30) {
        showToast('最多添加 30 条脆弱效果', 'error');
        return;
      }
      rememberUndo('已添加一条脆弱');
      state.enemy.fragile.push({ id: newId('fragile'), enabled: true, label: '脆弱', scope: 'all', value: 20 });
      persist();
      renderAll();
      return;
    }
    case 'remove-fragile': {
      const id = target.dataset.id;
      rememberUndo('已删除一条脆弱');
      state.enemy.fragile = state.enemy.fragile.filter((row) => row.id !== id);
      persist();
      renderAll();
      return;
    }
    case 'accept-share':
    case 'ignore-share': {
      if (action === 'accept-share' && pending?.state) {
        rememberUndo('已采用这份配置');
        state = pending.state;
        dataNotice = '';
        pending = null;
        persist();
      } else {
        pending = null;
        history.replaceState(null, '', location.pathname + location.search);
      }
      renderAll();
      return;
    }
    case 'mode-button': {
      rememberUndo('已更新模式配置');
      updateModeField(target.dataset.key, true);
      persist();
      renderAll();
      return;
    }
    case 'manual-model': {
      rememberUndo('已切换手动假设');
      if (state.manualModel) delete state.manualModel;
      else {
        state.manualModel = true;
        ui.experience = 'advanced';
        persistExperience(ui.experience);
      }
      persist();
      renderAll();
      return;
    }
    case 'restore-target': {
      rememberUndo('已恢复本地目标设置');
      state.moduleOverrides.enemy = null;
      state.enemy.enabled = true;
      persist();
      renderAll();
      return;
    }
    case 'pin':
    case 'unpin':
    case 'restore-pin': {
      if (action === 'pin' && lastResult?.ok) pin = makePin(calculationState(), lastResult, getAdapter(state.mode));
      if (action === 'unpin') pin = null;
      if (action === 'restore-pin' && pin) {
        rememberUndo('已恢复固定配置');
        state = cloneState(pin.state);
        persist();
      }
      renderAll();
      return;
    }
    case 'enemy-preset': {
      const def = Number(target.dataset.def);
      const res = target.dataset.res === 'keep' ? state.enemy.resistance : Number(target.dataset.res);
      if (!Number.isFinite(def) || !Number.isFinite(res)) return;
      rememberUndo('已应用目标预设');
      state.enemy.defense = def;
      state.enemy.resistance = res;
      persist();
      renderAll();
      return;
    }
    case 'curve-limit-current': {
      const curve = lastResult?.resistanceCurve;
      if (!curve || curve.currentInRange || curve.currentX <= 0 || curve.currentX > curve.maxAllowed) return;
      const value = clampCurveLimit(curve.maxKey, curve.currentX);
      if (value === null) return;
      ui.curve = ui.curve ?? defaultCurveLimits();
      ui.curve[curve.maxKey] = value;
      persistCurveLimits();
      lastResult = recalc();
      const input = document.getElementById('resistance-limit-input');
      if (input) input.value = String(value);
      const body = document.getElementById('resistance-curve-body');
      if (body && lastResult?.resistanceCurve) body.innerHTML = renderResistanceCurveBody(lastResult.resistanceCurve);
      return;
    }
    case 'share-image': {
      if (!lastResult?.ok) return;
      try {
        await openShareImage({ state: calculationState(), result: lastResult, adapter: getAdapter(state.mode), url: shareLink(), versions });
      } catch { showToast('图片生成失败，可以改为复制链接', 'error'); }
      return;
    }
    case 'share': {
      const url = shareLink();
      const ok = await copyText(url);
      if (ok) showToast('分享链接已复制');
      else window.prompt('无法自动复制，请手动复制这个分享链接：', url);
      return;
    }
    case 'reset': {
      if (!window.confirm('恢复默认配置？重置后可撤销。')) return;
      const previousState = cloneState(state);
      const view = ui.view;
      const experience = ui.experience;
      const nextUi = defaultUi();
      nextUi.view = view;
      nextUi.experience = experience;
      nextUi.curve = { ...(ui.curve ?? defaultCurveLimits()) };
      nextUi.undo = { state: previousState, label: '已重置为初始配置' };
      ui = nextUi;
      resetUndoDockTimer();
      state = createInitialState();
      persist();
      renderAll({ keepScroll: false });
      showToast('已恢复默认配置');
      return;
    }
    case 'formula-category': {
      ui.formulaCategory = target.dataset.category || '全部';
      renderAll();
      return;
    }
    case 'clear-module-override': {
      const moduleId = target.dataset.module;
      if (!isReplaceableModule(moduleId)) return;
      rememberUndo('已恢复本地设置');
      state.moduleOverrides[moduleId] = null;
      persist();
      renderAll();
      showToast(`已恢复「${replaceableModuleMeta(moduleId)?.label ?? moduleId}」模块的本地设置`);
      return;
    }
    case 'download-json': {
      if (!lastResult?.ok) return;
      const file = new Blob([JSON.stringify(resultPayload(lastResult, calculationState()), null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.download = `ark-lab-${state.operator.id}-${versions.datasetVersion}.json`;
      a.href = URL.createObjectURL(file);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      return;
    }
    case 'copy-json': {
      if (!lastResult?.ok) return;
      const ok = await copyText(JSON.stringify(resultPayload(lastResult, calculationState()), null, 2));
      showToast(ok ? '结果 JSON 已复制' : '复制失败，请检查浏览器的剪贴板权限', ok ? 'ok' : 'error');
      return;
    }
    default:
      return;
  }
}

async function onClick(event) {
  const searchShell = event.target?.closest?.('.operator-search-shell');
  const operatorInput = searchShell?.querySelector?.('[data-operator-input]');
  if (operatorInput) {
    const container = operatorInput.closest('[data-operator-combobox]');
    if (container && !container.classList.contains('is-open')) {
      openOperatorCombobox(container, { clear: true });
    }
    operatorInput.focus({ preventScroll: true });
    return;
  }
  const target = event.target?.closest?.('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (!action) return;
  await handleAction(action, target);
}

function onHashChange() {
  const hash = window.location.hash;
  const requested = hash.startsWith('#cfg=') ? datasetVersionFromToken(hash.slice(5)) : null;
  if (requested && requested !== getActiveDatasetVersion()) {
    window.location.reload();
    return;
  }
  pending = readShare();
  renderAll();
}

function syncViewInUrl(view) {
  try {
    const url = new URL(window.location.href);
    if (view !== 'calc') url.searchParams.set('view', view);
    else url.searchParams.delete('view');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// init
// ---------------------------------------------------------------------------

function init() {
  state = loadInitialState();
  ui = defaultUi();
  ui.experience = readExperiencePreference();
  ui.curve = readCurveLimits();
  syncExperienceInUrl(ui.experience);
  cleanupRequestedDataParam();
  if (persistUpdated) {
    persistUpdated = false;
    persist();
  }
  try {
    const view = new URLSearchParams(window.location.search).get('view');
    if (['formulas', 'sources'].includes(view)) ui.view = view;
  } catch {
    /* ignore */
  }
  installCovenantPicker(root);
  installPanelFolds(root);
  renderAll({ keepScroll: false });
  root.addEventListener('input', handleInput);
  root.addEventListener('change', handleChange);
  root.addEventListener('focusin', handleFocusIn);
  root.addEventListener('keydown', handleKeyDown);
  root.addEventListener('click', (event) => {
    void onClick(event);
  });
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleDocumentKeyDown);
  window.addEventListener('resize', syncDock);
  window.addEventListener('hashchange', onHashChange);
}

function renderDataLoadError(error) {
  const message = error instanceof Error ? error.message : String(error);
  root.innerHTML = `<main class="page"><section class="card"><span class="eyebrow">数据加载</span>
    <h2>数据加载失败</h2><p>${esc(message)}</p>
    <p>请刷新页面重试；当前配置不会被清空。</p></section></main>`;
}

async function bootstrap() {
  dataVersionFallback = null;
  try {
    let stored = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch { /* ignore */ }
    const requested = requestedDataVersion({
      hash: window.location.hash, search: window.location.search, stored,
    });
    if (!getActiveDatasetVersion() || (requested && requested !== getActiveDatasetVersion())) {
      const loaded = await loadDataVersion(requested, { fallbackToDefault: true });
      if (loaded.fallback) dataVersionFallback = { from: loaded.fallbackFrom, to: loaded.version };
    }
  } catch (error) {
    renderDataLoadError(error);
    console.error(error);
    return;
  }
  init();
}

void bootstrap();
