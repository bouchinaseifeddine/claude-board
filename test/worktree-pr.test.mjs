// Real git repos in a temp folder: worktrees per card, and opening a pull request with a stand-in `gh`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { branchName, worktreePath, createWorktree, worktreeState, removeWorktree, aheadOf, snapshot } from '../worktree.mjs';
import { hostOf, requestCommand, findUrl, requestBody, openRequest, PROTECTED } from '../pr.mjs';

const isWin = process.platform === 'win32';
let tmp, repo, bare, wtBase, binDir, oldPath;
const sh = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

before(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cb-wt-')));
  // the bare repo's folder name contains "github" so the code treats it as a GitHub remote
  bare = path.join(tmp, 'github.com-test-repo.git'); fs.mkdirSync(bare); sh(['init', '-q', '--bare', '-b', 'main'], bare);
  repo = path.join(tmp, 'app'); fs.mkdirSync(repo);
  sh(['init', '-q', '-b', 'main'], repo);
  sh(['config', 'user.email', 't@example.com'], repo); sh(['config', 'user.name', 'Test'], repo); sh(['config', 'commit.gpgsign', 'false'], repo);
  fs.writeFileSync(path.join(repo, 'README.md'), '# app\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), '.env\n');
  fs.writeFileSync(path.join(repo, '.env'), 'SECRET=1\n');
  sh(['add', '.'], repo); sh(['commit', '-q', '-m', 'init'], repo);
  sh(['remote', 'add', 'origin', bare], repo); sh(['push', '-q', '-u', 'origin', 'main'], repo);
  wtBase = path.join(tmp, 'worktrees');
  // a stand-in `gh` that records its arguments and prints a pull request link
  binDir = path.join(tmp, 'bin'); fs.mkdirSync(binDir);
  if (!isWin) {
    fs.writeFileSync(path.join(binDir, 'gh'), `#!/bin/sh\necho "$@" >> "${path.join(tmp, 'gh.log')}"\ncase "$1 $2" in\n  "pr list") echo "[]";;\n  "pr create") echo "https://github.com/test/repo/pull/7";;\nesac\n`, { mode: 0o755 });
    oldPath = process.env.PATH; process.env.PATH = binDir + path.delimiter + process.env.PATH;
  }
});
after(() => { if (oldPath) process.env.PATH = oldPath; fs.rmSync(tmp, { recursive: true, force: true }); });

test('branch names are short, safe and say what the card is', () => {
  assert.equal(branchName('M2P-12', 'Fix the login page!'), 'cb/m2p-12-fix-the-login-page');
  assert.equal(branchName('GEN-3', 'New chat'), 'cb/gen-3');
  assert.equal(branchName('A-1', 'Größe ändern & prüfen'), 'cb/a-1-grosse-andern-prufen');
  assert.ok(branchName('X-1', 'a '.repeat(80)).length < 60);
  assert.equal(worktreePath('/w', '/r/app', 'M2P-12'), path.join('/w', 'app', 'M2P-12'));
});

test('a card gets its own worktree and branch; local .env is copied; reuse works', async () => {
  const wt = await createWorktree({ cwd: repo, key: 'APP-1', title: 'Add a page', baseDir: wtBase });
  assert.equal(wt.branch, 'cb/app-1-add-a-page');
  assert.equal(wt.base, 'main');
  assert.ok(fs.existsSync(path.join(wt.path, 'README.md')));
  assert.equal(fs.readFileSync(path.join(wt.path, '.env'), 'utf8'), 'SECRET=1\n');
  assert.equal(sh(['branch', '--show-current'], repo), 'main', 'the main checkout stays where it was');
  const again = await createWorktree({ cwd: repo, key: 'APP-1', title: 'Add a page', baseDir: wtBase });
  assert.equal(again.reused, true); assert.equal(again.path, wt.path);
  // from inside a subfolder works too
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  const wt2 = await createWorktree({ cwd: path.join(repo, 'src'), key: 'APP-2', title: '', baseDir: wtBase });
  assert.equal(wt2.branch, 'cb/app-2');
});

test('not a git repo is a clear error', async () => {
  const plain = path.join(tmp, 'plain'); fs.mkdirSync(plain);
  await assert.rejects(createWorktree({ cwd: plain, key: 'X-1', title: '', baseDir: wtBase }), /not a git repository/);
});

