'use strict';

const express = require('express');
const { closeAssignment, recordMentorRating, notifyMentorWaitlist } = require('../utils');

// ─── Stats cache (1 hour TTL) ─────────────────────────────────────────────────
let statsCache = null;
let statsCacheTime = 0;
const STATS_TTL = 60 * 1000; // 1 minute: "live now" on the home card has to stay fresh

module.exports = function userRoutes(supabase, requireAuth) {
  const router = express.Router();

  // DELETE /api/users/me – a user deletes their own account
  router.delete('/me', requireAuth, async (req, res) => {
    const telegram_id = req.telegramUser.id;
    const { error } = await supabase.from('users').delete().eq('telegram_id', telegram_id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ success: true });
  });

  // GET /api/users/stats – dashboard counters
  router.get('/stats', requireAuth, async (req, res) => {
    // Return cached result if still fresh
    if (statsCache && Date.now() - statsCacheTime < STATS_TTL) {
      return res.json(statsCache);
    }

    const today = new Date(); today.setHours(0, 0, 0, 0);

    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [usersRes, mentorsRes, sessionsRes, liveRes, weekRes] = await Promise.all([
      supabase.from('users').select('telegram_id', { count: 'exact', head: true }).eq('is_banned', false),
      supabase.from('users').select('telegram_id', { count: 'exact', head: true }).eq('role', 'mentor').eq('is_banned', false),
      supabase.from('video_sessions').select('id', { count: 'exact', head: true }).eq('status', 'ended').gte('ended_at', today.toISOString()),
      // Live right now, and sessions that ran in the last 7 days (the home card shows both).
      supabase.from('video_sessions').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      supabase.from('video_sessions').select('id', { count: 'exact', head: true }).eq('status', 'ended').gte('ended_at', weekAgo.toISOString()),
    ]);

    statsCache = {
      total_users: usersRes.count || 0,
      active_mentors: mentorsRes.count || 0,
      sessions_today: sessionsRes.count || 0,
      live_now: liveRes.count || 0,
      sessions_week: (weekRes.count || 0) + (liveRes.count || 0),
    };
    statsCacheTime = Date.now();

    res.json(statsCache);
  });


  // GET /api/users/settings
  router.get('/settings', requireAuth, async (req, res) => {
    const { id } = req.telegramUser;
    const [settingsRes, userRes] = await Promise.all([
      supabase.from('user_settings').select('*').eq('telegram_id', id).single(),
      supabase.from('users').select('accepting_requests, remind_inactive_mentees, preferred_mentee_sex, rating, rating_count').eq('telegram_id', id).single()
    ]);
    if (settingsRes.error) return res.status(500).json({ error: settingsRes.error.message });
    // Separate query: the column only exists once its migration has been run.
    const callsRes = await supabase.from('users').select('allow_mentee_calls').eq('telegram_id', id).single();
    const merged = {
      ...settingsRes.data,
      allow_mentee_calls: !!callsRes.data?.allow_mentee_calls,
      accepting_requests: userRes.data ? userRes.data.accepting_requests !== false : true,
      remind_inactive_mentees: userRes.data ? userRes.data.remind_inactive_mentees !== false : true,
      preferred_mentee_sex: userRes.data?.preferred_mentee_sex || 'prefer_not',
      // The mentor's own average + number of ratings (same aggregate mentees
      // see on mentor cards). Never includes who rated.
      rating: Number(userRes.data?.rating) || 0,
      rating_count: Number(userRes.data?.rating_count) || 0
    };
    res.json(merged);
  });

  // PATCH /api/users/settings
  router.patch('/settings', requireAuth, async (req, res) => {
    const { id } = req.telegramUser;
    const allowed = ['display_name', 'notify_messages', 'notify_sessions', 'notify_daily_verse',
      'notify_streak_reminder', 'availability_start', 'availability_end', 'max_mentees', 'bio', 'specialization'];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }
    updates.updated_at = new Date().toISOString();

    // Check display_name uniqueness if updated
    if (updates.display_name !== undefined) {
      const trimmed = typeof updates.display_name === 'string' ? updates.display_name.trim() : '';
      if (!trimmed) {
        return res.status(400).json({ error: 'Display name cannot be empty' });
      }
      if (trimmed.length < 3 || trimmed.length > 30) {
        return res.status(400).json({ error: 'Display name must be between 3 and 30 characters' });
      }
      updates.display_name = trimmed;

      // Check collision in user_settings (other users) and users.anonymous_id (other users)
      const [{ data: settingsCollision }, { data: usersCollision }] = await Promise.all([
        supabase
          .from('user_settings')
          .select('telegram_id')
          .ilike('display_name', trimmed)
          .neq('telegram_id', id)
          .limit(1)
          .maybeSingle(),
        supabase
          .from('users')
          .select('telegram_id')
          .ilike('anonymous_id', trimmed)
          .neq('telegram_id', id)
          .limit(1)
          .maybeSingle()
      ]);

      if (settingsCollision || usersCollision) {
        return res.status(409).json({ error: 'Nickname already taken', nickname_taken: true });
      }
    }

    const promises = [
      supabase.from('user_settings').update(updates).eq('telegram_id', id).select().single()
    ];

    if (req.body.accepting_requests !== undefined) {
      promises.push(
        supabase.from('users').update({ accepting_requests: req.body.accepting_requests }).eq('telegram_id', id)
      );
    }

    if (req.body.remind_inactive_mentees !== undefined) {
      promises.push(
        supabase.from('users').update({ remind_inactive_mentees: req.body.remind_inactive_mentees !== false }).eq('telegram_id', id)
      );
    }

    if (req.body.preferred_mentee_sex !== undefined) {
      const valid = ['M', 'F', 'prefer_not'];
      if (!valid.includes(req.body.preferred_mentee_sex)) {
        return res.status(400).json({ error: 'Invalid preferred_mentee_sex value' });
      }
      promises.push(
        supabase.from('users').update({ preferred_mentee_sex: req.body.preferred_mentee_sex }).eq('telegram_id', id)
      );
    }

    if (req.body.allow_mentee_calls !== undefined) {
      const { error } = await supabase.from('users').update({ allow_mentee_calls: req.body.allow_mentee_calls === true }).eq('telegram_id', id);
      if (error) return res.status(500).json({ error: 'Could not save the call setting.' });
    }

    const results = await Promise.all(promises);
    const settingsResult = results[0];
    if (settingsResult.error) return res.status(500).json({ error: settingsResult.error.message });

    // A higher mentee limit, or requests switched back on, can free a spot:
    // tell anyone waiting for this mentor (it checks the free spots itself).
    if (req.body.max_mentees !== undefined || req.body.accepting_requests !== undefined) {
      notifyMentorWaitlist(supabase, id).catch(() => {});
    }

    const merged = {
      ...settingsResult.data,
      ...(req.body.allow_mentee_calls !== undefined && { allow_mentee_calls: req.body.allow_mentee_calls === true }),
      ...(req.body.remind_inactive_mentees !== undefined && { remind_inactive_mentees: req.body.remind_inactive_mentees !== false }),
      accepting_requests: req.body.accepting_requests !== undefined
        ? req.body.accepting_requests
        : (await supabase.from('users').select('accepting_requests').eq('telegram_id', id).single()).data?.accepting_requests !== false,
      preferred_mentee_sex: req.body.preferred_mentee_sex !== undefined
        ? req.body.preferred_mentee_sex
        : (await supabase.from('users').select('preferred_mentee_sex').eq('telegram_id', id).single()).data?.preferred_mentee_sex || 'prefer_not'
    };
    res.json(merged);
  });

  // POST /api/users/apply-mentor
  router.post('/apply-mentor', requireAuth, async (req, res) => {
    const { id: telegram_id } = req.telegramUser;
    const { sex, educational_background, about_me, answer_q1, answer_q2, answer_q3 } = req.body;

    // Support both formats seamlessly
    const finalSex = sex || answer_q1;
    const finalEdu = educational_background || answer_q2;
    const finalAbout = about_me || answer_q3;

    if (!finalSex || !finalEdu) return res.status(400).json({ error: 'Answers required' });

    // Check not already a mentor
    const { data: user } = await supabase.from('users').select('role').eq('telegram_id', telegram_id).single();
    if (user?.role === 'mentor') return res.status(409).json({ error: 'Already a mentor' });

    // A current mentee has to end their mentorship (and rate the mentor)
    // before applying, otherwise they'd keep a mentee side after approval.
    // The mini app catches this earlier and opens the end-and-rate sheet;
    // this is the server-side guarantee.
    const { data: activeAssignment } = await supabase
      .from('mentorship_assignments')
      .select('id')
      .eq('user_id', telegram_id)
      .eq('is_active', true)
      .maybeSingle();
    if (activeAssignment) {
      return res.status(409).json({
        error: 'End your current mentorship and rate your mentor before applying to become a mentor.',
        code: 'ACTIVE_MENTORSHIP'
      });
    }

    // Check no pending application
    const { data: existing } = await supabase.from('mentor_applications').select('id').eq('telegram_id', telegram_id).eq('status', 'pending').single();
    if (existing) return res.status(409).json({ error: 'Application pending' });

    const { data, error } = await supabase.from('mentor_applications').insert({
      telegram_id,
      sex: finalSex,
      educational_background: finalEdu,
      about_me: finalAbout,
      answer_q1: finalSex,
      answer_q2: finalEdu,
      answer_q3: finalAbout
    }).select().single();

    if (error) return res.status(500).json({ error: error.message });

    // Notify admins the same way the bot's own /apply flow does — this was
    // previously missing here, so applications submitted from the mini app
    // silently sat in mentor_applications with no ping, and admins only
    // ever found them by manually checking the admin page.
    try {
      const { notifyAdminNewMentorApplication } = require('../bot');
      await notifyAdminNewMentorApplication(telegram_id, finalSex, finalEdu, finalAbout);
    } catch (notifyErr) {
      // Never fail the application submission just because the admin
      // notification couldn't be sent (e.g. bot down, bad admin id).
      console.error('[Mentor Application] Failed to notify admin:', notifyErr);
    }

    res.status(201).json(data);
  });

  // GET /api/users/my-mentor
  router.get('/my-mentor', requireAuth, async (req, res) => {
    const { id: telegram_id } = req.telegramUser;
    const { data, error } = await supabase
      .from('mentorship_assignments')
      .select('*, mentor:mentor_id(telegram_id, anonymous_id, sex, age_range, logged_out_at, rating, rating_count, photo_file_id, photo_updated_at, user_settings(bio, specialization, display_name, max_mentees))')
      .eq('user_id', telegram_id)
      .eq('is_active', true)
      .single();

    if (error && error.code !== 'PGRST116') return res.status(500).json({ error: error.message });
    if (data?.mentor) {
      // Tell the mentee the mentor is logged out without exposing the timestamp.
      const { logged_out_at, ...mentor } = data.mentor;
      data.mentor = { ...mentor, logged_out: !!logged_out_at };
    }
    res.json(data || null);
  });

  // GET /api/users/chat-partner – returns current user's partner(s)
  router.get('/chat-partner', requireAuth, async (req, res) => {
    const { id: telegram_id } = req.telegramUser;

    const { data: user } = await supabase.from('users').select('role').eq('telegram_id', telegram_id).single();
    if (!user) return res.status(404).json({ error: 'User not found' });

    // Single query for unread counts from a given set of partner ids, grouped
    // client-side. Kept small/cheap (mentors rarely have more than a handful
    // of mentees) so one query beats N+1 per-partner count queries.
    async function unreadCountsFrom(fromIds) {
      if (!fromIds.length) return {};
      const { data: rows } = await supabase
        .from('messages')
        .select('from_id')
        .eq('to_id', telegram_id)
        .eq('is_read', false)
        .or('is_deleted.eq.false,is_deleted.is.null')
        .in('from_id', fromIds);
      const counts = {};
      (rows || []).forEach(r => { counts[r.from_id] = (counts[r.from_id] || 0) + 1; });
      return counts;
    }

    if (user.role === 'mentor') {
      const { data: mentees, error } = await supabase
        .from('mentorship_assignments')
        .select('user:user_id(telegram_id, anonymous_id, last_active, photo_file_id, photo_updated_at, user_settings(display_name))')
        .eq('mentor_id', telegram_id)
        .eq('is_active', true);

      if (error) return res.status(500).json({ error: error.message });

      if (!mentees || mentees.length === 0) {
        return res.json({ type: 'none' });
      } else if (mentees.length === 1) {
        const m = mentees[0].user;
        const unread = await unreadCountsFrom([m.telegram_id]);
        return res.json({
          type: 'single',
          partner: {
            telegram_id: m.telegram_id,
            anonymous_id: m.anonymous_id,
            display_name: m.user_settings?.display_name || m.anonymous_id,
            last_active: m.last_active,
            photo_file_id: m.photo_file_id,
            photo_updated_at: m.photo_updated_at,
            unread_count: unread[m.telegram_id] || 0
          }
        });
      } else {
        const ids = mentees.map(m => m.user.telegram_id);
        const unread = await unreadCountsFrom(ids);

        // Latest message of each conversation, for the mentor's chat list. One
        // query over the most recent messages with these mentees; the first row
        // seen per mentee is the newest. Mentees quiet for longer than that
        // window simply show no preview.
        const lastByPartner = {};
        try {
          const idList = ids.join(',');
          const { data: recent } = await supabase
            .from('messages')
            .select('from_id, to_id, content, file_type, created_at, is_read, is_deleted')
            .or(`and(from_id.eq.${telegram_id},to_id.in.(${idList})),and(to_id.eq.${telegram_id},from_id.in.(${idList}))`)
            .order('created_at', { ascending: false })
            .limit(300);
          for (const r of recent || []) {
            if (r.is_deleted) continue;
            const partner = String(r.from_id) === String(telegram_id) ? r.to_id : r.from_id;
            if (lastByPartner[partner]) continue;
            lastByPartner[partner] = {
              content: r.content || '',
              file_type: r.file_type || null,
              mine: String(r.from_id) === String(telegram_id),
              is_read: !!r.is_read,
              created_at: r.created_at
            };
          }
        } catch (e) {
          console.warn('[chat-partner] last message lookup failed:', e.message);
        }

        const list = mentees.map(m => ({
          last_message: lastByPartner[m.user.telegram_id] || null,
          telegram_id: m.user.telegram_id,
          anonymous_id: m.user.anonymous_id,
          display_name: m.user.user_settings?.display_name || m.user.anonymous_id,
          last_active: m.user.last_active,
          photo_file_id: m.user.photo_file_id,
          photo_updated_at: m.user.photo_updated_at,
          unread_count: unread[m.user.telegram_id] || 0
        }));
        return res.json({ type: 'multiple', mentees: list });
      }
    } else {
      const { data: assignment, error } = await supabase
        .from('mentorship_assignments')
        .select('mentor:mentor_id(telegram_id, anonymous_id, last_active, logged_out_at, photo_file_id, photo_updated_at, user_settings(display_name))')
        .eq('user_id', telegram_id)
        .eq('is_active', true)
        .single();

      if (error && error.code !== 'PGRST116') return res.status(500).json({ error: error.message });
      if (!assignment) return res.json({ type: 'none' });

      const m = assignment.mentor;
      const unread = await unreadCountsFrom([m.telegram_id]);
      return res.json({
        type: 'single',
        partner: {
          telegram_id: m.telegram_id,
          anonymous_id: m.anonymous_id,
          display_name: m.user_settings?.display_name || m.anonymous_id,
          last_active: m.last_active,
          logged_out: !!m.logged_out_at,
          photo_file_id: m.photo_file_id,
          photo_updated_at: m.photo_updated_at,
          unread_count: unread[m.telegram_id] || 0
        }
      });
    }
  });

  // GET /api/users/weekly-activity
  router.get('/weekly-activity', requireAuth, async (req, res) => {
    const days = 7;
    const result = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i); d.setHours(0, 0, 0, 0);
      const next = new Date(d); next.setDate(next.getDate() + 1);
      const { count: msgCount } = await supabase.from('messages').select('id', { count: 'exact', head: true }).gte('created_at', d.toISOString()).lt('created_at', next.toISOString());
      const { count: sessCount } = await supabase.from('video_sessions').select('id', { count: 'exact', head: true }).gte('created_at', d.toISOString()).lt('created_at', next.toISOString());
      result.push({ date: d.toLocaleDateString('en', { weekday: 'short' }), messages: msgCount || 0, sessions: sessCount || 0 });
    }
    res.json(result);
  });

  // POST /api/users/end-mentorship
  // GET /api/users/partner-profile/:id – the onboarding details of the person on
  // the other side of one of the caller's ACTIVE mentorships. Nobody else's.
  router.get('/partner-profile/:id', requireAuth, async (req, res) => {
    const { id: telegram_id } = req.telegramUser;
    const partnerId = Number(req.params.id);
    if (!Number.isSafeInteger(partnerId)) return res.status(400).json({ error: 'Invalid user' });

    const { data: links, error: linkErr } = await supabase
      .from('mentorship_assignments')
      .select('user_id, mentor_id')
      .eq('is_active', true)
      .or(`and(mentor_id.eq.${telegram_id},user_id.eq.${partnerId}),and(mentor_id.eq.${partnerId},user_id.eq.${telegram_id})`)
      .limit(1);
    if (linkErr) return res.status(500).json({ error: linkErr.message });
    if (!links?.length) return res.status(403).json({ error: 'No active mentorship with this user' });
    const isMentor = String(links[0].mentor_id) === String(partnerId);

    const { data: u, error } = await supabase
      .from('users')
      .select('telegram_id, anonymous_id, sex, age_range, education_level, photo_file_id, photo_updated_at, user_settings(display_name, bio, specialization)')
      .eq('telegram_id', partnerId)
      .single();
    if (error || !u) return res.status(404).json({ error: 'User not found' });

    const { data: topicRows } = await supabase
      .from(isMentor ? 'mentor_topics' : 'user_topics')
      .select('topics(name, name_am)')
      .eq('telegram_id', partnerId);

    const settings = u.user_settings || {};
    res.json({
      role: isMentor ? 'mentor' : 'mentee',
      telegram_id: u.telegram_id,
      display_name: settings.display_name || u.anonymous_id,
      sex: u.sex,
      age_range: u.age_range,
      education_level: u.education_level,
      photo_file_id: u.photo_file_id,
      photo_updated_at: u.photo_updated_at,
      bio: isMentor ? settings.bio || null : null,
      specialization: isMentor ? settings.specialization || null : null,
      topics: (topicRows || []).map(r => r.topics).filter(Boolean),
    });
  });

  router.post('/end-mentorship', requireAuth, async (req, res) => {
    const { id: telegram_id } = req.telegramUser;

    try {
      // Find active assignment where user is the mentee
      const { data: assignment, error } = await supabase
        .from('mentorship_assignments')
        .select('id, mentor_id')
        .eq('user_id', telegram_id)
        .eq('is_active', true)
        .single();

      if (error || !assignment) {
        return res.status(404).json({ error: 'No active mentorship found' });
      }

      // Fetch mentor's display name for the mini app's rating popup
      const { data: mentor } = await supabase
        .from('users')
        .select('telegram_id, anonymous_id, user_settings(display_name)')
        .eq('telegram_id', assignment.mentor_id)
        .single();

      // The mentee's "let my mentor keep a copy of our chat" choice. Left out
      // by older clients: then the default (allowed) stands.
      const historyAllowed = typeof req.body?.history_allowed === 'boolean' ? req.body.history_allowed : null;

      // Update assignment (also records that the mentee ended it)
      const updateErr = await closeAssignment(supabase, assignment.id, { endedBy: 'mentee', historyAllowed });

      if (updateErr) {
        return res.status(500).json({ error: updateErr.message });
      }

      // Call bot's endMentorship to handle notifications and rating prompts
      const { endMentorship: botEndMentorship } = require('../bot');
      await botEndMentorship(telegram_id, assignment.mentor_id, 'mentee');

      res.json({
        success: true,
        assignment_id: assignment.id,
        history_allowed: historyAllowed !== false,
        mentor: {
          telegram_id: assignment.mentor_id,
          display_name: mentor?.user_settings?.display_name || mentor?.anonymous_id || 'Your mentor'
        }
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/users/end-mentorship-and-rate
  // Used when a mentee wants to become a mentor: ends the current mentorship,
  // saves the star rating and stores why they're leaving. All three are
  // required. The reason is kept on the assignment and in the audit log for
  // admins; it is not sent to the mentor.
  const END_REASON_MIN = 3;
  const END_REASON_MAX = 500;

  router.post('/end-mentorship-and-rate', requireAuth, async (req, res) => {
    const { id: telegram_id } = req.telegramUser;
    const stars = parseInt(req.body.stars, 10);
    const reason = String(req.body.reason || '').trim();

    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({ error: 'Please rate your mentor (1-5 stars).', code: 'RATING_REQUIRED' });
    }
    if (reason.length < END_REASON_MIN) {
      return res.status(400).json({ error: 'Please tell us why you are ending the mentorship.', code: 'REASON_REQUIRED' });
    }
    if (reason.length > END_REASON_MAX) {
      return res.status(400).json({ error: `Reason must be ${END_REASON_MAX} characters or fewer.`, code: 'REASON_TOO_LONG' });
    }

    try {
      const { data: assignment, error } = await supabase
        .from('mentorship_assignments')
        .select('id, mentor_id')
        .eq('user_id', telegram_id)
        .eq('is_active', true)
        .maybeSingle();

      if (error) return res.status(500).json({ error: error.message });
      if (!assignment) {
        return res.status(404).json({ error: 'No active mentorship found', code: 'NO_ACTIVE_MENTORSHIP' });
      }

      const closeErr = await closeAssignment(supabase, assignment.id, { reason, endedBy: 'mentee' });
      if (closeErr) return res.status(500).json({ error: closeErr.message });

      // Notify the mentor and clear unread badges. skipRatingPrompt because
      // the rating is being collected right here. Never fail the request over
      // a Telegram hiccup: the mentorship is already closed.
      try {
        const { endMentorship: botEndMentorship } = require('../bot');
        await botEndMentorship(telegram_id, assignment.mentor_id, 'mentee', { skipRatingPrompt: true });
      } catch (botErr) {
        console.error('[end-mentorship-and-rate] bot notification failed:', botErr);
      }

      // Saved after the bot call on purpose: the bot's own update rewrites
      // ended_at, and pending-rating only counts a rating made after ended_at.
      let ratingResult = null;
      try {
        ratingResult = await recordMentorRating(supabase, assignment.mentor_id, telegram_id, stars, req.body.comment);
      } catch (rateErr) {
        console.error('[end-mentorship-and-rate] rating failed:', rateErr);
      }

      const { error: auditErr } = await supabase.from('audit_logs').insert({
        admin_id: telegram_id,
        action: 'mentee_ended_mentorship_to_become_mentor',
        target_id: assignment.mentor_id,
        target_type: 'mentorship',
        details: { assignment_id: assignment.id, stars, reason }
      });
      if (auditErr) console.error('[end-mentorship-and-rate] audit log failed:', auditErr.message);

      res.json({ success: true, assignment_id: assignment.id, rated: !!ratingResult });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // PATCH /api/users/history-consent/:assignment_id  { allowed: boolean }
  // The mentee decides whether their (former) mentor may keep a read-only copy
  // of the chat. Only the mentee of that mentorship can change it.
  router.patch('/history-consent/:assignment_id', requireAuth, async (req, res) => {
    const { id: telegram_id } = req.telegramUser;
    if (typeof req.body?.allowed !== 'boolean') return res.status(400).json({ error: 'allowed must be true or false' });
    const { data, error } = await supabase
      .from('mentorship_assignments')
      .update({ history_allowed: req.body.allowed })
      .eq('id', req.params.assignment_id)
      .eq('user_id', telegram_id)
      .select('id');
    if (error) return res.status(500).json({ error: error.message });
    if (!data || !data.length) return res.status(404).json({ error: 'Mentorship not found' });
    res.json({ success: true, allowed: req.body.allowed });
  });

  // GET /api/users/pending-rating – checks whether the caller has a recently
  // ended mentorship (ended by the mentor) that they haven't rated yet, so the
  // mini app can pop the rating modal open as soon as they next load it.
  router.get('/pending-rating', requireAuth, async (req, res) => {
    const { id: telegram_id } = req.telegramUser;
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const { data: assignment, error } = await supabase
      .from('mentorship_assignments')
      .select('id, mentor_id, ended_at, rating_skipped_at, mentor:mentor_id(telegram_id, anonymous_id, user_settings(display_name))')
      .eq('user_id', telegram_id)
      .eq('is_active', false)
      .is('rating_skipped_at', null)
      .gte('ended_at', sevenDaysAgo)
      .order('ended_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !assignment) return res.json(null);

    const { data: existingRating } = await supabase
      .from('mentor_ratings')
      .select('id')
      .eq('mentor_id', assignment.mentor_id)
      .eq('user_id', telegram_id)
      .gte('created_at', assignment.ended_at)
      .maybeSingle();

    if (existingRating) return res.json(null);

    // Why it ended, when the mentor gave a reason. Separate best-effort query so
    // this route still works before the end_reason migration has been run.
    let end_reason = null;
    try {
      const { data: why } = await supabase.from('mentorship_assignments').select('end_reason, ended_by').eq('id', assignment.id).maybeSingle();
      if (why?.ended_by === 'mentor' && why.end_reason) end_reason = why.end_reason;
    } catch (_) { /* optional */ }

    // The mentee's current "let my mentor keep a copy" choice (default: allowed).
    let history_allowed = true;
    try {
      const { data: h } = await supabase.from('mentorship_assignments').select('history_allowed').eq('id', assignment.id).maybeSingle();
      if (h && h.history_allowed === false) history_allowed = false;
    } catch (_) { /* optional */ }

    const m = assignment.mentor;
    res.json({
      assignment_id: assignment.id,
      mentor_id: assignment.mentor_id,
      display_name: m?.user_settings?.display_name || m?.anonymous_id || 'Your mentor',
      end_reason,
      history_allowed
    });
  });

  // POST /api/users/skip-rating – mentee dismissed the rating popup without
  // rating. Marks this specific mentorship assignment as skipped so
  // pending-rating stops returning it (matches how an existing rating
  // already suppresses the popup). Scoped to assignment_id + the caller's
  // own telegram_id so a mentee can't silence another mentee's prompt.
  router.post('/skip-rating', requireAuth, async (req, res) => {
    const { id: telegram_id } = req.telegramUser;
    const { assignment_id } = req.body;

    if (!assignment_id) return res.status(400).json({ error: 'assignment_id required' });

    const { data: assignment, error: fetchErr } = await supabase
      .from('mentorship_assignments')
      .select('id')
      .eq('id', assignment_id)
      .eq('user_id', telegram_id)
      .eq('is_active', false)
      .maybeSingle();

    if (fetchErr) return res.status(500).json({ error: fetchErr.message });
    if (!assignment) return res.status(404).json({ error: 'Assignment not found' });

    const { error: updateErr } = await supabase
      .from('mentorship_assignments')
      .update({ rating_skipped_at: new Date().toISOString() })
      .eq('id', assignment_id);

    if (updateErr) return res.status(500).json({ error: updateErr.message });

    res.json({ success: true });
  });

  return router;
};
