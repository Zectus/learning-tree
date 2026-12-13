/* ═══════════════════════════════════════════════════════════
   toolbar.js — the toolbar's three grouped dropdowns (Mode / Tree /
   Account, see index.html) sharing one open/close mechanism, the standalone
   "+ Node" button, the Mode group's switching logic, and dark mode.
   Depends on state.js, escape.js, and nodes.js (cancelLink, doAddNode).
═══════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════
   GENERIC DROPDOWN MECHANISM
   Every dropdown is a ".dropdown-wrap" holding one ".tbtn" trigger followed
   by one ".dropdown-menu". Clicking a trigger toggles just that menu; a click
   elsewhere, or Escape, closes whichever is open; picking an item closes it
   (every item is one complete action, not a setting to keep adjusting).
═══════════════════════════════════════════════════════════ */
function setMenuOpen(menu, open) {
  menu.classList.toggle('open', open);
  menu.previousElementSibling?.setAttribute('aria-expanded', String(open));
  if (open) {
    menu.style.removeProperty('left'); menu.style.removeProperty('transform');
    const rect = menu.getBoundingClientRect(), margin = 8;
    if (rect.left < margin || rect.right > window.innerWidth - margin) {
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - rect.width - margin));
      menu.style.left = left - menu.parentElement.getBoundingClientRect().left + 'px';
      menu.style.transform = 'none';
    }
  }
}
function closeAllDropdowns() {
  document.querySelectorAll('.dropdown-menu.open').forEach(m => setMenuOpen(m, false));
}
document.querySelectorAll('.dropdown-wrap > .tbtn').forEach(trigger => {
  const menu = trigger.nextElementSibling;
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.addEventListener('click', e => {
    e.stopPropagation();
    const wasOpen = menu.classList.contains('open');
    closeAllDropdowns();
    if (!wasOpen) setMenuOpen(menu, true);
  });
});
document.querySelectorAll('.dropdown-item, .dropdown-chip').forEach(item => item.addEventListener('click', closeAllDropdowns));
document.addEventListener('click', e => {
  if (!e.target.closest('.dropdown-wrap')) closeAllDropdowns();
});

onEscape(50, () => {
  const open = document.querySelector('.dropdown-menu.open');
  if (!open) return false;
  setMenuOpen(open, false);
  open.previousElementSibling?.focus();
  return true;
});
onEscape(20, () => {
  if (state.linkSource === null) return false;
  cancelLink();
  return true;
});
onEscape(5, () => {
  if (state.mode !== 'markKnown') return false;
  setMode('browse');
  return true;
});

/* "+ Node" stays a standalone button (visible only in edit mode) — it's the
   one action you'd hit repeatedly in a row while editing. */
document.getElementById('btn-add-node').addEventListener('click', doAddNode);

/* ═══════════════════════════════════════════════════════════
   MODE — browse / edit / mark-known. One value, so they can't overlap.
   The trigger's label always shows the active mode, and the matching menu
   item is marked .current.
═══════════════════════════════════════════════════════════ */
const MODE_UI = {
  browse:    { label: 'Browse', icon: '#ico-eye',    item: 'mode-browse-item' },
  edit:      { label: 'Edit',   icon: '#ico-pencil', item: 'mode-edit-item' },
  markKnown: { label: 'Known',  icon: '#ico-check',  item: 'mode-mark-known-item' },
};

function updateModeLabel() {
  const ui  = MODE_UI[state.mode];
  const btn = document.getElementById('btn-mode');
  const ico = document.getElementById('btn-mode-ico');
  const lbl = document.getElementById('btn-mode-label') || btn;
  if (ico) ico.setAttribute('href', ui.icon);
  uiText(lbl, ui.label);
  const modeName = document.getElementById(ui.item).querySelector('[data-ui-text]').dataset.uiText;
  uiAttr(btn, 'aria-label', modeName);
  uiAttr(btn, 'title', modeName);
  btn.classList.toggle('active', state.mode !== 'browse');
  document.querySelectorAll('#mode-menu .dropdown-item').forEach(el => el.classList.toggle('current', el.id === ui.item));
}

