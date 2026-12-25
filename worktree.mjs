// Own branch per card: each chat can work in its own git worktree, so parallel chats in one repo never touch each other's files.
// A worktree is a second checkout of the same repo in another folder, on its own branch. Nothing is pushed from here.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

export const git = (args, cwd, timeout = 30000) => new Promise((resolve, reject) =>
  execFile('git', args, { cwd, timeout, maxBuffer: 16e6, windowsHide: true }, (err, out, errOut) =>
    err ? reject(new Error(String(errOut || err.message).trim().split('\n').pop() || err.message)) : resolve(String(out).trim())));
const tryGit = (args, cwd) => git(args, cwd).catch(() => null);

export async function repoRoot(dir) { return dir && fs.existsSync(dir) ? tryGit(['rev-parse', '--show-toplevel'], dir) : null; }
export async function currentBranch(dir) { return (await tryGit(['branch', '--show-current'], dir)) || null; }

// "M2P-12", "Fix the login page!" -> "cb/m2p-12-fix-the-login-page"
export function branchName(key, title = '') {
  const slug = (s) => String(s || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const t = slug(title).split('-').filter(Boolean).slice(0, 6).join('-').slice(0, 40).replace(/-+$/, '');
  return `cb/${slug(key) || 'chat'}${t && t !== 'new-chat' ? '-' + t : ''}`;
}

// where a card's worktree lives: <base>/<repo name>/<card key>
export function worktreePath(baseDir, root, key) {
  return path.join(baseDir, path.basename(root), String(key).replace(/[^\w.-]+/g, '-'));
}

// files a fresh checkout needs but git does not carry (local secrets and settings), copied when they are ignored by git
const LOCAL_FILES = ['.env', '.env.local', '.env.development', '.env.development.local', '.env.test.local'];

/**
 * Make (or reuse) the worktree for a card.
 * @returns {{ path, branch, base, root, reused }}
 */
export async function createWorktree({ cwd, key, title, baseDir }) {
  const root = await repoRoot(cwd);
  if (!root) throw new Error('This folder is not a git repository, so the chat cannot get its own branch.');
  const dest = worktreePath(baseDir, root, key);
  // already there (the card was started before): use it as it is
  if (fs.existsSync(path.join(dest, '.git'))) {
    return { path: dest, branch: (await currentBranch(dest)) || '', base: '', root, reused: true };
  }
  const base = (await currentBranch(root)) || (await tryGit(['rev-parse', '--short', 'HEAD'], root));
  if (!base) throw new Error('This repository has no commits yet, so a branch cannot be made from it.');
  let branch = branchName(key, title);
  // keep an existing branch of the same name (an earlier worktree for this card); otherwise make it fresh from the base
  const exists = await tryGit(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], root);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await tryGit(['worktree', 'prune'], root);
  if (exists) {
    const busy = (await tryGit(['worktree', 'list', '--porcelain'], root) || '').split('\n').some((l) => l === `branch refs/heads/${branch}`);
    if (busy) branch = `${branch}-${Date.now().toString(36).slice(-4)}`;
  }
  await git(exists && branch === branchName(key, title) ? ['worktree', 'add', dest, branch] : ['worktree', 'add', '-b', branch, dest, base], root);
  for (const f of LOCAL_FILES) {
    const src = path.join(root, f);
    if (!fs.existsSync(src) || fs.existsSync(path.join(dest, f))) continue;
    if (await tryGit(['check-ignore', '-q', f], root) === null) continue; // tracked or not ignored: git already handles it
    try { fs.copyFileSync(src, path.join(dest, f)); } catch {}
  }
  return { path: dest, branch, base, root, reused: false };
}

/** Uncommitted files and commits not on any remote yet. */
export async function worktreeState(dir) {
  if (!dir || !fs.existsSync(dir)) return { exists: false };
  const st = await tryGit(['status', '--porcelain'], dir);
  if (st === null) return { exists: false };
  const branch = await currentBranch(dir);
  const up = await tryGit(['rev-parse', '--abbrev-ref', '@{u}'], dir);
  // commits on this branch that no remote branch has (works with and without an upstream)
  const unpushed = Number(await tryGit(['rev-list', '--count', 'HEAD', '--not', '--remotes'], dir)) || 0;
  return { exists: true, branch, dirty: st ? st.split('\n').filter(Boolean).length : 0, upstream: up || null, unpushed };
}

/** Commits on HEAD that the base branch does not have. */
export async function aheadOf(dir, base) {
  if (!base) return 0;
  return Number(await tryGit(['rev-list', '--count', `${base}..HEAD`], dir)) || 0;
}

/**
 * Remove a card's worktree folder. The branch stays, so no commit is ever lost.
 * Refuses when there is uncommitted work, unless force.
 */
export async function removeWorktree(dir, { force = false } = {}) {
  const st = await worktreeState(dir);
  if (!st.exists) return { removed: false, gone: true };
  if (st.dirty && !force) return { removed: false, dirty: st.dirty };
  const root = await tryGit(['rev-parse', '--path-format=absolute', '--git-common-dir'], dir);
  const main = root ? path.dirname(root) : null;
  await git(['worktree', 'remove', ...(force ? ['--force'] : []), dir], main || dir);
  return { removed: true, branch: st.branch };
}

/** A fingerprint of the folder's git state (HEAD and changed files), to tell whether a chat changed anything. null outside git. */
export async function snapshot(dir) {
  if (!dir || !fs.existsSync(dir)) return null;
  const head = await tryGit(['rev-parse', 'HEAD'], dir);
  if (head === null) return null;
  return head + '\n' + ((await tryGit(['status', '--porcelain', '--untracked-files=all'], dir)) || '');
}
