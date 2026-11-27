'use strict';

// Soft log-out: users who tapped "Log out" keep their data, but the bot stays
// silent for them (daily verses, reminders, chat/session alerts, broadcasts).
// Private-chat ids equal Telegram user ids, so the set is keyed by telegram_id.

const silenced = new Set();
let db = null;

async function refresh() {
  if (!db) return;
  try {
    const { data, error } = await db.from('users').select('telegram_id').not('logged_out_at', 'is', null).limit(100000);
    if (error) throw error;
    silenced.clear();
    (data || []).forEach(r => silenced.add(String(r.telegram_id)));
  } catch (e) {
    console.warn('[silence] refresh failed:', e.message);
  }
}

function init(supabase) {
  db = supabase;
  refresh();
  const timer = setInterval(refresh, 5 * 60 * 1000); // safety net if the set ever drifts
  if (timer.unref) timer.unref();
}

module.exports = {
  init,
  isSilenced: (id) => silenced.has(String(id)),
  silence: (id) => silenced.add(String(id)),
  unsilence: (id) => silenced.delete(String(id)),
};
