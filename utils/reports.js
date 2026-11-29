'use strict';

// Pure report builder for the admin "Reports" tab. No database code here, so it
// can be tested on its own (tests/reports.test.js).
//
// A report compares two equal windows of whole calendar days in the admin's own
// time zone: the last N complete days, ending yesterday ("this period"), and the
// N days before that ("previous period"). Today is left out on purpose, so a
// half-finished day never makes a healthy period look like a drop. Every number is a plain count or a
// simple median, and every figure comes with a one-line meaning (`hint`) so the
// admin never has to guess what is being counted.

const DAY = 86400000;
const HOUR = 3600000;
const MIN = 60000;

const ENDED_BY_LABELS = {
  mentee: 'The mentee stopped it',
  mentor: 'The mentor stopped it',
  admin: 'An admin ended it',
  system: 'Ended automatically',
  unknown: 'Not recorded',
};

const GROUPS = [
  ['growth', 'Growth'],
  ['mentorship', 'Mentorship'],
  ['engagement', 'Conversation'],
  ['sessions', 'Live sessions'],
  ['support', 'Support'],
];

const ms = (v) => (v ? new Date(v).getTime() : NaN);
const round1 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10) / 10);
function median(list) {
  const s = list.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Raw numbers for one window [a, b).
function computePeriod(d, a, b) {
  const inR = (v) => { const t = ms(v); return t >= a && t < b; };

  const reqs = d.requests.filter(r => inR(r.created_at));
  const accepted = reqs.filter(r => r.status === 'accepted');
  const rejected = reqs.filter(r => r.status === 'rejected');
  const decided = accepted.length + rejected.length;

  const endedRows = d.assignments.filter(r => r.is_active === false && inR(r.ended_at));
  const known = endedRows.filter(r => ['mentee', 'mentor', 'admin', 'system'].includes(r.ended_by));
  const endedBy = { mentee: 0, mentor: 0, admin: 0, system: 0, unknown: 0 };
  for (const r of endedRows) endedBy[['mentee', 'mentor', 'admin', 'system'].includes(r.ended_by) ? r.ended_by : 'unknown']++;

  const msgs = d.messages.filter(r => inR(r.created_at));
  const sess = d.sessions.filter(r => inR(r.started_at) && (r.status === 'active' || r.status === 'ended'));
  const sessionTypes = { video: 0, audio: 0, unknown: 0 };
  for (const s of sess) sessionTypes[s.call_type === 'video' || s.call_type === 'audio' ? s.call_type : 'unknown']++;

  const topics = {};
  for (const r of reqs) if (r.topic_id != null) topics[r.topic_id] = (topics[r.topic_id] || 0) + 1;

  return {
    new_users: d.users.filter(r => inR(r.created_at)).length,
    mentor_applications: d.applications.filter(r => inR(r.submitted_at)).length,
    mentors_approved: d.applications.filter(r => r.status === 'approved' && inR(r.reviewed_at)).length,

    requests_sent: reqs.length,
    acceptance_rate: decided ? accepted.length / decided * 100 : null,
    decided_requests: decided,
    accepted_requests: accepted.length,
    hours_to_accept: median(accepted.map(r => (ms(r.updated_at) - ms(r.created_at)) / HOUR).filter(h => h >= 0)),
    new_matches: d.assignments.filter(r => inR(r.assigned_at)).length,
    ended: endedRows.length,
    mentee_ended_share: known.length ? known.filter(r => r.ended_by === 'mentee').length / known.length * 100 : null,
    known_endings: known.length,
    mentorship_days: median(endedRows.map(r => (ms(r.ended_at) - ms(r.assigned_at)) / DAY).filter(x => x >= 0)),

    messages: msgs.length,
    active_senders: new Set(msgs.map(r => String(r.from_id))).size,

    sessions: sess.length,
    session_minutes: median(sess.filter(s => s.status === 'ended' && s.ended_at).map(s => (ms(s.ended_at) - ms(s.started_at)) / MIN).filter(x => x >= 0)),

    tickets_opened: d.tickets.filter(r => inR(r.created_at)).length,
    tickets_resolved: d.tickets.filter(r => (r.status === 'resolved' || r.status === 'closed') && inR(r.updated_at)).length,

    _endedBy: endedBy, _sessionTypes: sessionTypes, _topics: topics,
  };
}

// better: which direction is good news. 'neutral' = just report the movement.
const METRICS = [
  { key: 'new_users', group: 'growth', label: 'New people joined', unit: 'count', better: 'up', hint: 'People who opened the app for the first time.' },
  { key: 'mentor_applications', group: 'growth', label: 'Mentor applications', unit: 'count', better: 'up', hint: 'Applications submitted to become a mentor.' },
  { key: 'mentors_approved', group: 'growth', label: 'Mentors approved', unit: 'count', better: 'up', hint: 'Applications approved by an admin.' },

  { key: 'requests_sent', group: 'mentorship', label: 'Mentorship requests sent', unit: 'count', better: 'neutral', hint: 'Requests from mentees to a mentor.' },
  { key: 'acceptance_rate', group: 'mentorship', label: 'Requests accepted', unit: 'percent', better: 'up', hint: 'Of requests that got an answer, the share a mentor accepted. Unanswered ones are left out.' },
  { key: 'hours_to_accept', group: 'mentorship', label: 'Typical wait for a yes', unit: 'hours', better: 'down', hint: 'Middle value of hours from request to acceptance.' },
  { key: 'new_matches', group: 'mentorship', label: 'New mentorships started', unit: 'count', better: 'up', hint: 'A mentee and a mentor were paired.' },
  { key: 'ended', group: 'mentorship', label: 'Mentorships ended', unit: 'count', better: 'neutral', hint: 'Mentorships that closed for any reason.' },
  { key: 'mentee_ended_share', group: 'mentorship', label: 'Ended by the mentee', unit: 'percent', better: 'down', hint: 'Of endings where we know who ended it, the share started by the mentee.' },
  { key: 'mentorship_days', group: 'mentorship', label: 'Typical length of an ended mentorship', unit: 'days', better: 'up', hint: 'Middle value of days between the match and the ending.' },

  { key: 'messages', group: 'engagement', label: 'Messages sent', unit: 'count', better: 'up', hint: 'Chat messages between mentors and mentees.' },
  { key: 'active_senders', group: 'engagement', label: 'People who sent a message', unit: 'count', better: 'up', hint: 'Different people who sent at least one message.' },

  { key: 'sessions', group: 'sessions', label: 'Live sessions held', unit: 'count', better: 'up', hint: 'Sessions that started in the period.' },
  { key: 'session_minutes', group: 'sessions', label: 'Typical session length', unit: 'minutes', better: 'neutral', hint: 'Middle value of minutes for sessions that have ended.' },

  { key: 'tickets_opened', group: 'support', label: 'Support requests opened', unit: 'count', better: 'neutral', hint: 'New tickets from users.' },
  { key: 'tickets_resolved', group: 'support', label: 'Support requests resolved', unit: 'count', better: 'up', hint: 'Tickets marked resolved or closed in the period.' },
];

function delta(cur, prev, unit, better) {
  if (cur == null || prev == null) return { change: null, pct: null, direction: 'none', verdict: 'neutral' };
  const change = round1(cur - prev);
  const pct = unit === 'percent' || prev === 0 ? null : round1((cur - prev) / prev * 100);
  const direction = Math.abs(cur - prev) < 0.05 ? 'flat' : cur > prev ? 'up' : 'down';
  let verdict = 'neutral';
  if (direction !== 'flat' && better !== 'neutral') verdict = (direction === better) ? 'good' : 'bad';
  return { change, pct, direction, verdict };
}

function localDay(t, tzMin) { return new Date(t + tzMin * MIN).toISOString().slice(0, 10); }

function buildSeries(d, startMs, endMs, tzMin) {
  // startMs is a local midnight, so every step of one DAY is exactly one local day.
  const keys = [];
  for (let t = startMs; t < endMs; t += DAY) keys.push(localDay(t, tzMin));
  const rows = Object.fromEntries(keys.map(k => [k, { date: k, new_users: 0, messages: 0, active_senders: 0, new_matches: 0, endings: 0, sessions: 0, _s: new Set() }]));
  const inR = (v) => { const t = ms(v); return t >= startMs && t < endMs; };
  const at = (v) => rows[localDay(ms(v), tzMin)];
  d.users.forEach(r => { if (inR(r.created_at)) at(r.created_at).new_users++; });
  d.messages.forEach(r => { if (inR(r.created_at)) { const x = at(r.created_at); x.messages++; x._s.add(String(r.from_id)); } });
  d.assignments.forEach(r => {
    if (inR(r.assigned_at)) at(r.assigned_at).new_matches++;
    if (r.is_active === false && inR(r.ended_at)) at(r.ended_at).endings++;
  });
  d.sessions.forEach(r => { if (inR(r.started_at) && (r.status === 'active' || r.status === 'ended')) at(r.started_at).sessions++; });
  return keys.map(k => { const x = rows[k]; x.active_senders = x._s.size; delete x._s; return x; });
}

const plural = (n, w, ws) => `${n} ${n === 1 ? w : (ws || w + 's')}`;
function fmt(unit, v) {
  if (v == null) return 'no data';
  if (unit === 'percent') return `${Math.round(v)}%`;
  if (unit === 'hours') return v < 1 ? 'under 1 hour' : v < 48 ? `${round1(v)} hours` : `${round1(v / 24)} days`;
  if (unit === 'days') return `${round1(v)} days`;
  if (unit === 'minutes') return `${Math.round(v)} min`;
  return String(Math.round(v));
}

// Plain-language "what stands out". Watch items first. Small numbers are not
// reported as big percentages: a swing from 1 to 3 is noise, not a trend.
function buildInsights(metrics, cur, prev, snapshot, notes) {
  const out = [];
  const by = Object.fromEntries(metrics.map(m => [m.key, m]));

  for (const m of metrics) {
    if (m.unit !== 'count' || m.better === 'neutral' && !['requests_sent', 'ended', 'tickets_opened'].includes(m.key)) continue;
    const c = m.current, p = m.previous;
    if (c == null || p == null) continue;
    if (p === 0 && c >= 5) { out.push({ tone: 'info', key: m.key, text: `${m.label}: ${c} this period, compared with none in the previous one.` }); continue; }
    if (p >= 5 && m.pct != null && Math.abs(m.pct) >= 25) {
      const up = m.pct > 0;
      const tone = m.better === 'neutral' ? 'info' : (up === (m.better === 'up') ? 'good' : 'watch');
      out.push({ tone, key: m.key, text: `${m.label}: ${c}, ${up ? 'up' : 'down'} ${Math.abs(Math.round(m.pct))}% from ${p}.` });
    }
  }

  if (cur.decided_requests >= 5 && cur.acceptance_rate < 50) {
    out.push({ tone: 'watch', key: 'acceptance_rate', text: `Only ${Math.round(cur.acceptance_rate)}% of answered requests were accepted (${cur.accepted_requests} of ${cur.decided_requests}). Mentees may not be finding a good match.` });
  }
  if (cur.hours_to_accept != null && cur.hours_to_accept > 48) {
    out.push({ tone: 'watch', key: 'hours_to_accept', text: `Mentors typically take ${fmt('hours', cur.hours_to_accept)} to say yes. A long wait can make a mentee give up.` });
  }
  if (cur.known_endings >= 5 && cur.mentee_ended_share >= 60) {
    out.push({ tone: 'watch', key: 'mentee_ended_share', text: `${Math.round(cur.mentee_ended_share)}% of mentorships that ended were ended by the mentee (${Math.round(cur.mentee_ended_share / 100 * cur.known_endings)} of ${cur.known_endings}). Their reasons are worth reading.` });
  }
  if (cur.ended >= 3 && cur.ended > cur.new_matches) {
    out.push({ tone: 'watch', key: 'ended', text: `More mentorships ended (${cur.ended}) than started (${cur.new_matches}), so the number of active mentorships is shrinking.` });
  }
  if (snapshot && snapshot.pending_requests > 0 && snapshot.oldest_pending_days >= 3) {
    out.push({ tone: 'watch', key: 'pending', text: `${plural(snapshot.pending_requests, 'request is', 'requests are')} still waiting for a mentor to answer. The oldest has waited ${snapshot.oldest_pending_days} days.` });
  }
  if (snapshot && snapshot.open_tickets > 0 && cur.tickets_opened + prev.tickets_opened === 0) {
    out.push({ tone: 'info', key: 'tickets', text: `${plural(snapshot.open_tickets, 'support request is', 'support requests are')} open right now.` });
  }
  if (notes.messages_truncated) out.push({ tone: 'info', key: 'truncated', text: 'There were too many messages to count them all, so message figures for the earlier part of the previous period may be low.' });

  const rank = { watch: 0, good: 1, info: 2 };
  out.sort((a, b) => rank[a.tone] - rank[b.tone]);
  const trimmed = out.slice(0, 7);
  if (!trimmed.length) trimmed.push({ tone: 'info', key: 'none', text: 'Nothing moved much compared with the previous period.' });
  return trimmed;
}

// data: { users, applications, requests, assignments, messages, sessions, tickets, topicNames }
// Rows must cover at least the previous period start through now.
function buildReport({ now, days, tzMin = 0, data, snapshot = null, notes = {} }) {
  // End of yesterday, in the admin's own time zone, as the exclusive end of this period.
  const curEnd = Math.floor((now + tzMin * MIN) / DAY) * DAY - tzMin * MIN;
  const curStart = curEnd - days * DAY, prevStart = curStart - days * DAY;
  const cur = computePeriod(data, curStart, curEnd);
  const prev = computePeriod(data, prevStart, curStart);

  const metrics = METRICS.map(m => {
    const c = cur[m.key], p = prev[m.key];
    const cv = m.unit === 'count' ? c : round1(c), pv = m.unit === 'count' ? p : round1(p);
    return { ...m, current: cv, previous: pv, ...delta(cv, pv, m.unit, m.better) };
  });

  const endedBy = Object.keys(ENDED_BY_LABELS).map(k => ({ key: k, label: ENDED_BY_LABELS[k], current: cur._endedBy[k], previous: prev._endedBy[k] }));
  const sessionTypes = ['video', 'audio', 'unknown'].map(k => ({ key: k, label: { video: 'Video', audio: 'Audio only', unknown: 'Not recorded' }[k], current: cur._sessionTypes[k], previous: prev._sessionTypes[k] }));
  const names = data.topicNames || {};
  const ids = new Set([...Object.keys(cur._topics), ...Object.keys(prev._topics)]);
  const topics = [...ids].map(id => ({ id, name: names[id] || `Topic ${id}`, current: cur._topics[id] || 0, previous: prev._topics[id] || 0 }))
    .sort((a, b) => b.current - a.current || b.previous - a.previous).slice(0, 10);

  return {
    period: {
      days, tz_minutes: tzMin,
      // end and prev_end are exclusive: the last day shown is one millisecond before them.
      start: new Date(curStart).toISOString(), end: new Date(curEnd).toISOString(),
      prev_start: new Date(prevStart).toISOString(), prev_end: new Date(curStart).toISOString(),
    },
    groups: GROUPS.map(([key, label]) => ({ key, label })),
    metrics,
    series: buildSeries(data, curStart, curEnd, tzMin),
    breakdowns: { ended_by: endedBy, session_types: sessionTypes, topics },
    snapshot,
    notes,
    insights: buildInsights(metrics, cur, prev, snapshot, notes),
  };
}

// ── CSV ──────────────────────────────────────────────────────────────────────
// Spreadsheet-safe: quotes everything that needs it, and defuses cells that a
// spreadsheet would run as a formula (=, +, -, @) when they are text.
function csvCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCsv(columns, rows) {
  const lines = [columns.map(csvCell).join(',')];
  for (const r of rows) lines.push(r.map(csvCell).join(','));
  return lines.join('\r\n') + '\r\n';
}

const SECTIONS = ['summary', 'daily', 'topics', 'endings'];
function sectionTable(report, section) {
  const g = Object.fromEntries(report.groups.map(x => [x.key, x.label]));
  if (section === 'summary') {
    return {
      columns: ['Section', 'Measure', 'This period', 'Previous period', 'Change', 'Change %', 'Unit', 'What it means'],
      rows: report.metrics.map(m => [g[m.group], m.label, m.current, m.previous, m.change, m.pct, m.unit === 'count' ? 'count' : m.unit, m.hint]),
    };
  }
  if (section === 'daily') {
    return {
      columns: ['Date', 'New people joined', 'Messages sent', 'People who sent a message', 'New mentorships', 'Mentorships ended', 'Live sessions'],
      rows: report.series.map(s => [s.date, s.new_users, s.messages, s.active_senders, s.new_matches, s.endings, s.sessions]),
    };
  }
  if (section === 'topics') {
    return {
      columns: ['Topic', 'Requests this period', 'Requests previous period', 'Change'],
      rows: report.breakdowns.topics.map(t => [t.name, t.current, t.previous, t.current - t.previous]),
    };
  }
  if (section === 'endings') {
    return {
      columns: ['Who ended the mentorship', 'This period', 'Previous period', 'Change'],
      rows: report.breakdowns.ended_by.map(t => [t.label, t.current, t.previous, t.current - t.previous]),
    };
  }
  return null;
}

function exportName(report, section, ext) {
  const day = (iso) => localDay(Date.parse(iso), report.period.tz_minutes);
  return `holy-report-${section}_${day(report.period.start)}_to_${day(new Date(Date.parse(report.period.end) - 1).toISOString())}.${ext}`;
}

module.exports = { buildReport, computePeriod, delta, median, toCsv, csvCell, sectionTable, exportName, fmt, localDay, SECTIONS, METRICS, ENDED_BY_LABELS };
