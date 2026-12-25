// End-to-end checks of the real app: own branch, Open PR, checks, Autopilot, queue, links, phone push, cost per card.
// Starts Electron with a throw-away data folder, a temp git repo whose "origin" is a local bare repo, a stand-in `gh`,
// and a local HTTP server in place of ntfy. Scenarios marked "claude" make small real Claude Code runs (Haiku).
//   node e2e/run.mjs            all scenarios
//   node e2e/run.mjs ui queue   only some
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron');
const OUT = path.join(ROOT, 'e2e', 'out'); fs.mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
const sh = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// ---------- fixtures ----------
function fixture(name) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `cb-e2e-${name}-`)));
  const bare = path.join(tmp, 'github.com-e2e.git'); fs.mkdirSync(bare); sh(['init', '-q', '--bare', '-b', 'main'], bare);
  const repo = path.join(tmp, 'shop'); fs.mkdirSync(repo);
  sh(['init', '-q', '-b', 'main'], repo);
  for (const [k, v] of [['user.email', 'e2e@example.com'], ['user.name', 'E2E'], ['commit.gpgsign', 'false']]) sh(['config', k, v], repo);
  fs.writeFileSync(path.join(repo, 'README.md'), '# shop\n');
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'shop', scripts: { test: 'node -e "console.log(\'1 test passed\')"' } }, null, 2));
  sh(['add', '.'], repo); sh(['commit', '-q', '-m', 'init'], repo);
  sh(['remote', 'add', 'origin', bare], repo); sh(['push', '-q', '-u', 'origin', 'main'], repo);
  const bin = path.join(tmp, 'bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho "$@" >> "${path.join(tmp, 'gh.log')}"\ncase "$1 $2" in\n  "pr list") echo "[]";;\n  "pr create") echo "https://github.com/e2e/shop/pull/42";;\n  *) echo "[]";;\nesac\n`, { mode: 0o755 });
  const data = path.join(tmp, 'userData'); fs.mkdirSync(data);
  return { tmp, bare, repo, bin, data, wt: path.join(tmp, 'worktrees') };
}
function board(fx, { cards = [], settings = {} } = {}) {
  const p = { id: 'p_e2e', name: 'E2E Shop', key: 'E2E', color: '#e8461c', root: fx.repo, repos: [{ name: 'shop', path: fx.repo }],
    columns: [{ id: 'todo', name: 'Todo' }, { id: 'doing', name: 'In Progress' }, { id: 'testing', name: 'Testing' }, { id: 'done', name: 'Done' }], seq: 20 };
  const b = { version: 2, projects: [p], activeProject: p.id, accounts: [{ id: 'main', name: 'Main account', dir: null }], activeAccount: 'main',
    cards: cards.map((c, i) => ({ id: c.id || `c_e2e${i}`, projectId: p.id, key: c.key || `E2E-${i + 1}`, title: c.title || `Card ${i + 1}`, col: 'todo', priority: 'none', cwd: fx.repo, createdAt: Date.now() - 6e4, sessionId: null, ...c })),
    settings: { mode: 'default', autoMove: true, theme: 'light', accent: '#e8461c', density: 'comfortable', chatsTray: false, onboarded: true, autoUpdate: false, menuBar: false, notify: false, sounds: false,
      browser: false, summary: 'off', dailyReminder: false, usageWarn: false, model: 'haiku', worktreeDir: fx.wt, remote: { enabled: false, port: 7499, token: 'e2e' }, ...settings } };
  fs.writeFileSync(path.join(fx.data, 'board.json'), JSON.stringify(b, null, 2));
}
function ntfyServer() {
  const got = [];
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { try { got.push(JSON.parse(b)); } catch { got.push(b); } s.writeHead(200); s.end('{}'); }); });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, got, url: `http://127.0.0.1:${srv.address().port}` })));
}