test('state, ahead count, and removal that never loses work', async () => {
  const wt = await createWorktree({ cwd: repo, key: 'APP-3', title: 'state', baseDir: wtBase });
  let st = await worktreeState(wt.path);
  assert.deepEqual([st.exists, st.dirty, st.unpushed], [true, 0, 0]);
  fs.writeFileSync(path.join(wt.path, 'a.txt'), 'a');
  st = await worktreeState(wt.path); assert.equal(st.dirty, 1);
  const refused = await removeWorktree(wt.path);
  assert.equal(refused.removed, false); assert.equal(refused.dirty, 1); assert.ok(fs.existsSync(wt.path));
  sh(['add', '.'], wt.path); sh(['-c', 'user.email=t@e', '-c', 'user.name=T', 'commit', '-q', '-m', 'a'], wt.path);
  st = await worktreeState(wt.path); assert.equal(st.unpushed, 1);
  assert.equal(await aheadOf(wt.path, 'main'), 1);
  const ok = await removeWorktree(wt.path);
  assert.equal(ok.removed, true); assert.ok(!fs.existsSync(wt.path));
  assert.ok(sh(['branch', '--list', wt.branch], repo).includes(wt.branch), 'the branch and its commit stay');
  // the same card can get its worktree back on the kept branch
  const back = await createWorktree({ cwd: repo, key: 'APP-3', title: 'state', baseDir: wtBase });
  assert.equal(back.branch, wt.branch); assert.ok(fs.existsSync(path.join(back.path, 'a.txt')));
});

test('pull request command, link and body', () => {
  assert.equal(hostOf('git@github.com:a/b.git'), 'github');
  assert.equal(hostOf('https://gitlab.example.com/a/b.git'), 'gitlab');
  assert.equal(hostOf('/srv/plain.git'), null);
  assert.deepEqual(requestCommand('github', { title: 'T', body: 'B', draft: true }), ['gh', ['pr', 'create', '--title', 'T', '--body', 'B', '--draft']]);
  assert.deepEqual(requestCommand('gitlab', { title: 'T', body: '', base: 'dev' })[1].slice(0, 6), ['mr', 'create', '--title', 'T', '--description', ' ']);
  assert.throws(() => requestCommand(null, { title: 'T' }), /GitHub and GitLab/);
  assert.equal(findUrl('Creating pull request\nhttps://github.com/a/b/pull/12\n', 'github'), 'https://github.com/a/b/pull/12');
  assert.equal(findUrl('!5 Title (branch)\n https://gitlab.com/a/b/-/merge_requests/5', 'gitlab'), 'https://gitlab.com/a/b/-/merge_requests/5');
  const body = requestBody({ prompt: 'Do it', ticket: { ident: 'ENG-1', link: 'https://x/ENG-1' } });
  assert.match(body, /\[ENG-1\]\(https:\/\/x\/ENG-1\)/); assert.match(body, /Do it/);
  assert.ok(PROTECTED.test('main') && PROTECTED.test('master') && !PROTECTED.test('cb/x-1'));
});

test('opening a pull request pushes the branch and returns the link', { skip: isWin && 'shell stand-in for gh' }, async () => {
  await assert.rejects(openRequest({ cwd: repo, title: 'x', body: '' }), /works on main/);
  const wt = await createWorktree({ cwd: repo, key: 'APP-4', title: 'pr', baseDir: wtBase });
  await assert.rejects(openRequest({ cwd: wt.path, title: 'x', body: '' }), /no commits/);
  fs.writeFileSync(path.join(wt.path, 'b.txt'), 'b');
  await assert.rejects(openRequest({ cwd: wt.path, title: 'x', body: '' }), /Nothing is committed yet \(1 changed file\)/);
  sh(['add', '.'], wt.path); sh(['-c', 'user.email=t@e', '-c', 'user.name=T', 'commit', '-q', '-m', 'b'], wt.path);
  const r = await openRequest({ cwd: wt.path, title: 'APP-4 pr', body: 'Body', draft: true });
  assert.equal(r.url, 'https://github.com/test/repo/pull/7');
  assert.equal(r.branch, 'cb/app-4-pr');
  assert.ok(sh(['branch', '--list', 'cb/app-4-pr'], bare).includes('cb/app-4-pr'), 'pushed to the remote');
  const log = fs.readFileSync(path.join(tmp, 'gh.log'), 'utf8');
  assert.match(log, /pr create --title APP-4 pr --body Body --draft/);
});

test('snapshot tells whether a run changed anything (also through the shell)', async () => {
  const wt = await createWorktree({ cwd: repo, key: 'APP-5', title: 'snap', baseDir: wtBase });
  const a = await snapshot(wt.path);
  assert.equal(await snapshot(wt.path), a, 'nothing changed');
  fs.writeFileSync(path.join(wt.path, 'new.txt'), 'x');
  const b = await snapshot(wt.path); assert.notEqual(b, a, 'a new untracked file counts');
  sh(['add', '.'], wt.path); sh(['-c', 'user.email=t@e', '-c', 'user.name=T', 'commit', '-q', '-m', 'n'], wt.path);
  const c = await snapshot(wt.path); assert.notEqual(c, b, 'a commit counts');
  assert.equal(await snapshot(path.join(tmp, 'plain')), null, 'not a repo');
});
