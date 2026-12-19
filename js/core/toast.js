/* ═══════════════════════════════════════════════════════════
   toast.js — showToast(message): a small non-blocking message for things
   the person needs to know (a file that couldn't be loaded, a save that
   failed) instead of failing silently.
═══════════════════════════════════════════════════════════ */
function showToast(message, duration = 7000, options = null) {
  let host = document.getElementById('toast-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast-host';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const existing = [...host.children].find(toast => toast.dataset.toastKey === message);
  if (existing) {
    clearTimeout(existing.dismissTimer);
    existing.dismissTimer = setTimeout(() => existing.remove(), duration);
    return;
  }
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.dataset.toastKey = message;
  const msgEl = document.createElement('span');
  msgEl.className = 'toast-msg';
  uiText(msgEl, message);
  toast.appendChild(msgEl);
  if (options?.actionLabel && typeof options.onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    uiText(btn, options.actionLabel);
    btn.addEventListener('click', e => {
      e.stopPropagation();
      clearTimeout(toast.dismissTimer);
      toast.remove();
      options.onAction();
    });
    toast.appendChild(btn);
  }
  uiAttr(toast, 'title', 'Click to dismiss');
  toast.addEventListener('click', e => { e.stopPropagation(); clearTimeout(toast.dismissTimer); toast.remove(); });
  host.appendChild(toast);
  toast.dismissTimer = setTimeout(() => toast.remove(), duration);
}
