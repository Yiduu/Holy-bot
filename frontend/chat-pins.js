/* ═══════════════════════════════════════════════════════════════════════════
   Pinned messages — Telegram-style, shared by both people in a conversation.
   • Message menu → Pin / Unpin (see renderThread + toggleMsgMenu in app.js)
   • A bar under the chat header shows the newest pinned message; tapping it
     jumps to that message and moves on to the next pinned one
   • The server broadcasts `message_pinned`, so both screens stay in step
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const state = { withId: null, pins: [], idx: 0, fetchedAt: 0, seq: 0 };

  const el = (id) => document.getElementById(id);
  const tt = (k, fallback) => { const v = typeof t === 'function' ? t(k) : k; return v && v !== k ? v : fallback; };
  const sameId = (a, b) => String(a) === String(b);

  function currentWith() { return window.chatState?.with != null ? String(window.chatState.with) : null; }

  function previewOf(msg) {
    if (typeof getReplyPreviewHtml === 'function') return getReplyPreviewHtml(msg, 70);
    return escapeHtml(String(msg?.content || '').slice(0, 70));
  }

  function sortPins() {
    state.pins.sort((a, b) => String(b.pinned_at).localeCompare(String(a.pinned_at)));
  }

  function render() {
    const bar = el('chatPinBar');
    if (!bar) return;
    const show = state.pins.length > 0 && currentWith() === state.withId;
    if (!show) { window.setChatBarVisible?.(bar, false); return; }
    if (state.idx >= state.pins.length) state.idx = 0;
    const pin = state.pins[state.idx];
    const n = state.pins.length;

    el('chatPinTitle').textContent = n > 1
      ? tt('pinned_message_n', 'Pinned message #{n}').replace('{n}', String(n - state.idx))
      : tt('pinned_message', 'Pinned message');
    el('chatPinText').innerHTML = previewOf(pin);

    // One small dash per pin, the current one lit (like Telegram's pin bar).
    el('chatPinTicks').innerHTML = n > 1
      ? state.pins.map((_, i) => `<i class="${i === state.idx ? 'on' : ''}"></i>`).join('')
      : '';
    bar.classList.toggle('multi', n > 1);
    el('chatPinUnpin').setAttribute('aria-label', tt('unpin_message', 'Unpin'));
    window.setChatBarVisible?.(bar, true);
  }

  // Small pin icon next to the time on the bubble itself.
  function markBubble(id, pinned) {
    const thread = document.querySelector(`#chatMessages .message-thread[data-msg-id="${CSS.escape(String(id))}"]`);
    const time = thread?.querySelector('.message-time');
    if (!time) return;
    const mark = time.querySelector('.msg-pin-mark');
    if (pinned && !mark && typeof PIN_MARK_HTML === 'string') time.insertAdjacentHTML('afterbegin', PIN_MARK_HTML);
    else if (!pinned && mark) mark.remove();
  }

  function applyPin(msg, pinnedAt) {
    const cached = window._chatMessagesMap?.get(String(msg.id));
    if (cached) { cached.pinned_at = pinnedAt || null; cached.pinned_by = pinnedAt ? (msg.pinned_by ?? cached.pinned_by ?? null) : null; }
    markBubble(msg.id, !!pinnedAt);

    const i = state.pins.findIndex(p => sameId(p.id, msg.id));
    if (pinnedAt) {
      const full = Object.assign({}, cached || {}, msg, { pinned_at: pinnedAt });
      if (i >= 0) state.pins[i] = full; else { state.pins.push(full); }
      sortPins();
      state.idx = state.pins.findIndex(p => sameId(p.id, msg.id));   // show the one just pinned
    } else if (i >= 0) {
      state.pins.splice(i, 1);
      if (state.idx >= state.pins.length) state.idx = 0;
    }
    render();
  }

  /* ── Load the conversation's pins ─────────────────────────── */
  async function loadChatPins(withId, force) {
    const key = String(withId);
    if (state.withId !== key) {                       // another conversation: forget the last one's pins
      state.withId = key; state.pins = []; state.idx = 0; state.fetchedAt = 0;
      render();
    }
    if (!force && Date.now() - state.fetchedAt < 20000) return;
    state.fetchedAt = Date.now();
    const seq = ++state.seq;
    try {
      const rows = await apiFetch(`/api/messages/pinned/${encodeURIComponent(key)}`);
      if (seq !== state.seq || state.withId !== key) return;
      state.pins = Array.isArray(rows) ? rows.filter(r => r && r.pinned_at && !r.is_deleted) : [];
      sortPins();
      state.pins.forEach(p => { const c = window._chatMessagesMap?.get(String(p.id)); if (c) c.pinned_at = p.pinned_at; markBubble(p.id, true); });
      if (state.idx >= state.pins.length) state.idx = 0;
      render();
    } catch (_) { /* pins are optional: a failed load just leaves the bar hidden */ }
  }
  window.loadChatPins = loadChatPins;

  /* ── Pin / unpin from the message menu ────────────────────── */
  async function togglePinMessage(id) {
    const msg = window._chatMessagesMap?.get(String(id)) || state.pins.find(p => sameId(p.id, id));
    if (!msg || String(id).startsWith('temp_')) return;
    const wasPinned = !!msg.pinned_at;
    const optimisticAt = wasPinned ? null : new Date().toISOString();
    applyPin(msg, optimisticAt);
    try { window.haptic?.('selection'); } catch (_) { }
    try {
      const saved = await apiFetch(`/api/messages/${encodeURIComponent(id)}/pin`, { method: wasPinned ? 'DELETE' : 'POST' });
      if (saved && !wasPinned) applyPin(saved, saved.pinned_at);   // use the server's timestamp
      if (typeof showToast === 'function') {
        showToast(wasPinned ? tt('unpinned_toast', 'Message unpinned') : tt('pinned_toast', 'Message pinned'), 'success', {
          actions: [{ label: tt('toast_undo', 'Undo'), onClick: () => togglePinMessage(id) }],   // flips it back
        });
      }
    } catch (e) {
      applyPin(msg, wasPinned ? (msg.pinned_at || new Date().toISOString()) : null);   // put it back
      // Say why, so a missing setup step is not mistaken for a broken app.
      const why = e && e.status === 503 ? tt('pin_not_ready', 'Pinning is not set up yet: run the pin migration in Supabase')
        : e && e.status === 404 ? tt('pin_server_old', 'Pinning needs the latest server update')
        : tt('pin_failed', 'Could not update the pin');
      if (typeof showToast === 'function') {
        const fixable = !(e && (e.status === 503 || e.status === 404));   // a setup problem is not cured by trying again
        showToast(why, 'error', {
          title: tt('toast_pin_title', 'Pin not changed'),
          actions: fixable ? [{ label: tt('toast_retry', 'Retry'), primary: true, onClick: () => togglePinMessage(id) }] : [],
        });
      }
    }
  }
  window.togglePinMessage = togglePinMessage;

  /* ── The bar ──────────────────────────────────────────────── */
  async function ensureLoaded(id) {
    // The pinned message may be older than the loaded window: pull earlier pages until it appears.
    for (let i = 0; i < 12; i++) {
      if (document.querySelector(`#chatMessages .message-thread[data-msg-id="${CSS.escape(String(id))}"]`)) return true;
      if (!window._hasEarlierMessages || typeof loadEarlierMessages !== 'function') return false;
      await loadEarlierMessages();
    }
    return false;
  }

  async function chatPinBarTap() {
    const pin = state.pins[state.idx];
    if (!pin) return;
    const ok = await ensureLoaded(pin.id);
    if (ok) scrollToMessage(pin.id);
    else if (typeof showToast === 'function') showToast(tt('pin_not_found', 'Could not find that message'), 'info');
    if (state.pins.length > 1) { state.idx = (state.idx + 1) % state.pins.length; render(); }
  }
  window.chatPinBarTap = chatPinBarTap;

  function chatPinBarUnpin() {
    const pin = state.pins[state.idx];
    if (pin) togglePinMessage(pin.id);
  }
  window.chatPinBarUnpin = chatPinBarUnpin;

  /* ── Live updates from the other person (and your other devices) ── */
  window.onMessagePinned = function (ev) {
    if (!ev || !ev.id) return;
    const me = String(window.currentUser?.telegram_id ?? '');
    const partner = String(ev.from_id) === me ? String(ev.to_id) : String(ev.from_id);
    const msg = ev.message || { id: ev.id, from_id: ev.from_id, to_id: ev.to_id, pinned_by: ev.pinned_by };
    const cached = window._chatMessagesMap?.get(String(ev.id));
    if (cached) cached.pinned_at = ev.pinned_at || null;
    if (state.withId === partner || currentWith() === partner) {
      if (state.withId !== partner) { state.withId = partner; state.pins = []; state.idx = 0; }
      applyPin(msg, ev.pinned_at || null);
    }
  };

  window.onPinnedMessageGone = function (id) {
    const i = state.pins.findIndex(p => sameId(p.id, id));
    if (i < 0) return;
    state.pins.splice(i, 1);
    if (state.idx >= state.pins.length) state.idx = 0;
    render();
  };

  // Leaving the conversation (or the app's chat page) hides the bar with it.
  window.addEventListener('pagehide', () => { state.pins = []; });
})();
