'use strict';

// Pure helpers for the admin "Inactive mentors" list. No database, no clock of
// its own: routes/admin.js feeds in the rows and the current time.
//
// last_active is the last time the mentor opened the bot or app. The buckets
// match the plain words shown in the admin panel:
//   quiet    7 to 13 days
//   inactive 14 to 29 days
//   dormant  30 days or more
//   never    no visit recorded at all
const DAY_MS = 24 * 60 * 60 * 1000;
const BUCKETS = [
  { key: 'dormant', min: 30 },
  { key: 'inactive', min: 14 },
  { key: 'quiet', min: 7 },
];

function classify(lastActive, now) {
  if (!lastActive) return { days: null, bucket: 'never' };
  const t = new Date(lastActive).getTime();
  if (!Number.isFinite(t)) return { days: null, bucket: 'never' };
  const days = Math.max(0, Math.floor((now - t) / DAY_MS));
  const hit = BUCKETS.find(b => days >= b.min);
  return { days, bucket: hit ? hit.key : 'active' };
}

// mentors:     users rows (role mentor): telegram_id, anonymous_id, last_active, accepting_requests, mentors { suspended_by_admin }
// assignments: active mentorship_assignments rows (only mentor_id is read)
// threads:     the admin-started conversations, newest first. Each may carry last_from ('admin' | 'user')
function buildInactiveList({ mentors, assignments = [], threads = [], now = Date.now(), minDays = 7 }) {
  const menteeCount = new Map();
  for (const a of assignments) {
    const k = String(a.mentor_id);
    menteeCount.set(k, (menteeCount.get(k) || 0) + 1);
  }
  const latestThread = new Map();
  for (const t of threads) {
    const k = String(t.telegram_id);
    if (!latestThread.has(k)) latestThread.set(k, t);
  }

  const items = mentors.map(m => {
    const c = classify(m.last_active, now);
    const th = latestThread.get(String(m.telegram_id));
    return {
      telegram_id: m.telegram_id,
      anonymous_id: m.anonymous_id,
      last_active: m.last_active || null,
      days_inactive: c.days,
      bucket: c.bucket,
      active_mentees: menteeCount.get(String(m.telegram_id)) || 0,
      accepting_requests: m.accepting_requests !== false,
      suspended: !!(m.mentors && m.mentors.suspended_by_admin),
      thread: th ? {
        ticket_id: th.id,
        status: th.status,
        last_reply_at: th.last_reply_at || null,
        last_from: th.last_from || null,
        replied: th.last_from === 'user',
      } : null,
    };
  }).filter(i => i.bucket === 'never' || (i.days_inactive !== null && i.days_inactive >= minDays));

  // Longest away first; people with no recorded visit go last.
  items.sort((a, b) => {
    if (a.bucket === 'never' && b.bucket !== 'never') return 1;
    if (b.bucket === 'never' && a.bucket !== 'never') return -1;
    return (b.days_inactive || 0) - (a.days_inactive || 0);
  });

  const counts = { all: items.length, quiet: 0, inactive: 0, dormant: 0, never: 0 };
  for (const i of items) if (counts[i.bucket] !== undefined) counts[i.bucket]++;
  return { items, counts };
}

module.exports = { DAY_MS, classify, buildInactiveList };
