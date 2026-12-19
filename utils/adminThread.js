'use strict';

// A message from the admin to a mentor opens (or continues) one conversation
// per mentor in the existing support-ticket system, so the mentor can answer in
// the app and the answer lands in the admin's Support requests like any other.
// Tickets of this kind carry category 'admin_outreach'. No new tables.
const OUTREACH = 'admin_outreach';
const OUTREACH_SUBJECT = 'Holy counseling admin';

async function sendAdminThreadMessage(supabase, { adminId, telegramId, message, now = new Date() }) {
  const iso = now.toISOString();
  const { data: found, error: findErr } = await supabase.from('support_tickets').select('*')
    .eq('telegram_id', telegramId).eq('category', OUTREACH).neq('status', 'closed')
    .order('created_at', { ascending: false }).limit(1);
  if (findErr) throw new Error(findErr.message);
  const existing = found && found[0];

  if (existing) {
    const { error: rErr } = await supabase.from('ticket_replies').insert({
      ticket_id: existing.id, sender_type: 'admin', sender_id: adminId, content: message, created_at: iso,
    });
    if (rErr) throw new Error(rErr.message);
    const { data, error } = await supabase.from('support_tickets').update({
      admin_reply: message, status: 'open', resolved_by: null,
      last_reply_at: iso, reply_count: (existing.reply_count || 0) + 1, updated_at: iso,
    }).eq('id', existing.id).select().single();
    if (error) throw new Error(error.message);
    return { ticket: data, created: false };
  }

  const { data: ticket, error: tErr } = await supabase.from('support_tickets').insert({
    telegram_id: telegramId, subject: OUTREACH_SUBJECT, description: message, category: OUTREACH,
    status: 'open', admin_reply: message, reply_count: 1, resolved_by: null,
    last_reply_at: iso, created_at: iso, updated_at: iso,
  }).select().single();
  if (tErr) throw new Error(tErr.message);

  // The first message is stored as an admin reply too, so the thread reads in order.
  const { error: rErr } = await supabase.from('ticket_replies').insert({
    ticket_id: ticket.id, sender_type: 'admin', sender_id: adminId, content: message, created_at: iso,
  });
  if (rErr) throw new Error(rErr.message);
  return { ticket, created: true };
}

module.exports = { OUTREACH, OUTREACH_SUBJECT, sendAdminThreadMessage };
