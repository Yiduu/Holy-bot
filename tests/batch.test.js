// Run: node tests/batch.test.js   (no network, no Supabase)
// The helpers the scheduled reminder jobs use to stay correct with thousands of users.
const assert = require('assert');
const { fetchAll, fetchIn, sendThrottled } = require('../utils/batch');
const ok = (n) => console.log('  ✓', n);

// A table of 2,350 rows that, like Supabase, never returns more than 1,000 at once.
const table = Array.from({ length: 2350 }, (_, i) => ({ id: i + 1 }));
let calls = 0;
const query = () => ({
  range(a, b) { calls++; const data = table.slice(a, Math.min(b, a + 999) + 1); return Promise.resolve({ data, error: null }); },
});

(async () => {
  const all = await fetchAll(query);
  assert.equal(all.length, 2350); assert.equal(all[0].id, 1); assert.equal(all[2349].id, 2350); assert.equal(calls, 3);
  assert.equal(new Set(all.map(r => r.id)).size, 2350); ok('fetchAll reads every row past the 1,000-row limit, with no repeats');

  const exact = Array.from({ length: 1000 }, (_, i) => ({ id: i }));
  let c2 = 0;
  const q2 = () => ({ range(a, b) { c2++; return Promise.resolve({ data: exact.slice(a, b + 1), error: null }); } });
  assert.equal((await fetchAll(q2)).length, 1000); assert.equal(c2, 2); ok('exactly 1,000 rows ends cleanly after one empty page');

  await assert.rejects(fetchAll(() => ({ range: () => Promise.resolve({ data: null, error: { message: 'boom' } }) })), /boom/); ok('a database error is raised, not swallowed');

  const seen = [];
  const rows = await fetchIn((chunk) => { seen.push(chunk.length); return Promise.resolve({ data: chunk.map(id => ({ id })), error: null }); }, Array.from({ length: 400 }, (_, i) => i));
  assert.deepEqual(seen, [150, 150, 100]); assert.equal(rows.length, 400); ok('fetchIn sends long id lists in chunks of 150 and joins the answers');
  assert.deepEqual(await fetchIn(() => { throw new Error('not called'); }, []), []); ok('no ids means no request');

  // sendThrottled: batches, pacing, one failure does not stop the rest
  const started = [];
  const t0 = Date.now();
  const res = await sendThrottled(Array.from({ length: 45 }, (_, i) => i), async (n) => { started.push(Date.now() - t0); if (n === 7) throw new Error('blocked'); return n % 2 === 0; }, { batch: 20, intervalMs: 120 });
  assert.equal(res.length, 45); assert.equal(res[7], false); assert.equal(res[8], true);
  const batches = [started.slice(0, 20), started.slice(20, 40), started.slice(40)];
  assert.ok(Math.max(...batches[0]) < 100, 'first batch goes out together');
  assert.ok(Math.min(...batches[1]) >= 110, 'second batch waits for the interval');
  assert.ok(Math.min(...batches[2]) >= 230, 'third batch waits again');
  ok('sendThrottled: 20 at a time, paced, and one failed send does not stop the others');
  assert.deepEqual(await sendThrottled([], async () => true), []); ok('nothing to send is fine');

  console.log('\nALL BATCH HELPER CHECKS PASSED');
})().catch(e => { console.error('\nFAIL:', e.message, (e.stack || '').split('\n')[1]); process.exit(1); });