let modeNudgeTimer = null;
function nudgeModeButton() {
  const btn = document.getElementById('btn-mode');
  if (!btn) return;
  clearTimeout(modeNudgeTimer);
  btn.classList.remove('tbtn-nudge');
  void btn.offsetWidth; // restart pulse cleanly on repeat clicks
  btn.classList.add('tbtn-nudge');
  modeNudgeTimer = setTimeout(() => { btn.classList.remove('tbtn-nudge'); }, 1600);
}

function updateModeStatusBar() {
  const bar = document.getElementById('mode-status-bar');
  const txt = document.getElementById('mode-status-text');
  const btn = document.getElementById('mode-status-action');
  if (!bar || !txt || !btn) return;
  if (state.mode === 'browse') {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  if (state.linkSource !== null) {
    const src = state.nodes.get(state.linkSource);
    const label = src?.label || t('Untitled topic');
    delete txt.dataset.uiText;
    txt.textContent = t('Linking prerequisites for "{label}" — click a topic to connect or disconnect', { label });
    uiText(btn, 'Cancel');
  } else if (state.mode === 'edit') {
    uiText(txt, isMobileViewport() ? 'Edit mode · Tap a topic to edit' : 'Edit mode · Click a topic to rename, link, or edit scope');
    uiText(btn, 'Done');
  } else if (state.mode === 'markKnown') {
    uiText(txt, 'Mark known · Click any topic you already know');
    uiText(btn, 'Done');
  }
}

document.getElementById('mode-status-action')?.addEventListener('click', () => {
  if (state.linkSource !== null) cancelLink();
  else setMode('browse');
});
document.addEventListener('ui-language-change', updateModeStatusBar);

function setMode(mode) {
  const wasEditing = state.mode === 'edit';
  state.mode = mode;
  const editing = mode === 'edit';
  document.body.classList.toggle('edit-mode', editing);
  document.body.classList.toggle('mark-known-mode', mode === 'markKnown');
  state.nodes.forEach(node => {
    const t = node.el?.querySelector('.node-text');
    if (t) t.contentEditable = editing && !isMobileViewport() ? 'true' : 'false';
    const expl = node.el?.querySelector('.node-explanation-ta');
    if (expl) expl.readOnly = !editing;
  });
  if (wasEditing && !editing) {
    closeNodeEditor();
    cancelLink();
    selectEditNode(null);
    document.activeElement?.blur?.();
    document.querySelectorAll('.node.actions-open').forEach(el => el.classList.remove('actions-open'));
  }
  updateModeLabel();
  updateModeStatusBar();
  updateAllStatuses(); // node roles/labels differ between edit and non-edit modes
}

document.getElementById('mode-browse-item').addEventListener('click', () => setMode('browse'));
document.getElementById('mode-edit-item').addEventListener('click', () => setMode(state.mode === 'edit' ? 'browse' : 'edit'));
document.getElementById('mode-mark-known-item').addEventListener('click', () => setMode(state.mode === 'markKnown' ? 'browse' : 'markKnown'));

updateModeLabel();

/* ── dark mode ──
   The initial class is set by an inline script in <head> (before first paint,
   so there's no light flash), falling back to the OS preference when nothing
   is stored. This only handles toggling and persisting. */
const DARK_MODE_KEY = 'tree-dark-mode';
const menuDarkMode = document.getElementById('menu-dark-mode');
function setDarkMode(on, persist = true) {
  document.documentElement.classList.toggle('dark', on);
  if (typeof refreshGraphThemes === 'function') refreshGraphThemes();
  const ico = document.getElementById('menu-dark-mode-ico');
  const lbl = document.getElementById('menu-dark-mode-label') || menuDarkMode;
  if (ico) ico.setAttribute('href', on ? '#ico-sun' : '#ico-moon');
  uiText(lbl, on ? 'Light mode' : 'Dark mode');
  if (persist) { try { localStorage.setItem(DARK_MODE_KEY, on ? '1' : '0'); } catch {} }
}
menuDarkMode.addEventListener('click', () => setDarkMode(!document.documentElement.classList.contains('dark')));
setDarkMode(document.documentElement.classList.contains('dark'), false);
