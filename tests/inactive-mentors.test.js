// Run: node tests/inactive-mentors.test.js   (no network, no Supabase)
// The inactive-mentors list, the reminder, the CSV, and the admin -> mentor conversation, on fake tables.
const path = require('path'); const assert = require('assert'); const express = require('express');
const root = path.join(__dirname, '..');
const cards = [], updates = [], plain = [];
require.cache[require.resolve(root + '/bot')] = { id: 'bot', filename: 'bot', loaded: true, exports: {
  sendCard: async (id, c) => cards.push([id, c]),
  getUserLang: async () => 'en',
  safeSend: async (id, text) => plain.push([id, text]),
  notifyUserTicketUpdate: async (id, o) => updates.push([id, o]),
  broadcastToAll: async () => ({ sent: 0, failed: 0 }),
} };
const DAY = 86400000, ago = (d) => new Date(Date.now() - d * DAY).toISOString();
const { classify, buildInactiveList } = require(root + '/utils/inactiveMentors');
const { sendAdminThreadMessage } = require(root + '/utils/adminThread');
const ok = (n) => console.log('  ✓', n);

// ── pure list ──
assert.deepEqual(classify(ago(6.5), Date.now()), { days: 6, bucket: 'active' });
assert.equal(classify(ago(7), Date.now()).bucket, 'quiet'); assert.equal(classify(ago(14), Date.now()).bucket, 'inactive');
assert.equal(classify(ago(30), Date.now()).bucket, 'dormant'); assert.equal(classify(null, Date.now()).bucket, 'never');
ok('buckets: 7 quiet, 14 inactive, 30 dormant, no visit never');

