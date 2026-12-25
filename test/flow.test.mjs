import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { hasRoom, pickFromQueue, queueWaitUntil, waitingOn, unblocked, makesLoop, parseVerdict, addResult, fmtCost, fmtDuration } from '../flow.mjs';
import { ntfyRequest, sendNtfy, shouldPush, newTopic } from '../ntfy.mjs';

const lim = (five, week, reset = '2026-12-24T20:00:00Z') => ({ ok: true, available: true, windows: [
  { label: 'Current 5-hour session', pct: five, resetsAt: reset }, { label: 'This week · all models', pct: week, resetsAt: '2026-12-29T00:00:00Z' }] });

test('room on an account', () => {
  assert.equal(hasRoom(lim(10, 20)).ok, true);
  assert.deepEqual(hasRoom(lim(95, 20)), { ok: false, why: 'five_hour', pct: 95, resetsAt: '2026-12-24T20:00:00Z' });
  assert.equal(hasRoom(lim(50, 99)).why, 'seven_day');
  assert.equal(hasRoom(lim(85, 20), { five: 80 }).ok, false);
  assert.equal(hasRoom(null).unknown, true);
  assert.equal(hasRoom({ ok: false, error: 'x' }).ok, true);
  assert.equal(hasRoom({ ok: true, available: false }).ok, true, 'API-key accounts have no plan limits');
});

test('queue starts cards in order, within the parallel limit, on an account with room', () => {
  const cards = [
    { id: 'b', queued: { at: 2 } }, { id: 'a', queued: { at: 1 } }, { id: 'c', queued: { at: 3 } }, { id: 'd' }, { id: 'e', queued: { at: 0 } },
  ];
  const full = { id: 'main', limits: lim(99, 10) }, free = { id: 'work', limits: lim(10, 10) };
  // e is already running: never started twice
  let r = pickFromQueue(cards, { running: 1, max: 3, accountsFor: () => [full, free], isBusy: (c) => c.id === 'e' });
  assert.deepEqual(r.map((x) => [x.card.id, x.accountId]), [['a', 'work'], ['b', 'work']]);
  r = pickFromQueue(cards, { running: 3, max: 3, accountsFor: () => [free] });
  assert.equal(r.length, 0, 'no free slot');
  r = pickFromQueue(cards, { running: 0, max: 2, accountsFor: () => [full] });
  assert.equal(r.length, 0, 'every account is full');
  assert.equal(queueWaitUntil(cards, () => [full]), Date.parse('2026-12-24T20:00:00Z'));
  assert.equal(queueWaitUntil(cards, () => [free]), null);
});

test('start-after links, unblocking and loops', () => {
  const done = new Set(['a']);
  const isDone = (c) => done.has(c.id);
  const cards = [{ id: 'a' }, { id: 'b', after: ['a'] }, { id: 'c', after: ['a', 'b'] }, { id: 'd', after: ['gone'] }, { id: 'e', after: ['a'], afterFired: true }];
  assert.deepEqual(waitingOn(cards[2], cards, isDone).map((c) => c.id), ['b']);
  assert.deepEqual(unblocked(cards, isDone).map((c) => c.id), ['b', 'd'], 'a link to a removed card no longer blocks; fired links never fire twice');
  done.add('b');
  assert.deepEqual(unblocked(cards, isDone).map((c) => c.id), ['c', 'd']);
  assert.equal(makesLoop(cards, 'a', 'c'), true, 'a after c, while c waits for a');
  assert.equal(makesLoop(cards, 'c', 'a'), false);
  assert.equal(makesLoop(cards, 'b', 'b'), true);
});

test('verification verdict', () => {
  assert.deepEqual(parseVerdict('Ran tests.\n\nVERIFY: PASS - 42 tests green'), { status: 'pass', note: '42 tests green' });
  assert.deepEqual(parseVerdict('**VERIFY: FAIL — build breaks in app.ts**\n'), { status: 'fail', note: 'build breaks in app.ts' });
  assert.equal(parseVerdict('verify: pass').status, 'pass');
  assert.equal(parseVerdict('All good, I think.').status, 'unknown');
  assert.equal(parseVerdict('').status, 'unknown');
});

