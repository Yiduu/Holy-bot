/* Telegram-native chrome.
   - MainButton: on the three form pages the page's own submit button is mirrored
     into Telegram's bottom button (same label, same enabled state, same click),
     and the in-page action bar is hidden while it is shown. Outside Telegram, or
     on an old client, nothing changes and the in-page button stays.
   - Settings: the "Settings" item in Telegram's ⋮ menu opens the Settings page.
   - Closing confirmation: asks before closing while a form still holds typed text.
   Telegram's light/dark follow-through lives in app.js (setTheme / themeChanged). */
(() => {
  'use strict';
  const tg = window.Telegram?.WebApp;
  if (!tg || !tg.initData) return;                       // not inside Telegram
  const ver = v => { try { return !!tg.isVersionAtLeast?.(v); } catch { return false; } };

  // page → the submit button to mirror, the in-page bar to hide, and its colour
  const FORMS = {
    'apply-mentor':   { btn: 'applySubmitBtn',  bar: '.ma-actions-bar', tone: 'gold' },
    'new-ticket':     { btn: 'newTicketSubmit', bar: '.nt-actions-bar', tone: 'gold' },
    'end-mentorship': { btn: 'endReasonYes',    bar: '.er-actions-bar', tone: 'danger' },
  };

  let cur = null;                                         // the form currently mirrored

  function colours(tone) {
    if (tone === 'danger') return { color: '#E05C5C', text_color: '#FFFFFF' };
    let gold = '';
    try { gold = getComputedStyle(document.documentElement).getPropertyValue('--gold').trim(); } catch { }
    return { color: gold || '#C9A84C', text_color: '#20180A' };
  }

  function release() {
    if (!cur) return;
    const c = cur; cur = null;
    try { c.obs.disconnect(); } catch { }
    try { c.pageEl?.removeEventListener('input', c.onInput); } catch { }
    clearTimeout(c.busyTimer);
    try {
      tg.MainButton.offClick(c.onClick);
      tg.MainButton.hideProgress();
      tg.MainButton.hide();
    } catch { }
    c.barEl?.classList.remove('tg-main-hidden');
    try { tg.disableClosingConfirmation?.(); } catch { }
  }

  function bind(page) {
    const cfg = FORMS[page];
    release();
    if (!cfg || !tg.MainButton || !ver('6.0')) return;
    const pageEl = document.getElementById('page-' + page);
    const el = document.getElementById(cfg.btn);
    if (!pageEl || !el) return;
    const barEl = pageEl.querySelector(cfg.bar);

    const c = cur = { page, pageEl, barEl, busy: false, busyTimer: 0 };

    const sync = () => {
      const label = (el.querySelector('span')?.textContent || el.textContent || '').trim();
      try {
        tg.MainButton.setParams({ text: label || 'OK', is_visible: true, is_active: !el.disabled, ...colours(cfg.tone) });
        if (c.busy && !el.disabled) { c.busy = false; tg.MainButton.hideProgress(); }
      } catch { }
    };
    c.onClick = () => {
      if (el.disabled) return;
      try { window.haptic?.('medium'); } catch { }
      c.busy = true;
      try { tg.MainButton.showProgress(true); } catch { }
      clearTimeout(c.busyTimer);
      c.busyTimer = setTimeout(() => { c.busy = false; try { tg.MainButton.hideProgress(); } catch { } }, 6000);
      el.click();                                         // runs the page's own submit logic
    };
    c.obs = new MutationObserver(sync);
    c.obs.observe(el, { attributes: true, attributeFilter: ['disabled'], childList: true, subtree: true, characterData: true });

    // ask before closing while there is typed text in this form
    c.onInput = () => {
      if (!ver('6.2')) return;
      const has = [...pageEl.querySelectorAll('textarea, input:not([type=checkbox]):not([type=radio]):not([type=hidden])')].some(i => (i.value || '').trim());
      try { has ? tg.enableClosingConfirmation() : tg.disableClosingConfirmation(); } catch { }
    };
    pageEl.addEventListener('input', c.onInput);

    tg.MainButton.onClick(c.onClick);
    barEl?.classList.add('tg-main-hidden');
    sync();
  }

  // Settings entry in Telegram's ⋮ menu
  function setupSettings() {
    if (!tg.SettingsButton || !ver('7.0')) return;
    try {
      tg.SettingsButton.show();
      tg.SettingsButton.onClick(() => {
        if (document.body.classList.contains('in-call')) return;
        if (typeof navigate === 'function' && typeof currentPage !== 'undefined' && currentPage !== 'settings') navigate('settings');
      });
    } catch { }
  }

  window.TgNative = {
    onPage: bind,
    refresh() { if (cur) { const p = cur.page; bind(p); } },   // re-read colours after a theme change
  };
  setupSettings();
})();
