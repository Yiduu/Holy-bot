// Run: node tests/chat-calls.routes.test.js   (no network, no Supabase needed)
// Calls started from chat, against the REAL routes/sessions.js and an in-memory Supabase fake.
const path = require('path'); const assert = require('assert');
const root = path.join(__dirname, '..');
const pushes = [];
require.cache[require.resolve(root + '/bot')] = { id: 'bot', filename: 'bot', loaded: true, exports: {
  notifySessionInvite: async (id) => pushes.push(['invite', id]),
  notifySessionStarted: async (id) => pushes.push(['started', id]),
  notifySessionWaiting: async (id) => pushes.push(['waiting', id]),
  notifyCall: async (id, info) => pushes.push([info.missed ? 'missed' : 'call', id]),
}};
const express = require('express');

// ── minimal query-builder fake ──
const db = { users: [], video_sessions: [], session_participants: [], mentorship_assignments: [], user_settings: [], messages: [] };
const PK = { video_sessions: ['id'], session_participants: ['session_id', 'telegram_id'], users: ['telegram_id'] };
let seq = 0;
function from(table) {
  let rows = db[table], op = 'select', payload, filters = [], single = false, maybe = false, opts = {}, lim = null;
  const q = {
    select() { return q; }, order() { return q; }, limit(n) { lim = n; return q; },
    eq(c, v) { filters.push(r => String(r[c]) === String(v)); return q; },
    neq(c, v) { filters.push(r => String(r[c]) !== String(v)); return q; },
    in(c, a) { filters.push(r => a.map(String).includes(String(r[c]))); return q; },
    is(c, v) { filters.push(r => (r[c] ?? null) === v); return q; },
    lt(c, v) { filters.push(r => r[c] < v); return q; },
    gte(c, v) { filters.push(r => r[c] >= v); return q; },
    lte(c, v) { filters.push(r => r[c] <= v); return q; },
    or(expr) { const groups = [...expr.matchAll(/and\(([^)]*)\)/g)].map(m => m[1].split(',').map(p => p.split('.eq.'))); filters.push(r => groups.some(g => g.every(([c, v]) => String(r[c]) === v))); return q; },
    single() { single = true; return q; }, maybeSingle() { maybe = true; return q; },
    insert(p) { op = 'insert'; payload = p; return q; },
    upsert(p, o) { op = 'upsert'; payload = p; opts = o || {}; return q; },
    update(p) { op = 'update'; payload = p; return q; },
    delete(o) { op = 'delete'; opts = o || {}; return q; },
    then(res, rej) { return Promise.resolve(run()).then(res, rej); },
  };
  function match() { return rows.filter(r => filters.every(f => f(r))); }
  function run() {
    let data = null, count;
    if (op === 'select') { data = match(); if (table === 'session_participants') data = data.map(r => ({ ...r, session: db.video_sessions.find(v => v.id === r.session_id) })); }
    else if (op === 'insert' || op === 'upsert') {
      data = [].concat(payload).map(p => {
        const keys = PK[table] || ['id'];
        const ex = op === 'upsert' && rows.find(r => keys.every(k => String(r[k]) === String(p[k])));
        if (ex) { Object.assign(ex, p); return ex; }
        const row = { ...p }; if (table === 'video_sessions') row.id = row.id || 's' + (++seq);
        rows.push(row); return row;
      });
    } else if (op === 'update') {
      if (global.__failCallType && payload && 'call_type' in payload) return { data: null, error: { message: 'column "call_type" of relation "video_sessions" does not exist' } };
      data = match(); data.forEach(r => Object.assign(r, payload));
    }
    else if (op === 'delete') { const m = match(); db[table] = rows = rows.filter(r => !m.includes(r)); count = m.length; data = m; }
    if (lim) data = data.slice(0, lim);
    if (single) return data.length === 1 ? { data: data[0], error: null } : { data: null, error: { message: 'not found' } };
    if (maybe) return { data: data[0] || null, error: null };
    return { data, error: null, count };
  }
  return q;
}
const supabase = { from };
const emitted = [];
const io = { emit: () => {}, to: (room) => ({ emit: (ev, p) => emitted.push([room, ev, p]) }) };
global.io = io;
const requireAuth = (req, res, next) => { req.telegramUser = { id: parseInt(req.headers['x-id']) }; next(); };

