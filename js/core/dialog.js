/* ═══════════════════════════════════════════════════════════
   dialog.js — site-styled confirm, prompt, and alert dialogs.
   Replaces native browser window.confirm / window.prompt / window.alert
   so the app never triggers default Chrome/browser popups.

   Also tracks the Shift modifier globally so any confirmation action with
   shiftBypass enabled automatically skips confirmation when Shift is held.
   Depends on escape.js and i18n/interface.js (t, uiText, uiHTML).
═══════════════════════════════════════════════════════════ */
let shiftKeyHeld = false;
let _appDialogPending = null;

function setShiftHeld(held) {
  const next = !!held;
  if (shiftKeyHeld === next) return;
  shiftKeyHeld = next;
  document.body?.classList.toggle('shift-held', next);
}

function isShiftBypassActive(event = null) {
  return !!(event?.shiftKey || shiftKeyHeld);
}

window.addEventListener('keydown', e => {
  if (e.key === 'Shift' || e.shiftKey) setShiftHeld(true);
});
window.addEventListener('keyup', e => {
  if (e.key === 'Shift' || !e.shiftKey) setShiftHeld(false);
});
window.addEventListener('blur', () => setShiftHeld(false));

function appDialogEls() {
  return {
    backdrop: document.getElementById('app-dialog-backdrop'),
    shell: document.getElementById('app-dialog-shell'),
    title: document.getElementById('app-dialog-title'),
    message: document.getElementById('app-dialog-message'),
    inputWrap: document.getElementById('app-dialog-input-wrap'),
    input: document.getElementById('app-dialog-input'),
    hint: document.getElementById('app-dialog-hint'),
    cancel: document.getElementById('app-dialog-cancel'),
    confirm: document.getElementById('app-dialog-confirm'),
    close: document.getElementById('app-dialog-close'),
  };
}

function closeAppDialog(result) {
  const pending = _appDialogPending;
  const { backdrop } = appDialogEls();
  if (backdrop) backdrop.classList.remove('open');
  if (!pending) return;
  _appDialogPending = null;
  const value = result !== undefined ? result : pending.cancelValue;
  pending.resolve(value);
}

function openAppDialog({
  mode, // 'confirm' | 'prompt' | 'alert'
  title = '',
  message = '',
  defaultValue = '',
  placeholder = '',
  maxLength = 200,
  inputType = 'text',
  confirmLabel = 'OK',
  cancelLabel = 'Cancel',
  danger = false,
  shiftHint = false,
}) {
  if (_appDialogPending) closeAppDialog(_appDialogPending.cancelValue);

  const els = appDialogEls();
  if (!els.backdrop) {
    return Promise.resolve(mode === 'prompt' ? null : mode === 'confirm' ? false : undefined);
  }

  els.title.textContent = title;
  if (message) {
    els.message.textContent = message;
    els.message.classList.remove('hidden');
  } else {
    els.message.textContent = '';
    els.message.classList.add('hidden');
  }

  const isPrompt = mode === 'prompt';
  const isAlert = mode === 'alert';
  els.inputWrap.classList.toggle('hidden', !isPrompt);
  if (isPrompt) {
    els.input.type = inputType;
    els.input.autocomplete = inputType === 'password' ? 'current-password' : 'off';
    els.input.value = defaultValue || '';
    els.input.placeholder = placeholder || '';
    if (maxLength > 0) els.input.maxLength = maxLength;
    else els.input.removeAttribute('maxlength');
  }

  if (shiftHint) {
    const template = typeof t === 'function'
      ? t('Tip: hold {key} while clicking to skip this confirmation.')
      : 'Tip: hold {key} while clicking to skip this confirmation.';
    const safe = typeof svEsc === 'function' ? svEsc(template) : template.replace(/[<>&"]/g, '');
    els.hint.innerHTML = safe.replace('{key}', '<kbd class="app-dialog-kbd">Shift</kbd>');
    els.hint.classList.remove('hidden');
  } else {
    els.hint.textContent = '';
    els.hint.classList.add('hidden');
  }

  els.cancel.textContent = cancelLabel;
  els.cancel.classList.toggle('hidden', isAlert);

  els.confirm.textContent = confirmLabel;
  els.confirm.classList.toggle('danger', !!danger);
  els.confirm.classList.toggle('app-dialog-primary', !danger);
  els.shell.setAttribute('role', isAlert || (mode === 'confirm' && danger) ? 'alertdialog' : 'dialog');

  els.backdrop.classList.add('open');

  return new Promise(resolve => {
    const cancelValue = isPrompt ? null : (mode === 'confirm' ? false : undefined);
    _appDialogPending = { mode, resolve, cancelValue };
    setTimeout(() => {
      if (!_appDialogPending || !els.backdrop.classList.contains('open')) return;
      if (isPrompt) {
        els.input.focus();
        els.input.select?.();
      } else if (mode === 'confirm' && danger) {
        els.cancel.focus();
      } else {
        els.confirm.focus();
      }
    }, 0);
  });
}

function appConfirm({
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = true,
  shiftBypass = true,
  event = null,
} = {}) {
  if (shiftBypass && isShiftBypassActive(event)) return Promise.resolve(true);
  const tr = typeof t === 'function' ? t : s => s;
  return openAppDialog({
    mode: 'confirm',
    title: title || tr('Confirm action'),
    message: message || '',
    confirmLabel: confirmLabel || tr('Confirm'),
    cancelLabel: cancelLabel || tr('Cancel'),
    danger,
    shiftHint: !!shiftBypass,
  });
}

function appPrompt({
  title,
  message = '',
  defaultValue = '',
  placeholder = '',
  confirmLabel,
  cancelLabel,
  maxLength = 200,
  inputType = 'text',
} = {}) {
  const tr = typeof t === 'function' ? t : s => s;
  return openAppDialog({
    mode: 'prompt',
    title: title || tr('Enter a name'),
    message,
    defaultValue,
    placeholder,
    maxLength,
    inputType,
    confirmLabel: confirmLabel || tr('Save'),
    cancelLabel: cancelLabel || tr('Cancel'),
    danger: false,
    shiftHint: false,
  });
}

function appAlert({ title, message, okLabel } = {}) {
  const tr = typeof t === 'function' ? t : s => s;
  return openAppDialog({
    mode: 'alert',
    title: title || tr('Notice'),
    message: message || '',
    confirmLabel: okLabel || tr('OK'),
    danger: false,
    shiftHint: false,
  });
}

(() => {
  const els = appDialogEls();
  if (!els.backdrop) return;

  const submit = () => {
    if (!_appDialogPending) return;
    if (_appDialogPending.mode === 'prompt') {
      const value = els.input.value;
      if (els.input.type === 'password') els.input.value = '';
      closeAppDialog(value);
    } else if (_appDialogPending.mode === 'confirm') {
      closeAppDialog(true);
    } else {
      closeAppDialog(undefined);
    }
  };

  els.confirm.addEventListener('click', submit);
  els.cancel.addEventListener('click', () => closeAppDialog());
  els.close.addEventListener('click', () => closeAppDialog());
  els.backdrop.addEventListener('click', e => {
    if (e.target === els.backdrop) closeAppDialog();
  });
  els.input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  });

  if (typeof onEscape === 'function') {
    onEscape(200, () => {
      if (!els.backdrop.classList.contains('open')) return false;
      closeAppDialog();
      return true;
    });
  }
})();
