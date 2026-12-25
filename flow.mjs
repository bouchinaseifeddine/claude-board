// How work flows across the board, without touching Claude or git (so all of it can be tested):
// the usage queue, "start after" links between cards, the Testing-column check, and cost/time per card.

// ---------- usage queue ----------
// Does this account have room to start another chat? Unknown limits (API key, offline) count as room.
export function hasRoom(limits, { five = 90, week = 98 } = {}) {
  if (!limits || limits.ok === false || limits.available === false || !Array.isArray(limits.windows)) return { ok: true, unknown: true };
  const w5 = limits.windows.find((w) => /5-hour/i.test(w.label)), wk = limits.windows.find((w) => /all models/i.test(w.label));
  if (w5 && w5.pct >= five) return { ok: false, why: 'five_hour', pct: w5.pct, resetsAt: w5.resetsAt || null };
  if (wk && wk.pct >= week) return { ok: false, why: 'seven_day', pct: wk.pct, resetsAt: wk.resetsAt || null };
  return { ok: true, five: w5?.pct ?? null, week: wk?.pct ?? null };
}

/**
 * Which queued cards to start now, in queue order.
 * @param cards     all cards (queued ones have card.queued = { at, text })
 * @param opts.running   number of chats running right now
 * @param opts.max       most chats the queue may have running at once
 * @param opts.accountsFor(card) -> accounts to try, preferred first: [{ id, limits }]
 * @param opts.isBusy(card) -> true while that card already runs
 * @returns [{ card, accountId }]
 */
export function pickFromQueue(cards, { running = 0, max = 2, accountsFor, isBusy = () => false, thresholds } = {}) {
  const out = [];
  let slots = Math.max(0, max - running);
  const queued = cards.filter((c) => c.queued && !isBusy(c)).sort((a, b) => (a.queued.at || 0) - (b.queued.at || 0));
  for (const card of queued) {
    if (!slots) break;
    const acc = (accountsFor?.(card) || []).find((a) => hasRoom(a.limits, thresholds).ok);
    if (!acc) continue;
    out.push({ card, accountId: acc.id }); slots--;
  }
  return out;
}

/** When the next queued card can start (the earliest reset among full accounts), or null. */
export function queueWaitUntil(cards, accountsFor, thresholds) {
  let best = null;
  for (const card of cards.filter((c) => c.queued)) for (const a of accountsFor?.(card) || []) {
    const r = hasRoom(a.limits, thresholds);
    const t = r.resetsAt ? Date.parse(r.resetsAt) || (typeof r.resetsAt === 'number' ? r.resetsAt * (r.resetsAt < 1e12 ? 1000 : 1) : null) : null;
    if (!r.ok && t && (!best || t < best)) best = t;
  }
  return best;
}

// ---------- "start after" links ----------
/** The cards this card waits for that are not finished yet. */
export function waitingOn(card, cards, isDone) {
  return (card.after || []).map((id) => cards.find((c) => c.id === id)).filter((c) => c && !isDone(c));
}
/** Cards whose links are all finished now and that should start (they have a task and were never started). */
export function unblocked(cards, isDone) {
  return cards.filter((c) => c.after?.length && !c.afterFired && !isDone(c) && !waitingOn(c, cards, isDone).length);
}
/** Would linking `card` to wait for `target` make a loop? */
export function makesLoop(cards, cardId, targetId) {
  const seen = new Set(), stack = [targetId];
  while (stack.length) {
    const id = stack.pop(); if (id === cardId) return true;
    if (seen.has(id)) continue; seen.add(id);
    for (const a of cards.find((c) => c.id === id)?.after || []) stack.push(a);
  }
  return false;
}

// ---------- check the work in Testing ----------
export const VERIFY_PROMPT = `Please check that the work you just did in this chat really works, like a careful reviewer would.
1. Run the project's tests, type check, linter and build if it has them (only the ones that apply).
2. If it changes a web page or web app: start it, open it in your browser tool and look at it. If it changes an iOS or Android app and a simulator or emulator is running, check it there (for example xcrun simctl io booted screenshot).
3. Do not change any files unless a check fails because of your own change; then fix it and check again.
End your reply with exactly one line, the last line, in this form:
VERIFY: PASS - <one short sentence of evidence>
or
VERIFY: FAIL - <what fails, in one short sentence>`;

/** Read the verdict from Claude's last reply. */
export function parseVerdict(text) {
  const lines = String(text || '').trim().split('\n').map((l) => l.replace(/[*_`>]/g, '').trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 6); i--) {
    const m = lines[i].match(/^VERIFY:\s*(PASS|FAIL)\b\s*[-–—:]?\s*(.*)$/i);
    if (m) return { status: m[1].toLowerCase() === 'pass' ? 'pass' : 'fail', note: m[2].slice(0, 300) };
  }
  return { status: 'unknown', note: 'Claude did not give a clear PASS or FAIL.' };
}

// ---------- cost and time per card ----------
/**
 * Add one result to a card's running totals.
 * total_cost_usd is cumulative per query() call, and a resumed session may carry its earlier total;
 * so per run we remember the card's cost before it started (prev) and whether this run's first result carried it.
 */
export function addResult(stats = {}, m, run) {
  const s = { runs: 0, turns: 0, cost: 0, ms: 0, ...stats };
  const t = Number(m?.total_cost_usd) || 0;
  if (run.first) { run.first = false; run.carried = run.prev > 0 && t >= run.prev - 1e-9; s.runs++; }
  s.cost = run.carried ? Math.max(t, run.prev) : run.prev + t;
  s.ms = (run.prevMs || 0) + (run.ms = (run.ms || 0) + (Number(m?.duration_ms) || 0));
  s.turns = (stats.turns || 0) + (Number(m?.num_turns) || 0);
  s.at = Date.now();
  return s;
}
export function fmtCost(n) { return n >= 10 ? `$${n.toFixed(0)}` : n >= 0.995 ? `$${n.toFixed(2)}` : n > 0 ? `$${n.toFixed(2)}` : '$0'; }
export function fmtDuration(ms) {
  const s = Math.round((ms || 0) / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60); if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim();
}
