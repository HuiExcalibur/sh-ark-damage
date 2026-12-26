export function isDialogOpen(dialog) {
  return Boolean(dialog && (dialog.open || dialog.hasAttribute('open')));
}

export function createResultDetail(root, syncDock) {
  let curvePinned = false;
  let detailReturnFocus = null;
  let detailReturnScroll = null;

  function elementDescriptor(el) {
    if (!el || el === document.body || el === document.documentElement) return null;
    const descriptor = {};
    if (el.id) descriptor.id = el.id;
    if (typeof el.matches !== 'function') return Object.keys(descriptor).length ? descriptor : null;
    if (el.matches('[data-action]')) {
      descriptor.action = el.dataset.action;
      if (el.dataset.value != null) descriptor.value = el.dataset.value;
      if (el.dataset.experience != null) descriptor.experience = el.dataset.experience;
      if (el.dataset.view != null) descriptor.view = el.dataset.view;
    }
    if (el.matches('[data-curve-limit]')) descriptor.curveLimit = el.dataset.curveLimit;
    if (el.matches('[data-bind]')) descriptor.bind = el.dataset.bind;
    if (el.matches('[data-mode-field]')) descriptor.modeField = el.dataset.modeField;
    if (el.matches('[data-talent-number]')) descriptor.talentNumber = el.dataset.talentNumber;
    if (el.matches('[data-covenant-input]')) descriptor.covenantInput = true;
    if (el.matches('.ux-dock')) descriptor.dock = true;
    return Object.keys(descriptor).length ? descriptor : null;
  }

  function resolveFocusTarget(descriptor) {
    if (!descriptor) return null;
    if (descriptor.id) {
      const byId = document.getElementById(descriptor.id);
      if (byId) return byId;
    }
    if (descriptor.action) {
      if (descriptor.dock) {
        const dock = root.querySelector('.ux-dock');
        if (dock) return dock;
      }
      const candidates = [...root.querySelectorAll('[data-action]')].filter((el) => {
        if (el.dataset.action !== descriptor.action) return false;
        if (descriptor.value != null && el.dataset.value !== descriptor.value) return false;
        if (descriptor.experience != null && el.dataset.experience !== descriptor.experience) return false;
        if (descriptor.view != null && el.dataset.view !== descriptor.view) return false;
        return true;
      });
      if (candidates.length) return candidates[0];
    }
    if (descriptor.curveLimit != null) {
      return [...root.querySelectorAll('[data-curve-limit]')]
        .find((el) => el.dataset.curveLimit === descriptor.curveLimit) ?? null;
    }
    if (descriptor.bind != null) {
      return [...root.querySelectorAll('[data-bind]')]
        .find((el) => el.dataset.bind === descriptor.bind) ?? null;
    }
    if (descriptor.modeField != null) {
      return [...root.querySelectorAll('[data-mode-field]')]
        .find((el) => el.dataset.modeField === descriptor.modeField) ?? null;
    }
    if (descriptor.talentNumber != null) {
      return [...root.querySelectorAll('[data-talent-number]')]
        .find((el) => el.dataset.talentNumber === descriptor.talentNumber) ?? null;
    }
    if (descriptor.covenantInput) return root.querySelector('[data-covenant-input]');
    return null;
  }

  function snapshotFocusOf(el) {
    if (!el || el === document.body || el === document.documentElement) return null;
    const descriptor = elementDescriptor(el);
    if (!descriptor) return null;
    return {
      el,
      descriptor,
      selectionStart: typeof el.selectionStart === 'number' ? el.selectionStart : null,
      selectionEnd: typeof el.selectionEnd === 'number' ? el.selectionEnd : null,
    };
  }

  function captureFocusState() {
    return snapshotFocusOf(document.activeElement);
  }

  function restoreFocusState(snapshot) {
    if (!snapshot) return;
    const target = snapshot.el && snapshot.el.isConnected
      ? snapshot.el
      : resolveFocusTarget(snapshot.descriptor);
    if (!target) return;
    if (document.activeElement !== target) target.focus({ preventScroll: true });
    if (snapshot.selectionStart != null && typeof target.setSelectionRange === 'function') {
      try {
        target.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd ?? snapshot.selectionStart);
      } catch {
        /* number 输入不支持选区 */
      }
    }
  }

  function captureDetailState() {
    const dialog = root.querySelector('.ux-detail');
    if (!isDialogOpen(dialog)) return null;
    const body = dialog.querySelector('.ux-detail-body');
    return {
      scrollTop: body ? body.scrollTop : dialog.scrollTop,
      focus: captureFocusState(),
    };
  }

  function bindDetailDialog(dialog) {
    if (!dialog || dialog.dataset.uxDetailBound === '1') return;
    dialog.dataset.uxDetailBound = '1';
    dialog.addEventListener('close', () => finalizeDetailClose(dialog));
  }

  function focusDialogInitial(dialog) {
    const target = dialog.querySelector('[data-action="ux-close"]') ?? dialog;
    if (target === dialog && !dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }

  function showDetailDialog(dialog, { focus = true } = {}) {
    if (!dialog) return;
    bindDetailDialog(dialog);
    dialog.removeAttribute('data-ux-closed');
    dialog.classList.add('is-open');
    if (!isDialogOpen(dialog)) {
      if (typeof dialog.showModal === 'function') {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      } else {
        dialog.setAttribute('open', '');
      }
    }
    if (focus) focusDialogInitial(dialog);
  }

  function finalizeDetailClose(dialog) {
    if (!dialog || dialog.dataset.uxClosed === '1') return;
    dialog.dataset.uxClosed = '1';
    dialog.classList.remove('is-open');
    const focus = detailReturnFocus;
    const scroll = detailReturnScroll;
    detailReturnFocus = null;
    detailReturnScroll = null;
    syncDock();
    if (focus) {
      restoreFocusState(focus);
      if (document.activeElement === document.body) {
        root.querySelector('[data-action="ux-details"]')?.focus({ preventScroll: true });
      }
    }
    if (Number.isFinite(scroll)) window.scrollTo(0, scroll);
  }

  function openUxDetail(opener) {
    const dialog = root.querySelector('.ux-detail');
    if (!dialog || isDialogOpen(dialog)) return;
    const openerEl = opener && opener.isConnected ? opener : document.activeElement;
    detailReturnFocus = snapshotFocusOf(openerEl) ?? snapshotFocusOf(document.activeElement);
    detailReturnScroll = window.scrollY;
    showDetailDialog(dialog);
    syncDock();
  }

  function closeUxDetail() {
    const dialog = root.querySelector('.ux-detail');
    if (!dialog || !isDialogOpen(dialog)) return;
    if (typeof dialog.close === 'function') {
      try {
        dialog.close();
      } catch {
        dialog.removeAttribute('open');
      }
    } else {
      dialog.removeAttribute('open');
    }
    if (!isDialogOpen(dialog)) finalizeDetailClose(dialog);
  }

  function restoreDetailState(snapshot) {
    if (!snapshot) return;
    const dialog = root.querySelector('.ux-detail');
    if (!dialog) {
      detailReturnFocus = null;
      detailReturnScroll = null;
      return;
    }
    showDetailDialog(dialog, { focus: false });
    const body = dialog.querySelector('.ux-detail-body');
    if (body) body.scrollTop = snapshot.scrollTop;
    dialog.scrollTop = snapshot.scrollTop;
    const focusTarget = snapshot.focus ? resolveFocusTarget(snapshot.focus.descriptor) : null;
    if (focusTarget && dialog.contains(focusTarget)) {
      if (document.activeElement !== focusTarget) focusTarget.focus({ preventScroll: true });
      if (snapshot.focus.selectionStart != null && typeof focusTarget.setSelectionRange === 'function') {
        try {
          focusTarget.setSelectionRange(snapshot.focus.selectionStart, snapshot.focus.selectionEnd ?? snapshot.focus.selectionStart);
        } catch {
          /* number 输入不支持选区 */
        }
      }
    } else {
      focusDialogInitial(dialog);
    }
    syncDock();
  }

  function syncCurveButton(card) {
    card?.classList.toggle('is-pinned', curvePinned);
    const button = card?.querySelector('[data-action="ux-curve"]');
    if (!button) return;
    const label = curvePinned ? '取消固定' : '固定曲线';
    button.setAttribute('aria-pressed', String(curvePinned));
    button.setAttribute('aria-label', curvePinned ? '取消固定曲线' : '固定曲线');
    button.setAttribute('title', curvePinned ? '取消固定曲线' : '固定曲线');
    const labelNode = button.querySelector('[data-ux-curve-label], .ux-curve-label')
      ?? [...button.querySelectorAll('span')]
        .find((node) => !node.querySelector('svg') && /固定|曲线/.test(node.textContent ?? ''));
    if (labelNode) {
      labelNode.textContent = label;
      return;
    }
    const svg = button.querySelector('svg');
    if (svg) {
      [...button.childNodes].forEach((node) => {
        if (node.nodeType === 3) node.remove();
      });
      svg.after(document.createTextNode(label));
      return;
    }
    button.textContent = label;
  }

  function reconcileCurvePanel() {
    const host = document.getElementById('ux-curve-host');
    const dialog = root.querySelector('.ux-detail');
    const body = dialog?.querySelector('.ux-detail-body');
    if (dialog) bindDetailDialog(dialog);
    if (!host) return;
    const dialogCard = dialog?.querySelector('[id="resistance-curve-card"]') ?? null;
    for (const extra of root.querySelectorAll('[id="resistance-curve-card"]')) {
      if (extra !== dialogCard) extra.remove();
    }
    if (!dialogCard) {
      host.replaceChildren();
      return;
    }
    if (curvePinned) {
      if (!host.contains(dialogCard)) host.replaceChildren(dialogCard);
    } else if (host.contains(dialogCard)) {
      if (body) body.appendChild(dialogCard);
      else host.replaceChildren();
    }
    syncCurveButton(dialogCard);
  }

  function toggleCurvePin() {
    const host = document.getElementById('ux-curve-host');
    const dialog = root.querySelector('.ux-detail');
    const body = dialog?.querySelector('.ux-detail-body');
    const card = root.querySelector('[id="resistance-curve-card"]');
    if (!card) return;
    if (!curvePinned) {
      if (!host) return;
      curvePinned = true;
      host.replaceChildren(card);
      syncCurveButton(card);
      closeUxDetail();
      syncDock();
      return;
    }
    curvePinned = false;
    if (body) body.appendChild(card);
    syncCurveButton(card);
    syncDock();
  }

  return {
    captureFocusState,
    restoreFocusState,
    captureDetailState,
    restoreDetailState,
    reconcileCurvePanel,
    openUxDetail,
    closeUxDetail,
    toggleCurvePin,
  };
}
