// Open a pull request (GitHub, `gh`) or merge request (GitLab, `glab`) for the branch a chat worked on.
// Only ever runs when you press the button, or when you turned Autopilot on for that card.
import { execFile } from 'node:child_process';
import { git, currentBranch } from './worktree.mjs';

const run = (bin, args, cwd, timeout = 120000, withErr = false) => new Promise((resolve, reject) =>
  execFile(bin, args, { cwd, timeout, maxBuffer: 16e6, windowsHide: true }, (err, out, errOut) => {
    if (err) {
      const msg = String(errOut || out || err.message).trim();
      return reject(Object.assign(new Error(err.code === 'ENOENT' ? `${bin} was not found. Install it and sign in (${bin} auth login).` : msg.split('\n').slice(-3).join(' ')), { output: msg, code: err.code }));
    }
    resolve(String(out).trim() + (withErr && errOut ? '\n' + String(errOut).trim() : ''));
  }));

export const PROTECTED = /^(main|master|develop|dev|trunk|release|production|staging)$/i;

export function hostOf(remoteUrl) {
  if (/gitlab/i.test(remoteUrl || '')) return 'gitlab';
  if (/github/i.test(remoteUrl || '')) return 'github';
  return null;
}

/** The command that opens the request. Pure, so it can be tested. */
export function requestCommand(host, { title, body, draft = false, base = '' }) {
  if (host === 'github') return ['gh', ['pr', 'create', '--title', title, '--body', body || ' ', ...(draft ? ['--draft'] : []), ...(base ? ['--base', base] : [])]];
  if (host === 'gitlab') return ['glab', ['mr', 'create', '--title', title, '--description', body || ' ', '--yes', '--remove-source-branch', ...(draft ? ['--draft'] : []), ...(base ? ['--target-branch', base] : [])]];
  throw new Error('Only GitHub and GitLab repositories can open a pull request from here.');
}

export function findUrl(text, host) {
  const urls = String(text || '').match(/https?:\/\/\S+/g) || [];
  const want = host === 'gitlab' ? /\/-\/merge_requests\/\d+/ : /\/pull\/\d+/;
  return (urls.find((u) => want.test(u)) || urls[urls.length - 1] || '').replace(/[)\].,]+$/, '') || null;
}

/** Text for the request: the card, its ticket, and where it came from. */
export function requestBody({ prompt = '', ticket = null, recap = '' }) {
  const parts = [];
  if (ticket?.link) parts.push(`Ticket: [${ticket.ident || 'link'}](${ticket.link})`);
  if (recap) parts.push(recap.trim());
  else if (prompt) parts.push('**Task**\n\n' + String(prompt).trim().slice(0, 3000));
  parts.push('_Opened from [Claude Board](https://github.com/bouchinaseifeddine/claude-board)._');
  return parts.join('\n\n');
}

/**
 * Push the branch and open the request. Reuses an open request for the same branch.
 * @returns {{ url, host, branch, existing }}
 */
export async function openRequest({ cwd, title, body, draft = false, base = '' }) {
  const branch = await currentBranch(cwd);
  if (!branch) throw new Error('This folder is not on a branch.');
  if (PROTECTED.test(branch)) throw new Error(`This chat works on ${branch}. Give the card its own branch first (right-click → Work in its own branch).`);
  const remote = await git(['remote', 'get-url', 'origin'], cwd).catch(() => '');
  const host = hostOf(remote);
  if (!remote) throw new Error('This repository has no "origin" remote to push to.');
  if (!host) throw new Error('Only GitHub and GitLab repositories can open a pull request from here.');
  const dirty = (await git(['status', '--porcelain'], cwd)).split('\n').filter(Boolean).length;
  const ahead = Number(await git(['rev-list', '--count', 'HEAD', '--not', '--remotes'], cwd).catch(() => '0')) || 0;
  const upstream = await git(['rev-parse', '--abbrev-ref', '@{u}'], cwd).catch(() => null);
  if (!ahead && !upstream) throw new Error(dirty ? `Nothing is committed yet (${dirty} changed file${dirty === 1 ? '' : 's'}). Ask Claude to commit first.` : 'There are no commits on this branch yet.');
  // an open request already? then just push and hand that one back
  const existing = await findOpen(host, branch, cwd);
  await git(['push', '-u', 'origin', 'HEAD'], cwd, 120000);
  if (existing) return { url: existing, host, branch, existing: true, dirty };
  const [bin, args] = requestCommand(host, { title, body, draft, base });
  const out = await run(bin, args, cwd, 120000, true);
  const url = findUrl(out, host);
  if (!url) throw new Error(`${bin} did not return a link: ${out.slice(0, 200)}`);
  return { url, host, branch, existing: false, dirty };
}

async function findOpen(host, branch, cwd) {
  try {
    if (host === 'github') return JSON.parse(await run('gh', ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'url', '-L', '1'], cwd, 30000) || '[]')[0]?.url || null;
    return JSON.parse(await run('glab', ['mr', 'list', '--source-branch', branch, '-F', 'json', '-P', '1'], cwd, 30000) || '[]')[0]?.web_url || null;
  } catch { return null; }
}