test('cost and time per card, with and without a carried session total', () => {
  // fresh card: two turns in one run (cumulative totals), then a resumed run that carries the total
  let run = { first: true, prev: 0, prevMs: 0 };
  let s = addResult({}, { total_cost_usd: 0.10, duration_ms: 1000, num_turns: 2 }, run);
  assert.deepEqual([s.runs, s.cost, s.ms, s.turns], [1, 0.10, 1000, 2]);
  s = addResult(s, { total_cost_usd: 0.25, duration_ms: 2000, num_turns: 1 }, run);
  assert.deepEqual([s.runs, s.cost, s.ms], [1, 0.25, 3000]);
  run = { first: true, prev: s.cost, prevMs: s.ms };
  s = addResult(s, { total_cost_usd: 0.40, duration_ms: 500 }, run);
  assert.deepEqual([s.runs, +s.cost.toFixed(2), s.ms], [2, 0.40, 3500], 'carried: the total already includes earlier runs');
  // a resumed run that starts from zero: add on top
  run = { first: true, prev: s.cost, prevMs: s.ms };
  s = addResult(s, { total_cost_usd: 0.05, duration_ms: 500 }, run);
  assert.deepEqual([s.runs, +s.cost.toFixed(2), s.ms], [3, 0.45, 4000]);
  assert.equal(fmtCost(0.453), '$0.45'); assert.equal(fmtCost(12.4), '$12'); assert.equal(fmtCost(0), '$0');
  assert.equal(fmtDuration(42e3), '42s'); assert.equal(fmtDuration(12 * 60e3), '12 min'); assert.equal(fmtDuration(125 * 60e3), '2 h 5 min');
});

test('ntfy request, sending, and when to push', async () => {
  assert.match(newTopic(), /^claude-board-[a-z0-9]{6,}$/);
  assert.throws(() => ntfyRequest({ topic: 'bad topic!' }, {}), /topic name/);
  assert.throws(() => ntfyRequest({ topic: 'ok', server: 'ftp://x' }, {}), /https/);
  const r = ntfyRequest({ server: 'https://ntfy.example/', topic: 'cb-1', token: 'tk' }, { kind: 'permission', title: 'M2P-1 · Größe', body: 'Approve?' });
  assert.equal(r.url, 'https://ntfy.example');
  assert.equal(r.init.headers.Authorization, 'Bearer tk');
  assert.deepEqual(JSON.parse(r.init.body), { topic: 'cb-1', title: 'M2P-1 · Größe', message: 'Approve?', priority: 4, tags: ['raised_hand'] });
  // a real local server stands in for ntfy
  const got = [];
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { got.push({ url: q.url, body: JSON.parse(b) }); s.writeHead(q.headers.authorization === 'Bearer bad' ? 403 : 200); s.end('{}'); }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const server = `http://127.0.0.1:${srv.address().port}`;
  try {
    assert.equal(await sendNtfy({ server, topic: 'cb-2' }, { kind: 'done', title: 'T', body: 'B' }), true);
    assert.equal(got[0].body.topic, 'cb-2'); assert.equal(got[0].body.tags[0], 'white_check_mark');
    await assert.rejects(sendNtfy({ server, topic: 'cb-2', token: 'bad' }, { title: 'T' }), /403.*access token/);
  } finally { srv.close(); }
  assert.equal(shouldPush({ on: false }, { locked: true }), false);
  assert.equal(shouldPush({ on: true, when: 'always' }, { focused: true }), true);
  assert.equal(shouldPush({ on: true }, { focused: true, idleSeconds: 5 }), false, 'at the computer: no push');
  assert.equal(shouldPush({ on: true }, { locked: true }), true);
  assert.equal(shouldPush({ on: true }, { idleSeconds: 200, focused: true }), true);
  assert.equal(shouldPush({ on: true }, { idleSeconds: 70, focused: false }), true);
  assert.equal(shouldPush({ on: false }, { test: true }), true);
});
