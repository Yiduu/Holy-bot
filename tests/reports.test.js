// Run: node tests/reports.test.js   (no database needed)
const assert = require('assert');
const { buildReport, toCsv, csvCell, sectionTable, exportName, delta, median } = require('../utils/reports');
const ok = (n) => console.log('  ✓', n);
const DAY = 86400000, now = Date.parse('2026-11-29T12:00:00Z');
const ago = (d) => new Date(now - d * DAY).toISOString();
const empty = () => ({ users: [], applications: [], requests: [], assignments: [], messages: [], sessions: [], tickets: [], topicNames: {} });
const metric = (r, k) => r.metrics.find(m => m.key === k);

// 1. periods are two equal back-to-back windows
let d = empty();
d.users = [{ created_at: ago(1) }, { created_at: ago(29) }, { created_at: ago(31) }, { created_at: ago(59) }, { created_at: ago(61) }];
let r = buildReport({ now, days: 30, data: d });
assert.equal(metric(r, 'new_users').current, 2);
assert.equal(metric(r, 'new_users').previous, 2); // ago(61) is outside both windows
ok('this period and the previous period are equal, non-overlapping windows');

// 2. change, percent, and what counts as good news
assert.deepEqual(delta(12, 10, 'count', 'up'), { change: 2, pct: 20, direction: 'up', verdict: 'good' });
assert.equal(delta(8, 10, 'count', 'up').verdict, 'bad');
assert.equal(delta(8, 10, 'hours', 'down').verdict, 'good');
assert.equal(delta(5, 5, 'count', 'up').direction, 'flat');
assert.equal(delta(5, 0, 'count', 'up').pct, null);
assert.equal(delta(40, 30, 'percent', 'up').pct, null);
assert.equal(delta(null, 3, 'count', 'up').direction, 'none');
assert.equal(delta(9, 3, 'count', 'neutral').verdict, 'neutral');
ok('change, % and good/bad: no divide-by-zero, percent points have no %, neutral stays neutral');

// 3. mentorship maths
d = empty();
d.requests = [
  { created_at: ago(5), updated_at: ago(4), status: 'accepted', topic_id: 1 },   // 24h
  { created_at: ago(6), updated_at: ago(3), status: 'accepted', topic_id: 1 },   // 72h
  { created_at: ago(6), updated_at: ago(5), status: 'rejected', topic_id: 2 },
  { created_at: ago(2), updated_at: ago(2), status: 'pending', topic_id: 2 },    // unanswered: left out of the rate
];
d.assignments = [
  { assigned_at: ago(40), ended_at: ago(10), is_active: false, ended_by: 'mentee' },
  { assigned_at: ago(50), ended_at: ago(8), is_active: false, ended_by: 'mentor' },
  { assigned_at: ago(9), ended_at: null, is_active: true },
  { assigned_at: ago(70), ended_at: ago(5), is_active: false, ended_by: null },
];
d.topicNames = { 1: 'Anxiety', 2: 'Grief' };
r = buildReport({ now, days: 30, data: d });
assert.equal(metric(r, 'requests_sent').current, 4);
assert.equal(Math.round(metric(r, 'acceptance_rate').current), 67);   // 2 accepted of 3 answered
assert.equal(metric(r, 'hours_to_accept').current, 48);               // median of 24 and 72
assert.equal(metric(r, 'new_matches').current, 1);
assert.equal(metric(r, 'ended').current, 3);
assert.equal(metric(r, 'mentee_ended_share').current, 50);            // 1 of the 2 endings with a known cause
assert.deepEqual(r.breakdowns.ended_by.map(x => x.current), [1, 1, 0, 0, 1]);
assert.equal(r.breakdowns.topics[0].name, 'Anxiety'); assert.equal(r.breakdowns.topics[0].current, 2);
ok('acceptance rate ignores unanswered, wait is a median, unknown endings stay out of the "who" share');

// 4. no data gives "no data", not zero or NaN
r = buildReport({ now, days: 7, data: empty() });
assert.equal(metric(r, 'acceptance_rate').current, null);
assert.equal(metric(r, 'hours_to_accept').current, null);
assert.equal(metric(r, 'messages').current, 0);
assert.equal(r.insights.length, 1); assert.match(r.insights[0].text, /Nothing moved/);
ok('empty data: rates are null, counts are 0, one calm insight');

