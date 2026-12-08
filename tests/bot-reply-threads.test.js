// Run: node tests/bot-reply-threads.test.js   (no network, no Supabase needed)
// The reply-threading helpers pulled straight out of bot.js, run against an
// in-memory fake of the two tables they read.
const assert = require('assert'); const fs = require('fs'); const path = require('path');
const ok = n => console.log('  ✓', n);
const src = fs.readFileSync(path.join(__dirname, '..', 'bot.js'), 'utf8');
const a = src.indexOf('// ─── Reply threading between the bot chat and the app');
const b = src.indexOf('async function forwardMessage(');
assert.ok(a > 0 && b > a, 'helper block found in bot.js');
const block = src.slice(a, b);

const db = { message_tg_notifications: [], messages: [] };
function from(table) {
  let filters = [], single = false;
  const q = {
    select() { return q; },
    eq(c, v) { filters.push(r => String(r[c]) === String(v)); return q; },
    or(expr) {
      // and(chat_id.eq.1,tg_message_id.eq.2),and(src_chat_id.eq.1,src_tg_message_id.eq.2)
      const groups = expr.match(/and\(([^)]*)\)/g).map(g => g.slice(4, -1).split(',').map(p => p.split('.eq.')));
      filters.push(r => groups.some(gr => gr.every(([c, v]) => String(r[c]) === v)));
      return q;
    },
    limit() { return q; }, maybeSingle() { single = true; return q; },
    then(res, rej) { const rows = db[table].filter(r => filters.every(f => f(r))); return Promise.resolve({ data: single ? (rows[0] || null) : rows, error: null }).then(res, rej); },
  };
  return q;
}
const supabase = { from };
let partners = [20];
const getActiveChatPartners = async () => ({ partners });
const lib = new Function('supabase', 'getActiveChatPartners', block + '; return { tgIdInChat, messageForTg, resolveReply };')(supabase, getActiveChatPartners);

(async () => {
  // mentee 10 typed message 1 in the bot (their msg 500) -> mentor 20's copy is msg 900
  db.message_tg_notifications.push({ message_id: 1, chat_id: 20, tg_message_id: 900, src_chat_id: 10, src_tg_message_id: 500, from_id: 10, to_id: 20 });
  // mentor 20 replied from the app; mentee 10's copy is msg 501, no source msg
  db.message_tg_notifications.push({ message_id: 2, chat_id: 10, tg_message_id: 501, src_chat_id: null, src_tg_message_id: null, from_id: 20, to_id: 10 });
  db.messages.push({ id: 1, from_id: 10, to_id: 20, is_deleted: false }, { id: 2, from_id: 20, to_id: 10, is_deleted: false }, { id: 3, from_id: 99, to_id: 98, is_deleted: false });

  assert.equal(await lib.tgIdInChat(1, 20), 900); ok('copy in the recipient chat is found');
  assert.equal(await lib.tgIdInChat(1, 10), 500); ok('the sender\'s own original is found too');
  assert.equal(await lib.tgIdInChat(1, 77), null); ok('a chat that has no copy gets none');
  assert.equal(await lib.tgIdInChat(null, 20), null); ok('no parent, no reply target');

  assert.equal(await lib.messageForTg(20, 900), 1); ok('a Telegram message maps back to the app message (recipient copy)');
  assert.equal(await lib.messageForTg(10, 500), 1); ok('...and the sender\'s original too');
  assert.equal(await lib.messageForTg(10, 999), null); ok('an unknown message (reminder, command) maps to nothing');

  // mentor 20 swipes Reply on the mentee's copy (900)
  partners = [10, 11];
  let r = await lib.resolveReply(20, { reply_to_message: { message_id: 900 } });
  assert.deepEqual(r, { parentId: 1, partnerId: 10 }); ok('a reply goes to the same mentee, with no picker needed');
  // mentee 10 swipes Reply on the mentor's message (501)
  partners = [20];
  r = await lib.resolveReply(10, { reply_to_message: { message_id: 501 } });
  assert.deepEqual(r, { parentId: 2, partnerId: 20 }); ok('a reply to an app-sent message threads too');
  assert.equal(await lib.resolveReply(10, { text: 'hi' }), null); ok('a normal message is not a reply');
  assert.equal(await lib.resolveReply(10, { reply_to_message: { message_id: 4242 } }), null); ok('replying to an unrelated message is a normal message');

  partners = [11]; // mentorship with 20 has ended
  assert.equal(await lib.resolveReply(10, { reply_to_message: { message_id: 501 } }), null); ok('no thread once the mentorship has ended');

  db.messages[0].is_deleted = true; partners = [10];
  assert.equal(await lib.resolveReply(20, { reply_to_message: { message_id: 900 } }), null); ok('a deleted original is not threaded');

  // someone else's message can never be used as a parent
  db.message_tg_notifications.push({ message_id: 3, chat_id: 98, tg_message_id: 700, from_id: 99, to_id: 98 });
  partners = [99];
  assert.equal(await lib.resolveReply(10, { reply_to_message: { message_id: 700 } }), null); ok('a message from another conversation is ignored');
  console.log('bot reply thread tests passed');
})().catch(e => { console.error(e); process.exit(1); });