process.env.CALL_RING_MS = '150';
const MENTOR = 1, MENTEE = 2, STRANGER = 3;
let port;
const call = async (id, method, url, body) => {
  const r = await fetch(`http://127.0.0.1:${port}/s${url}`, { method, headers: { 'content-type': 'application/json', 'x-id': String(id) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const status = (id) => db.video_sessions.find(s => s.id === id).status;
const got = (user, ev) => emitted.some(e => e[0] === `user:${user}` && e[1] === ev);

(async () => {
  const app2 = express(); app2.use(express.json());
  app2.use('/s', require(root + '/routes/sessions')(supabase, requireAuth, io, new Map()));
  const srv = app2.listen(0); port = srv.address().port;
  db.users.push({ telegram_id: MENTOR, role: 'mentor', anonymous_id: 'Shepherd_1', allow_mentee_calls: false }, { telegram_id: MENTEE, anonymous_id: 'Warrior_2' });
  db.user_settings.push({ telegram_id: MENTEE, language: 'am' });
  db.mentorship_assignments.push({ id: 'a1', mentor_id: MENTOR, user_id: MENTEE, is_active: true });
  const ok = (n) => console.log('  ✓', n);
  const start = (from, to, mode) => call(from, 'POST', '/call', { to_id: to, mode });

  let r = await start(STRANGER, MENTOR, 'audio'); assert.equal(r.status, 403); ok('only a mentorship pair can call');
  r = await start(MENTOR, MENTEE, 'constructor'); assert.equal(r.status, 400); ok('unknown call type rejected');
  r = await start(MENTEE, MENTOR, 'audio'); assert.equal(r.status, 403); assert.equal(r.body.code, 'calls_off'); ok('mentee cannot call while the mentor has calls off');

  // mentor calls, mentee picks up
  r = await start(MENTOR, MENTEE, 'audio'); assert.equal(r.status, 201); let id = r.body.session_id;
  assert.ok(got(MENTEE, 'incoming_call')); assert.ok(pushes.some(p => p[0] === 'call' && p[1] === MENTEE)); ok('mentee is rung in the app and by the bot');
  r = await start(MENTOR, MENTEE, 'audio'); assert.equal(r.body.session_id, id); ok('double tap reuses the call');
  r = await call(MENTEE, 'GET', '/ringing'); assert.equal(r.body.call.session_id, id); assert.ok(r.body.call.ring_ms > 0);
  r = await call(MENTOR, 'GET', '/ringing'); assert.equal(r.body.call, null); ok('an app that was asleep can still find the ring');
  r = await call(MENTOR, 'GET', `/${id}/join`); assert.equal(r.body.is_call, true); assert.equal(r.body.call_mode, 'audio');
  r = await call(MENTEE, 'GET', `/${id}/join`); assert.equal(r.status, 200); ok('both join the same room');
  await sleep(250); assert.notEqual(status(id), 'ended'); ok('an answered call is not marked missed');
  assert.equal(r.body.call_peer, MENTOR);
  await sleep(1100);
  await call(MENTEE, 'POST', `/${id}/leave`, {}); assert.equal(status(id), 'ended'); ok('hanging up ends it for both');
  assert.equal(db.messages.length, 1); assert.match(db.messages[0].content, /^የድምፅ ጥሪ፣ \d+ ሰከንድ$/); assert.equal(db.messages[0].is_read, true); ok('an answered call is logged with its length');
  db.messages.length = 0;
  r = await call(MENTEE, 'GET', '/my'); assert.equal(r.body.length, 0); ok('finished calls stay out of session history');

  // mentee calls once the mentor allows it, mentor declines
  db.users[0].allow_mentee_calls = true; emitted.length = 0;
  r = await start(MENTEE, MENTOR, 'video'); assert.equal(r.status, 201); id = r.body.session_id;
  assert.equal(db.video_sessions.find(s => s.id === id).host_id, MENTOR); ok('the mentor is always the host');
  r = await call(STRANGER, 'POST', `/${id}/decline`); assert.equal(r.body.success, false); assert.notEqual(status(id), 'ended'); ok('a stranger cannot decline it');
  r = await call(MENTOR, 'POST', `/${id}/decline`); assert.equal(r.body.success, true); assert.equal(status(id), 'ended'); assert.ok(got(MENTEE, 'call_declined')); ok('declining tells the caller');
  assert.equal(db.messages.at(-1).content, 'Missed video call'); db.messages.length = 0; ok('a declined call is kept in the history');

  // length in minutes, and a call both apps dropped does not block the next one
  r = await start(MENTEE, MENTOR, 'audio'); id = r.body.session_id;
  await call(MENTEE, 'GET', `/${id}/join`); await call(MENTOR, 'GET', `/${id}/join`);
  const realNow = Date.now; Date.now = () => realNow() + 3 * 60 * 1000;
  await call(MENTOR, 'POST', `/${id}/leave`, {}); Date.now = realNow;
  assert.equal(db.messages.at(-1).content, 'Audio call, 3 min'); ok('minutes are shown');
  r = await start(MENTEE, MENTOR, 'audio'); id = r.body.session_id;
  await call(MENTEE, 'GET', `/${id}/join`); await call(MENTOR, 'GET', `/${id}/join`);
  db.session_participants.filter(p => p.session_id === id).forEach(p => { p.last_seen_at = p.joined_at = new Date(Date.now() - 10 * 60 * 1000).toISOString(); });
  r = await start(MENTEE, MENTOR, 'audio'); assert.notEqual(r.body.session_id, id); assert.equal(status(id), 'ended'); ok('an abandoned call is closed and a new one rings');
  await call(MENTEE, 'POST', `/${r.body.session_id}/leave`, {}); db.messages.length = 0;

  // nobody answers
  emitted.length = 0; pushes.length = 0;
  r = await start(MENTOR, MENTEE, 'video'); id = r.body.session_id;
  await call(MENTOR, 'GET', `/${id}/join`); await sleep(300);
  assert.equal(status(id), 'ended'); assert.equal(db.messages.length, 1); assert.equal(db.messages[0].content, 'ያመለጠ የቪዲዮ ጥሪ');
  assert.ok(got(MENTOR, 'call_missed') && got(MENTEE, 'call_missed')); assert.ok(pushes.some(p => p[0] === 'missed')); ok('no answer → missed call in the chat, in the receiver\'s language');

  // caller hangs up before an answer
  db.messages.length = 0;
  r = await start(MENTOR, MENTEE, 'audio'); id = r.body.session_id;
  await call(MENTOR, 'POST', `/${id}/leave`, {}); assert.equal(status(id), 'ended'); assert.equal(db.messages.length, 1); ok('cancelling also leaves a missed call');

  srv.close(); console.log('All chat call tests passed.'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