// 5. day-by-day series uses the admin's own day, and counts every day once
d = empty();
d.messages = [{ from_id: 1, created_at: '2026-11-27T22:30:00Z' }, { from_id: 1, created_at: '2026-11-27T23:30:00Z' }, { from_id: 2, created_at: '2026-11-28T01:00:00Z' }];
r = buildReport({ now, days: 7, tzMin: 180, data: d });   // UTC+3: all three fall on 28 Nov local, though two are 27 Nov in UTC
const day28 = r.series.find(s => s.date === '2026-11-28');
assert.equal(day28.messages, 3); assert.equal(day28.active_senders, 2);
assert.equal(new Set(r.series.map(s => s.date)).size, r.series.length);
assert.equal(r.series.length, 7); assert.equal(r.series[6].date, '2026-11-28'); assert.equal(r.series[0].date, '2026-11-22');   // seven whole days, ending yesterday
d.messages.push({ from_id: 3, created_at: '2026-11-29T05:00:00Z' });   // today (local): not in either period
assert.equal(metric(buildReport({ now, days: 7, tzMin: 180, data: d }), 'messages').current, 3);
ok('whole local days ending yesterday, today left out; active senders are distinct people');

// 6. insights: big moves are named, small samples are not
d = empty();
d.users = [...Array(10).fill(0).map(() => ({ created_at: ago(5) })), ...Array(6).fill(0).map(() => ({ created_at: ago(40) }))];
d.messages = [{ from_id: 1, created_at: ago(2) }];
r = buildReport({ now, days: 30, data: d });
const up = r.insights.find(i => i.key === 'new_users');
assert.ok(up && up.tone === 'good' && /New people joined: 10, up 67% from 6\./.test(up.text)); ok('a big, well-sampled rise is reported in words');
assert.ok(!r.insights.find(i => i.key === 'messages')); ok('1 vs 0 messages is not shouted about');
d = empty(); d.users = [{ created_at: ago(2) }, { created_at: ago(1) }, { created_at: ago(40) }];
assert.ok(!buildReport({ now, days: 30, data: d }).insights.find(i => i.key === 'new_users')); ok('2 vs 1 is noise, not a trend');

// 7. watch items come first and name the problem
d = empty();
d.requests = Array(6).fill(0).map((_, i) => ({ created_at: ago(5), updated_at: ago(4), status: i < 1 ? 'accepted' : 'rejected', topic_id: 1 }));
r = buildReport({ now, days: 30, data: d, snapshot: { pending_requests: 2, oldest_pending_days: 5, open_tickets: 0 } });
assert.equal(r.insights[0].tone, 'watch');
assert.ok(r.insights.some(i => i.key === 'acceptance_rate' && /17%/.test(i.text)));
assert.ok(r.insights.some(i => i.key === 'pending' && /oldest has waited 5 days/.test(i.text)));
ok('low acceptance and stale pending requests are flagged first');

// 8. CSV is spreadsheet-safe
assert.equal(csvCell('a,b'), '"a,b"');
assert.equal(csvCell('say "hi"'), '"say ""hi"""');
assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
assert.equal(csvCell('+1'), "'+1"); assert.equal(csvCell(-5), '-5'); assert.equal(csvCell(null), ''); assert.equal(csvCell(NaN), '');
assert.equal(csvCell('ርዕስ'), 'ርዕስ');
assert.equal(toCsv(['A', 'B'], [[1, 'x'], [null, 'y']]), 'A,B\r\n1,x\r\n,y\r\n');
ok('CSV: quotes, formula injection, negative numbers, Amharic, blanks');

// 9. every export section lines up with its header
r = buildReport({ now, days: 30, tzMin: 180, data: d });
for (const s of ['summary', 'daily', 'topics', 'endings']) {
  const t = sectionTable(r, s); assert.ok(t.rows.length > 0, s);
  assert.ok(t.rows.every(row => row.length === t.columns.length), s);
}
assert.equal(sectionTable(r, 'nope'), null);
assert.equal(exportName(r, 'summary', 'csv'), 'holy-report-summary_2026-10-30_to_2026-11-28.csv');
ok('export sections have matching columns; file names carry the dates');

assert.equal(median([3, 1, 2]), 2); assert.equal(median([1, 2, 3, 4]), 2.5); assert.equal(median([]), null);
ok('median');
console.log('reports: all passed');
