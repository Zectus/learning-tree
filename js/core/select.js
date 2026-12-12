/* ═══════════════════════════════════════════════════════════
   select.js — progressively enhances native <select class="field-input">
   elements with a site-styled dropdown matching the Explorer rail and
   toolbar menu aesthetic (no native OS/Chrome blue highlight or sharp
   browser popup border, in both dark and light themes).

   The underlying <select> remains the single source of truth for `.value`,
   form state, tests, and i18n option translations; changes sync both ways.
   Depends on escape.js and i18n/interface.js (ui-language-change).
═══════════════════════════════════════════════════════════ */
(() => {
  const enhanced = new Map(); // select -> { wrap, trigger, labelEl, sync }
  let activeSelect = null;
  let menuEl = null;

  function ensureMenu() {
    if (menuEl) return menuEl;
    menuEl = document.createElement('div');
    menuEl.id = 'app-select-menu';
    menuEl.className = 'app-select-menu';
    menuEl.setAttribute('role', 'listbox');
    menuEl.hidden = true;
    document.body.appendChild(menuEl);
    return menuEl;
  }

  function closeAppSelectMenu(restoreFocus = false) {
    if (!activeSelect) return;
    const prev = enhanced.get(activeSelect);
    activeSelect = null;
    if (menuEl) {
      menuEl.classList.remove('open');
      menuEl.hidden = true;
      menuEl.replaceChildren();
    }
    if (prev) {
      prev.trigger.setAttribute('aria-expanded', 'false');
      prev.wrap.classList.remove('is-open');
      if (restoreFocus && prev.trigger.isConnected) prev.trigger.focus();
    }
  }

  function positionMenu(trigger, menu) {
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const minW = Math.max(rect.width, 160);
    const maxW = Math.max(160, vw - 16);
    const width = Math.min(Math.max(minW, menu.scrollWidth + 2), maxW);
    menu.style.minWidth = `${Math.round(Math.min(minW, maxW))}px`;
    menu.style.maxWidth = `${Math.round(maxW)}px`;

    const menuH = Math.min(menu.scrollHeight || 220, Math.round(vh * 0.45));
    const spaceBelow = vh - rect.bottom - gap - 8;
    const spaceAbove = rect.top - gap - 8;
    const openUp = spaceBelow < menuH && spaceAbove > spaceBelow;
    const maxH = Math.max(120, Math.min(Math.round(vh * 0.48), openUp ? spaceAbove : spaceBelow));
    menu.style.maxHeight = `${Math.round(maxH)}px`;

    const left = Math.max(8, Math.min(rect.left, vw - width - 8));
    menu.style.left = `${Math.round(left)}px`;
    if (openUp) {
      menu.style.top = '';
      menu.style.bottom = `${Math.round(vh - rect.top + gap)}px`;
    } else {
      menu.style.bottom = '';
      menu.style.top = `${Math.round(rect.bottom + gap)}px`;
    }
  }

  function selectOption(select, value) {
    const changed = select.value !== value;
    select.value = value;
    enhanced.get(select)?.sync();
    closeAppSelectMenu(true);
    if (changed) {
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function buildMenuItems(select, menu) {
    menu.replaceChildren();
    const currentValue = select.value;
    [...select.options].forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'app-select-option';
      btn.setAttribute('role', 'option');
      btn.dataset.value = opt.value;
      btn.dataset.index = String(idx);
      const selected = opt.value === currentValue;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (opt.disabled) btn.disabled = true;

      const text = document.createElement('span');
      text.className = 'app-select-option-label';
      text.textContent = opt.textContent;
      btn.appendChild(text);

      const check = document.createElement('span');
      check.className = 'app-select-check';
      check.setAttribute('aria-hidden', 'true');
      check.textContent = selected ? '✓' : '';
      btn.appendChild(check);

      btn.addEventListener('click', () => {
        if (!opt.disabled) selectOption(select, opt.value);
      });
      menu.appendChild(btn);
    });
  }

  function openAppSelectMenu(select, focusSelected = true) {
    const info = enhanced.get(select);
    if (!info || select.disabled) return;
    if (activeSelect === select) {
      closeAppSelectMenu(true);
      return;
    }
    if (activeSelect) closeAppSelectMenu(false);

    const menu = ensureMenu();
    activeSelect = select;
    buildMenuItems(select, menu);

    menu.hidden = false;
    menu.classList.add('open');
    info.trigger.setAttribute('aria-expanded', 'true');
    info.wrap.classList.add('is-open');
    positionMenu(info.trigger, menu);

    if (focusSelected) {
      const target = menu.querySelector('.app-select-option[aria-selected="true"]:not([disabled])')
        || menu.querySelector('.app-select-option:not([disabled])');
      target?.focus();
    }
  }

  function enhanceSelect(select) {
    if (!select || enhanced.has(select)) return;
    const parent = select.parentNode;
    if (!parent) return;

    const wrap = document.createElement('div');
    wrap.className = 'app-select-wrap';
    if (select.id) wrap.dataset.selectFor = select.id;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'field-input app-select-trigger';
    if (select.id) trigger.dataset.selectFor = select.id;
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', 'app-select-menu');

    // Mirror accessible label from any <label for="..."> pointing to the native select.
    const labelFor = select.id ? document.querySelector(`label[for="${select.id}"]`) : null;
    if (labelFor) {
      if (!labelFor.id) labelFor.id = `${select.id}-label`;
      trigger.setAttribute('aria-labelledby', `${labelFor.id} ${select.id}-value`);
      labelFor.addEventListener('click', e => {
        e.preventDefault();
        trigger.focus();
      });
    } else if (select.getAttribute('aria-label')) {
      trigger.setAttribute('aria-label', select.getAttribute('aria-label'));
    }

    const labelEl = document.createElement('span');
    labelEl.className = 'app-select-label';
    if (select.id) labelEl.id = `${select.id}-value`;

    const caret = document.createElement('span');
    caret.className = 'app-select-caret';
    caret.setAttribute('aria-hidden', 'true');
    caret.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg>';

    trigger.append(labelEl, caret);

    parent.insertBefore(wrap, select);
    wrap.append(select, trigger);

    select.classList.add('app-select-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const sync = () => {
      const selected = select.options[select.selectedIndex]
        || [...select.options].find(o => o.value === select.value)
        || select.options[0];
      labelEl.textContent = selected ? selected.textContent : '';
      trigger.disabled = !!select.disabled;
      if (activeSelect === select && menuEl && !menuEl.hidden) {
        buildMenuItems(select, menuEl);
      }
    };

    select.addEventListener('change', sync);
    select.addEventListener('input', sync);

    trigger.addEventListener('click', () => openAppSelectMenu(select, true));
    trigger.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openAppSelectMenu(select, true);
      }
    });

    enhanced.set(select, { wrap, trigger, labelEl, sync });
    sync();
  }

  document.querySelectorAll('select.field-input').forEach(enhanceSelect);

  document.addEventListener('pointerdown', e => {
    if (!activeSelect) return;
    const info = enhanced.get(activeSelect);
    if (menuEl?.contains(e.target) || info?.wrap.contains(e.target)) return;
    closeAppSelectMenu(false);
  }, true);

  document.addEventListener('keydown', e => {
    if (!activeSelect || !menuEl || menuEl.hidden) return;
    const options = [...menuEl.querySelectorAll('.app-select-option:not([disabled])')];
    if (!options.length) return;
    const idx = options.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      options[(idx + 1 + options.length) % options.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      options[(idx - 1 + options.length) % options.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      options[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      options[options.length - 1].focus();
    } else if (e.key === 'Tab') {
      closeAppSelectMenu(false);
    }
  });

  window.addEventListener('resize', () => closeAppSelectMenu(false));
  document.addEventListener('scroll', e => {
    if (activeSelect && menuEl && !menuEl.contains(e.target)) closeAppSelectMenu(false);
  }, true);

  document.addEventListener('ui-language-change', () => {
    enhanced.forEach(info => info.sync());
  });

  if (typeof onEscape === 'function') {
    onEscape(120, () => {
      if (!activeSelect) return false;
      closeAppSelectMenu(true);
      return true;
    });
  }

  window.closeAppSelectMenu = closeAppSelectMenu;
  window.syncAppSelects = () => enhanced.forEach(info => info.sync());
})();
