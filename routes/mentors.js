'use strict';

const express = require('express');
const { emitToUserRoom, closeAssignment, recordMentorRating, editMentorRating, deleteMentorRating } = require('../utils');
const { isGoalPastDue } = require('../utils/goalRules');

// PostgREST caps a response at 1000 rows and very long `in (...)` lists can
// overflow the URL, so batched lookups go through here: ids are sent in chunks
// and each chunk is paged until it comes back short.
const IN_CHUNK = 200;
const PAGE_SIZE_ROWS = 1000;
async function fetchInChunks(ids, buildQuery) {
  const rows = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const slice = ids.slice(i, i + IN_CHUNK);
    for (let from = 0; ; from += PAGE_SIZE_ROWS) {
      const { data, error } = await buildQuery(slice).range(from, from + PAGE_SIZE_ROWS - 1);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < PAGE_SIZE_ROWS) break;
    }
  }
  return rows;
}

module.exports = function mentorRoutes(supabase, requireAuth, io, onlineUsers) {
  const router = express.Router();

  // Best-effort real-time push — io/onlineUsers are optional so this file
  // still works (minus live updates) if ever mounted without them.
  function emitToUser(telegram_id, event, payload) {
    if (!io || !onlineUsers || !telegram_id) return;
    const socketId = onlineUsers.get(String(telegram_id));
    if (socketId) io.to(socketId).emit(event, payload);
  }

  // GET /api/mentors – list available mentors
  router.get('/', requireAuth, async (req, res) => {
    let { topic_id, topic } = req.query;
    if (topic && !topic_id) topic_id = topic;

    // Get the requesting mentee's biological sex so we can match
    // it against each mentor's preferred_mentee_sex preference.
    // When a mentor is choosing who to transfer a mentee to (?for_mentee=<id>),
    // the preference check must use that MENTEE's sex, not the mentor's own.
    // Only honoured if the caller really has that mentee assigned.
    // Guest mode (routes/guest.js) sets req.guestContext: a mentor previewing the
    // mentee experience. The list is the real one, filtered as for the guest's
    // chosen persona; nothing about the guest is read from or written to the DB.
    const gctx = req.guestContext || null;
    let sexSourceId = req.telegramUser.id;
    const forMentee = gctx ? 0 : parseInt(req.query.for_mentee, 10);
    if (forMentee) {
      const { data: owns } = await supabase
        .from('mentorship_assignments')
        .select('id')
        .eq('mentor_id', req.telegramUser.id)
        .eq('user_id', forMentee)
        .eq('is_active', true)
        .limit(1)
        .maybeSingle();
      if (owns) sexSourceId = forMentee;
    }
    const { data: userData } = gctx ? { data: { sex: gctx.sex } } : await supabase
      .from('users')
      .select('sex')
      .eq('telegram_id', sexSourceId)
      .single();
    const DEFAULT_MAX_MENTEES = parseInt(process.env.MAX_MENTEES_DEFAULT || '3');

    const userSex = userData?.sex;

    // Select preferred_mentee_sex so callers can inspect it; users.sex and
    // age_range are still selected because they are displayed on the
    // mentor profile card.
    let query = supabase
      .from('users')
      .select('telegram_id, anonymous_id, sex, age_range, preferred_mentee_sex, accepting_requests, logged_out_at, rating, rating_count, photo_file_id, photo_updated_at, user_settings(bio, specialization, max_mentees, display_name)')
      .eq('role', 'mentor')
      .eq('is_banned', false);

    // Hide mentors an admin has suspended (Mentor Control System) from
    // mentee-facing discovery, without touching their role or history.
    const { data: suspendedRows } = await supabase
      .from('mentors')
      .select('telegram_id')
      .eq('suspended_by_admin', true);
    const suspendedIds = (suspendedRows || []).map(r => r.telegram_id);
    if (suspendedIds.length) {
      query = query.not('telegram_id', 'in', `(${suspendedIds.join(',')})`);
    }

    // Visibility rules (applied when the mentee has a known sex):
    //   preferred_mentee_sex = 'M'          → only male mentees see this mentor
    //   preferred_mentee_sex = 'F'          → only female mentees see this mentor
    //   preferred_mentee_sex = 'prefer_not' → both male AND female mentees see this mentor
    //   preferred_mentee_sex IS NULL        → treated as 'prefer_not' (visible to all)
    if (userSex && userSex !== 'prefer_not') {
      // Show this mentor if:  their preference matches the mentee's sex
      //                    OR their preference is 'prefer_not' (both sexes welcome)
      //                    OR they have no preference set yet (NULL → both)
      // Guest mode: the previewing mentor always sees their own card, so they
      // can request themselves and play both sides of the flow.
      query = query.or(
        `preferred_mentee_sex.eq.${userSex},preferred_mentee_sex.eq.prefer_not,preferred_mentee_sex.is.null` +
        (gctx ? `,telegram_id.eq.${gctx.selfId}` : '')
      );
    }

    // Resolve topic identifier (can be ID, slug, or name)
    if (topic_id) {
      // If not a pure number, look up the numeric ID from topics table
      if (isNaN(Number(topic_id))) {
        const { data: topicData, error: topicErr } = await supabase
          .from('topics')
          .select('id')
          .or(`slug.eq.${topic_id},name.eq.${topic_id}`)
          .single();
        if (topicErr) {
          // If lookup fails, return empty list (invalid topic)
          return res.json([]);
        }
        topic_id = topicData.id;
      }
      // Filter mentors linked to this topic via mentor_topics
      const { data: mentorIds, error: mentorErr } = await supabase
        .from('mentor_topics')
        .select('telegram_id')
        .eq('topic_id', topic_id);
      if (mentorErr) return res.status(500).json({ error: mentorErr.message });
      const ids = (mentorIds || []).map(m => m.telegram_id);
      if (ids.length === 0) return res.json([]);
      query = query.in('telegram_id', ids);
    }

    const { data, error } = await query;

    if (error) return res.status(500).json({ error: error.message });

    // So the frontend can render "Pending" instead of "Request" for mentors
    // this user has already messaged — including after a page refresh, not
    // just right after clicking (client-side-only state would reset on reload).
    const { data: pendingRows } = gctx ? { data: [] } : await supabase
      .from('mentorship_requests')
      .select('mentor_id')
      .eq('user_id', req.telegramUser.id)
      .eq('status', 'pending');
    const pendingMentorIds = gctx ? new Set(gctx.pendingIds) : new Set((pendingRows || []).map(r => r.mentor_id));

    // Mentors this user asked to be notified about ("Notify me" on a full
    // mentor). A missing table (migration not run yet) just means "none".
    const { data: waitRows } = gctx ? { data: [] } : await supabase
      .from('mentor_waitlist')
      .select('mentor_id')
      .eq('user_id', req.telegramUser.id);
    const waitlistedMentorIds = gctx ? new Set(gctx.waitlistIds) : new Set((waitRows || []).map(r => r.mentor_id));

    // Enrich with mentee counts and expertise topics. Batched: three queries
    // for the whole list instead of three per mentor, so this page costs the
    // same at 20 mentors or 500.
    const mentorIds = (data || []).map(m => m.telegram_id);
    const menteeCounts = new Map();
    const topicIdsByMentor = new Map();
    const topicById = new Map();

    if (mentorIds.length) {
      try {
        const [activeRows, mtRows] = await Promise.all([
          fetchInChunks(mentorIds, ids => supabase
            .from('mentorship_assignments').select('mentor_id')
            .eq('is_active', true).in('mentor_id', ids)),
          fetchInChunks(mentorIds, ids => supabase
            .from('mentor_topics').select('telegram_id, topic_id')
            .in('telegram_id', ids)),
        ]);

        activeRows.forEach(r => menteeCounts.set(r.mentor_id, (menteeCounts.get(r.mentor_id) || 0) + 1));
        mtRows.forEach(r => {
          if (!topicIdsByMentor.has(r.telegram_id)) topicIdsByMentor.set(r.telegram_id, []);
          topicIdsByMentor.get(r.telegram_id).push(r.topic_id);
        });

        const allTopicIds = [...new Set(mtRows.map(r => r.topic_id))];
        if (allTopicIds.length) {
          const topicRows = await fetchInChunks(allTopicIds, ids => supabase
            .from('topics').select('id, name, name_am').in('id', ids));
          topicRows.forEach(t => topicById.set(t.id, t));
        }
      } catch (e) {
        // Same as before: a failed lookup leaves counts/topics empty rather
        // than failing the whole list. Capacity is re-checked on /request.
        console.error('[Mentors] list enrichment failed:', e.message || e);
      }
    }

    const enriched = (data || []).map(({ logged_out_at, ...mentor }) => {
      const topics_list = (topicIdsByMentor.get(mentor.telegram_id) || [])
        .map(id => topicById.get(id))
        .filter(Boolean);
      return {
        ...mentor,
        mentee_count: menteeCounts.get(mentor.telegram_id) || 0,
        expertise_topics: topics_list.map(t => t.name),
        topics: topics_list,
        request_pending: pendingMentorIds.has(mentor.telegram_id),
        on_waitlist: waitlistedMentorIds.has(mentor.telegram_id),
        // Logged-out mentors are shown as "fully booked" so nobody can request them.
        logged_out: !!logged_out_at,
      };
    });

    res.json(enriched);
  });

  // POST /api/mentors/waitlist – "Notify me" when a full mentor has a spot
  router.post('/waitlist', requireAuth, async (req, res) => {
    const user_id = req.telegramUser.id;
    const mentor_id = Number(req.body?.mentor_id);
    if (!mentor_id) return res.status(400).json({ error: 'mentor_id required' });
    if (mentor_id === Number(user_id)) return res.status(400).json({ error: 'Invalid mentor' });
    const { error } = await supabase
      .from('mentor_waitlist')
      .upsert({ mentor_id, user_id }, { onConflict: 'mentor_id,user_id', ignoreDuplicates: true });
    if (error) {
      // Table missing = migrations/20261005_mentor_waitlist.sql was never run.
      if (error.code === '42P01' || /mentor_waitlist/i.test(error.message || '')) {
        console.error('[Mentors] waitlist table missing - run migrations/20261005_mentor_waitlist.sql:', error.message);
        return res.status(503).json({ error: 'Notify me is not available right now. Please try again later.' });
      }
      return res.status(500).json({ error: error.message });
    }
    res.json({ success: true });
  });

  // DELETE /api/mentors/waitlist/:mentor_id – leave the list
  router.delete('/waitlist/:mentor_id', requireAuth, async (req, res) => {
    const { error } = await supabase
      .from('mentor_waitlist')
      .delete()
      .eq('mentor_id', Number(req.params.mentor_id))
      .eq('user_id', req.telegramUser.id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ success: true });
  });

  // POST /api/mentors/request – request mentorship
  router.post('/request', requireAuth, async (req, res) => {
    const { id: user_id } = req.telegramUser;
    const { mentor_id, message } = req.body;
    if (!mentor_id) return res.status(400).json({ error: 'mentor_id required' });

    // Check if the requester is already a mentor (they shouldn't be able to request)
    const { data: requester } = await supabase
      .from('users')
      .select('role')
      .eq('telegram_id', user_id)
      .single();

    if (requester?.role === 'mentor') {
      return res.status(403).json({ error: 'Mentors cannot send mentorship requests.' });
    }

    // Check user has no active mentor
    const { data: activeAssign } = await supabase
      .from('mentorship_assignments')
      .select('id')
      .eq('user_id', user_id)
      .eq('is_active', true)
      .single();
    if (activeAssign) return res.status(409).json({ error: 'You already have an active mentor' });
    const DEFAULT_MAX_MENTEES = parseInt(process.env.MAX_MENTEES_DEFAULT || '3');

    // Get mentor's current mentee count and max_mentees. max_mentees lives in
    // user_settings (that's what the mentor edits and what the mentor card
    // displays), so the capacity check must read from there too — reading
    // from the stale users.max_mentees column caused mentors to be reported
    // as "full" even when their displayed slot count still had room.
    const { data: mentor, error: mentorErr } = await supabase
      .from('users')
      .select('accepting_requests, logged_out_at, user_settings(max_mentees)')
      .eq('telegram_id', mentor_id)
      .single();

    if (mentorErr || !mentor) {
      return res.status(404).json({ error: 'Mentor not found' });
    }

    if (mentor.logged_out_at) {
      return res.status(409).json({ error: 'Mentor is at full capacity. Please try another mentor.' });
    }

    if (mentor.accepting_requests === false) {
      return res.status(409).json({ error: 'This mentor is not accepting new requests at this time.' });
    }

    const mentorMaxMentees = mentor.user_settings?.max_mentees || DEFAULT_MAX_MENTEES;

    const { count: currentMentees } = await supabase
      .from('mentorship_assignments')
      .select('id', { count: 'exact', head: true })
      .eq('mentor_id', mentor_id)
      .eq('is_active', true);

    if (currentMentees >= mentorMaxMentees) {
      return res.status(409).json({ error: 'Mentor is at full capacity. Please try another mentor.' });
    }

    // Check for existing pending request
    const { data: existingPending } = await supabase
      .from('mentorship_requests')
      .select('id')
      .eq('user_id', user_id)
      .eq('mentor_id', mentor_id)
      .eq('status', 'pending')
      .single();
    if (existingPending) return res.status(409).json({ error: 'Request already pending' });

    // Determine topic_id for the request.
    //
    // IMPORTANT: a topic is only valid for this request if it appears on
    // BOTH the user's own topic settings (user_topics) AND the mentor's
    // topic list (mentor_topics) — i.e. it must be in the intersection.
    // It is NOT enough for the mentor to have the topic; the requesting
    // user must have selected that same topic themselves too.
    //
    // This must be enforced even when the client supplies a topic_id
    // (e.g. a user browsing/filtering the mentors list by a topic and
    // hitting "Request" from there). Previously the overlap check only
    // ran when topic_id was absent, which let a user request mentorship
    // under a topic the mentor offers but the user never selected on
    // their own profile — simply by picking that topic on the mentor
    // search/filter page. Always recompute the intersection and validate
    // against it.
    const requestedTopicId = req.body.topic_id ? Number(req.body.topic_id) : null;

    const [userTopicsRes, mentorTopicsRes] = await Promise.all([
      supabase.from('user_topics').select('topic_id').eq('telegram_id', user_id),
      supabase.from('mentor_topics').select('topic_id').eq('telegram_id', mentor_id)
    ]);
    const userTids = (userTopicsRes.data || []).map(t => t.topic_id);
    const mentorTids = (mentorTopicsRes.data || []).map(t => t.topic_id);
    const common = userTids.filter(id => mentorTids.includes(id));

    let topic_id;
    if (requestedTopicId) {
      if (!mentorTids.includes(requestedTopicId)) {
        return res.status(400).json({ error: 'This topic is not offered by this mentor.' });
      }
      if (!userTids.includes(requestedTopicId)) {
        const { data: tp } = await supabase.from('topics').select('name, name_am').eq('id', requestedTopicId).single();
        const tpName = tp?.name || 'this topic';
        return res.status(400).json({
          error_code: 'TOPIC_NOT_IN_MY_TOPICS',
          topic_name: tpName,
          topic_name_am: tp?.name_am || null,
          error: `You did not select "${tpName}" in your topics. Please set it in your settings.`
        });
      }
      topic_id = requestedTopicId;
    } else {
      if (common.length === 0) {
        return res.status(400).json({
          error_code: 'NO_COMMON_TOPICS',
          error: 'You and this mentor have no shared topics. Please set your topics in settings.'
        });
      }
      topic_id = common[0];
    }

    // Check for existing rejected request – update it instead of inserting
    const { data: existingAny } = await supabase
      .from('mentorship_requests')
      .select('id, status')
      .eq('user_id', user_id)
      .eq('mentor_id', mentor_id)
      .maybeSingle();

    let result;
    if (existingAny) {
      if (existingAny.status === 'pending') {
        return res.status(409).json({ error: 'Request already pending' });
      }
      // Re‑activate a rejected or accepted request (so we don't cause duplicate key)
      // created_at is reset too: the mentor's Requests page shows "x ago" from it,
      // so reusing the first request's timestamp made a fresh request look days old.
      const nowIso = new Date().toISOString();
      const reactivate = (extra) => supabase
        .from('mentorship_requests')
        .update({
          status: 'pending',
          message,
          topic_id,
          created_at: nowIso,
          updated_at: nowIso,
          ...extra
        })
        .eq('id', existingAny.id)
        .select()
        .single();
      result = await reactivate({ reject_reason: null });
      // reject_reason column not migrated yet: retry without it
      if (result.error && /reject_reason/i.test(result.error.message || '')) result = await reactivate({});
    } else {
      // Insert a completely new request
      result = await supabase
        .from('mentorship_requests')
        .insert({ user_id, mentor_id, message, topic_id })
        .select()
        .single();
    }
    console.log('[Mentorship Request]', { user_id, mentor_id, topic_id, existingAny, result });
    if (result.error) return res.status(500).json({ error: result.error.message });

    // Get mentee details and topic name for notification
    const { data: mentee } = await supabase
      .from('users')
      .select('anonymous_id, sex, age_range')
      .eq('telegram_id', user_id)
      .single();
    const { data: topicData } = await supabase
      .from('topics')
      .select('name, name_am')
      .eq('id', topic_id)
      .single();

    const { notifyMentorshipRequest } = require('../bot');
    await notifyMentorshipRequest(mentor_id, user_id, mentee?.anonymous_id, mentee?.sex, mentee?.age_range, topicData);

    // Live badge/toast if the mentor has the app open. The client already had
    // a handler for this event, but nothing ever sent it.
    emitToUserRoom(mentor_id, 'new_mentorship_request', { requestId: result.data?.id });

    res.status(201).json(result.data);
  });

  // GET /api/mentors/my-requests – mentor sees incoming requests
  router.get('/my-requests', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { data, error } = await supabase
      .from('mentorship_requests')
      .select('*, user:user_id(telegram_id, anonymous_id, sex, age_range, photo_file_id, photo_updated_at, user_settings(display_name)), topic:topic_id(name, name_am)')
      .eq('mentor_id', mentor_id)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data || []);
  });

  // PATCH /api/mentors/request/:id – accept/reject
  router.patch('/request/:id', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { action } = req.body; // 'accepted' | 'rejected'

    if (!['accepted', 'rejected'].includes(action)) return res.status(400).json({ error: 'Invalid action' });

    // A decline needs a reason: the mentee is told why.
    const REJECT_REASON_MIN = 3, REJECT_REASON_MAX = 300;
    const rejectReason = String(req.body?.reason ?? '').trim().replace(/\s+/g, ' ').slice(0, REJECT_REASON_MAX);
    if (action === 'rejected' && rejectReason.length < REJECT_REASON_MIN) {
      return res.status(400).json({ error: 'Please tell the mentee why you are declining.' });
    }

    // First, get the request to ensure it exists and belongs to this mentor
    const { data: reqData, error: fetchErr } = await supabase
      .from('mentorship_requests')
      .select('*')
      .eq('id', req.params.id)
      .eq('mentor_id', mentor_id)
      .single();
    if (fetchErr) return res.status(404).json({ error: 'Request not found' });

    if (action === 'accepted') {
      console.log(`[Accept] Trying to accept request ${req.params.id} by mentor ${mentor_id}`);
      // Call the new robust RPC (we'll create it in Step 2)
      const { data, error: rpcErr } = await supabase.rpc('accept_mentorship_request_v2', {
        p_request_id: req.params.id,
        p_mentor_id: mentor_id
      });

      if (rpcErr) {
        console.error('[Accept] RPC error:', rpcErr);
        return res.status(500).json({ error: rpcErr.message });
      }
      if (data && data.error) {
        const status = data.error.includes('already has an active mentor') ? 409 : 400;
        return res.status(status).json({ error: data.error });
      }

      // Auto-reject other pending requests
      try {
        const { rejectOtherPendingRequestsForUser } = require('../bot');
        await rejectOtherPendingRequestsForUser(reqData.user_id, mentor_id, req.params.id);
      } catch (rejectErr) {
        console.error('[mentors] auto-reject error (non-fatal):', rejectErr.message);
      }
    } else {
      const saveReject = (extra) => supabase
        .from('mentorship_requests')
        .update({ status: action, updated_at: new Date().toISOString(), ...extra })
        .eq('id', req.params.id);
      let { error: updateErr } = await saveReject({ reject_reason: rejectReason });
      // reject_reason column not migrated yet: still reject, the reason just isn't stored
      if (updateErr && /reject_reason/i.test(updateErr.message || '')) ({ error: updateErr } = await saveReject({}));
      if (updateErr) return res.status(500).json({ error: updateErr.message });
    }

    // Notify user — wrapped in try/catch so a bot/Telegram failure never blocks the HTTP response
    try {
      const { data: mentor } = await supabase
        .from('users')
        .select('anonymous_id, user_settings(display_name)')
        .eq('telegram_id', mentor_id)
        .single();
      const mentorName = mentor?.user_settings?.display_name || mentor?.anonymous_id || 'Your mentor';

      const { notifyMentorshipAccepted, notifyMentorshipRejected } = require('../bot');
      if (action === 'accepted') {
        await notifyMentorshipAccepted(reqData.user_id, mentorName);
      } else {
        await notifyMentorshipRejected(reqData.user_id, mentorName, rejectReason);
      }
    } catch (notifyErr) {
      console.error('[mentors] notification error (non-fatal):', notifyErr.message);
    }

    // Emit socket event so the mini app refreshes in real-time
    try {
      // Sockets join `user:<id>`; the old bare-id room had no members, so this
      // never arrived. Tell the mentor's other devices and the mentee.
      const payload = { requestId: req.params.id, status: action };
      emitToUserRoom(mentor_id, 'mentorship_request_updated', payload);
      emitToUserRoom(reqData.user_id, 'mentorship_request_updated', payload);
    } catch (socketErr) {
      console.error('[mentors] socket emit error (non-fatal):', socketErr.message);
    }

    res.json({ success: true, status: action });
  });

  // ─── Chat history (mentor, read-only) ────────────────────────────────────
  // Once a mentorship ends the chat disappears from Chat. The mentor can keep
  // reading it here, unless the mentee switched "let my mentor keep a copy" off
  // (mentorship_assignments.history_allowed = false). A chat is one mentorship:
  // only messages between assigned_at and ended_at are returned.
  const HISTORY_PAGE = 100;
  const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
  const pairFilter = (a, b) => `and(from_id.eq.${a},to_id.eq.${b}),and(from_id.eq.${b},to_id.eq.${a})`;

  // GET /api/mentors/chat-history – mentees first, each with their saved chats
  router.get('/chat-history', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { data, error } = await supabase
      .from('mentorship_assignments')
      .select('id, user_id, assigned_at, ended_at, ended_by, history_allowed, user:user_id(telegram_id, anonymous_id, last_active, photo_file_id, photo_updated_at, user_settings(display_name))')
      .eq('mentor_id', mentor_id)
      .eq('is_active', false)
      .not('ended_at', 'is', null)
      .order('ended_at', { ascending: false })
      .limit(300);
    if (error) {
      // history_allowed not migrated yet: nothing is shared (the privacy-safe default)
      if (/history_allowed/i.test(error.message || '')) return res.json([]);
      return res.status(500).json({ error: error.message });
    }
    const shared = (data || []).filter(a => a.history_allowed !== false);

    // Message count per chat, a few at a time
    const counts = new Map();
    for (let i = 0; i < shared.length; i += 10) {
      await Promise.all(shared.slice(i, i + 10).map(async (a) => {
        const { count } = await supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .or(pairFilter(mentor_id, a.user_id))
          .gte('created_at', a.assigned_at)
          .lte('created_at', a.ended_at)
          .or('is_deleted.eq.false,is_deleted.is.null');
        counts.set(a.id, count || 0);
      }));
    }

    const byMentee = new Map();
    for (const a of shared) {
      const n = counts.get(a.id) || 0;
      if (!n) continue;   // nothing was ever said: nothing to keep
      let g = byMentee.get(a.user_id);
      if (!g) { g = { mentee: a.user, last_ended_at: a.ended_at, chats: [] }; byMentee.set(a.user_id, g); }
      g.chats.push({ id: a.id, assigned_at: a.assigned_at, ended_at: a.ended_at, ended_by: a.ended_by || null, message_count: n });
    }
    res.json([...byMentee.values()]);
  });

  // GET /api/mentors/chat-history/:assignment_id?before=<iso> – one saved chat
  // Newest HISTORY_PAGE messages first-fetched, returned oldest to newest.
  router.get('/chat-history/:assignment_id', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const assignmentId = String(req.params.assignment_id || '');
    if (!UUID_RE.test(assignmentId)) return res.status(400).json({ error: 'Invalid chat' });
    const before = req.query.before ? String(req.query.before) : null;
    if (before && Number.isNaN(Date.parse(before))) return res.status(400).json({ error: 'Invalid cursor' });

    const { data: a, error: aErr } = await supabase
      .from('mentorship_assignments')
      .select('id, user_id, assigned_at, ended_at, history_allowed')
      .eq('id', assignmentId)
      .eq('mentor_id', mentor_id)
      .eq('is_active', false)
      .maybeSingle();
    if (aErr) {
      if (/history_allowed/i.test(aErr.message || '')) return res.status(403).json({ error: 'Chat history is not available yet.', code: 'HISTORY_PRIVATE' });
      return res.status(500).json({ error: aErr.message });
    }
    if (!a || !a.ended_at) return res.status(404).json({ error: 'Chat not found' });
    if (a.history_allowed === false) {
      return res.status(403).json({ error: 'This mentee keeps this chat private.', code: 'HISTORY_PRIVATE' });
    }

    let q = supabase
      .from('messages')
      .select('*')
      .or(pairFilter(mentor_id, a.user_id))
      .gte('created_at', a.assigned_at)
      .lte('created_at', a.ended_at)
      .or('is_deleted.eq.false,is_deleted.is.null');
    if (before) q = q.lt('created_at', before);
    const { data: rows, error: mErr } = await q.order('created_at', { ascending: false }).limit(HISTORY_PAGE + 1);
    if (mErr) return res.status(500).json({ error: mErr.message });
    const has_more = (rows || []).length > HISTORY_PAGE;
    const messages = (rows || []).slice(0, HISTORY_PAGE).reverse();
    res.json({ messages, has_more });
  });

  // GET /api/mentors/my-mentees – list active mentees
  router.get('/my-mentees', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { data, error } = await supabase
      .from('mentorship_assignments')
      .select('*, user:user_id(telegram_id, anonymous_id, last_active, photo_file_id, photo_updated_at, photo_file_id, photo_updated_at, user_settings(display_name)), topic:topic_id(id, name, name_am)')
      .eq('mentor_id', mentor_id)
      .eq('is_active', true);
    if (error) return res.status(500).json({ error: error.message });
    res.json(data || []);
  });

  // PATCH /api/mentors/assignments/:id/reminders – pause or resume the
  // "come back" inactivity reminders for ONE of my mentees.
  router.patch('/assignments/:id/reminders', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    if (typeof req.body?.paused !== 'boolean') return res.status(400).json({ error: 'paused must be true or false' });
    const { data, error } = await supabase
      .from('mentorship_assignments')
      .update({ remind_paused: req.body.paused })
      .eq('id', req.params.id)
      .eq('mentor_id', mentor_id)
      .eq('is_active', true)
      .select('id, remind_paused')
      .maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!data) return res.status(404).json({ error: 'Mentee not found' });
    res.json(data);
  });

  // GET /api/mentors/my-mentees/stats – session counts per mentee
  router.get('/my-mentees/stats', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { data: assignments } = await supabase
      .from('mentorship_assignments')
      .select('user_id')
      .eq('mentor_id', mentor_id)
      .eq('is_active', true);
    if (!assignments) return res.json({});
    const stats = {};
    for (const a of assignments) {
      const { count } = await supabase
        .from('session_participants')
        .select('session_id', { count: 'exact', head: true })
        .eq('telegram_id', a.user_id);
      stats[a.user_id] = count || 0;
    }
    res.json(stats);
  });

  // GET /api/mentors/my-mentees/followup – per-mentee follow-up snapshot:
  // open/total goal counts + when the mentor last nudged them. Powers the
  // follow-up indicators on the My Mentees page without an N+1 query per card.
  router.get('/my-mentees/followup', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { data: assignments } = await supabase
      .from('mentorship_assignments')
      .select('user_id')
      .eq('mentor_id', mentor_id)
      .eq('is_active', true);
    const menteeIds = (assignments || []).map(a => a.user_id);
    const followup = {};
    menteeIds.forEach(id => { followup[id] = { open_goals: 0, total_goals: 0, last_nudge_sent_at: null }; });
    if (!menteeIds.length) return res.json(followup);

    const [{ data: goals }, { data: notes }] = await Promise.all([
      supabase.from('goals').select('mentee_id, status').eq('mentor_id', mentor_id).neq('status', 'archived').in('mentee_id', menteeIds),
      supabase.from('mentor_notes').select('mentee_id, last_nudge_sent_at').eq('mentor_id', mentor_id).in('mentee_id', menteeIds),
    ]);

    (goals || []).forEach(g => {
      const bucket = followup[g.mentee_id];
      if (!bucket) return;
      bucket.total_goals += 1;
      if (g.status === 'active') bucket.open_goals += 1;
    });
    (notes || []).forEach(n => {
      if (followup[n.mentee_id]) followup[n.mentee_id].last_nudge_sent_at = n.last_nudge_sent_at || null;
    });

    res.json(followup);
  });

  // GET /api/mentors/my-mentees/streaks – Bible-reading streak snapshot per
  // mentee (current streak, longest streak, last read date). Powers the
  // "Bible Streak" indicator on the My Mentees page.
  router.get('/my-mentees/streaks', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { data: assignments } = await supabase
      .from('mentorship_assignments')
      .select('user_id')
      .eq('mentor_id', mentor_id)
      .eq('is_active', true);
    const menteeIds = (assignments || []).map(a => a.user_id);
    const streaks = {};
    menteeIds.forEach(id => { streaks[id] = { current_streak: 0, longest_streak: 0, last_read_date: null }; });
    if (!menteeIds.length) return res.json(streaks);

    const { data: rows, error } = await supabase
      .from('bible_streaks')
      .select('telegram_id, current_streak, longest_streak, last_read_date, freezes_available')
      .in('telegram_id', menteeIds);
    if (error) return res.status(500).json({ error: error.message });

    // bible_streaks.current_streak only changes when the mentee reads, so it never
    // drops on its own: someone who stopped weeks ago would still show their old
    // run here. Apply the same rule as POST /api/streaks/mark: a streak is alive
    // if they read today or yesterday, or two days ago with a Streak Saver banked.
    const dayStr = (offset) => new Date(Date.now() + 3 * 3600000 + offset * 86400000).toISOString().split('T')[0];
    const today = dayStr(0), yesterday = dayStr(-1), twoDaysAgo = dayStr(-2);

    (rows || []).forEach(r => {
      const last = r.last_read_date || null;
      const alive = last === today || last === yesterday
        || (last === twoDaysAgo && (r.freezes_available || 0) > 0);
      streaks[r.telegram_id] = {
        current_streak: alive ? (r.current_streak || 0) : 0,
        longest_streak: r.longest_streak || 0,
        last_read_date: last,
        read_today: last === today,
      };
    });

    res.json(streaks);
  });

  // ─── Private mentor notes ────────────────────────────────────
  // Free-text notes a mentor keeps about a mentee. They are keyed by
  // (mentor_id, mentee_id), only ever returned to the mentor who wrote them,
  // and are never exposed to the mentee or (via any route) to anyone else.

  // Kept well under the 10kb JSON body limit in server.js even in the worst
  // case (Amharic text is 3 bytes/char in UTF-8) so a long note can't be
  // rejected with a 413 halfway through typing.
  const MAX_NOTE_LENGTH = 2000;

  // Upsert one note row. mentor_notes has no unique constraint on
  // (mentor_id, mentee_id) until migrations/20260818_mentor_followup_tools.sql
  // has been applied, and ON CONFLICT fails outright without it (Postgres
  // 42P10). Fall back to update-then-insert so saving still works on a
  // database that hasn't had that migration yet.
  async function saveNoteRow(mentor_id, mentee_id, content) {
    const updated_at = new Date().toISOString();
    const first = await supabase
      .from('mentor_notes')
      .upsert({ mentor_id, mentee_id, content, updated_at }, { onConflict: 'mentor_id,mentee_id' })
      .select()
      .single();
    if (!first.error || first.error.code !== '42P10') return first;

    const { data: existing } = await supabase
      .from('mentor_notes')
      .select('id')
      .eq('mentor_id', mentor_id)
      .eq('mentee_id', mentee_id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existing) {
      return supabase
        .from('mentor_notes')
        .update({ content, updated_at })
        .eq('id', existing.id)
        .select()
        .single();
    }
    return supabase
      .from('mentor_notes')
      .insert({ mentor_id, mentee_id, content, updated_at })
      .select()
      .single();
  }

  // GET /api/mentors/notes – every private note the calling mentor has written,
  // as { [mentee_id]: content }. One request instead of one per mentee, so the
  // My Mentees page can render notes together with the list.
  router.get('/notes', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { data, error } = await supabase
      .from('mentor_notes')
      .select('mentee_id, content')
      .eq('mentor_id', mentor_id)
      .order('updated_at', { ascending: true }); // if duplicates ever exist, the newest wins
    if (error) return res.status(500).json({ error: error.message });
    const notes = {};
    (data || []).forEach(r => { notes[r.mentee_id] = r.content || ''; });
    res.json(notes);
  });

  // POST /api/mentors/notes – add/update private note
  router.post('/notes', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { mentee_id, content } = req.body || {};
    if (!mentee_id || !/^\d+$/.test(String(mentee_id))) {
      return res.status(400).json({ error: 'mentee_id is required' });
    }
    if (typeof content !== 'string') return res.status(400).json({ error: 'content must be a string' });
    const trimmed = content.trim();
    if (trimmed.length > MAX_NOTE_LENGTH) {
      return res.status(400).json({ error: `Note is too long (max ${MAX_NOTE_LENGTH} characters)` });
    }

    // Same guard the goals/nudge endpoints use: a mentor can only keep notes
    // on a mentee they are actively mentoring.
    const { data: assignment } = await supabase
      .from('mentorship_assignments')
      .select('id')
      .eq('mentor_id', mentor_id)
      .eq('user_id', mentee_id)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();
    if (!assignment) return res.status(403).json({ error: 'No active assignment found for this mentee.' });

    const { data, error } = await saveNoteRow(mentor_id, mentee_id, trimmed);
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
  });

  // GET /api/mentors/notes/:mentee_id – get private note
  router.get('/notes/:mentee_id', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { data } = await supabase
      .from('mentor_notes')
      .select('content')
      .eq('mentor_id', mentor_id)
      .eq('mentee_id', req.params.mentee_id)
      .single();
    res.json(data || { content: '' });
  });

  // ─── Follow-up goals ─────────────────────────────────────────
  // A lightweight per-mentee checklist mentors can use to set and track
  // concrete action items ("Read Psalm 23 this week", "Journal 3x") — a
  // guided follow-up tool that sits alongside free-text notes.

  // GET /api/mentors/goals/:mentee_id – list follow-up goals for a mentee.
  // Accessible to the assigned mentor (as before) AND to the mentee
  // themselves, so the mini app's mentee-facing "My Goals" dashboard
  // widget can call this same endpoint with their own telegram_id.
  router.get('/goals/:mentee_id', requireAuth, async (req, res) => {
    const caller_id = req.telegramUser.id;
    const mentee_id = req.params.mentee_id;
    const isSelf = String(caller_id) === String(mentee_id);

    let mentor_id;
    if (isSelf) {
      // Mentee viewing their own goals — resolve their active mentor
      // instead of assuming the caller IS the mentor.
      const { data: assignment } = await supabase
        .from('mentorship_assignments')
        .select('mentor_id')
        .eq('user_id', mentee_id)
        .eq('is_active', true)
        .single();
      if (!assignment) return res.json([]); // no active mentor yet — nothing to show
      mentor_id = assignment.mentor_id;
    } else {
      mentor_id = caller_id;
      const { data: assignment } = await supabase
        .from('mentorship_assignments')
        .select('id')
        .eq('mentor_id', mentor_id)
        .eq('user_id', mentee_id)
        .eq('is_active', true)
        .single();
      if (!assignment) return res.status(403).json({ error: 'No active assignment found for this mentee.' });
    }

    const { data, error } = await supabase
      .from('mentor_mentee_goals')
      .select('*')
      .eq('mentor_id', mentor_id)
      .eq('mentee_id', mentee_id)
      .order('is_done', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data || []);
  });

  // POST /api/mentors/goals – create a follow-up goal for a mentee
  router.post('/goals', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { mentee_id, title, due_date } = req.body;
    if (!mentee_id || !title?.trim()) return res.status(400).json({ error: 'mentee_id and title are required' });
    if (title.trim().length > 200) return res.status(400).json({ error: 'Title is too long (max 200 characters)' });

    const { data: assignment } = await supabase
      .from('mentorship_assignments')
      .select('id')
      .eq('mentor_id', mentor_id)
      .eq('user_id', mentee_id)
      .eq('is_active', true)
      .single();
    if (!assignment) return res.status(403).json({ error: 'No active assignment found for this mentee.' });

    const { data, error } = await supabase
      .from('mentor_mentee_goals')
      .insert({ mentor_id, mentee_id, title: title.trim(), due_date: due_date || null })
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });

    // Real-time: the goal shows up on the mentee's dashboard instantly, and
    // on the mentor's own "My Mentees" panel too (covers multi-tab/device).
    emitToUser(data.mentee_id, 'goal_created', data);
    emitToUser(data.mentor_id, 'goal_created', data);

    // Telegram push — lets the mentee know even if the mini app isn't
    // open right now. Best-effort: a failed/undeliverable message should
    // never fail the goal-creation request itself.
    try {
      const { notifyNewGoal } = require('../bot');
      const { data: mentorSettings } = await supabase
        .from('user_settings').select('display_name').eq('telegram_id', mentor_id).single();
      await notifyNewGoal(data.mentee_id, data, mentorSettings?.display_name);
    } catch (e) {
      console.error('[Goals] Failed to send new-goal notification:', e.message);
    }

    res.status(201).json(data);
  });

  // PATCH /api/mentors/goals/:id – toggle done / edit a goal.
  // Completion (is_done) can be toggled by the mentor OR the mentee
  // themselves — the mentee is the one actually doing the work being
  // tracked. Editing the title/due_date stays mentor-only.
  // Once the due date has passed the goal is closed: is_done can't be changed
  // any more (a mentor reopens it by setting a new due date).
  router.patch('/goals/:id', requireAuth, async (req, res) => {
    const caller_id = req.telegramUser.id;
    const { is_done, title, due_date } = req.body;

    const { data: goal } = await supabase.from('mentor_mentee_goals').select('mentor_id, mentee_id, due_date').eq('id', req.params.id).single();
    if (!goal) return res.status(404).json({ error: 'Goal not found' });

    const isMentor = String(goal.mentor_id) === String(caller_id);
    const isMentee = String(goal.mentee_id) === String(caller_id);
    if (!isMentor && !isMentee) return res.status(404).json({ error: 'Goal not found' });

    const updates = {};
    if (typeof is_done === 'boolean') {
      // If the mentor is moving the due date in this same request, judge
      // against the new date, otherwise against the stored one.
      const effectiveDue = (isMentor && due_date !== undefined) ? (due_date || null) : goal.due_date;
      if (isGoalPastDue(effectiveDue)) {
        return res.status(409).json({
          error: "This goal's due date has passed, so it can't be changed any more. A mentor can set a new due date to reopen it."
        });
      }
      updates.is_done = is_done;
      updates.completed_at = is_done ? new Date().toISOString() : null;
      if (is_done) { updates.is_missed = false; updates.missed_flagged_at = null; }
    }
    if (isMentor) {
      if (typeof title === 'string' && title.trim()) updates.title = title.trim().substring(0, 200);
      if (due_date !== undefined) {
        updates.due_date = due_date || null;
        // A mentor editing the due date supersedes whatever "missed"/
        // reminder state was based on the old date — recomputed fresh
        // by the daily scheduler against the new date going forward.
        updates.is_missed = false;
        updates.missed_flagged_at = null;
        updates.last_reminder_sent_on = null;
      }
    }
    if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nothing to update' });

    const { data, error } = await supabase.from('mentor_mentee_goals').update(updates).eq('id', req.params.id).select().single();
    if (error) return res.status(500).json({ error: error.message });

    // Real-time: push the confirmed row to whichever side didn't just make
    // the change (and mirror it back to the actor too, so multi-device /
    // multi-tab sessions for the same person also reconcile instantly).
    emitToUser(data.mentee_id, 'goal_updated', data);
    emitToUser(data.mentor_id, 'goal_updated', data);

    res.json(data);
  });

  // DELETE /api/mentors/goals/:id – remove a goal (mentor-only)
  router.delete('/goals/:id', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { data: goal } = await supabase.from('mentor_mentee_goals').select('mentor_id, mentee_id').eq('id', req.params.id).single();
    if (!goal || goal.mentor_id !== mentor_id) return res.status(404).json({ error: 'Goal not found' });

    const { error } = await supabase.from('mentor_mentee_goals').delete().eq('id', req.params.id);
    if (error) return res.status(500).json({ error: error.message });

    // Real-time: the goal disappears from both the mentee's dashboard and
    // the mentor's own "My Mentees" panel instantly.
    const payload = { id: req.params.id, mentee_id: goal.mentee_id, mentor_id: goal.mentor_id };
    emitToUser(goal.mentee_id, 'goal_deleted', payload);
    emitToUser(goal.mentor_id, 'goal_deleted', payload);

    res.json({ success: true });
  });

  // POST /api/mentors/nudge – send a quick, templated check-in message to a
  // mentee (great for the "hasn't been active in a while" case). Reuses the
  // existing messages table/notification path so it shows up in the normal
  // chat thread, and is rate-limited so mentors can't spam a mentee.
  router.post('/nudge', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const { mentee_id, message } = req.body;
    if (!mentee_id) return res.status(400).json({ error: 'mentee_id is required' });

    const { data: assignment } = await supabase
      .from('mentorship_assignments')
      .select('id')
      .eq('mentor_id', mentor_id)
      .eq('user_id', mentee_id)
      .eq('is_active', true)
      .single();
    if (!assignment) return res.status(403).json({ error: 'No active assignment found for this mentee.' });

    const { data: noteRow } = await supabase
      .from('mentor_notes')
      .select('content, last_nudge_sent_at')
      .eq('mentor_id', mentor_id)
      .eq('mentee_id', mentee_id)
      .single();

    const NUDGE_COOLDOWN_MS = 12 * 60 * 60 * 1000; // one nudge per mentee per 12h
    if (noteRow?.last_nudge_sent_at && Date.now() - new Date(noteRow.last_nudge_sent_at).getTime() < NUDGE_COOLDOWN_MS) {
      return res.status(429).json({ error: 'You already checked in with this mentee recently. Try again later.' });
    }

    const DEFAULT_NUDGE = "Hi! Just checking in \u2014 I haven't heard from you in a bit and wanted to see how you're doing. I'm here whenever you'd like to talk. \ud83d\ude4f";
    const content = (message?.trim() || DEFAULT_NUDGE).substring(0, 500);

    const { data: msg, error } = await supabase
      .from('messages')
      .insert({ from_id: mentor_id, to_id: mentee_id, content })
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });

    await supabase
      .from('mentor_notes')
      .upsert(
        { mentor_id, mentee_id, content: noteRow?.content ?? '', last_nudge_sent_at: new Date().toISOString(), updated_at: new Date().toISOString() },
        { onConflict: 'mentor_id,mentee_id' }
      );

    // Real-time push + Telegram notification, mirroring routes/messages.js
    try {
      const io = req.app.get('io');
      const onlineUsers = req.app.get('onlineUsers');
      const recipientSocket = onlineUsers?.get(String(mentee_id));
      if (recipientSocket && io) io.to(recipientSocket).emit('new_message', msg);

      if (!onlineUsers?.has(String(mentee_id))) {
        const { data: sender } = await supabase.from('users').select('anonymous_id').eq('telegram_id', mentor_id).single();
        const { notifyMessage } = require('../bot');
        await notifyMessage(mentee_id, sender?.anonymous_id, content, mentor_id);
      }
    } catch (notifyErr) {
      console.error('[mentors] nudge notify error (non-fatal):', notifyErr.message);
    }

    res.status(201).json({ success: true, message: msg });
  });

  // GET /api/mentors/mentee-topics/:mentee_id
  // Returns the struggle topics (user_topics) for one of the calling mentor's active mentees.
  // Secured: only succeeds if an active assignment between this mentor and the mentee exists.
  router.get('/mentee-topics/:mentee_id', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const mentee_id = req.params.mentee_id;

    // Verify the mentee belongs to this mentor
    const { data: assignment } = await supabase
      .from('mentorship_assignments')
      .select('id')
      .eq('mentor_id', mentor_id)
      .eq('user_id', mentee_id)
      .eq('is_active', true)
      .maybeSingle();

    if (!assignment) {
      return res.status(403).json({ error: 'No active assignment found for this mentee.' });
    }

    // Fetch the mentee's struggle topics
    const { data, error } = await supabase
      .from('user_topics')
      .select('topic_id, topics(id, name, name_am)')
      .eq('telegram_id', mentee_id);

    if (error) return res.status(500).json({ error: error.message });
    res.json(data || []);
  });

  // POST /api/mentors/transfer – transfer mentorship request or active assignment
  router.post('/transfer', requireAuth, async (req, res) => {
    const { id: current_mentor_id } = req.telegramUser;
    const { type, id, target_mentor_id } = req.body;
    // Optional hand-over note for the new mentor (plain text, escaped when sent).
    const handoffNote = typeof req.body.note === 'string'
      ? req.body.note.replace(/\s+/g, ' ').trim().slice(0, 300)
      : '';

    if (!type || !id || !target_mentor_id) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const targetTid = parseInt(target_mentor_id);
    if (isNaN(targetTid)) return res.status(400).json({ error: 'Invalid target mentor ID' });

    try {
      if (type === 'request') {
        const { data: request, error: fetchErr } = await supabase
          .from('mentorship_requests')
          .select('*')
          .eq('id', id)
          .eq('mentor_id', current_mentor_id)
          .single();

        if (fetchErr || !request) return res.status(404).json({ error: 'Request not found or not assigned to you' });

        const { error: updateErr } = await supabase
          .from('mentorship_requests')
          .update({ mentor_id: targetTid, updated_at: new Date().toISOString() })
          .eq('id', id);

        if (updateErr) return res.status(500).json({ error: updateErr.message });

        // Get mentee details and topic name
        const { data: mentee } = await supabase
          .from('users')
          .select('anonymous_id, sex, age_range')
          .eq('telegram_id', request.user_id)
          .single();
        const { data: topicData } = await supabase
          .from('topics')
          .select('name, name_am')
          .eq('id', request.topic_id)
          .single();

        const { notifyMentorshipRequest } = require('../bot');
        await notifyMentorshipRequest(targetTid, request.user_id, mentee?.anonymous_id, mentee?.sex, mentee?.age_range, topicData);

        return res.json({ success: true });

      } else if (type === 'assignment') {
        const { data: assignment, error: fetchErr } = await supabase
          .from('mentorship_assignments')
          .select('*')
          .eq('id', id)
          .eq('mentor_id', current_mentor_id)
          .eq('is_active', true)
          .single();

        if (fetchErr || !assignment) return res.status(404).json({ error: 'Active assignment not found' });

        // Count active assignments for target mentor
        const { count: currentCount, error: countErr } = await supabase
          .from('mentorship_assignments')
          .select('id', { count: 'exact', head: true })
          .eq('mentor_id', targetTid)
          .eq('is_active', true);

        if (countErr) return res.status(500).json({ error: countErr.message });

        // Get target mentor's max_mentees from user_settings — same reasoning
        // as the /request endpoint: user_settings.max_mentees is the value
        // mentors edit and the value shown on the mentor card, so it's the
        // single source of truth for capacity checks.
        const { data: targetMentor, error: mentorErr } = await supabase
          .from('users')
          .select('user_settings(max_mentees)')
          .eq('telegram_id', targetTid)
          .single();

        if (mentorErr || !targetMentor) {
          return res.status(404).json({ error: 'Target mentor not found' });
        }

        const DEFAULT_MAX_MENTEES = parseInt(process.env.MAX_MENTEES_DEFAULT || '3');
        const maxMentees = targetMentor.user_settings?.max_mentees || DEFAULT_MAX_MENTEES;

        if ((currentCount || 0) >= maxMentees) {
          return res.status(400).json({ error: 'Target mentor has reached their maximum capacity.' });
        }

        if (targetTid === current_mentor_id) {
          return res.status(400).json({ error: 'Choose a different mentor.' });
        }

        // The mentee stays with the current mentor until the new one accepts.
        // One open referral per mentee at a time (also enforced by a unique index).
        const { data: openReferral } = await supabase
          .from('mentee_referrals')
          .select('id')
          .eq('assignment_id', id)
          .eq('status', 'pending')
          .maybeSingle();
        if (openReferral) {
          return res.status(409).json({ error: 'This mentee already has a referral waiting for a response.' });
        }

        const { data: referral, error: insertErr } = await supabase
          .from('mentee_referrals')
          .insert({
            assignment_id: id,
            mentee_id: assignment.user_id,
            from_mentor_id: current_mentor_id,
            to_mentor_id: targetTid,
            note: handoffNote || null,
          })
          .select('id')
          .single();
        if (insertErr) {
          const missing = insertErr.code === '42P01' || /mentee_referrals/.test(insertErr.message || '');
          return res.status(missing ? 503 : 500).json({
            error: missing ? 'Referrals are not set up yet (run migrations/20261009_mentee_referrals.sql).' : insertErr.message,
          });
        }

        try {
          const [{ data: menteeUser }, { data: fromUser }] = await Promise.all([
            supabase.from('users').select('anonymous_id, user_settings(display_name)').eq('telegram_id', assignment.user_id).single(),
            supabase.from('users').select('anonymous_id, user_settings(display_name)').eq('telegram_id', current_mentor_id).single(),
          ]);
          const { notifyMenteeReferral } = require('../bot');
          await notifyMenteeReferral(targetTid, {
            menteeName: menteeUser?.user_settings?.display_name || menteeUser?.anonymous_id || 'A mentee',
            fromName: fromUser?.user_settings?.display_name || fromUser?.anonymous_id || 'A mentor',
            note: handoffNote,
          });
        } catch (notifyErr) {
          console.error('[mentors] referral notification error (non-fatal):', notifyErr.message);
        }
        emitToUserRoom(targetTid, 'new_referral_request', { referralId: referral.id });

        return res.json({ success: true, pending: true, referral_id: referral.id });
      }
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }

    res.status(400).json({ error: 'Invalid type' });
  });

  // GET /api/mentors/referrals – mentees other mentors have referred to me
  router.get('/referrals', requireAuth, async (req, res) => {
    const { id: me } = req.telegramUser;
    const { data, error } = await supabase
      .from('mentee_referrals')
      .select('id, note, created_at, mentee:mentee_id(telegram_id, anonymous_id, sex, age_range, photo_file_id, photo_updated_at, user_settings(display_name)), from_mentor:from_mentor_id(telegram_id, anonymous_id, user_settings(display_name))')
      .eq('to_mentor_id', me)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });
    if (error) {
      // Table not migrated yet: behave as "no referrals" so the Requests page still works.
      if (error.code === '42P01' || /mentee_referrals/.test(error.message || '')) return res.json([]);
      return res.status(500).json({ error: error.message });
    }
    res.json(data || []);
  });

  // PATCH /api/mentors/referral/:id – accept or decline a referred mentee
  router.patch('/referral/:id', requireAuth, async (req, res) => {
    const { id: me } = req.telegramUser;
    const { action } = req.body; // 'accepted' | 'rejected'
    if (!['accepted', 'rejected'].includes(action)) return res.status(400).json({ error: 'Invalid action' });

    try {
      const { data: ref, error: fetchErr } = await supabase
        .from('mentee_referrals')
        .select('*')
        .eq('id', req.params.id)
        .eq('to_mentor_id', me)
        .maybeSingle();
      if (fetchErr) return res.status(500).json({ error: fetchErr.message });
      if (!ref) return res.status(404).json({ error: 'Referral not found' });
      if (ref.status !== 'pending') return res.status(409).json({ error: 'This referral was already answered.' });

      const now = new Date().toISOString();
      const setStatus = (status) => supabase
        .from('mentee_referrals')
        .update({ status, responded_at: now })
        .eq('id', ref.id)
        .eq('status', 'pending')
        .select('id');

      if (action === 'accepted') {
        // The mentee must still be with the mentor who sent the referral.
        const { data: assignment } = await supabase
          .from('mentorship_assignments')
          .select('id, user_id, mentor_id, is_active')
          .eq('id', ref.assignment_id)
          .maybeSingle();
        if (!assignment || !assignment.is_active || String(assignment.mentor_id) !== String(ref.from_mentor_id)) {
          await setStatus('cancelled');
          emitToUserRoom(me, 'referral_updated', { referralId: ref.id, status: 'cancelled' });
          return res.status(409).json({ error: 'This mentee is no longer available to transfer.' });
        }

        const DEFAULT_MAX_MENTEES = parseInt(process.env.MAX_MENTEES_DEFAULT || '3');
        const [{ count }, { data: me_ }] = await Promise.all([
          supabase.from('mentorship_assignments').select('id', { count: 'exact', head: true }).eq('mentor_id', me).eq('is_active', true),
          supabase.from('users').select('user_settings(max_mentees)').eq('telegram_id', me).single(),
        ]);
        const maxMentees = me_?.user_settings?.max_mentees || DEFAULT_MAX_MENTEES;
        if ((count || 0) >= maxMentees) {
          return res.status(409).json({ error: 'You have reached your maximum number of mentees.' });
        }

        const { data: claimed } = await setStatus('accepted');
        if (!claimed || !claimed.length) return res.status(409).json({ error: 'This referral was already answered.' });

        const { data: moved, error: moveErr } = await supabase
          .from('mentorship_assignments')
          .update({ mentor_id: me })
          .eq('id', ref.assignment_id)
          .eq('mentor_id', ref.from_mentor_id)
          .eq('is_active', true)
          .select('id');
        if (moveErr || !moved || !moved.length) {
          await supabase.from('mentee_referrals').update({ status: 'cancelled' }).eq('id', ref.id);
          return res.status(moveErr ? 500 : 409).json({ error: moveErr ? moveErr.message : 'This mentee is no longer available to transfer.' });
        }
      } else {
        const { data: claimed } = await setStatus('rejected');
        if (!claimed || !claimed.length) return res.status(409).json({ error: 'This referral was already answered.' });
      }

      // Notifications are best-effort: never block the response on Telegram.
      try {
        const { sendCard, getUserLang, notifyMenteeReferralResult } = require('../bot');
        const [{ data: menteeUser }, { data: meUser }] = await Promise.all([
          supabase.from('users').select('chat_id, anonymous_id, user_settings(display_name)').eq('telegram_id', ref.mentee_id).single(),
          supabase.from('users').select('anonymous_id, user_settings(display_name)').eq('telegram_id', me).single(),
        ]);
        const menteeName = menteeUser?.user_settings?.display_name || menteeUser?.anonymous_id || 'A mentee';
        const myName = meUser?.user_settings?.display_name || meUser?.anonymous_id || 'A mentor';

        await notifyMenteeReferralResult(ref.from_mentor_id, { menteeName, toName: myName, accepted: action === 'accepted' });

        if (action === 'accepted' && menteeUser?.chat_id) {
          const am = (await getUserLang(ref.mentee_id)) === 'am';
          await sendCard(menteeUser.chat_id, {
            title: am ? 'አማካሪዎ ተቀይሯል' : 'Your Mentor Has Changed',
            body: am ? `የምክር አገልግሎትዎ ወደ አማካሪ ${myName} ተላልፏል።` : `Your mentorship has been transferred to ${myName}.`,
          }, { label: am ? 'ቻት ክፈት' : 'Open Chat' });
        }
      } catch (notifyErr) {
        console.error('[mentors] referral result notification error (non-fatal):', notifyErr.message);
      }

      emitToUserRoom(ref.from_mentor_id, 'referral_updated', { referralId: ref.id, status: action, role: 'sender' });
      emitToUserRoom(me, 'referral_updated', { referralId: ref.id, status: action, role: 'receiver' });

      res.json({ success: true, status: action });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/mentors/rate – mentee rates a mentor from the mini app
  router.post('/rate', requireAuth, async (req, res) => {
    const { id: user_id } = req.telegramUser;
    const { mentor_id } = req.body;
    const stars = parseInt(req.body.stars);

    if (!mentor_id) return res.status(400).json({ error: 'mentor_id required' });
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({ error: 'stars must be an integer between 1 and 5' });
    }

    // Only allow rating a mentor the user has actually been paired with.
    const { data: everAssigned } = await supabase
      .from('mentorship_assignments')
      .select('id')
      .eq('user_id', user_id)
      .eq('mentor_id', mentor_id)
      .limit(1)
      .maybeSingle();

    if (!everAssigned) {
      return res.status(403).json({ error: 'You can only rate a mentor you have been paired with.' });
    }

    try {
      const r = await recordMentorRating(supabase, mentor_id, user_id, stars, req.body.comment);
      res.json({ success: true, rating: r.rating, rating_count: r.rating_count });
    } catch (e) {
      res.status(e.message === 'Mentor not found' ? 404 : 500).json({ error: e.message });
    }
  });

  // GET /api/mentors/:mentor_id/reviews – what mentees wrote about this mentor.
  // Anonymous on purpose: only stars, text and month are returned, never who wrote it.
  // The caller also gets their own review (`mine`) so they can edit or remove it.
  router.get('/:mentor_id/reviews', requireAuth, async (req, res) => {
    const { id: user_id } = req.telegramUser;
    const mentorId = String(req.params.mentor_id || '').replace(/\D/g, '');
    if (!mentorId) return res.status(400).json({ error: 'mentor_id required' });
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);

    const own = (columns) => supabase.from('mentor_ratings').select(columns)
      .eq('mentor_id', mentorId).eq('user_id', user_id).maybeSingle();
    let [{ data, error }, mineRes, { data: paired }] = await Promise.all([
      supabase
        .from('mentor_ratings')
        .select('user_id, stars, comment, created_at')
        .eq('mentor_id', mentorId)
        .not('comment', 'is', null)
        .eq('comment_hidden', false)
        .order('created_at', { ascending: false })
        .limit(limit),
      own('stars, comment'),
      supabase.from('mentorship_assignments').select('id')
        .eq('user_id', user_id).eq('mentor_id', mentorId).limit(1).maybeSingle(),
    ]);
    // Column not migrated yet: no written reviews, but stars can still be edited.
    if (mineRes.error && /comment/i.test(mineRes.error.message || '')) mineRes = await own('stars');
    if (error && !/comment/i.test(error.message || '')) return res.status(500).json({ error: error.message });

    const mine = mineRes.data ? { stars: mineRes.data.stars, comment: mineRes.data.comment || '' } : null;
    res.json({
      reviews: (data || []).filter(r => (r.comment || '').trim()).map(r => ({
        stars: r.stars, comment: r.comment, created_at: r.created_at,
        ...(String(r.user_id) === String(user_id) ? { mine: true } : {}),
      })),
      mine,
      can_review: !!paired,
    });
  });

  // PUT /api/mentors/:mentor_id/reviews/mine  { stars, comment } – edit your review.
  router.put('/:mentor_id/reviews/mine', requireAuth, async (req, res) => {
    const { id: user_id } = req.telegramUser;
    const mentorId = String(req.params.mentor_id || '').replace(/\D/g, '');
    const stars = Number(req.body?.stars);
    if (!mentorId) return res.status(400).json({ error: 'mentor_id required' });
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({ error: 'stars must be an integer between 1 and 5' });
    }
    try {
      const r = await editMentorRating(supabase, mentorId, user_id, stars, req.body.comment);
      if (!r) return res.status(404).json({ error: 'You have not reviewed this mentor.' });
      res.json({ success: true, ...r });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // DELETE /api/mentors/:mentor_id/reviews/mine – remove your review (stars and text).
  router.delete('/:mentor_id/reviews/mine', requireAuth, async (req, res) => {
    const { id: user_id } = req.telegramUser;
    const mentorId = String(req.params.mentor_id || '').replace(/\D/g, '');
    if (!mentorId) return res.status(400).json({ error: 'mentor_id required' });
    try {
      const r = await deleteMentorRating(supabase, mentorId, user_id);
      if (!r) return res.status(404).json({ error: 'You have not reviewed this mentor.' });
      // Removing a review must not bring the "rate your mentor" popup back.
      const { error: skipErr } = await supabase.from('mentorship_assignments')
        .update({ rating_skipped_at: new Date().toISOString() })
        .eq('user_id', user_id).eq('mentor_id', mentorId).eq('is_active', false);
      if (skipErr) console.error('[mentors] could not mark rating skipped:', skipErr.message);
      res.json({ success: true, ...r });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // DELETE /api/mentors/end-mentorship/:assignment_id
  // Body: { reason } - why the mentor is ending it (3-300 chars). The mentee
  // sees the reason in their Telegram notification and in the app.
  const END_REASON_MIN = 3, END_REASON_MAX = 300;
  router.delete('/end-mentorship/:assignment_id', requireAuth, async (req, res) => {
    const { id: mentor_id } = req.telegramUser;
    const reason = String(req.body?.reason ?? '').trim().replace(/\s+/g, ' ').slice(0, END_REASON_MAX);
    if (reason.length < END_REASON_MIN) return res.status(400).json({ error: 'Please tell your mentee why you are ending the mentorship.' });
    const { data: existing } = await supabase
      .from('mentorship_assignments')
      .select('user_id')
      .eq('id', req.params.assignment_id)
      .eq('mentor_id', mentor_id)
      .eq('is_active', true)
      .maybeSingle();
    let error;
    if (existing) {
      // Also records that the mentor ended it, and why
      error = await closeAssignment(supabase, req.params.assignment_id, { reason, endedBy: 'mentor' });
    } else {
      ({ error } = await supabase
        .from('mentorship_assignments')
        .update({ is_active: false, ended_at: new Date().toISOString() })
        .eq('id', req.params.assignment_id)
        .eq('mentor_id', mentor_id));
    }
    if (error) return res.status(500).json({ error: error.message });
    if (existing?.user_id) {
      emitToUserRoom(existing.user_id, 'mentorship_ended', { by: 'mentor', assignment_id: req.params.assignment_id, reason });
      // Telegram notice with the reason. Best-effort: never fails the request.
      try { await require('../bot').notifyMenteeMentorshipEnded(existing.user_id, mentor_id, reason); }
      catch (e) { console.error('[mentors] end-mentorship notification failed (non-fatal):', e.message); }
    }
    res.json({ success: true });
  });

  return router;
};