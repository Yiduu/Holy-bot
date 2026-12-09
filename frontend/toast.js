/* ═══════════════════════════════════════════════════════════════════════════
   Notifications ("toasts") — cards instead of coloured pills.
   • Icon in a tinted circle, a title, an optional line of text, optional buttons
   • Swipe sideways (or flick up) to dismiss, or tap X; a thin timer runs along
     the bottom and pauses while a finger is on the card
   • Up to three at once, newest on top
   showToast(message, type, opts) keeps working everywhere; opts adds:
     title    – bold first line (message then becomes the smaller text)
     actions  – [{ label, primary, onClick }]  a click runs onClick and closes the card
     duration – milliseconds (0 = stay until dismissed)
     iconHtml – trusted inline SVG that replaces the type's icon
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const MAX_VISIBLE = 3;
  const ICONS = {
    success: '<path d="M20 6L9 17l-5-5"/>',
    error: '<path d="M12 7v6M12 17h.01"/>',
    warning: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
    info: '<path d="M12 8h.01M11 12h1v5h1"/>',
  };
  const reduceMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } };

  function stack() {
    let el = document.getElementById('htStack');
    if (!el) {
      el = document.createElement('div');
      el.id = 'htStack';
      el.className = 'ht-stack';
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    return el;
  }

  function haptic(type) {
    try { window.haptic?.(type === 'error' ? 'error' : type === 'success' ? 'success' : type === 'warning' ? 'warning' : 'light'); } catch (_) { }
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function show(message, type, opts) {
    type = ICONS[type] ? type : 'info';
    opts = opts || {};
    const actions = Array.isArray(opts.actions) ? opts.actions.filter(a => a && a.label) : [];
    const title = opts.title ? String(opts.title) : String(message == null ? '' : message);
    const body = opts.title && message ? String(message) : '';
    const duration = opts.duration != null ? opts.duration : (type === 'error' ? 6000 : 4000) + (actions.length ? 2500 : 0);

    const st = stack();
    const card = el('div', 'ht-card ht-' + type);
    card.setAttribute('role', type === 'error' ? 'alert' : 'status');
    card.dataset.htKey = title + '|' + body;

    // One identical card is enough: refresh the timer of the one already showing.
    const same = [...st.children].find(c => !c.classList.contains('ht-leave') && c.dataset.htKey === card.dataset.htKey);
    if (same && same._ht) { same._ht.restart(); return same._ht; }

    const icon = el('div', 'ht-icon');
    if (opts.iconHtml) icon.innerHTML = opts.iconHtml;   // trusted inline SVG only
    else icon.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[type] + '</svg>';
    card.appendChild(icon);

    const main = el('div', 'ht-main');
    main.appendChild(el('div', 'ht-title', title));
    if (body) main.appendChild(el('div', 'ht-body', body));
    if (actions.length) {
      const row = el('div', 'ht-actions');
      actions.forEach(a => {
        const b = el('button', 'ht-act' + (a.primary ? ' primary' : ''));
        b.type = 'button';
        const s = el('span', null, String(a.label));
        b.appendChild(s);
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          ctl.close();
          try { a.onClick && a.onClick(); } catch (e) { console.error('[toast action]', e); }
        });
        row.appendChild(b);
      });
      main.appendChild(row);
    }
    card.appendChild(main);

    const x = el('button', 'ht-x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Dismiss');
    x.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    x.addEventListener('click', (ev) => { ev.stopPropagation(); ctl.close(); });
    card.appendChild(x);

    const bar = el('div', 'ht-bar');
    card.appendChild(bar);

    /* ── timer: pauses while touched, restarts on a duplicate ─────── */
    let remaining = duration, startedAt = 0, timer = 0, closed = false;
    function runTimer() {
      if (!duration || closed) return;
      clearTimeout(timer);
      startedAt = performance.now();
      bar.style.animation = 'none'; void bar.offsetWidth;
      bar.style.animation = 'ht-bar ' + remaining + 'ms linear forwards';
      timer = setTimeout(() => ctl.close(), remaining);
    }
    function pause() {
      if (!duration || closed) return;
      clearTimeout(timer);
      remaining = Math.max(400, remaining - (performance.now() - startedAt));
      bar.style.animationPlayState = 'paused';
    }
    function resume() { if (duration && !closed) { bar.style.animationPlayState = 'running'; startedAt = performance.now(); clearTimeout(timer); timer = setTimeout(() => ctl.close(), remaining); } }

    const ctl = {
      el: card,
      close(dir) {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        const h = card.offsetHeight;
        card.style.height = h + 'px';
        void card.offsetHeight;
        if (dir) card.style.transform = 'translate(' + dir.x + 'px,' + dir.y + 'px)';
        card.classList.add('ht-leave');
        setTimeout(() => card.remove(), reduceMotion() ? 0 : 240);
      },
      restart() { remaining = duration; runTimer(); },
    };
    card._ht = ctl;

    /* ── swipe: sideways or flick up ─────────────────────────────── */
    let sx = 0, sy = 0, st0 = 0, dragging = false, down = false, id = null;
    card.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button > 0) return;
      if (e.target.closest('button')) return;
      down = true; dragging = false; id = e.pointerId;
      sx = e.clientX; sy = e.clientY; st0 = performance.now();
      pause();
    });
    card.addEventListener('pointermove', (e) => {
      if (!down || e.pointerId !== id) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragging) {
        if (Math.abs(dx) < 8 && dy > -8) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.5 && dy > 0) { down = false; resume(); return; }   // a downward scroll is not a dismiss
        dragging = true;
        card.classList.add('ht-drag');
        try { card.setPointerCapture(id); } catch (_) { }
      }
      const ty = Math.min(0, dy);
      card.style.transform = 'translate(' + dx + 'px,' + ty + 'px)';
      card.style.opacity = String(Math.max(0.15, 1 - Math.max(Math.abs(dx) / (card.offsetWidth * 0.9), -ty / 120)));
    });
    function end(e) {
      if (!down) return;
      down = false;
      try { card.releasePointerCapture(id); } catch (_) { }
      if (!dragging) { resume(); return; }
      card.classList.remove('ht-drag');
      const dx = e.clientX - sx, dy = Math.min(0, e.clientY - sy);
      const v = Math.abs(dx) / Math.max(1, performance.now() - st0);
      if (Math.abs(dx) > card.offsetWidth / 3 || v > 0.6 || dy < -45) {
        haptic('light');
        ctl.close(Math.abs(dx) >= -dy ? { x: dx < 0 ? -card.offsetWidth : card.offsetWidth, y: 0 } : { x: 0, y: -160 });
      } else {
        card.style.transform = ''; card.style.opacity = '';   // springs back
        resume();
      }
    }
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', end);

    st.insertBefore(card, st.firstChild);                 // newest on top
    // Keep three at most: the oldest live card goes (cards already leaving don't count).
    const live = () => [...st.children].filter(c => !c.classList.contains('ht-leave'));
    let cards = live();
    while (cards.length > MAX_VISIBLE) {
      const old = cards[cards.length - 1];
      if (old._ht) old._ht.close(); else old.remove();
      cards = live();
    }
    runTimer();
    haptic(type);
    return ctl;
  }

  window.HolyToast = { show };
})();
