'use strict';

const express = require('express');
const axios = require('axios');
const multer = require('multer');
const { endMenteeSideOnPromotion, closeAssignment } = require('../utils');
const { summarize } = require('../utils/mentorshipAnalytics');
const { buildReport, toCsv, sectionTable, exportName, SECTIONS } = require('../utils/reports');
const { findStuck, mentorHealth, sortByNeed } = require('../utils/mentorshipHealth');
const { buildInactiveList } = require('../utils/inactiveMentors');

// Broadcast attachments are held in memory just long enough to hand them to
// Telegram (50 MB is the Bot API upload ceiling).
const BROADCAST_MEDIA_MAX = 50 * 1024 * 1024;
const broadcastUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: BROADCAST_MEDIA_MAX },
});

module.exports = function adminRoutes(supabase, requireAuth, requireAdmin, io) {
  const router = express.Router();
  router.use(requireAuth, requireAdmin);

  async function logAudit(admin_id, action, target_id, target_type, details = {}) {
    await supabase.from('audit_logs').insert({ admin_id, action, target_id, target_type, details });
  }

  // A user who becomes a mentor shouldn't keep a mentee side. Ends their active
  // mentorship (if any), cancels their pending requests and lets the old mentor
  // know. Never throws: promoting someone must not fail because of cleanup.
  async function cleanUpMenteeSide(telegram_id) {
    try {
      const ended = await endMenteeSideOnPromotion(supabase, telegram_id);
      if (ended) {
        const { endMentorship: botEndMentorship } = require('../bot');
        await botEndMentorship(telegram_id, ended.mentorId, 'mentee');
      }
      return ended;
    } catch (e) {
      console.error('[Admin] mentee-side cleanup failed for', telegram_id, e);
      return null;
    }
  }

  // Shared formatter: turns a video_sessions row (with host + session_participants
  // embedded) into a response object with per-participant join/leave times and
  // durations, plus the session's total duration and who ended it.
  // `adminEndedIds` is a Set of session ids known (from audit_logs) to have been
  // force-ended by an admin rather than by the host mentor.
  // call_type arrives with migrations/20261018_session_call_type.sql. Until that
  // is applied, a query that names the column fails; retry once without it so the
  // admin session pages keep working (every session then reads as "type unknown").
  async function withCallType(build) {
    const first = await build(true);
    if (first.error && /call_type/i.test(first.error.message || '')) return build(false);
    return first;
  }

  function formatSessionDetail(s, adminEndedIds = new Set()) {
    const now = Date.now();
    const endedAtMs = s.ended_at ? new Date(s.ended_at).getTime() : null;

    const participants = (s.session_participants || []).map(p => {
      const joinedMs = p.joined_at ? new Date(p.joined_at).getTime() : null;
      const leftMs = p.left_at ? new Date(p.left_at).getTime() : null;
      const durationEndMs = leftMs || endedAtMs || now;
      return {
        telegram_id: p.telegram_id,
        anonymous_id: p.user?.anonymous_id || 'Unknown',
        is_host: s.host?.telegram_id === p.telegram_id,
        joined_at: p.joined_at || null,
        left_at: p.left_at || null,
        duration_seconds: joinedMs ? Math.max(0, Math.floor((durationEndMs - joinedMs) / 1000)) : null,
        still_in_session: !!(joinedMs && !leftMs && s.status === 'active'),
      };
    });

    let ended_by = null;
    if (s.status === 'ended' || s.status === 'cleared') {
      ended_by = adminEndedIds.has(s.id) ? 'admin' : 'host';
    }

    const startMs = s.started_at ? new Date(s.started_at).getTime() : null;
    const total_duration_seconds = startMs
      ? Math.max(0, Math.floor(((endedAtMs || (s.status === 'active' ? now : startMs)) - startMs) / 1000))
      : null;

    return {
      id: s.id,
      title: s.title,
      is_group: s.is_group,
      call_type: s.call_type === 'video' || s.call_type === 'audio' ? s.call_type : null,
      status: s.status,
      host: s.host?.anonymous_id || 'Unknown',
      host_id: s.host?.telegram_id || null,
      scheduled_at: s.scheduled_at,
      started_at: s.started_at,
      ended_at: s.ended_at,
      ended_by,
      total_duration_seconds,
      participant_count: participants.length,
      participants,
    };
  }

  // ==================== STATS ====================
  // GET /api/admin/analytics/mentorship?days=0|7|30|90|365
  // Unique people matched, unique people whose mentorship ended, and who
  // ended it (mentee themselves / mentor / admin / system). days=0 = all time.
  router.get('/analytics/mentorship', async (req, res) => {
    try {
      const days = Math.min(Math.max(parseInt(req.query.days, 10) || 0, 0), 3650);
      const sinceMs = days ? Date.now() - days * 86400000 : 0;
      const sinceIso = days ? new Date(sinceMs).toISOString() : null;

      // Pull rows in pages (PostgREST returns at most 1000 per request).
      async function fetchAll(columns) {
        const out = [];
        for (let from = 0; ; from += 1000) {
          let q = supabase.from('mentorship_assignments').select(columns)
            .order('assigned_at', { ascending: true }).range(from, from + 999);
          if (sinceIso) q = q.or(`assigned_at.gte.${sinceIso},ended_at.gte.${sinceIso}`);
          const { data, error } = await q;
          if (error) return { error };
          out.push(...data);
          if (data.length < 1000) return { rows: out };
        }
      }

      let tracking = true;
      let result = await fetchAll('user_id, mentor_id, is_active, assigned_at, ended_at, ended_by');
      if (result.error && /ended_by/i.test(result.error.message || '')) {
        // Column not migrated yet: still report matches and total endings.
        tracking = false;
        result = await fetchAll('user_id, mentor_id, is_active, assigned_at, ended_at');
      }
      if (result.error) return res.status(500).json({ error: result.error.message });

      res.json({ days, ended_by_tracking: tracking, ...summarize(result.rows, sinceMs) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ==================== NEEDS ATTENTION / MENTOR HEALTH ====================
  // Read-only views built from the mentorship, message and session tables.
  // The rules live in utils/mentorshipHealth.js.
  const DAY_MS = 24 * 60 * 60 * 1000;
  const HEALTH_MESSAGE_WINDOW_DAYS = 60;   // how far back we look for messages
  const DEFAULT_MAX_MENTEES = parseInt(process.env.MAX_MENTEES_DEFAULT || '3');

  // PostgREST returns at most 1000 rows per request; walk the pages (with a safety cap).
  async function pageAll(build, cap = 60) {
    const out = [];
    for (let from = 0, n = 0; n < cap; from += 1000, n++) {
      const { data, error } = await build().range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return out;
  }

  async function loadHealthInputs(now) {
    const sinceIso = new Date(now - HEALTH_MESSAGE_WINDOW_DAYS * DAY_MS).toISOString();
    const active = await pageAll(() => supabase.from('mentorship_assignments')
      .select('mentor_id, user_id, assigned_at').eq('is_active', true).order('assigned_at', { ascending: true }));
    const messages = await pageAll(() => supabase.from('messages')
      .select('from_id, to_id, created_at').gte('created_at', sinceIso).order('created_at', { ascending: true }));
    return { active, messages, windowStartMs: now - HEALTH_MESSAGE_WINDOW_DAYS * DAY_MS };
  }

  async function anonymousNames(ids) {
    const names = {};
    const list = [...new Set(ids.map(String))];
    for (let i = 0; i < list.length; i += 200) {
      const { data } = await supabase.from('users').select('telegram_id, anonymous_id').in('telegram_id', list.slice(i, i + 200));
      (data || []).forEach(u => { names[String(u.telegram_id)] = u.anonymous_id; });
    }
    return names;
  }

  // GET /api/admin/mentorships/needs-attention?days=7
  // Active mentorships where nobody has written for N days, and who owes the next message.
  router.get('/mentorships/needs-attention', async (req, res) => {
    try {
      const now = Date.now();
      const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 60);
      const { active, messages, windowStartMs } = await loadHealthInputs(now);
      const stuck = findStuck(active, messages, { now, days, windowStartMs });
      const names = await anonymousNames(stuck.flatMap(s => [s.mentor_id, s.mentee_id]));
      res.json({
        days,
        total_active: active.length,
        items: stuck.map(s => ({
          ...s,
          mentor_name: names[String(s.mentor_id)] || 'Unknown',
          mentee_name: names[String(s.mentee_id)] || 'Unknown',
        })),
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // GET /api/admin/mentors/health
  // One row per mentor: workload, reply speed, activity, and a plain-words status.
  router.get('/mentors/health', async (req, res) => {
    try {
      const now = Date.now();
      const { active, messages } = await loadHealthInputs(now);
      const since30 = new Date(now - 30 * DAY_MS).toISOString();
      const since90 = new Date(now - 90 * DAY_MS).toISOString();

      const mentorRows = await pageAll(() => supabase.from('users')
        .select('telegram_id, anonymous_id, rating, user_settings(max_mentees), mentors(suspended_by_admin)')
        .eq('role', 'mentor').order('anonymous_id', { ascending: true }));
      const mentors = mentorRows.map(m => ({
        telegram_id: m.telegram_id,
        anonymous_id: m.anonymous_id,
        rating: m.rating,
        max_mentees: m.user_settings?.max_mentees || DEFAULT_MAX_MENTEES,
        suspended: !!m.mentors?.suspended_by_admin,
      }));

      const ended = await pageAll(() => supabase.from('mentorship_assignments')
        .select('mentor_id, ended_by, ended_at').eq('is_active', false).gte('ended_at', since90));
      const sessions = await pageAll(() => supabase.from('video_sessions')
        .select('host_id, started_at').gte('started_at', since30));

      res.json({ mentors: sortByNeed(mentorHealth({ mentors, active, ended, messages, sessions, now })) });
    } catch (err) {
      // "ended_by" may not be migrated yet: fall back to a view without who-left numbers.
      if (/ended_by/i.test(err.message || '')) return res.status(500).json({ error: 'Run migrations/20260929_mentorship_end_reason.sql first.' });
      res.status(500).json({ error: err.message });
    }
  });

  // ==================== INACTIVE MENTORS ====================
  // Mentors who have not opened the bot or app lately, longest away first, with
  // their last visit, active mentees and the state of any conversation the admin
  // started with them (so "Mentor replied" shows up right in the list).
  async function loadInactiveMentors(minDays, now) {
    const mentors = await pageAll(() => supabase.from('users')
      .select('telegram_id, anonymous_id, last_active, accepting_requests, mentors(suspended_by_admin)')
      .eq('role', 'mentor').order('anonymous_id', { ascending: true }));
    const assignments = await pageAll(() => supabase.from('mentorship_assignments')
      .select('mentor_id').eq('is_active', true));
    const threads = await pageAll(() => supabase.from('support_tickets')
      .select('id, telegram_id, status, last_reply_at, created_at')
      .eq('category', 'admin_outreach').order('created_at', { ascending: false }));

    // Who spoke last in each conversation (replies come back in chunks to keep the request short).
    const lastFrom = new Map();
    const ids = threads.map(t => t.id);
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await supabase.from('ticket_replies')
        .select('ticket_id, sender_type, created_at').in('ticket_id', ids.slice(i, i + 100))
        .order('created_at', { ascending: false });
      for (const r of data || []) if (!lastFrom.has(r.ticket_id)) lastFrom.set(r.ticket_id, r.sender_type);
    }
    threads.forEach(t => { t.last_from = lastFrom.get(t.id) || null; });

    return buildInactiveList({ mentors, assignments, threads, now, minDays });
  }

  function inactiveParams(req) {
    return { minDays: Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 365) };
  }

  // GET /api/admin/mentors/inactive?days=7
  router.get('/mentors/inactive', async (req, res) => {
    try {
      const { minDays } = inactiveParams(req);
      const d = await loadInactiveMentors(minDays, Date.now());
      res.json({ days: minDays, ...d });
    } catch (err) {
      console.error('[admin] inactive mentors failed:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  function inactiveCsv(items) {
    const BUCKET = { quiet: 'Quiet', inactive: 'Inactive', dormant: 'Dormant', never: 'No visit recorded' };
    const requests = i => (i.suspended ? 'Suspended' : i.accepting_requests ? 'Open' : 'Paused');
    return '\uFEFF' + toCsv(
      ['Mentor', 'Last visit (UTC)', 'Days inactive', 'Status', 'Active mentees', 'Requests'],
      items.map(i => [i.anonymous_id, i.last_active || '', i.days_inactive === null ? '' : i.days_inactive,
        BUCKET[i.bucket] || i.bucket, i.active_mentees, requests(i)]));
  }

  // GET /api/admin/mentors/inactive/export?days=7  (spreadsheet-safe CSV, opens Amharic correctly in Excel)
  router.get('/mentors/inactive/export', async (req, res) => {
    try {
      const { minDays } = inactiveParams(req);
      const { items } = await loadInactiveMentors(minDays, Date.now());
      await logAudit(req.telegramUser.id, 'inactive_mentors_export', null, 'report', { days: minDays }).catch(() => { });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="holy-inactive-mentors.csv"');
      res.send(inactiveCsv(items));
    } catch (err) {
      console.error('[admin] inactive mentors export failed:', err.message);
      res.status(500).json({ error: 'Could not export the list: ' + err.message });
    }
  });

  // POST /api/admin/mentors/inactive/export/telegram { days }
  // The same file, sent to the admin's own Telegram chat (downloads are often blocked in Telegram's browser).
  router.post('/mentors/inactive/export/telegram', async (req, res) => {
    try {
      const minDays = Math.min(Math.max(parseInt(req.body?.days, 10) || 7, 1), 365);
      const { items } = await loadInactiveMentors(minDays, Date.now());
      const { bot } = require('../bot');
      const sent = await bot.sendDocument(req.telegramUser.id, Buffer.from(inactiveCsv(items), 'utf8'),
        { caption: `Holy Helper: ${items.length} inactive mentor${items.length === 1 ? '' : 's'} (${minDays}+ days)` },
        { filename: 'holy-inactive-mentors.csv', contentType: 'text/csv' });
      if (sent && sent.silenced) return res.status(409).json({ error: 'You are logged out of the bot, so it cannot message you. Open the bot and sign in again.' });
      await logAudit(req.telegramUser.id, 'inactive_mentors_export', null, 'report', { days: minDays, via: 'telegram' }).catch(() => { });
      res.json({ success: true, count: items.length });
    } catch (err) {
      console.error('[admin] inactive mentors send failed:', err.message);
      res.status(500).json({ error: 'Could not send the file to your Telegram chat. Open the bot once, press Start, and try again.' });
    }
  });

  // POST /api/admin/mentors/:id/remind
  // A gentle bot card ("we miss you"). Once a day per mentor, like the mentorship nudge.
  router.post('/mentors/:id/remind', async (req, res) => {
    try {
      const target = parseInt(req.params.id, 10);
      if (!Number.isFinite(target)) return res.status(400).json({ error: 'Choose a mentor.' });
      const { data: user } = await supabase.from('users').select('role').eq('telegram_id', target).maybeSingle();
      if (!user || user.role !== 'mentor') return res.status(404).json({ error: 'Mentor not found.' });

      const since = new Date(Date.now() - DAY_MS).toISOString();
      const { data: recent } = await supabase.from('audit_logs').select('id')
        .eq('action', 'mentor_inactive_remind').eq('target_id', target).gte('created_at', since).limit(1);
      if (recent && recent.length) return res.status(429).json({ error: 'This mentor was already reminded in the last 24 hours.' });

      const { sendCard, getUserLang } = require('../bot');
      const am = (await getUserLang(target)) === 'am';
      await sendCard(target, am
        ? { icon: '💛', title: 'ናፍቀውናል', body: 'ሆሊን ከከፈቱ ጊዜ ሆኗል። አማካሪዎችዎ እየጠበቁዎት ሊሆን ይችላል።', footer: 'ስላገለገሉ እናመሰግናለን 🙏' }
        : { icon: '💛', title: 'We miss you', body: 'It has been a while since you opened Holy. Your mentees may be waiting to hear from you.', footer: 'Thank you for serving 🙏' },
      { label: am ? 'መተግበሪያውን ክፈት' : 'Open App' });

      await logAudit(req.telegramUser.id, 'mentor_inactive_remind', target, 'user', {});
      res.json({ success: true });
    } catch (err) {
      console.error('[admin] inactive remind failed:', err.message);
      res.status(500).json({ error: 'Could not send the reminder.' });
    }
  });

  // POST /api/admin/mentorships/nudge { mentor_id, mentee_id, who: 'mentor' | 'mentee' }
  // Sends a gentle Telegram reminder to the person who owes the next message.
  // Only works on a real active pairing, and only once a day per person.
  router.post('/mentorships/nudge', async (req, res) => {
    try {
      const admin_id = req.telegramUser.id;
      const { mentor_id, mentee_id, who } = req.body || {};
      if (!['mentor', 'mentee'].includes(who) || !mentor_id || !mentee_id) return res.status(400).json({ error: 'Choose who to remind.' });

      const { data: pair } = await supabase.from('mentorship_assignments').select('id')
        .eq('mentor_id', mentor_id).eq('user_id', mentee_id).eq('is_active', true).maybeSingle();
      if (!pair) return res.status(404).json({ error: 'This mentorship is no longer active.' });

      const target = who === 'mentor' ? mentor_id : mentee_id;
      const since = new Date(Date.now() - DAY_MS).toISOString();
      const { data: recent } = await supabase.from('audit_logs').select('id')
        .eq('action', 'mentorship_nudge').eq('target_id', target).gte('created_at', since).limit(1);
      if (recent && recent.length) return res.status(429).json({ error: 'This person was already reminded in the last 24 hours.' });

      const { sendCard } = require('../bot');
      const card = who === 'mentor'
        ? { icon: '💬', title: 'Your mentee is waiting', body: 'It has been a while since your last message. A short note can mean a lot.', footer: 'Thank you for walking with them 🙏' }
        : { icon: '💬', title: 'Your mentor is thinking of you', body: 'It has been a while since your last message. Say hello when you can.', footer: 'God bless you 🙏' };
      await sendCard(target, card, { label: 'Open App' });

      await logAudit(admin_id, 'mentorship_nudge', target, 'user', { who, mentor_id, mentee_id });
      res.json({ success: true });
    } catch (err) {
      console.error('[admin] nudge failed:', err.message);
      res.status(500).json({ error: 'Could not send the reminder.' });
    }
  });

  // ==================== REPORTS ====================
  // GET /api/admin/reports?days=30&tz=180
  //   The last N days compared with the N days before, with plain-language
  //   insights. tz = the admin's offset from UTC in minutes, so "a day" matches
  //   their own calendar day. Built by utils/reports.js.
  // GET /api/admin/reports/export?days=30&tz=180&section=summary|daily|topics|endings
  //   The same numbers as a spreadsheet-safe CSV (UTF-8 with a BOM, so Excel
  //   shows Amharic correctly).
  const REPORT_MESSAGE_PAGE_CAP = 100;   // 100k messages is plenty to describe two windows

  function reportParams(req) {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const tz = Math.min(Math.max(parseInt(req.query.tz, 10) || 0, -840), 840);
    return { days, tz };
  }

  // Like pageAll, but also says whether the cap cut the data short.
  async function pageAllCapped(build, cap) {
    const out = [];
    for (let from = 0, n = 0; n < cap; from += 1000, n++) {
      const { data, error } = await build().range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...(data || []));
      if (!data || data.length < 1000) return { rows: out, truncated: false };
    }
    return { rows: out, truncated: true };
  }

  async function buildReportFor(days, tzMin) {
    const now = Date.now();
    const since = new Date(now - (2 * days + 1) * DAY_MS).toISOString();   // +1 day: periods start at local midnight
    const notes = { ended_by_tracking: true, call_type_tracking: true, messages_truncated: false };

    // A column that is not migrated yet must not break the whole report.
    async function withFallback(columns, fallbackColumns, flag, build) {
      try { return await pageAll(() => build(supabase.from(flag.table).select(columns))); }
      catch (e) {
        if (!new RegExp(flag.column, 'i').test(e.message || '')) throw e;
        notes[flag.note] = false;
        return pageAll(() => build(supabase.from(flag.table).select(fallbackColumns)));
      }
    }
    const count = async (q) => { const { count: c } = await q; return c || 0; };

    const [users, applications, requests, assignments, sessions, tickets, topicRows, msgs] = await Promise.all([
      pageAll(() => supabase.from('users').select('created_at').gte('created_at', since).order('created_at')),
      pageAll(() => supabase.from('mentor_applications').select('status, submitted_at, reviewed_at')
        .or(`submitted_at.gte.${since},reviewed_at.gte.${since}`).order('submitted_at')),
      pageAll(() => supabase.from('mentorship_requests').select('status, topic_id, created_at, updated_at').gte('created_at', since).order('created_at')),
      withFallback('assigned_at, ended_at, is_active, ended_by', 'assigned_at, ended_at, is_active',
        { table: 'mentorship_assignments', column: 'ended_by', note: 'ended_by_tracking' },
        q => q.or(`assigned_at.gte.${since},ended_at.gte.${since}`).order('assigned_at')),
      withFallback('started_at, ended_at, status, call_type', 'started_at, ended_at, status',
        { table: 'video_sessions', column: 'call_type', note: 'call_type_tracking' },
        q => q.gte('started_at', since).order('started_at')),
      pageAll(() => supabase.from('support_tickets').select('status, created_at, updated_at')
        .or(`created_at.gte.${since},updated_at.gte.${since}`).order('created_at')),
      pageAll(() => supabase.from('topics').select('id, name')),
      // Newest first, so that if the cap bites it is the oldest part that is cut.
      pageAllCapped(() => supabase.from('messages').select('from_id, created_at').gte('created_at', since).order('created_at', { ascending: false }), REPORT_MESSAGE_PAGE_CAP),
    ]);
    notes.messages_truncated = msgs.truncated;

    const [activeMentorships, openTickets, totalUsers, totalMentors, oldest] = await Promise.all([
      count(supabase.from('mentorship_assignments').select('id', { count: 'exact', head: true }).eq('is_active', true)),
      count(supabase.from('support_tickets').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress'])),
      count(supabase.from('users').select('telegram_id', { count: 'exact', head: true })),
      count(supabase.from('users').select('telegram_id', { count: 'exact', head: true }).eq('role', 'mentor')),
      supabase.from('mentorship_requests').select('created_at', { count: 'exact' }).eq('status', 'pending').order('created_at', { ascending: true }).limit(1),
    ]);
    const oldestAt = oldest.data?.[0]?.created_at;
    const snapshot = {
      active_mentorships: activeMentorships, open_tickets: openTickets, total_users: totalUsers, total_mentors: totalMentors,
      pending_requests: oldest.count || 0,
      oldest_pending_days: oldestAt ? Math.floor((now - new Date(oldestAt).getTime()) / DAY_MS) : 0,
    };

    const topicNames = Object.fromEntries(topicRows.map(t => [t.id, t.name]));
    return buildReport({ now, days, tzMin, snapshot, notes, data: { users, applications, requests, assignments, sessions, tickets, messages: msgs.rows, topicNames } });
  }

  router.get('/reports', async (req, res) => {
    try {
      const { days, tz } = reportParams(req);
      res.json(await buildReportFor(days, tz));
    } catch (err) {
      console.error('[admin] report failed:', err.message);
      res.status(500).json({ error: 'Could not build the report: ' + err.message });
    }
  });

  // One place that turns ?section=&days=&tz= into a file, for both the download
  // and the send-to-Telegram routes. section "full" is the whole report as JSON.
  async function buildReportFile(section, days, tz) {
    if (section !== 'full' && !SECTIONS.includes(section)) {
      const e = new Error('Choose one of: ' + [...SECTIONS, 'full'].join(', ')); e.status = 400; throw e;
    }
    const report = await buildReportFor(days, tz);
    if (section === 'full') {
      return { report, filename: exportName(report, 'full', 'json'), contentType: 'application/json', content: JSON.stringify(report, null, 2) };
    }
    const table = sectionTable(report, section);
    // The BOM makes Excel read the file as UTF-8, so Amharic shows correctly.
    return { report, filename: exportName(report, section, 'csv'), contentType: 'text/csv', content: '\uFEFF' + toCsv(table.columns, table.rows) };
  }

  router.get('/reports/export', async (req, res) => {
    try {
      const section = String(req.query.section || 'summary');
      const { days, tz } = reportParams(req);
      const f = await buildReportFile(section, days, tz);
      await logAudit(req.telegramUser.id, 'report_export', null, 'report', { section, days }).catch(() => { });
      res.setHeader('Content-Type', f.contentType + '; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${f.filename}"`);
      res.send(f.content);
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error('[admin] report export failed:', err.message);
      res.status(500).json({ error: 'Could not export the report: ' + err.message });
    }
  });

  // POST /api/admin/reports/export/telegram { section, days, tz }
  // Sends the same file to the admin's own Telegram chat with the bot. Telegram's
  // in-app browser often blocks downloads from a web page, and this works on
  // every device.
  router.post('/reports/export/telegram', async (req, res) => {
    try {
      const section = String(req.body?.section || 'summary');
      const days = Math.min(Math.max(parseInt(req.body?.days, 10) || 30, 1), 365);
      const tz = Math.min(Math.max(parseInt(req.body?.tz, 10) || 0, -840), 840);
      const f = await buildReportFile(section, days, tz);
      const { bot } = require('../bot');
      const sent = await bot.sendDocument(req.telegramUser.id, Buffer.from(f.content, 'utf8'),
        { caption: `Holy Helper report: ${f.filename.replace(/^holy-report-|\.(csv|json)$/g, '').replace(/_/g, ' ')}` },
        { filename: f.filename, contentType: f.contentType });
      if (sent && sent.silenced) return res.status(409).json({ error: 'You are logged out of the bot, so it cannot message you. Open the bot and sign in again.' });
      await logAudit(req.telegramUser.id, 'report_export', null, 'report', { section, days, via: 'telegram' }).catch(() => { });
      res.json({ success: true, filename: f.filename });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error('[admin] report send failed:', err.message);
      res.status(500).json({ error: 'Could not send the file to your Telegram chat. Open the bot once, press Start, and try again.' });
    }
  });

  router.get('/stats', async (req, res) => {
    const today = new Date(); today.setHours(0, 0, 0, 0);

    const [total, todayUsers, mentors, pendingApps, flaggedMsgs, openTickets] = await Promise.all([
      supabase.from('users').select('telegram_id', { count: 'exact', head: true }),
      supabase.from('users').select('telegram_id', { count: 'exact', head: true }).gte('created_at', today.toISOString()),
      supabase.from('users').select('telegram_id', { count: 'exact', head: true }).eq('role', 'mentor'),
      supabase.from('mentor_applications').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('messages').select('id', { count: 'exact', head: true }).eq('is_flagged', true),
      supabase.from('support_tickets').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress']),
    ]);

    res.json({
      total_users: total.count || 0,
      new_today: todayUsers.count || 0,
      active_mentors: mentors.count || 0,
      pending_applications: pendingApps.count || 0,
      flagged_messages: flaggedMsgs.count || 0,
      open_tickets: openTickets.count || 0,
    });
  });

  // ==================== ACTIVITY CHART ====================
  router.get('/activity', async (req, res) => {
    const { data, error } = await supabase.rpc('get_daily_active_users', { days: 7 });
    if (error) return res.status(500).json({ error: error.message });
    // Transform to { labels: [], counts: [] } for frontend
    const labels = data.map(d => d.date);
    const counts = data.map(d => d.active);
    res.json({ labels, counts });
  });

  // ==================== USER DETAILS ====================
  router.get('/users/:id', async (req, res) => {
    const { id } = req.params;
    const { data, error } = await supabase.from('users').select('*').eq('telegram_id', id).single();
    if (error) return res.status(404).json({ error: 'User not found' });
    res.json(data);
  });

  router.get('/users/:id/messages', async (req, res) => {
    const { id } = req.params;
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .or(`from_id.eq.${id},to_id.eq.${id}`)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ messages: data || [] });
  });

  router.get('/users/:id/sessions', async (req, res) => {
    const { id } = req.params;
    const { data: sessions, error } = await withCallType(typed => supabase
      .from('video_sessions')
      .select(`
        id, room_name, title, is_group, ${typed ? 'call_type,' : ''} status, scheduled_at, started_at, ended_at,
        host:host_id(telegram_id, anonymous_id),
        session_participants(telegram_id, joined_at, left_at, user:telegram_id(anonymous_id))
      `)
      .eq('host_id', id)
      .order('created_at', { ascending: false }));

    if (error) return res.status(500).json({ error: error.message });

    const ids = (sessions || []).map(s => s.id);
    const { data: adminEnds } = ids.length
      ? await supabase.from('audit_logs').select('target_id').eq('action', 'admin_end_session').in('target_id', ids)
      : { data: [] };
    const adminEndedIds = new Set((adminEnds || []).map(a => a.target_id));

    res.json({ sessions: (sessions || []).map(s => formatSessionDetail(s, adminEndedIds)) });
  });

  // ==================== USERS LIST (paginated) ====================
  router.get('/users', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = 25;
    const offset = (page - 1) * limit;

    let query = supabase.from('users').select('*, user_settings(display_name, bio)', { count: 'exact' });

    if (req.query.search) query = query.ilike('anonymous_id', `%${req.query.search}%`);
    if (req.query.role) query = query.eq('role', req.query.role);

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) return res.status(500).json({ error: error.message });
    res.json({ users: data || [], total: count || 0, page, pages: Math.ceil((count || 0) / limit) });
  });

  // ==================== USER ACTIONS ====================
  router.patch('/users/:id/role', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const telegram_id = parseInt(req.params.id);
    const { role } = req.body;

    if (!['user', 'mentor'].includes(role)) return res.status(400).json({ error: 'Invalid role' });

    await supabase.from('users').update({ role }).eq('telegram_id', telegram_id);

    if (role === 'mentor') {
      await supabase.from('mentors').upsert({ telegram_id }, { onConflict: 'telegram_id' });
      await supabase.from('user_settings').upsert({ telegram_id }, { onConflict: 'telegram_id' });
      await cleanUpMenteeSide(telegram_id);
    }

    await logAudit(admin_id, 'change_role', telegram_id, 'user', { new_role: role });
    res.json({ success: true });
  });

  router.patch('/users/:id/ban', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const telegram_id = parseInt(req.params.id);
    const { banned } = req.body;

    await supabase.from('users').update({ is_banned: !!banned }).eq('telegram_id', telegram_id);
    await logAudit(admin_id, banned ? 'ban_user' : 'unban_user', telegram_id, 'user');
    res.json({ success: true });
  });

  router.delete('/users/:id/delete', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const telegram_id = parseInt(req.params.id);

    const { data: user } = await supabase.from('users').select('anonymous_id').eq('telegram_id', telegram_id).single();
    if (!user) return res.status(404).json({ error: 'User not found' });

    const { error } = await supabase.from('users').delete().eq('telegram_id', telegram_id);
    if (error) return res.status(500).json({ error: error.message });

    await logAudit(admin_id, 'delete_user', telegram_id, 'user', { anonymous_id: user.anonymous_id });
    res.json({ success: true });
  });

  // ==================== MENTOR APPLICATIONS ====================
  router.get('/applications', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = 20;
    const offset = (page - 1) * limit;
    const status = req.query.status === 'all' ? null : (req.query.status || 'pending');

    let query = supabase
      .from('mentor_applications')
      .select('*, user:users(anonymous_id, sex, age_range, created_at)', { count: 'exact' });

    if (status) query = query.eq('status', status);

    const { data, count, error } = await query
      .order('submitted_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) return res.status(500).json({ error: error.message });

    res.json({ applications: data || [], total: count || 0, page, pages: Math.ceil((count || 0) / limit) });
  });

  router.patch('/applications/:id', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const { action, admin_note } = req.body;
    if (!['approved', 'rejected'].includes(action)) return res.status(400).json({ error: 'Invalid action' });

    const { data: app, error: appErr } = await supabase
      .from('mentor_applications')
      .update({ status: action, admin_note, reviewed_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (appErr) return res.status(500).json({ error: appErr.message });

    if (action === 'approved') {
      // IMPORTANT: users.sex is the mentor's biological sex — never overwrite it.
      // The sex value from the application is the mentor's MENTEE PREFERENCE
      // (which mentees they want to serve). Store it in preferred_mentee_sex.
      const updateData = { role: 'mentor' };
      if (app.sex) {
        // 'M' → only male mentees  |  'F' → only female mentees  |  'prefer_not' → both
        updateData.preferred_mentee_sex = app.sex;
      }

      await supabase.from('users').update(updateData).eq('telegram_id', app.telegram_id);
      await supabase.from('mentors').upsert({ telegram_id: app.telegram_id }, { onConflict: 'telegram_id' });
      await cleanUpMenteeSide(app.telegram_id);
      const { notifyMentorApproved } = require('../bot');
      await notifyMentorApproved(app.telegram_id);
    } else {
      const { notifyMentorRejected } = require('../bot');
      await notifyMentorRejected(app.telegram_id);
    }

    await logAudit(admin_id, `application_${action}`, app.telegram_id, 'mentor_application', { app_id: app.id });
    res.json({ success: true, application: app });
  });

  router.post('/applications/:id/contact', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const { message } = req.body;
    if (!message || !message.trim()) return res.status(400).json({ error: 'message required' });

    const { data: app, error: appErr } = await supabase
      .from('mentor_applications')
      .select('telegram_id')
      .eq('id', req.params.id)
      .single();

    if (appErr || !app) return res.status(404).json({ error: 'Application not found' });

    const { data: settings } = await supabase
      .from('user_settings')
      .select('language')
      .eq('telegram_id', app.telegram_id)
      .single();
    const lang = settings?.language || 'en';

    const { sendCard } = require('../bot');
    await sendCard(app.telegram_id, {
      icon: '💌',
      title: lang === 'am' ? 'መልእክት ከአማካሪ ቡድን' : 'Message from the Mentorship Team',
      body: lang === 'am' ? 'ስለ አማካሪነት ማመልከቻዎ፦' : 'Regarding your mentor application:',
      quote: message.trim(),
      footer: lang === 'am' ? 'እግዚአብሔር ይባርክዎ 🙏' : 'God bless you 🙏',
    }, { label: lang === 'am' ? 'መተግበሪያውን ክፈት' : 'Open App' });

    await logAudit(admin_id, 'application_contact', app.telegram_id, 'mentor_application', {
      app_id: req.params.id,
      message: message.trim().substring(0, 300),
    });

    res.json({ success: true });
  });

  // ==================== MESSAGES ====================
  router.get('/messages', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = 50;
    const offset = (page - 1) * limit;

    let query = supabase.from('messages').select('*', { count: 'exact' });
    if (req.query.flagged === 'true') query = query.eq('is_flagged', true);

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) return res.status(500).json({ error: error.message });
    res.json({ messages: data || [], total: count || 0, page, pages: Math.ceil((count || 0) / limit) });
  });

  router.patch('/messages/:id/unflag', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const { id } = req.params;
    const { error } = await supabase
      .from('messages')
      .update({ is_flagged: false })
      .eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    await logAudit(admin_id, 'unflag_message', id, 'message');
    res.json({ success: true });
  });

  router.delete('/messages/:id', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const { id } = req.params;
    const { error } = await supabase
      .from('messages')
      .delete()
      .eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    await logAudit(admin_id, 'delete_message', id, 'message');
    res.json({ success: true });
  });

  // ==================== CONVERSATIONS ====================
  router.get('/conversations', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.max(1, parseInt(req.query.limit) || 25);
    const offset = (page - 1) * limit;

    const { mentor_id, mentee_id, mentor_search, mentee_search } = req.query;

    let query = supabase
      .from('mentorship_assignments')
      .select('*, mentor:mentor_id(telegram_id, anonymous_id), mentee:user_id(telegram_id, anonymous_id)', { count: 'exact' });

    if (mentor_id) {
      query = query.eq('mentor_id', mentor_id);
    }
    if (mentee_id) {
      query = query.eq('user_id', mentee_id);
    }

    if (mentor_search) {
      const { data: mentors, error: mErr } = await supabase
        .from('users')
        .select('telegram_id')
        .ilike('anonymous_id', `%${mentor_search}%`);
      if (!mErr && mentors) {
        query = query.in('mentor_id', mentors.map(m => m.telegram_id));
      }
    }

    if (mentee_search) {
      const { data: mentees, error: meErr } = await supabase
        .from('users')
        .select('telegram_id')
        .ilike('anonymous_id', `%${mentee_search}%`);
      if (!meErr && mentees) {
        query = query.in('user_id', mentees.map(m => m.telegram_id));
      }
    }

    const { data: assignmentsRaw, count, error } = await query
      .order('assigned_at', { ascending: false });

    if (error) return res.status(500).json({ error: error.message });

    // Dedupe: two people share ONE message thread no matter who is the
    // mentor, so the key must ignore direction. (Keying on mentor_user
    // showed the same chat twice when a pair had assignment rows in both
    // directions, e.g. role swapped while testing or a re-match the other
    // way round.) Prefer an active assignment, then the most recent one;
    // rows arrive ordered by assigned_at desc.
    const byPair = new Map();
    for (const a of (assignmentsRaw || [])) {
      const key = [String(a.mentor_id), String(a.user_id)].sort().join('_');
      const kept = byPair.get(key);
      if (!kept || (!kept.is_active && a.is_active)) byPair.set(key, a);
    }
    const assignments = [...byPair.values()];

    if (!assignments || assignments.length === 0) {
      return res.json({ conversations: [], total: 0, page, pages: 0 });
    }

    // Fetch stats and last message details in parallel
    const conversations = await Promise.all(assignments.map(async (a) => {
      const { data: msgs } = await supabase
        .from('messages')
        .select('content, created_at, is_read, from_id, to_id')
        .or(`and(from_id.eq.${a.mentor_id},to_id.eq.${a.user_id}),and(from_id.eq.${a.user_id},to_id.eq.${a.mentor_id})`)
        .order('created_at', { ascending: false })
        .limit(1000);

      const last_msg = msgs && msgs[0];
      const total_msgs = msgs ? msgs.length : 0;
      const total_unread = msgs ? msgs.filter(m => !m.is_read).length : 0;

      return {
        mentor_id: a.mentor_id,
        mentor_anonymous_id: a.mentor?.anonymous_id || `Mentor_${a.mentor_id}`,
        mentee_id: a.user_id,
        mentee_anonymous_id: a.mentee?.anonymous_id || `Mentee_${a.user_id}`,
        last_message: last_msg ? last_msg.content : null,
        last_message_time: last_msg ? last_msg.created_at : null,
        message_count: total_msgs,
        unread_count: total_unread
      };
    }));

    // Sort by activity time descending (most recent first)
    conversations.sort((x, y) => {
      const timeX = x.last_message_time ? new Date(x.last_message_time).getTime() : 0;
      const timeY = y.last_message_time ? new Date(y.last_message_time).getTime() : 0;
      return timeY - timeX;
    });

    // Paginate in memory
    const paginatedConvs = conversations.slice(offset, offset + limit);

    // Count AFTER dedupe; the raw `count` includes the duplicate rows.
    res.json({
      conversations: paginatedConvs,
      total: conversations.length,
      page,
      pages: Math.ceil(conversations.length / limit)
    });
  });

  router.get('/conversations/:mentor_id/:mentee_id/messages', async (req, res) => {
    const { mentor_id, mentee_id } = req.params;
    const limit = Math.min(100, parseInt(req.query.limit) || 100);
    const before = req.query.before;

    const { data: users } = await supabase
      .from('users')
      .select('telegram_id, anonymous_id')
      .in('telegram_id', [mentor_id, mentee_id]);

    const userMap = {};
    users?.forEach(u => {
      userMap[u.telegram_id] = u.anonymous_id;
    });

    let query = supabase
      .from('messages')
      .select('*')
      .or(`and(from_id.eq.${mentor_id},to_id.eq.${mentee_id}),and(from_id.eq.${mentee_id},to_id.eq.${mentor_id})`);

    if (before) {
      query = query.lt('created_at', before);
    }

    const { data: messages, error } = await query
      .order('created_at', { ascending: false })
      .limit(limit + 1);

    if (error) return res.status(500).json({ error: error.message });

    const has_more = messages.length > limit;
    const sliced = messages.slice(0, limit);

    // Replies carry a quote of the message they answer. When that original is
    // older than this page, look it up (this conversation only) so the quote
    // can still be drawn, same as the mini-app does for its history window.
    const inPage = new Set(sliced.map(m => String(m.id)));
    const missingParents = [...new Set(sliced
      .filter(m => m.parent_id && !inPage.has(String(m.parent_id)))
      .map(m => String(m.parent_id)))];
    const parentMap = new Map();
    if (missingParents.length) {
      const { data: parents } = await supabase
        .from('messages')
        .select('id, from_id, content, file_type, is_deleted')
        .in('id', missingParents)
        .or(`and(from_id.eq.${mentor_id},to_id.eq.${mentee_id}),and(from_id.eq.${mentee_id},to_id.eq.${mentor_id})`);
      (parents || []).forEach(p => parentMap.set(String(p.id), {
        id: p.id, from_id: p.from_id, content: p.content,
        file_type: p.file_type || null, is_deleted: !!p.is_deleted
      }));
    }

    const responseMessages = sliced.map(m => ({
      parent_id: m.parent_id || null,
      parent_preview: m.parent_id ? (parentMap.get(String(m.parent_id)) || null) : null,
      read_at: m.read_at || null,
      id: m.id,
      from_id: m.from_id,
      to_id: m.to_id,
      from_anonymous_id: userMap[m.from_id] || `User_${m.from_id}`,
      to_anonymous_id: userMap[m.to_id] || `User_${m.to_id}`,
      content: m.content,
      created_at: m.created_at,
      is_read: m.is_read,
      is_flagged: m.is_flagged,
      edited_at: m.edited_at,
      is_deleted: m.is_deleted,
      file_id: m.file_id || null,
      file_type: m.file_type || null,
      file_name: m.file_name || null,
      file_size: m.file_size || null,
      mime_type: m.mime_type || null,
      duration: m.duration || null
    }));

    res.json({
      messages: responseMessages,
      has_more
    });
  });

  // GET /api/admin/messages/file/:file_id – stream a voice/photo/document
  // attachment for admin review. Mirrors the same proxy pattern used by
  // /api/messages/file/:file_id (routes/messages.js): the bot token never
  // leaves the server, we just resolve Telegram's file_path and pipe the
  // bytes through. Already admin-gated by the router.use(requireAuth,
  // requireAdmin) at the top of this file — no extra check needed here.
  router.get('/messages/file/:file_id', async (req, res) => {
    const { file_id } = req.params;
    const token = process.env.TELEGRAM_BOT_TOKEN;

    try {
      const { data } = await axios.get(`https://api.telegram.org/bot${token}/getFile`, {
        params: { file_id }
      });

      if (!data.ok || !data.result?.file_path) {
        return res.status(404).json({ error: 'File not found' });
      }

      const fileUrl = `https://api.telegram.org/file/bot${token}/${data.result.file_path}`;
      const fileRes = await axios.get(fileUrl, { responseType: 'stream' });

      if (fileRes.headers['content-type']) res.setHeader('Content-Type', fileRes.headers['content-type']);
      if (fileRes.headers['content-length']) res.setHeader('Content-Length', fileRes.headers['content-length']);
      res.setHeader('Cache-Control', 'private, max-age=86400');

      fileRes.data.pipe(res);
    } catch (err) {
      console.error('[GET /admin/messages/file/:file_id] Error:', err.message);
      res.status(500).json({ error: 'Failed to fetch file' });
    }
  });

  router.get('/search/users', async (req, res) => {
    const q = req.query.q;
    if (!q) return res.json([]);
    const { data, error } = await supabase
      .from('users')
      .select('telegram_id, anonymous_id, role')
      .ilike('anonymous_id', `%${q}%`)
      .limit(10);
    if (error) return res.status(500).json({ error: error.message });
    res.json(data || []);
  });

  // ==================== SUPPORT TICKETS ====================
  router.get('/tickets', async (req, res) => {
    const { status } = req.query;
    let query = supabase
      .from('support_tickets')
      .select('*, user:telegram_id(anonymous_id)');

    if (status) {
      query = query.eq('status', status);
    } else {
      query = query.in('status', ['open', 'in_progress', 'resolved', 'closed']);
    }

    const { data: tickets, error } = await query.order('created_at', { ascending: false });

    if (error) return res.status(500).json({ error: error.message });
    if (!tickets || tickets.length === 0) return res.json([]);

    // Fetch reply threads metadata for counts and preview
    const ticketIds = tickets.map(t => t.id);
    const { data: replies } = await supabase
      .from('ticket_replies')
      .select('*')
      .in('ticket_id', ticketIds)
      .order('created_at', { ascending: true });

    const replyMap = {};
    if (replies) {
      for (const r of replies) {
        if (!replyMap[r.ticket_id]) replyMap[r.ticket_id] = [];
        replyMap[r.ticket_id].push(r);
      }
    }

    const result = tickets.map(t => {
      const thread = replyMap[t.id] || [];
      const lastReply = thread.length > 0 ? thread[thread.length - 1] : null;
      return {
        ...t,
        reply_count: thread.length || t.reply_count || 0,
        last_reply_at: lastReply ? lastReply.created_at : (t.last_reply_at || t.created_at),
        last_reply_sender: lastReply ? lastReply.sender_type : (t.admin_reply ? 'admin' : null),
        last_reply_preview: lastReply ? lastReply.content : (t.admin_reply || null)
      };
    });

    res.json(result);
  });

  // GET /api/admin/tickets/:id/replies – get all replies for a ticket
  router.get('/tickets/:id/replies', async (req, res) => {
    const { data, error } = await supabase
      .from('ticket_replies')
      .select('*')
      .eq('ticket_id', req.params.id)
      .order('created_at', { ascending: true });

    if (error) return res.status(500).json({ error: error.message });
    res.json(data || []);
  });

  router.patch('/tickets/:id', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const { admin_reply, reply, status } = req.body;
    const replyText = (reply || admin_reply || '').trim();

    // Fetch target ticket first
    const { data: ticket, error: fetchErr } = await supabase
      .from('support_tickets')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (fetchErr || !ticket) return res.status(404).json({ error: 'Ticket not found' });

    const now = new Date().toISOString();
    const updatedStatus = status || ticket.status;
    const statusChanged = updatedStatus !== ticket.status;
    let newReplyCount = ticket.reply_count || 0;

    if (replyText) {
      // Save in ticket_replies
      const { error: replyErr } = await supabase
        .from('ticket_replies')
        .insert({
          ticket_id: req.params.id,
          sender_type: 'admin',
          sender_id: admin_id,
          content: replyText,
          created_at: now
        });
      if (replyErr) console.error('[admin] Failed to insert ticket_reply:', replyErr.message);

      newReplyCount += 1;
    }

    const isResolvedOrClosed = updatedStatus === 'resolved' || updatedStatus === 'closed';
    const resolvedBy = statusChanged
      ? (isResolvedOrClosed ? 'admin' : null)
      : ticket.resolved_by;

    const { data, error } = await supabase
      .from('support_tickets')
      .update({
        admin_reply: replyText || ticket.admin_reply,
        status: updatedStatus,
        resolved_by: resolvedBy,
        last_reply_at: (replyText || statusChanged) ? now : (ticket.last_reply_at || now),
        reply_count: newReplyCount,
        updated_at: now
      })
      .eq('id', req.params.id)
      .select('*, user:telegram_id(anonymous_id)')
      .single();

    if (error) return res.status(500).json({ error: error.message });

    await logAudit(admin_id, 'ticket_reply', null, 'support_ticket', { ticket_id: req.params.id, status: updatedStatus });

    // Let every admin dashboard (not just this one) refresh its ticket list
    // and open-ticket badge in real time.
    if (io) {
      io.emit('new_ticket_reply', {
        ticket_id: ticket.id,
        subject: ticket.subject,
        sender_type: 'admin',
        status: updatedStatus,
        created_at: now
      });
    }

    // Notify the user on any reply OR status change — not just when text was typed
    if (replyText || statusChanged) {
      const STATUS_LABEL = { open: 'Open', in_progress: 'In Progress', resolved: 'Resolved', closed: 'Closed' };
      const statusLabel = STATUS_LABEL[updatedStatus] || updatedStatus;

      // 1. Socket.IO notification to online user
      const onlineUsers = global.onlineUsers || req.app.get('onlineUsers');
      const targetSocketId = onlineUsers?.get(String(ticket.telegram_id));
      if (io && targetSocketId) {
        io.to(targetSocketId).emit('ticket_reply', {
          ticket_id: ticket.id,
          subject: ticket.subject,
          reply: replyText || null,
          status: updatedStatus,
          status_label: statusLabel,
          created_at: now
        });
      }

      // 2. Telegram notification: "Message from Admin" + the reply (see bot.js)
      try {
        const { notifyUserTicketUpdate } = require('../bot');
        await notifyUserTicketUpdate(ticket.telegram_id, { reply: replyText, subject: ticket.subject, status: updatedStatus, outreach: ticket.category === 'admin_outreach' });
      } catch (botErr) {
        console.error('[admin] Failed to send Telegram notification for ticket update:', botErr.message);
      }
    }

    res.json(data);
  });

  // ==================== BROADCAST ====================
  // Parks the file in the admin's own Telegram chat purely to mint a reusable
  // file_id (same approach as avatars). Every member then gets that file_id, so
  // the bytes are uploaded once no matter how many people receive it. The kind
  // is read back from Telegram's reply, so a video it re-labels as a document
  // is still sent the right way.
  async function storeBroadcastMedia(file, adminId) {
    const { bot } = require('../bot');
    const chatId = process.env.ADMIN_TELEGRAM_ID || adminId;
    const mime = file.mimetype || '';
    const opts = { disable_notification: true };
    const fileOpts = { filename: file.originalname, contentType: mime };

    let sent;
    if (mime === 'image/gif') sent = await bot.sendAnimation(chatId, file.buffer, opts, fileOpts);
    else if (mime.startsWith('image/') && file.size <= 10 * 1024 * 1024) sent = await bot.sendPhoto(chatId, file.buffer, opts, fileOpts);
    else if (mime.startsWith('video/')) sent = await bot.sendVideo(chatId, file.buffer, opts, fileOpts);
    else if (mime === 'audio/ogg') sent = await bot.sendVoice(chatId, file.buffer, opts, fileOpts);
    else if (mime.startsWith('audio/')) sent = await bot.sendAudio(chatId, file.buffer, opts, fileOpts);
    else sent = await bot.sendDocument(chatId, file.buffer, opts, fileOpts);

    if (sent.photo) return { type: 'photo', file_id: sent.photo[sent.photo.length - 1].file_id };
    if (sent.animation) return { type: 'animation', file_id: sent.animation.file_id };
    if (sent.video) return { type: 'video', file_id: sent.video.file_id };
    if (sent.voice) return { type: 'voice', file_id: sent.voice.file_id };
    if (sent.audio) return { type: 'audio', file_id: sent.audio.file_id };
    if (sent.document) return { type: 'document', file_id: sent.document.file_id };
    throw new Error('Telegram did not return a file');
  }

  // Accepts JSON ({ message, role_filter }) for text-only broadcasts, or
  // multipart/form-data (message, role_filter, media) when a file is attached.
  router.post('/broadcast', (req, res, next) => {
    if (!req.is('multipart/form-data')) return next();
    broadcastUpload.single('media')(req, res, (err) => {
      if (!err) return next();
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'That file is over 50 MB.' : err.message });
    });
  }, async (req, res) => {
    const admin_id = req.telegramUser.id;
    const role_filter = req.body.role_filter || undefined;
    const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
    const file = req.file;

    if (!message && !file) return res.status(400).json({ error: 'Add a message or attach a file.' });
    // Telegram caps captions at 1024 characters and plain messages at 4096.
    if (message.length > (file ? 1024 : 4096)) {
      return res.status(400).json({ error: file ? 'Captions can be up to 1024 characters.' : 'Message is too long.' });
    }

    try {
      const media = file ? await storeBroadcastMedia(file, admin_id) : null;
      if (message) io.emit('broadcast', { message, from: 'admin' });

      const { broadcastToAll } = require('../bot');
      const result = await broadcastToAll(message, role_filter, media);

      await logAudit(admin_id, 'broadcast', null, 'all', {
        message: message.substring(0, 100),
        role_filter,
        media_type: media?.type,
        file_id: media?.file_id,
        sent: result.sent,
        failed: result.failed,
      });
      res.json({ sent_to: result.sent, failed: result.failed });
    } catch (err) {
      console.error('[admin] broadcast failed:', err.message);
      res.status(500).json({ error: 'Broadcast failed. Check that the bot can message the admin chat.' });
    }
  });

  // ==================== AUDIT LOGS ====================
  router.get('/audit-logs', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = 50;
    const offset = (page - 1) * limit;

    let query = supabase.from('audit_logs').select('*', { count: 'exact' });
    if (req.query.action) query = query.eq('action', req.query.action);

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) return res.status(500).json({ error: error.message });
    res.json({ logs: data || [], total: count || 0, page, pages: Math.ceil((count || 0) / limit) });
  });

  // ==================== EXPORT CSV ====================
  router.get('/export/:table', async (req, res) => {
    const allowed = ['users', 'messages', 'video_sessions', 'mentor_applications', 'support_tickets'];
    if (!allowed.includes(req.params.table)) return res.status(400).json({ error: 'Table not exportable' });

    const { data, error } = await supabase.from(req.params.table).select('*').limit(10000);
    if (error) return res.status(500).json({ error: error.message });
    if (!data?.length) return res.json([]);

    const headers = Object.keys(data[0]).join(',');
    const rows = data.map(row => Object.values(row).map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const csv = `${headers}\n${rows}`;

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.table}-export.csv"`);
    res.send(csv);
  });

  // ==================== MENTORSHIP ====================
  router.get('/mentorship', async (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page) || 1);
      const limit = 20;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';

      let query = supabase
        .from('users')
        .select(`
          telegram_id,
          anonymous_id,
          user_settings(bio),
          mentorship_assignments!mentor_id(
            assigned_at,
            is_active,
            mentee:user_id(
              telegram_id,
              anonymous_id,
              last_active,
              session_participants(session_id)
            )
          )
        `, { count: 'exact' })
        .eq('role', 'mentor');

      if (search) {
        query = query.ilike('anonymous_id', `%${search}%`);
      }

      const { data: mentors, count, error } = await query
        .order('anonymous_id', { ascending: true })
        .range(offset, offset + limit - 1);

      if (error) return res.status(500).json({ error: error.message });

      const formattedMentors = (mentors || []).map(m => {
        const activeAssignments = (m.mentorship_assignments || []).filter(a => a.is_active && a.mentee);
        return {
          mentor_id: m.telegram_id,
          mentor_anonymous_id: m.anonymous_id,
          mentor_bio: m.user_settings?.bio || null,
          mentees: activeAssignments.map(a => ({
            mentee_id: a.mentee.telegram_id,
            mentee_anonymous_id: a.mentee.anonymous_id,
            assigned_at: a.assigned_at,
            last_active: a.mentee.last_active,
            session_count: a.mentee.session_participants ? a.mentee.session_participants.length : 0
          }))
        };
      });

      res.json({
        mentors: formattedMentors,
        total: count || 0,
        page,
        pages: Math.ceil((count || 0) / limit)
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ==================== DISQUALIFY MENTOR ====================
  router.patch('/mentors/:id/disqualify', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const telegram_id = parseInt(req.params.id);

    await supabase.from('users').update({ role: 'user' }).eq('telegram_id', telegram_id);
    await supabase.from('mentors').update({ is_active: false }).eq('telegram_id', telegram_id);
    const { data: activeAssignments, error: activeErr } = await supabase
      .from('mentorship_assignments').select('id')
      .eq('mentor_id', telegram_id).eq('is_active', true);
    if (activeErr) {
      // Couldn't list them: fall back to the original bulk close.
      await supabase.from('mentorship_assignments')
        .update({ is_active: false, ended_at: new Date().toISOString() })
        .eq('mentor_id', telegram_id)
        .eq('is_active', true);
    } else {
      for (const a of activeAssignments || []) {
        await closeAssignment(supabase, a.id, { endedBy: 'admin' });
      }
    }

    await logAudit(admin_id, 'disqualify_mentor', telegram_id, 'mentor');
    res.json({ success: true });
  });

  // ==================== LIVE SESSIONS ====================
  // Currently-active video sessions with their live participant lists.
  // Note: only metadata is available here (who's in the room, since when) —
  // the actual audio/video runs peer-to-peer over Jitsi and never touches
  // this server, so it can't be "watched" from this endpoint.
  router.get('/sessions/live', async (req, res) => {
    try {
      const { data: sessions, error } = await withCallType(typed => supabase
        .from('video_sessions')
        .select(`
          id, room_name, title, is_group, ${typed ? 'call_type,' : ''} status, scheduled_at, started_at, ended_at,
          host:host_id(telegram_id, anonymous_id),
          session_participants(telegram_id, joined_at, left_at, user:telegram_id(anonymous_id))
        `)
        .eq('status', 'active')
        .order('started_at', { ascending: false }));

      if (error) return res.status(500).json({ error: error.message });

      const formatted = (sessions || []).map(s => {
        const detail = formatSessionDetail(s);
        detail.participants = detail.participants.filter(p => p.still_in_session);
        detail.participant_count = detail.participants.length;
        detail.duration_seconds = detail.total_duration_seconds; // back-compat with existing frontend field name
        return detail;
      });

      res.json({ sessions: formatted, count: formatted.length });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Sessions that have been scheduled but haven't started yet — lets admins
  // see what's coming up (host, invited participants, and whether the
  // 10-minute "starting soon" reminder has gone out), not just what's live.
  router.get('/sessions/pending', async (req, res) => {
    try {
      const { data: sessions, error } = await supabase
        .from('video_sessions')
        .select(`
          id, room_name, title, is_group, scheduled_at, reminder_sent,
          host:host_id(telegram_id, anonymous_id),
          session_participants(telegram_id, user:telegram_id(anonymous_id))
        `)
        .eq('status', 'scheduled')
        .order('scheduled_at', { ascending: true });

      if (error) return res.status(500).json({ error: error.message });

      const formatted = (sessions || []).map(s => ({
        id: s.id,
        title: s.title,
        is_group: s.is_group,
        host: s.host?.anonymous_id || 'Unknown',
        host_id: s.host?.telegram_id || null,
        scheduled_at: s.scheduled_at,
        reminder_sent: s.reminder_sent,
        participant_count: (s.session_participants || []).length,
        participants: (s.session_participants || []).map(p => p.user?.anonymous_id || 'Unknown'),
      }));

      res.json({ sessions: formatted, count: formatted.length });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Paginated session history — all past (and current) sessions with total
  // duration and, once ended, who ended them (the host mentor, or an admin
  // via the force-end action below). Defaults to non-scheduled sessions.
  router.get('/sessions', async (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page) || 1);
      const limit = Math.max(1, parseInt(req.query.limit) || 20);
      const offset = (page - 1) * limit;
      const status = req.query.status || null;

      const callType = ['audio', 'video'].includes(req.query.call_type) ? req.query.call_type : null;

      const { data: sessions, count, error } = await withCallType(typed => {
        let query = supabase
          .from('video_sessions')
          .select(`
            id, room_name, title, is_group, ${typed ? 'call_type,' : ''} status, scheduled_at, started_at, ended_at,
            host:host_id(telegram_id, anonymous_id),
            session_participants(telegram_id, joined_at, left_at, user:telegram_id(anonymous_id))
          `, { count: 'exact' });

        query = status ? query.eq('status', status) : query.neq('status', 'scheduled');
        if (req.query.host_id) query = query.eq('host_id', parseInt(req.query.host_id));
        if (typed && callType) query = query.eq('call_type', callType);

        return query
          .order('started_at', { ascending: false, nullsFirst: false })
          .range(offset, offset + limit - 1);
      });

      if (error) return res.status(500).json({ error: error.message });

      const ids = (sessions || []).map(s => s.id);
      const { data: adminEnds } = ids.length
        ? await supabase.from('audit_logs').select('target_id').eq('action', 'admin_end_session').in('target_id', ids)
        : { data: [] };
      const adminEndedIds = new Set((adminEnds || []).map(a => a.target_id));

      const formatted = (sessions || []).map(s => formatSessionDetail(s, adminEndedIds));

      res.json({ sessions: formatted, total: count || 0, page, pages: Math.ceil((count || 0) / limit) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Full detail for one session, including anyone who has since left
  // (join/leave timestamps) — useful for reviewing a session after the fact.
  router.get('/sessions/:id', async (req, res) => {
    const { data: session, error } = await supabase
      .from('video_sessions')
      .select(`
        *,
        host:host_id(telegram_id, anonymous_id),
        session_participants(telegram_id, joined_at, left_at, user:telegram_id(anonymous_id))
      `)
      .eq('id', req.params.id)
      .single();

    if (error) return res.status(404).json({ error: 'Session not found' });

    const { data: adminEnds } = await supabase
      .from('audit_logs')
      .select('target_id')
      .eq('action', 'admin_end_session')
      .eq('target_id', req.params.id);

    res.json(formatSessionDetail(session, new Set((adminEnds || []).map(a => a.target_id))));
  });

  // Admin can force-end a live session (e.g. reported misconduct).
  // This is a visible action — every participant's client gets a
  // 'session_ended' event and their call is disconnected immediately.
  router.patch('/sessions/:id/end', async (req, res) => {
    const admin_id = req.telegramUser.id;
    const { data: session } = await supabase.from('video_sessions').select('id, status').eq('id', req.params.id).single();
    if (!session) return res.status(404).json({ error: 'Session not found' });
    if (session.status !== 'active') return res.status(400).json({ error: 'Session is not active' });

    await supabase.from('video_sessions').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', req.params.id);
    await supabase.from('session_participants').update({ left_at: new Date().toISOString() }).eq('session_id', req.params.id).is('left_at', null);

    io.emit('session_ended', { session_id: req.params.id, ended_by: 'admin' });
    io.emit('admin:session_activity', { type: 'ended_by_admin', session_id: req.params.id, at: new Date().toISOString() });

    await logAudit(admin_id, 'admin_end_session', req.params.id, 'video_session');
    res.json({ success: true });
  });

  // ==================== MENTORSHIP REQUEST LOG ====================
  router.get('/mentorship-requests', async (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page) || 1);
      const limit = Math.max(1, parseInt(req.query.limit) || 20);
      const offset = (page - 1) * limit;
      const status = (req.query.status && req.query.status !== 'all') ? req.query.status : null;

      let query = supabase
        .from('mentorship_requests')
        .select(`
          id,
          status,
          message,
          created_at,
          updated_at,
          mentor:mentor_id(telegram_id, anonymous_id, user_settings(display_name)),
          mentee:user_id(telegram_id, anonymous_id, user_settings(display_name)),
          topic:topic_id(name)
        `, { count: 'exact' });

      if (status) query = query.eq('status', status);

      const [
        { data, count, error },
        pendingCount,
        acceptedCount,
        rejectedCount,
        cancelledCount,
      ] = await Promise.all([
        query.order('created_at', { ascending: false }).range(offset, offset + limit - 1),
        supabase.from('mentorship_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('mentorship_requests').select('id', { count: 'exact', head: true }).eq('status', 'accepted'),
        supabase.from('mentorship_requests').select('id', { count: 'exact', head: true }).eq('status', 'rejected'),
        supabase.from('mentorship_requests').select('id', { count: 'exact', head: true }).eq('status', 'cancelled'),
      ]);

      if (error) return res.status(500).json({ error: error.message });

      res.json({
        requests: data || [],
        total: count || 0,
        page,
        pages: Math.ceil((count || 0) / limit),
        stats: {
          pending: pendingCount.count || 0,
          accepted: acceptedCount.count || 0,
          rejected: rejectedCount.count || 0,
          cancelled: cancelledCount.count || 0,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};