// ---------- run the app with a script inside the window ----------
// helpers available to every scenario script
const HELPERS = `
const openChat = (...a) => call('openChat', ...a), closeChat = (...a) => call('closeChat', ...a), openSettings = (...a) => call('openSettings', ...a), showPane = (...a) => call('showPane', ...a), persist = (...a) => call('persist', ...a), render = (...a) => call('render', ...a), toggleAfter = (...a) => call('toggleAfter', ...a), flowMenuItems = (...a) => call('flowMenuItems', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 60000, every = 400) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await sleep(every); } return null; };
const card = (key) => B.cards.find((c) => c.key === key);
const el = (key) => document.querySelector('.card[data-id="' + card(key).id + '"]');
const chips = (key) => [...el(key).querySelectorAll('.chip')].map((c) => c.textContent.trim());
const idle = (key) => until(() => !runs[card(key).id], 240000, 800);
// wait until Claude has finished n runs on this card (robust to a slow start of Claude Code)
const finished = (key, n = 1) => until(() => (card(key).stats?.runs || 0) >= n && !runs[card(key).id], 420000, 800);
const menuOf = (key) => { el(key).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 200 })); const items = [...document.querySelectorAll('.menu button')].map((b) => b.textContent.trim()); document.querySelector('.menu')?.remove(); return items; };
const perms = []; api.onPerm((p) => { perms.push(p.toolName); api.respond({ id: p.id, allow: true }); });
const T0 = Date.now(), timeline = [];
const keyOf = (id) => (B && B.cards.find((c) => c.id === id)?.key) || id;
api.onRunState(({ cardId, state }) => timeline.push([Date.now() - T0, keyOf(cardId), 'state', state]));
api.onCardPatch(({ id, patch }) => timeline.push([Date.now() - T0, keyOf(id), 'patch', Object.keys(patch).join(',') + (patch.col ? '=' + patch.col : '')]));
const events = []; api.onEvent(({ cardId, m }) => { if (m.type && m.type.startsWith('app_')) events.push((B.cards.find((c) => c.id === cardId)?.key || '?') + ' ' + m.type + ': ' + (m.message || '')); });
`;
function launch(name, fx, script, { wait = 3500, env = {}, timeout = 600000 } = {}) {
  const shot = path.join(OUT, `${name}.png`); fs.rmSync(shot, { force: true }); fs.rmSync(shot + '.json', { force: true });
  const evalSrc = `(async () => { with (window.__cb) { ${HELPERS}\n try { const r = await (async () => { ${script} })(); return JSON.parse(JSON.stringify({ ok: true, ...r, events, timeline })); } catch (e) { return { ok: false, error: String(e && e.stack || e), events, timeline }; } } })()`;
  return new Promise((resolve) => {
    const p = spawn(ELECTRON, ['.'], { cwd: ROOT, env: { ...process.env, CB_SHOT: shot, CB_WAIT: String(wait), CB_EVAL: evalSrc, CB_USER_DATA: fx.data, CB_EXTRA_PATH: fx.bin, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = ''; p.stdout.on('data', (d) => (log += d)); p.stderr.on('data', (d) => (log += d));
    const t = setTimeout(() => { p.kill('SIGKILL'); }, Number(process.env.E2E_TIMEOUT) || timeout);
    p.on('close', () => {
      clearTimeout(t); fs.writeFileSync(path.join(OUT, `${name}.log`), log);
      let res; try { const raw = fs.readFileSync(shot + '.json', 'utf8'); try { res = JSON.parse(raw); } catch { res = { ok: false, error: raw.slice(0, 1500) }; } } catch { res = { ok: false, error: 'no result (timed out or crashed)\n' + log.slice(-2500) }; }
      resolve({ ...res, shot });
    });
  });
}

// ---------- checks ----------
const results = [];
function check(name, cond, detail = '') { results.push({ name, ok: !!cond, detail }); console.log(`${cond ? '  ✔' : '  ✖'} ${name}${!cond && detail ? `  —  ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 900)}` : ''}`); }
const board_ = (fx) => JSON.parse(fs.readFileSync(path.join(fx.data, 'board.json'), 'utf8'));
const cleanup = [];

const SCENARIOS = {
  // 1) everything you can see without Claude: chips, menus, settings, the Open PR button, the cost list
  async ui() {
    const fx = fixture('ui'); cleanup.push(fx);
    board(fx, { cards: [
      { key: 'E2E-1', title: 'Queued task', prompt: 'x', queued: { at: 1, text: 'x' } },
      { key: 'E2E-2', title: 'Waits for one', prompt: 'y', after: ['c_e2e0'] },
      { key: 'E2E-3', title: 'Autopilot ticket', prompt: 'z', autopilot: true },
      { key: 'E2E-4', title: 'Checked one', col: 'testing', sessionId: 'nope-1', check: { status: 'pass', note: 'tests green' }, stats: { runs: 3, cost: 1.234, ms: 754000 } },
      { key: 'E2E-5', title: 'Failed check', col: 'testing', sessionId: 'nope-2', check: { status: 'fail', note: 'build breaks' }, wt: { path: fx.repo, branch: 'cb/e2e-5-x', base: 'main', root: fx.repo } },
    ], settings: { queueMax: 1, queueFive: 80 } });
    const r = await launch('ui', fx, `
      await until(() => B && el('E2E-1'), 10000);
      const out = {};
      for (const k of ['E2E-1', 'E2E-2', 'E2E-3', 'E2E-4', 'E2E-5']) out[k] = chips(k);
      out.menuTodo = menuOf('E2E-1'); out.menuStarted = menuOf('E2E-5');
      // the "start after" picker and a loop that must be refused
      const c1 = card('E2E-1'), c2 = card('E2E-2'); toggleAfter(c1, c2); out.loopRefused = !(card('E2E-1').after || []).includes(c2.id); out.toast = document.querySelector('#toast').textContent;
      // own branch toggle on an unstarted card
      flowMenuItems(card('E2E-3')); const w = flowMenuItems(card('E2E-1'))[0]; w.run(); out.wantWt = card('E2E-1').wantWorktree === true; out.chipsWt = chips('E2E-1');
      // the open chat: stats line and Open PR button (branch cb/e2e-5-x)
      await openChat(card('E2E-4').id); await sleep(400); out.peek4 = document.querySelector('#chatBranch').textContent;
      await openChat(card('E2E-5').id); await sleep(400); out.prBtn = { hidden: document.querySelector('#chatPR').hidden, text: document.querySelector('#chatPR').textContent };
      closeChat();
      // settings → features and notifications
      openSettings('features'); await sleep(200);
      out.settings = { worktrees: document.querySelector('#sWorktrees').checked, clean: document.querySelector('#sWtClean').checked, verify: document.querySelector('#sVerify').checked, max: document.querySelector('#sQueueMax').value, five: document.querySelector('#sQueueFive').value, resume: document.querySelector('#sQueueResume').checked };
      document.querySelector('#sWorktrees').click(); document.querySelector('#sVerify').click(); await sleep(300);
      showPane('notifications'); await sleep(200); document.querySelector('#nPush').click(); await sleep(300);
      out.topic = document.querySelector('#nTopic').value; out.pushOn = B.settings.ntfy?.on;
      await sleep(400); document.querySelector('#setDlg').close();
      document.querySelector('#usageMini').click(); await sleep(500); out.cost = document.querySelector('#usageCost').textContent; out.costShown = !document.querySelector('#usageCostSec').hidden; document.querySelector('#usageDlg').close();
      await sleep(600);
      return out;`, { wait: 3000, env: { CB_FAKE_LIMITS: JSON.stringify({ main: { ok: true, available: true, windows: [{ label: 'Current 5-hour session', pct: 99, resetsAt: '2030-01-01T10:00:00Z' }] } }) } });
    if (!r.ok) return check('ui: script ran', false, r.error || r.log);
    check('ui: queued card shows ⏳ Queued', r['E2E-1'].some((c) => c.includes('Queued')), r['E2E-1']);
    check('ui: nothing started Claude (account full)', !board_(fx).cards.some((c) => c.sessionId && !c.sessionId.startsWith('nope')), board_(fx).cards.map((c) => c.sessionId));
    check('ui: linked card shows "after E2E-1"', r['E2E-2'].some((c) => c.includes('after E2E-1')), r['E2E-2']);
    check('ui: Autopilot card shows Autopilot and own branch', r['E2E-3'].some((c) => c.includes('Autopilot')) && r['E2E-3'].some((c) => c.includes('own branch')), r['E2E-3']);
    check('ui: passed check shows ✓ Checked', r['E2E-4'].some((c) => c.includes('✓ Checked')), r['E2E-4']);
    check('ui: failed check shows ✗ Check failed', r['E2E-5'].some((c) => c.includes('Check failed')), r['E2E-5']);
    check('ui: unstarted card menu has branch, Autopilot, queue, start-after', ['Work on its own branch', 'Autopilot', 'Remove from the queue', 'Start after'].every((s) => r.menuTodo.some((m) => m.includes(s))), r.menuTodo);
    check('ui: started card menu has check now, open PR, remove worktree', ['Check the work now', 'Open pull request', 'Remove worktree folder'].every((s) => r.menuStarted.some((m) => m.includes(s))), r.menuStarted);
    check('ui: a link that would loop is refused', r.loopRefused && /wait forever/.test(r.toast), r.toast);
    check('ui: "Work on its own branch" turns on for the card', r.wantWt && r.chipsWt.some((c) => c.includes('own branch')), r.chipsWt);
    check('ui: open chat shows Claude time and cost', /13 min · 3 runs · ≈\$1\.23/.test(r.peek4), r.peek4);
    check('ui: Open PR button shows for a chat on its own branch', r.prBtn.hidden === false && /Open PR/.test(r.prBtn.text), r.prBtn);
    check('ui: settings show saved queue values', r.settings.max === '1' && r.settings.five === '80' && r.settings.clean && r.settings.resume && !r.settings.worktrees, r.settings);
    check('ui: turning on push makes a random topic', /^claude-board-[a-z0-9]{9}$/.test(r.topic) && r.pushOn === true, r.topic);
    check('ui: usage dialog lists Claude time per card', r.costShown && /E2E-4/.test(r.cost) && /13 min/.test(r.cost), r.cost);
    const saved = board_(fx).settings;
    check('ui: settings were saved to board.json', saved.worktrees === 'auto' && saved.verify === true && saved.ntfy?.topic === r.topic, { worktrees: saved.worktrees, verify: saved.verify, ntfy: saved.ntfy });
  },

  // 2) a real chat on its own branch → stats → move to Testing → check → Open PR → Done tidies the worktree; plus phone push
  async branch() {
    const fx = fixture('branch'); cleanup.push(fx);
    const ntfy = await ntfyServer();
    board(fx, { cards: [{ key: 'E2E-7', title: 'Add hello file', wantWorktree: true, mode: 'bypassPermissions',
      prompt: 'Create a file named hello.txt containing exactly the word hi, then commit it with git using the message "add hello". Do not do anything else. Reply with one short sentence.' }],
      settings: { verify: true, ntfy: { on: true, when: 'always', server: ntfy.url, topic: 'cb-e2e' } } });
    const r = await launch('branch', fx, `
      await until(() => B && el('E2E-7'), 10000);
      const id = card('E2E-7').id;
      const ts = Date.now() - T0; await api.send({ cardId: id, text: card('E2E-7').prompt }); timeline.push([ts, 'E2E-7', 'send', 'started']); timeline.push([Date.now() - T0, 'E2E-7', 'send', 'returned']);
      await finished('E2E-7', 1);
      const afterWork = JSON.parse(JSON.stringify(card('E2E-7')));
      // the check starts by itself in Testing
      await until(() => card('E2E-7').check?.status === 'running', 15000, 300);
      await until(() => card('E2E-7').check?.status && card('E2E-7').check.status !== 'running', 420000, 1000);
      await finished('E2E-7', 2);
      const check = card('E2E-7').check;
      const pr = await api.createPR({ cardId: id });
      await sleep(500);
      // Done: the worktree folder goes, the branch stays (two rounds of the flow tick)
      card('E2E-7').col = 'done'; persist(); render();
      await sleep(2500); persist(); await sleep(400); B.cards = [...B.cards]; persist();
      const removed = await until(() => card('E2E-7').wt?.removed, 45000, 1000);
      return { afterWork, check, pr, removed: !!removed, final: card('E2E-7'), chipsFinal: chips('E2E-7') };`, { timeout: 720000 });
    ntfy.srv.close();
    if (!r.ok) return check('branch: script ran', false, r.error || r.log);
    const a = r.afterWork, wtPath = a.wt?.path;
    check('branch: card got its own worktree under the worktree folder', wtPath && wtPath.startsWith(fx.wt) && a.wt.branch === 'cb/e2e-7-add-hello-file', a.wt);
    check('branch: the chat ran in the worktree (cwd)', a.cwd === wtPath, a.cwd);
    let inBranch = ''; try { inBranch = sh(['show', 'cb/e2e-7-add-hello-file:hello.txt'], fx.repo); } catch {}
    check("branch: Claude's commit is on the card's branch", inBranch.trim() === 'hi', inBranch);
    check('branch: the main checkout was not touched', !fs.existsSync(path.join(fx.repo, 'hello.txt')) && sh(['branch', '--show-current'], fx.repo) === 'main');
    check('branch: card moved to Testing after the run', a.col === 'testing', a.col);
    check('branch: Claude time and cost recorded', a.stats?.runs === 1 && a.stats.ms > 0 && a.stats.cost > 0, a.stats);
    check('branch: the check ran by itself in Testing and gave a verdict', ['pass', 'fail'].includes(r.check?.status), r.check);
    check('branch: the check passed', r.check?.status === 'pass', r.check);
    check('branch: check run did not move the card back to In Progress', r.final.col === 'done');
    check('branch: Open PR pushed the branch and returned the link', r.pr?.url === 'https://github.com/e2e/shop/pull/42' && sh(['branch', '--list', 'cb/e2e-7-add-hello-file'], fx.bare).includes('cb/e2e-7'), r.pr);
    const ghlog = fs.existsSync(path.join(fx.tmp, 'gh.log')) ? fs.readFileSync(path.join(fx.tmp, 'gh.log'), 'utf8') : '';
    check('branch: gh got the card title and the base branch', /pr create --title Add hello file --body .*--base main/s.test(ghlog), ghlog);
    check('branch: the PR is saved on the card', r.final.pr?.url === 'https://github.com/e2e/shop/pull/42');
    check('branch: at Done the worktree folder was removed', r.removed && !fs.existsSync(wtPath), { removed: r.removed, exists: fs.existsSync(wtPath) });
    check('branch: …and the branch was kept', sh(['branch', '--list', 'cb/e2e-7-add-hello-file'], fx.repo).includes('cb/e2e-7'));
    check('branch: stats survive two runs (work + check)', r.final.stats?.runs === 2 && r.final.stats.cost >= a.stats.cost, r.final.stats);
    const titles = ntfy.got.map((x) => `${x.title} | ${x.message}`);
    check('branch: phone push got the "finished" note', ntfy.got.some((x) => x.topic === 'cb-e2e' && /E2E-7/.test(x.title) && /finished|check passed/i.test(x.message)), titles);
  },

  // 3) Autopilot: plan mode → approve plan → build → commit → draft PR opens by itself
  async autopilot() {
    const fx = fixture('auto'); cleanup.push(fx);
    board(fx, { cards: [{ key: 'E2E-9', title: 'Add a VERSION file', autopilot: true,
      prompt: 'Add a file named VERSION at the repository root containing exactly 1.0.0. This is a tiny task: keep the plan to one or two lines.' }] });
    const r = await launch('autopilot', fx, `
      await until(() => B && el('E2E-9'), 10000);
      const id = card('E2E-9').id;
      await api.send({ cardId: id, text: card('E2E-9').prompt });
      await finished('E2E-9', 1);
      const pr = await until(() => card('E2E-9').pr?.url, 30000, 800);
      return { card: card('E2E-9'), perms, pr };`, { timeout: 600000 });
    if (!r.ok) return check('autopilot: script ran', false, r.error || r.log);
    const c = r.card;
    check('autopilot: card got its own branch', c.wt?.branch?.startsWith('cb/e2e-9'), c.wt);
    check('autopilot: Claude planned first (asked to approve a plan)', r.perms.includes('ExitPlanMode'), r.perms);
    let v = ''; try { v = sh(['show', `${c.wt.branch}:VERSION`], fx.repo); } catch {}
    check('autopilot: the work is committed on the branch', v.trim() === '1.0.0', v || r.events);
    check('autopilot: a draft pull request opened by itself', c.pr?.url === 'https://github.com/e2e/shop/pull/42', { pr: c.pr, events: r.events });
    const ghlog = fs.existsSync(path.join(fx.tmp, 'gh.log')) ? fs.readFileSync(path.join(fx.tmp, 'gh.log'), 'utf8') : '';
    check('autopilot: it was opened as a draft', /pr create [\s\S]*--draft/.test(ghlog), ghlog);
    check('autopilot: after the plan, edits needed no approval', !r.perms.some((p) => /^(Write|Edit|MultiEdit)$/.test(p)), r.perms);
  },

  // 4) the queue waits while the account is full, and "start after" joins the queue
  async queueFull() {
    const fx = fixture('qfull'); cleanup.push(fx);
    board(fx, { cards: [{ key: 'E2E-11', title: 'Waits for usage', prompt: 'Reply with OK.', queued: { at: 1, text: 'Reply with OK.' } }] });
    const full = { main: { ok: true, available: true, windows: [{ label: 'Current 5-hour session', pct: 97, resetsAt: '2030-01-01T10:00:00Z' }, { label: 'This week · all models', pct: 40 }] } };
    const r = await launch('queueFull', fx, `
      await until(() => B && el('E2E-11'), 10000);
      api.save(B); await sleep(9000);
      return { queued: !!card('E2E-11').queued, started: !!card('E2E-11').sessionId || !!runs[card('E2E-11').id], wait: B.settings.queueWait, chips: chips('E2E-11') };`, { env: { CB_FAKE_LIMITS: JSON.stringify(full) } });
    if (!r.ok) return check('queue (full): script ran', false, r.error || r.log);
    check('queue (full): a full account does not start queued cards', r.queued && !r.started, r);
    check('queue (full): the board knows when room comes back', r.wait === Date.parse('2030-01-01T10:00:00Z'), r.wait);
    check('queue (full): the chip says when', r.chips.some((c) => c.includes('Queued')), r.chips);
  },
  async queueFree() {
    const fx = fixture('qfree'); cleanup.push(fx);
    board(fx, { cards: [
      { id: 'c_first', key: 'E2E-12', title: 'Finished first', col: 'testing', sessionId: null },
      { key: 'E2E-13', title: 'Queued', prompt: 'Reply with exactly: OK', mode: 'bypassPermissions', queued: { at: 1, text: 'Reply with exactly: OK' } },
      { key: 'E2E-14', title: 'After the first', prompt: 'Reply with exactly: DONE', mode: 'bypassPermissions', after: ['c_first'] },
      { key: 'E2E-15', title: 'Not yet', prompt: 'Reply with exactly: NO', after: ['c_e2e1'] },
    ], settings: { queueMax: 2, autoMove: false } });
    const free = { main: { ok: true, available: true, windows: [{ label: 'Current 5-hour session', pct: 10 }, { label: 'This week · all models', pct: 10 }] } };
    const r = await launch('queueFree', fx, `
      await until(() => B && el('E2E-13'), 10000);
      const t0 = Date.now(); api.save(B);
      let t13 = 0, t14 = 0;
      await until(() => { if (!t13 && (card('E2E-13').sessionId || runs[card('E2E-13').id])) t13 = Date.now() - t0; if (!t14 && (card('E2E-14').sessionId || runs[card('E2E-14').id])) t14 = Date.now() - t0; return t13 && t14; }, 120000, 300);
      await finished('E2E-13', 1); await finished('E2E-14', 1);
      await sleep(1500);
      return { s13: !!t13, s14: !!t14, t13, t14, c13: card('E2E-13'), c14: card('E2E-14'), c15: card('E2E-15') };`, { env: { CB_FAKE_LIMITS: JSON.stringify(free) }, timeout: 400000 });
    if (!r.ok) return check('queue (free): script ran', false, r.error || r.log);
    check('queue (free): a queued card starts by itself when there is room', r.s13 && !r.c13.queued, { s: r.s13, q: r.c13.queued, events: r.events });
    check('queue (free): a card waiting for a finished card starts', r.s14 && r.c14.afterFired, { s: r.s14, f: r.c14.afterFired });
    check('queue (free): a card waiting for an unfinished card does not', !r.c15.sessionId && !r.c15.queued && !r.c15.afterFired, r.c15);
    check('queue (free): both runs recorded their time', r.c13.stats?.runs === 1 && r.c14.stats?.runs === 1);
    check('queue (free): both started together, within the limit of 2 at once', r.t13 && r.t14 && Math.abs(r.t13 - r.t14) < 60000 && r.t13 < 60000, { t13: r.t13, t14: r.t14 });
  },

  // 5) the test button and a project mute for phone push
  async push() {
    const fx = fixture('push'); cleanup.push(fx);
    const ntfy = await ntfyServer();
    board(fx, { cards: [{ key: 'E2E-20', title: 'x' }], settings: { ntfy: { on: true, when: 'away', server: ntfy.url, topic: 'cb-test-1' } } });
    const r = await launch('push', fx, `
      await until(() => B, 10000);
      await api.ntfyTest();
      B.settings.ntfy.topic = 'bad topic!'; api.save(B); await sleep(300);
      let err = ''; try { await api.ntfyTest(); } catch (e) { err = String(e.message || e); }
      return { err };`);
    ntfy.srv.close();
    if (!r.ok) return check('push: script ran', false, r.error || r.log);
    check('push: the test arrives at the ntfy server', ntfy.got.length === 1 && ntfy.got[0].topic === 'cb-test-1' && ntfy.got[0].tags[0] === 'bell', ntfy.got);
    check('push: a bad topic is a clear error', /topic name/.test(r.err), r.err);
  },
};

const CLAUDE = new Set(['branch', 'autopilot', 'queueFree']);
const todo = Object.keys(SCENARIOS).filter((k) => !only.length || only.includes(k));
console.log(`Claude Board e2e: ${todo.join(', ')}${todo.some((k) => CLAUDE.has(k)) ? ' (some make small real Claude runs)' : ''}`);
for (const k of todo) { console.log(`\n${k}`); const t = Date.now(); try { await SCENARIOS[k](); } catch (e) { check(`${k}: harness`, false, e.stack); } console.log(`  (${Math.round((Date.now() - t) / 1000)}s)`); }
const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length}/${results.length} checks passed. Screenshots in e2e/out/`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), results, fixtures: cleanup.map((f) => f.tmp) }, null, 2));
if (!process.env.KEEP) for (const f of cleanup) fs.rmSync(f.tmp, { recursive: true, force: true });
process.exit(bad.length ? 1 : 0);
