/* Mentor chat list (design D): active strip, follow-up reminder and a recent
   list of every mentee conversation. Shown instead of a conversation when a
   mentor with several mentees opens the Chat tab. Depends on app.js globals
   ($, t, apiFetch, escapeHtml, haptic, renderAvatar, hydrateAvatars,
   isUserOnline, menteeIsStale, loadChat, cancelEditMessage, cancelReply). */
(function () {
  let mentees = [];
  let followOnly = false;
  let query = '';
  let loading = false;

  window.chatListVisible = false;

  function page() { return document.getElementById('page-chat'); }

  function fileLabel(type) {
    const key = { voice: 'chat_file_voice', audio: 'chat_file_audio', video: 'chat_file_video', photo: 'chat_file_photo' }[type] || 'chat_file_document';
    return t(key);
  }

  function previewText(m) {
    const lm = m.last_message;
    if (!lm) return t('chat_list_empty');
    const body = lm.file_type ? (lm.content ? `${fileLabel(lm.file_type)} · ${lm.content}` : fileLabel(lm.file_type)) : lm.content;
    return lm.mine ? `${t('chat_list_you')}: ${body}` : body;
  }

  function timeText(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const now = new Date();
    const lang = (typeof currentLanguage !== 'undefined' && currentLanguage) || undefined;
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' });
    if (now - d < 6 * 24 * 3600 * 1000) return d.toLocaleDateString(lang, { weekday: 'short' });
    return d.toLocaleDateString(lang, { month: 'short', day: 'numeric' });
  }

  function tick(read) {
    return read
      ? '<svg class="cl-tick read" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 13 4 4 8-9"/><path d="m10 15 2 2 9-10"/></svg>'
      : '<svg class="cl-tick" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 13 4 4 10-10"/></svg>';
  }

  function sorted(list) {
    return list.slice().sort((a, b) => {
      const ta = a.last_message ? new Date(a.last_message.created_at).getTime() : 0;
      const tb = b.last_message ? new Date(b.last_message.created_at).getTime() : 0;
      return tb - ta;
    });
  }

  function render() {
    const view = document.getElementById('chatListView');
    if (!view) return;

    const online = mentees.filter(m => isUserOnline(m.last_active));
    const stale = mentees.filter(m => menteeIsStale(m));
    const q = query.trim().toLowerCase();
    const rows = sorted(mentees).filter(m =>
      (!followOnly || menteeIsStale(m)) &&
      (!q || (m.display_name || '').toLowerCase().includes(q)));

    document.getElementById('chatListCount').textContent = mentees.length
      ? t('chat_list_count', { n: mentees.length }) : '';

    // Online strip
    const strip = document.getElementById('chatListStrip');
    strip.style.display = online.length ? '' : 'none';
    document.getElementById('chatListStripLabel').style.display = online.length ? '' : 'none';
    strip.innerHTML = online.map(m => `
      <button type="button" class="cl-story" onclick="openChatFromList('${m.telegram_id}')" aria-label="${escapeHtml(m.display_name)}">
        <span class="cl-story-ring${m.unread_count > 0 ? ' unread' : ''}">
          ${renderAvatar(m, (m.display_name || '?').charAt(0).toUpperCase())}
          <span class="cl-dot"></span>
        </span>
        <span class="cl-story-name">${escapeHtml((m.display_name || '').split(' ')[0])}</span>
      </button>`).join('');

    // Follow-up reminder
    const banner = document.getElementById('chatListBanner');
    banner.style.display = stale.length ? '' : 'none';
    if (stale.length) {
      document.getElementById('chatListBannerText').textContent = t('chat_list_followup', { n: stale.length });
      document.getElementById('chatListBannerBtn').textContent = followOnly ? t('chat_list_show_all') : t('chat_list_show');
    }

    // Rows
    const list = document.getElementById('chatListRows');
    if (loading) {
      list.innerHTML = '<div class="cl-skel" aria-hidden="true"><i></i><span></span></div>'.repeat(5);
    } else if (!rows.length) {
      list.innerHTML = `<div class="empty-state"><span>${escapeHtml(t('chat_list_none'))}</span></div>`;
    } else {
      list.innerHTML = rows.map(m => {
        const lm = m.last_message;
        const unread = m.unread_count > 0;
        const badge = unread
          ? `<span class="cl-badge">${m.unread_count > 99 ? '99+' : m.unread_count}</span>`
          : (lm && lm.mine ? tick(lm.is_read) : '');
        return `
        <button type="button" class="cl-row" onclick="openChatFromList('${m.telegram_id}')">
          ${renderAvatar(m, (m.display_name || '?').charAt(0).toUpperCase())}
          <span class="cl-body">
            <span class="cl-top"><span class="cl-name">${escapeHtml(m.display_name)}</span><span class="cl-time${unread ? ' unread' : ''}">${escapeHtml(timeText(lm && lm.created_at))}</span></span>
            <span class="cl-bottom"><span class="cl-preview">${escapeHtml(previewText(m))}</span>${badge}</span>
          </span>
        </button>`;
      }).join('');
    }
    hydrateAvatars(view);
  }

  // Called before the mentee list has been fetched. Returns true if the list is
  // now on screen (mentors only; mentees go straight to their conversation).
  window.showChatListEarly = function () {
    const known = window._menteesList || [];
    if (known.length) { window.showChatList(known); return true; }
    // An empty array means the server already said this mentor has no list.
    if (window._menteesList || typeof currentUser === 'undefined' || currentUser?.role !== 'mentor') return false;
    window.showChatList([], true);
    return true;
  };

  window.showChatList = function (list, isLoading) {
    loading = !!isLoading;
    mentees = list || [];
    window.chatListVisible = true;
    // No open conversation while the list is showing, so incoming messages are
    // not silently marked read behind it.
    window.chatState = { with: null };
    window._chatConvoOpen = false;
    const p = page();
    if (p) p.classList.add('chat-list-mode');
    const view = document.getElementById('chatListView');
    if (view) view.style.display = '';
    if (typeof toggleChatInput === 'function') toggleChatInput(false);
    render();
  };

  window.hideChatList = function () {
    window.chatListVisible = false;
    const p = page();
    if (p) p.classList.remove('chat-list-mode');
    const view = document.getElementById('chatListView');
    if (view) view.style.display = 'none';
  };

  window.refreshChatList = async function () {
    try {
      const res = await apiFetch('/api/users/chat-partner');
      if (res.type !== 'multiple' || !window.chatListVisible) return;
      loading = false;
      mentees = res.mentees;
      window._menteesList = res.mentees;
      render();
    } catch { }
  };

  window.openChatFromList = function (tid) {
    haptic('selection');
    // Fast path: the mentee list is already in memory, so switch right now.
    if (typeof openChatConversation === 'function' && openChatConversation(tid)) return;
    window.pendingChatPartner = tid;
    window._chatConvoOpen = true;
    loadChat();
  };

  window.backToChatList = function () {
    haptic('light');
    if (typeof cancelEditMessage === 'function') cancelEditMessage();
    if (typeof cancelReply === 'function') cancelReply();
    window._chatConvoOpen = false;
    window.pendingChatPartner = null;
    // Show the list immediately from memory, then refresh it quietly (it used
    // to wait for a network round trip before anything changed).
    const known = (window._menteesList && window._menteesList.length) ? window._menteesList : mentees;
    if (known.length) {
      const backBtn = document.getElementById('chatBackBtn');
      if (backBtn) backBtn.style.display = 'none';
      window.showChatList(known);
      window.refreshChatList();
      return;
    }
    loadChat();
  };

  window.toggleChatListSearch = function () {
    const box = document.getElementById('chatListSearchWrap');
    const input = document.getElementById('chatListSearch');
    const open = box.style.display === 'none';
    box.style.display = open ? '' : 'none';
    if (open) input.focus();
    else { input.value = ''; query = ''; render(); }
  };

  window.setChatListQuery = function (v) { query = v || ''; render(); };

  // Fetch a mentor's list in the background after start-up, so even the first
  // tap on Chat is instant.
  (function warm(tries) {
    if (typeof currentUser !== 'undefined' && currentUser) {
      if (currentUser.role !== 'mentor') return;
      apiFetch('/api/users/chat-partner').then(res => {
        if (res.type === 'multiple' && !window._menteesList) window._menteesList = res.mentees;
      }).catch(() => { });
    } else if (tries < 40) setTimeout(() => warm(tries + 1), 500);
  })(0);

  window.toggleChatListFollowUp = function () {
    followOnly = !followOnly;
    haptic('light');
    render();
  };
})();
