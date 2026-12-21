'use strict';

// Helpers for jobs that touch every user (reminders, reports). They exist because
// of three limits that only show once an app has a few thousand people:
//  - Supabase returns at most 1,000 rows per request, silently. A plain
//    .select() on a big table quietly drops everyone after the first 1,000.
//  - .in('id', [...]) puts every id in the URL; a few hundred ids is the most
//    a request can carry before the whole query is refused.
//  - Telegram allows roughly 30 messages a second, so sends go out in small
//    batches instead of one at a time (slow) or all at once (blocked).

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every row of a query, a page at a time. buildQuery() must return a fresh query
// each call and should have a stable .order(...), or rows can repeat or go missing between pages.
async function fetchAll(buildQuery, pageSize = 1000) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    if (data && data.length) rows.push(...data);
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

// A query that filters by a long list of ids, sent in chunks. buildQuery(chunk) returns the query for one chunk.
async function fetchIn(buildQuery, ids, chunkSize = 150) {
  const rows = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    const { data, error } = await buildQuery(ids.slice(i, i + chunkSize));
    if (error) throw new Error(error.message);
    if (data && data.length) rows.push(...data);
  }
  return rows;
}

// Runs worker(item) for every item, `batch` at a time and never faster than one
// batch per `intervalMs`. One failing item never stops the rest. Returns what each worker returned (false on error).
async function sendThrottled(items, worker, { batch = 20, intervalMs = 1000 } = {}) {
  const results = [];
  for (let i = 0; i < items.length; i += batch) {
    const startedAt = Date.now();
    const part = await Promise.all(items.slice(i, i + batch).map(async (item) => {
      try { return await worker(item); } catch (e) { console.error('[Scheduler] send failed:', e.message); return false; }
    }));
    results.push(...part);
    const wait = intervalMs - (Date.now() - startedAt);
    if (wait > 0 && i + batch < items.length) await sleep(wait);
  }
  return results;
}

module.exports = { fetchAll, fetchIn, sendThrottled };
