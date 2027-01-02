/*
 * chat-call.js — the audio / video call buttons in chat.
 * A call is a normal 1-on-1 session with a ring in front of it:
 *   tap → confirm → POST /api/sessions/call → the other person gets Accept / Decline.
 */
(function () {
  'use strict';

  const TEXT = {
    en: {
      audio: 'Audio call', video: 'Video call', ask: 'Call {name}?',
      in_audio: 'This is an audio call inside Holy App.', in_video: 'This is a video call inside Holy App.',
      start_audio: 'Start audio call', start_video: 'Start video call', cancel: 'Cancel',
      calling_audio: 'Audio calling you', calling_video: 'Video calling you', accept: 'Accept', decline: 'Decline',
      off_title: "{name} isn't taking calls", off_body: 'You can ask for a time that works for you both.',
      ask_time: 'Ask for a call time', ask_msg: 'Can we set a time for a call?', asked: 'Your message was sent.',
      no_answer: 'No answer.', declined: 'The call was declined.', missed: 'Missed a call from your chat.',
      call_back: 'Call back', failed: 'Could not start the call.',
    },
    am: {
      audio: 'የድምፅ ጥሪ', video: 'የቪዲዮ ጥሪ', ask: 'ለ{name} ይደውሉ?',
      in_audio: 'ይህ በHoly ውስጥ የሚደረግ የድምፅ ጥሪ ነው።', in_video: 'ይህ በHoly ውስጥ የሚደረግ የቪዲዮ ጥሪ ነው።',
      start_audio: 'የድምፅ ጥሪ ጀምር', start_video: 'የቪዲዮ ጥሪ ጀምር', cancel: 'ሰርዝ',
      calling_audio: 'የድምፅ ጥሪ እያደረጉልዎ ነው', calling_video: 'የቪዲዮ ጥሪ እያደረጉልዎ ነው', accept: 'ተቀበል', decline: 'ውድቅ አድርግ',
      off_title: '{name} ጥሪ እየተቀበሉ አይደለም', off_body: 'ለሁለታችሁም የሚመች ሰዓት መጠየቅ ይችላሉ።',
      ask_time: 'የጥሪ ሰዓት ይጠይቁ', ask_msg: 'ለጥሪ ሰዓት መወሰን እንችላለን?', asked: 'መልእክትዎ ተልኳል።',
      no_answer: 'ጥሪው አልተነሳም።', declined: 'ጥሪው ውድቅ ተደርጓል።', missed: 'ከውይይትዎ ጥሪ አምልጥዎታል።',
      call_back: 'መልሰው ይደውሉ', failed: 'ጥሪውን መጀመር አልተቻለም።',
    },
  };
  const lang = () => (localStorage.getItem('language') === 'am' ? 'am' : 'en');
  const tx = (k, name) => (TEXT[lang()][k] || k).replace('{name}', () => name || '');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // The text the server saves for a call nobody answered.
  const MISSED = {
    'Missed audio call': 'audio', 'Missed video call': 'video',
    'ያመለጠ የድምፅ ጥሪ': 'audio', 'ያመለጠ የቪዲዮ ጥሪ': 'video',
  };

  // "Audio call, 3 min": the line the server saves for an answered call.
  const DONE = /^(Audio call|Video call|የድምፅ ጥሪ|የቪዲዮ ጥሪ)[,፣] (\d+) (min|sec|ደቂቃ|ሰከንድ)$/;

  // Icons from Lucide (lucide.dev, ISC licence): phone, video, phone-missed.
  const HANDSET = '<path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/>';
  const CAMERA = '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>';
  const ICONS = { audio: HANDSET, video: CAMERA, audioMissed: `<path d="m16 2 6 6"/><path d="m22 2-6 6"/>${HANDSET}`, videoMissed: CAMERA };
  const badge = (name, missed) => `<span class="cc-ico${missed ? ' is-missed' : ''}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg></span>`;

  let starting = false, ringTimer = null;

  const close = (id) => document.getElementById(id)?.remove();

  function sheet(title, body, primary, onPrimary) {
    close('ccSheet');
    const el = document.createElement('div');
    el.id = 'ccSheet';
    el.className = 'cc-overlay';
    el.innerHTML = `
      <div class="cc-sheet" role="dialog" aria-modal="true">
        <h3>${esc(title)}</h3><p>${esc(body)}</p>
        <button type="button" class="cc-btn cc-primary">${esc(primary)}</button>
        <button type="button" class="cc-btn">${esc(tx('cancel'))}</button>
      </div>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b && e.target !== el) return;
      el.remove();
      if (b && b.classList.contains('cc-primary')) onPrimary();
    });
    document.body.appendChild(el);
  }

  function callsOff(to, name) {
    sheet(tx('off_title', name), tx('off_body'), tx('ask_time'), async () => {
      try {
        await apiFetch('/api/messages', { method: 'POST', body: { to_id: to, content: tx('ask_msg') } });
        showToast(tx('asked'), 'success');
        if (String(window.chatState?.with) === String(to)) loadMessages(to, { force: true });
      } catch (e) { showToast(e.message || tx('failed'), 'error'); }
    });
  }

  async function place(to, name, mode) {
    if (starting) return;
    starting = true;
    try {
      const r = await apiFetch('/api/sessions/call', { method: 'POST', body: { to_id: to, mode }, retry: false });
      await window.joinSession(r.session_id, { autoStart: true });
    } catch (e) {
      if (e?.data?.code === 'calls_off') callsOff(to, name);
      else showToast(e.message || tx('failed'), 'error');
    } finally { starting = false; }
  }

  window.startChatCall = function (mode) {
    const chat = window.chatState || {};
    if (!chat.with) return;
    if (window.activeSession) { navigate('video'); return; } // one call at a time
    const to = chat.with, name = chat.name;
    sheet(tx('ask', name), tx('in_' + mode), tx('start_' + mode), () => place(to, name, mode));
  };

  function stopRinging() { clearTimeout(ringTimer); close('ccRing'); }

  window.ChatCall = {
    show(on) {
      document.querySelectorAll('.cc-head').forEach(b => {
        b.hidden = !on;
        b.setAttribute('aria-label', tx(b.dataset.mode));
      });
    },
    // The bubble for a call in the history; '' for any other message.
    // Both people read it in their own language.
    card(msg) {
      if (msg.file_type || !msg.content) return '';
      const missed = Object.prototype.hasOwnProperty.call(MISSED, msg.content) && MISSED[msg.content];
      if (missed) {
        return `<div class="cc-missed"><div class="cc-log">${badge(missed + 'Missed', true)}<strong>${esc(lang() === 'am' ? (missed === 'video' ? 'ያመለጠ የቪዲዮ ጥሪ' : 'ያመለጠ የድምፅ ጥሪ') : `Missed ${missed} call`)}</strong></div>
          <button type="button" onclick="event.stopPropagation(); startChatCall('${missed}')">${esc(tx('call_back'))}</button></div>`;
      }
      const done = DONE.exec(msg.content);
      if (!done) return '';
      const mode = /Video|የቪዲዮ/.test(done[1]) ? 'video' : 'audio';
      const short = done[3] === 'sec' || done[3] === 'ሰከንድ';
      const unit = lang() === 'am' ? (short ? 'ሰከንድ' : 'ደቂቃ') : (short ? 'sec' : 'min');
      // Icon and one line of ordinary message text.
      return `<div class="cc-log">${badge(mode)}<span>${esc(`${tx(mode)}${lang() === 'am' ? '፣' : ','} ${done[2]} ${unit}`)}</span></div>`;
    },
    incoming({ session_id, mode, name, ring_ms } = {}) {
      stopRinging();
      if (window.activeSession) { showToast(`${name}: ${tx(mode)}`, 'info'); return; }
      const el = document.createElement('div');
      el.id = 'ccRing';
      el.className = 'cc-ring';
      el.dataset.session = session_id;
      el.setAttribute('role', 'alertdialog');
      el.innerHTML = `
        <div class="cc-who"><span class="cc-av">${esc(Array.from(name || '?')[0])}</span>
          <div><strong>${esc(name)}</strong><span>${esc(tx('calling_' + mode))}</span></div></div>
        <div class="cc-row"><button type="button" class="cc-decline">${esc(tx('decline'))}</button>
          <button type="button" class="cc-accept">${esc(tx('accept'))}</button></div>`;
      el.querySelector('.cc-accept').onclick = () => { stopRinging(); window.joinSession(session_id, { autoStart: true }); };
      el.querySelector('.cc-decline').onclick = () => {
        stopRinging();
        apiFetch(`/api/sessions/${session_id}/decline`, { method: 'POST' }).catch(() => { });
      };
      document.body.appendChild(el);
      window.haptic?.('warning');
      ringTimer = setTimeout(stopRinging, ring_ms || 45000);
    },
    // A call that started while the app was closed or asleep.
    async check() {
      try {
        const r = await apiFetch('/api/sessions/ringing', { retry: false });
        if (r?.call && !document.getElementById('ccRing') && !window.activeSession) this.incoming(r.call);
      } catch (_) { /* the bot message still has the Join button */ }
    },
    ended(sessionId) {
      const el = document.getElementById('ccRing');
      if (el && String(el.dataset.session) === String(sessionId)) stopRinging();
    },
    missed({ session_id, mine } = {}) {
      this.ended(session_id);
      showToast(tx(mine ? 'no_answer' : 'missed'), 'info');
      const chat = window.chatState;
      if (chat?.with && typeof loadMessages === 'function') loadMessages(chat.with, { force: true }).catch(() => { });
    },
    declined() { showToast(tx('declined'), 'info'); },
  };
})();
