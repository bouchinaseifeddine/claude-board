// Push notifications to your phone through ntfy (https://ntfy.sh, free; or your own ntfy server).
// You install the ntfy app and subscribe to a random topic name; Claude Board posts a short note there
// when a chat needs you or finishes. Your pairing code and chat contents beyond the one-line note never go there.
import crypto from 'node:crypto';

export const NTFY_DEFAULT = 'https://ntfy.sh';
export const newTopic = () => 'claude-board-' + crypto.randomBytes(9).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);

const PRIORITY = { permission: 4, question: 4, error: 3, done: 3, test: 3 };
const TAGS = { permission: 'raised_hand', question: 'question', error: 'warning', done: 'white_check_mark', test: 'bell' };

/** The HTTP request ntfy expects. Pure, so it can be tested. */
export function ntfyRequest({ server = NTFY_DEFAULT, topic, token = '' }, { kind = 'done', title, body }) {
  if (!topic || !/^[\w-]{1,64}$/.test(topic)) throw new Error('Choose a topic name (letters, numbers, - and _ only).');
  const base = String(server || NTFY_DEFAULT).trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw new Error('The ntfy server must start with https://');
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  // JSON publishing (POST to the server root) keeps non-ASCII titles intact, unlike the Title header
  return { url: base, init: { method: 'POST', headers, body: JSON.stringify({ topic, title: String(title || 'Claude Board').slice(0, 120), message: String(body || '').slice(0, 900), priority: PRIORITY[kind] || 3, tags: [TAGS[kind] || 'bell'] }) } };
}

export async function sendNtfy(cfg, note, { fetchImpl = fetch, timeout = 8000 } = {}) {
  const { url, init } = ntfyRequest(cfg, note);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetchImpl(url, { ...init, signal: ctl.signal });
    if (!res.ok) throw new Error(`ntfy answered ${res.status}${res.status === 403 || res.status === 401 ? ' (check the access token)' : ''}.`);
    return true;
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'ntfy did not answer in time.' : e.message);
  } finally { clearTimeout(t); }
}

// "Only when I'm away": the computer has been idle for a few minutes, is locked, or the window is not in front
export function shouldPush({ on, when = 'away' }, { idleSeconds = 0, locked = false, focused = false, test = false } = {}) {
  if (test) return true;
  if (!on) return false;
  if (when === 'always') return true;
  return locked || idleSeconds >= 180 || !focused && idleSeconds >= 60;
}