const db = {
  users: [
    { telegram_id: 1, anonymous_id: 'Shepherd_1', role: 'mentor', last_active: ago(37), accepting_requests: true, mentors: { suspended_by_admin: false } },
    { telegram_id: 2, anonymous_id: 'Shepherd_2', role: 'mentor', last_active: ago(20), accepting_requests: false, mentors: { suspended_by_admin: false } },
    { telegram_id: 3, anonymous_id: 'Shepherd_3', role: 'mentor', last_active: ago(2), accepting_requests: true, mentors: null },
    { telegram_id: 4, anonymous_id: 'Shepherd_4', role: 'mentor', last_active: null, accepting_requests: true, mentors: null },
    { telegram_id: 5, anonymous_id: 'Shepherd_5', role: 'mentor', last_active: ago(9), accepting_requests: true, mentors: { suspended_by_admin: true } },
    { telegram_id: 10, anonymous_id: 'Warrior_10', role: 'mentee', last_active: ago(90) },
  ],
  mentorship_assignments: [{ mentor_id: 1, user_id: 10, is_active: true }, { mentor_id: 1, user_id: 11, is_active: true }, { mentor_id: 1, user_id: 12, is_active: false }],
  support_tickets: [], ticket_replies: [], audit_logs: [],
};
function from(table) {
  let filters = [], op = 'select', payload, lim = null, one = false, rng = null, ord = null;
  const q = {
    select() { return q; }, order(c, o) { ord = [c, !(o && o.ascending === false)]; return q; }, limit(n) { lim = n; return q; },
    eq(c, v) { filters.push(r => String(r[c]) === String(v)); return q; },
    neq(c, v) { filters.push(r => String(r[c]) !== String(v)); return q; },
    in(c, a) { filters.push(r => a.map(String).includes(String(r[c]))); return q; },
    gte(c, v) { filters.push(r => r[c] >= v); return q; },
    range(a, b) { rng = [a, b]; return q; },
    maybeSingle() { one = true; return q; }, single() { one = true; return q; },
    insert(p) { op = 'insert'; payload = p; return q; }, update(p) { op = 'update'; payload = p; return q; },
    then(res, rej) {
      let data;
      if (op === 'insert') { const row = { id: `${table}-${db[table].length + 1}`, created_at: new Date().toISOString(), ...payload }; db[table].push(row); data = [row]; }
      else if (op === 'update') { data = db[table].filter(r => filters.every(f => f(r))); data.forEach(r => Object.assign(r, payload)); }
      else {
        data = db[table].filter(r => filters.every(f => f(r)));
        if (ord) data = [...data].sort((a, b) => (a[ord[0]] > b[ord[0]] ? 1 : a[ord[0]] < b[ord[0]] ? -1 : 0) * (ord[1] ? 1 : -1));
        if (rng) data = data.slice(rng[0], rng[1] + 1); if (lim) data = data.slice(0, lim);
      }
      return Promise.resolve(one ? { data: data[0] || null, error: null } : { data, error: null }).then(res, rej);
    },
  };
  return q;
}
const supabase = { from };
const requireAuth = (req, res, next) => { req.telegramUser = { id: 999 }; next(); };
const app = express(); app.use(express.json());
app.use('/a', require(root + '/routes/admin')(supabase, requireAuth, (q, r, n) => n(), { emit() {} }));
app.use('/mc', require(root + '/routes/mentor-control')(supabase, requireAuth, (q, r, n) => n()));
const call = async (m, u, b) => { const r = await fetch(`http://127.0.0.1:${port}${u}`, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) }); const text = await r.text(); let body; try { body = JSON.parse(text); } catch { body = text; } return { status: r.status, body, headers: r.headers }; };
let port;
(async () => {
  const srv = app.listen(0); port = srv.address().port;

  // ── the list ──
  let r = await call('GET', '/a/mentors/inactive?days=7');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items.map(i => i.anonymous_id), ['Shepherd_1', 'Shepherd_2', 'Shepherd_5', 'Shepherd_4']);
  assert.deepEqual(r.body.counts, { all: 4, quiet: 1, inactive: 1, dormant: 1, never: 1 });
  assert.equal(r.body.items[0].active_mentees, 2); assert.equal(r.body.items[1].accepting_requests, false); assert.equal(r.body.items[2].suspended, true);
  ok('lists the away mentors, longest first, no-visit last, with mentees, paused and suspended flags (active mentors left out)');
  r = await call('GET', '/a/mentors/inactive?days=30'); assert.deepEqual(r.body.items.map(i => i.anonymous_id), ['Shepherd_1', 'Shepherd_4']); ok('the days filter narrows the list but keeps the no-visit mentor');

  // ── CSV ──
  r = await call('GET', '/a/mentors/inactive/export?days=7');
  assert.equal(r.status, 200); assert.ok(String(r.headers.get('content-type')).includes('text/csv'));
  assert.ok(r.body.startsWith('Mentor,Last visit (UTC),Days inactive,Status,Active mentees,Requests'));
  const raw = new Uint8Array(await (await fetch(`http://127.0.0.1:${port}/a/mentors/inactive/export?days=7`)).arrayBuffer());
  assert.deepEqual([...raw.slice(0, 3)], [0xEF, 0xBB, 0xBF]);   // the BOM (fetch's .text() drops it)
  assert.ok(r.body.includes('Shepherd_1,') && r.body.includes('Dormant,2,Open') && r.body.includes('Shepherd_4,,,No visit recorded,0,Open') && r.body.includes('Suspended'));
  ok('CSV has the columns, the buckets in words, and a BOM for Excel');

  // ── remind ──
  r = await call('POST', '/a/mentors/1/remind'); assert.equal(r.status, 200); assert.equal(cards.length, 1); assert.equal(cards[0][0], 1); assert.equal(db.audit_logs.filter(a => a.action === 'mentor_inactive_remind').length, 1); ok('reminder reaches the mentor and is logged');
  r = await call('POST', '/a/mentors/1/remind'); assert.equal(r.status, 429); assert.equal(cards.length, 1); ok('the same mentor is not reminded twice in a day');
  r = await call('POST', '/a/mentors/10/remind'); assert.equal(r.status, 404); assert.equal(cards.length, 1); ok('only mentors can be reminded');

  // ── admin starts a conversation ──
  r = await call('POST', '/mc/mentors/1/message', { message: '   ' }); assert.equal(r.status, 400); ok('an empty message is rejected');
  r = await call('POST', '/mc/mentors/1/message', { message: 'Hi, are you well?' });
  assert.equal(r.status, 200); assert.equal(r.body.thread, true);
  assert.equal(db.support_tickets.length, 1); const t1 = db.support_tickets[0];
  assert.equal(t1.telegram_id, 1); assert.equal(t1.category, 'admin_outreach'); assert.equal(t1.subject, 'Holy counseling admin'); assert.equal(t1.status, 'open');
  assert.equal(db.ticket_replies.length, 1); assert.equal(db.ticket_replies[0].sender_type, 'admin'); assert.equal(db.ticket_replies[0].sender_id, 999);
  assert.equal(updates.length, 1); assert.equal(updates[0][0], 1); assert.equal(updates[0][1].outreach, true); assert.equal(plain.length, 0);
  ok('first message opens one conversation, saved as an admin message, and the mentor is notified as "Holy counseling admin"');

  r = await call('POST', '/mc/mentors/1/message', { message: 'Following up.' });
  assert.equal(db.support_tickets.length, 1); assert.equal(db.support_tickets[0].reply_count, 2); assert.equal(db.ticket_replies.length, 2); ok('a second message continues the same conversation');
  r = await call('POST', '/mc/mentors/10/message', { message: 'Hi' }); assert.equal(r.status, 404); ok('only mentors can be messaged');

  // ── the list shows the conversation state, and the mentor's reply ──
  r = await call('GET', '/a/mentors/inactive?days=7');
  let th = r.body.items.find(i => i.telegram_id === 1).thread; assert.equal(th.replied, false); assert.equal(th.last_from, 'admin'); ok('list says "message sent, no reply yet"');
  db.ticket_replies.push({ id: 'x', ticket_id: db.support_tickets[0].id, sender_type: 'user', sender_id: 1, content: 'Sorry, I was away.', created_at: new Date(Date.now() + 1000).toISOString() });
  r = await call('GET', '/a/mentors/inactive?days=7');
  th = r.body.items.find(i => i.telegram_id === 1).thread; assert.equal(th.replied, true); ok('after the mentor answers, the list says "Mentor replied"');

  // ── a closed conversation is not reused ──
  db.support_tickets[0].status = 'closed';
  const again = await sendAdminThreadMessage(supabase, { adminId: 999, telegramId: 1, message: 'New topic' });
  assert.equal(again.created, true); assert.equal(db.support_tickets.length, 2); ok('after a conversation is closed, the next message starts a new one');

  console.log('\nALL INACTIVE MENTOR CHECKS PASSED'); srv.close(); setTimeout(() => process.exit(0), 50);
})().catch(e => { console.error('\nFAIL:', e.message, (e.stack || '').split('\n')[1]); process.exit(1); });
