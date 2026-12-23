// What each card needs at a glance: Claude's open question (from the chat file) and where its branch stands (git + MR).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { homeDir, samePath, gitBashToWin } from './platform.mjs';

const sh = (bin, args, cwd, timeout = 20000) => new Promise((resolve) =>
  execFile(bin, args, { cwd, timeout, maxBuffer: 16e6 }, (err, out) => resolve(err ? null : String(out).trim())));

// ---------- Claude's latest question ----------
const fileCache = new Map(), qCache = new Map();
function sessionFile(projectsDir, id) {
  if (fileCache.has(id) && fs.existsSync(fileCache.get(id))) return fileCache.get(id);
  for (const d of (fs.existsSync(projectsDir) ? fs.readdirSync(projectsDir) : [])) {
    const f = path.join(projectsDir, d, id + '.jsonl');
    if (fs.existsSync(f)) { fileCache.set(id, f); return f; }
  }
  return null;
}
const NOISE = /^\s*<(system-reminder|command-|local-command|bash-|task-notification|user-prompt|desktop-app|side-sessions)/;
const ACTION_LABEL = { commit: 'Commit', create_pr: 'Open a pull request', merge: 'Merge', fix_ci: 'Fix CI', address_comments: 'Address comments', resolve_conflicts: 'Resolve conflicts', verify: 'Verify it' };

export function question(projectsDir, id) {
  const f = sessionFile(projectsDir, id); if (!f) return null;
  const st = fs.statSync(f);
  const hit = qCache.get(id); if (hit && hit.mtime === st.mtimeMs) return hit.value;
  const size = Math.min(st.size, 600000), fd = fs.openSync(f, 'r'), buf = Buffer.alloc(size);
  fs.readSync(fd, buf, 0, size, st.size - size); fs.closeSync(fd);
  const lines = buf.toString('utf8').split('\n');
  let wrap = null, ask = null, finalText = null, answeredTools = new Set();
  for (let i = lines.length - 1; i >= 0; i--) {
    let e; try { e = JSON.parse(lines[i]); } catch { continue; }
    if (e.isSidechain || e.isMeta || (e.type !== 'user' && e.type !== 'assistant')) continue;
    const c = e.message?.content;
    if (e.type === 'user') {
      const blocks = Array.isArray(c) ? c : [{ type: 'text', text: c }];
      blocks.filter((b) => b.type === 'tool_result').forEach((b) => answeredTools.add(b.tool_use_id));
      const text = blocks.filter((b) => b.type === 'text').map((b) => b.text || '').join('\n');
      if (text.trim() && !NOISE.test(text) && !text.startsWith('Caveat:') && !e.toolUseResult) break; // the user already replied
      continue;
    }
    for (const b of [...(Array.isArray(c) ? c : [])].reverse()) {
      if (b.type === 'tool_use' && /wrap_up$/.test(b.name) && !wrap) wrap = b.input;
      if (b.type === 'tool_use' && b.name === 'AskUserQuestion' && !ask && !answeredTools.has(b.id)) ask = b.input;
      if (b.type === 'text' && b.text?.trim() && finalText === null) finalText = b.text.trim();
    }
  }
  let value = null;
  if (ask?.questions?.length) value = { text: ask.questions[0].question, options: (ask.questions[0].options || []).map((o) => o.label), kind: 'ask' };
  else if (wrap?.ask) value = { text: wrap.ask, options: (wrap.actions || []).map((a) => a.label || ACTION_LABEL[a.action] || a.action).filter(Boolean), kind: 'wrap', recap: wrap.recap || '' };
  else if (finalText) {
    const paras = finalText.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), last = paras[paras.length - 1] || '';
    const flat = last.replace(/\s+/g, ' ').replace(/[*_]+$/, '').trim();
    const qs = flat.endsWith('?') && flat.match(/[^.!?]*\?/g);
    if (qs) value = { text: qs[qs.length - 1].trim().replace(/^[*_]+/, ''), options: [], kind: 'text' };
  }
  if (value && wrap?.recap && !value.recap) value.recap = wrap.recap;
  qCache.set(id, { mtime: st.mtimeMs, value });
  return value;
}

// ---------- branch and merge request status ----------
const gitCache = new Map();
let active = 0; const queue = [];
const limit = (fn) => new Promise((res) => { const go = async () => { active++; try { res(await fn()); } finally { active--; queue.shift()?.(); } }; active < 3 ? go() : queue.push(go); });

export function gitStatus({ cwd, branch }, maxAge = 90000) {
  const key = cwd + '|' + (branch || '');
  const hit = gitCache.get(key);
  if (hit && Date.now() - hit.at < maxAge) return Promise.resolve(hit.value);
  const p = limit(() => compute(cwd, branch)).then((value) => { gitCache.set(key, { at: Date.now(), value }); return value; });
  gitCache.set(key, { at: Date.now(), value: p });
  return p;
}
async function compute(cwd, branch) {
  if (!cwd || !fs.existsSync(cwd)) return null;
  const top = await sh('git', ['rev-parse', '--show-toplevel'], cwd); if (!top) return null;
  const current = await sh('git', ['branch', '--show-current'], cwd);
  branch = branch && branch !== 'HEAD' ? branch : current;
  if (!branch) return null;
  const out = { branch, mr: null };
  if (current === branch) {
    const st = await sh('git', ['status', '--porcelain'], cwd);
    out.uncommitted = st ? st.split('\n').filter(Boolean).length : 0;
    const up = await sh('git', ['rev-parse', '--abbrev-ref', '@{u}'], cwd);
    out.upstream = !!up;
    if (up) out.ahead = Number(await sh('git', ['rev-list', '--count', '@{u}..HEAD'], cwd)) || 0;
  }
  const remote = (await sh('git', ['remote', 'get-url', 'origin'], cwd)) || '';
  if (/gitlab/i.test(remote)) {
    const list = await sh('glab', ['mr', 'list', '--source-branch', branch, '--all', '-F', 'json', '-P', '5'], cwd);
    try {
      const m = JSON.parse(list || '[]').sort((a, b) => b.iid - a.iid)[0];
      if (m) {
        out.mr = { id: '!' + m.iid, state: m.state === 'opened' ? 'open' : m.state, draft: !!(m.draft || m.work_in_progress), url: m.web_url };
        if (m.state === 'opened') { try { out.mr.pipeline = JSON.parse(await sh('glab', ['mr', 'view', String(m.iid), '-F', 'json'], cwd) || '{}').head_pipeline?.status || null; } catch {} }
      }
    } catch {}
  } else if (/github/i.test(remote)) {
    const list = await sh('gh', ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'number,state,isDraft,url,statusCheckRollup', '-L', '5'], cwd);
    try {
      const m = JSON.parse(list || '[]').sort((a, b) => b.number - a.number)[0];
      if (m) {
        const checks = m.statusCheckRollup || [];
        const pipeline = !checks.length ? null : checks.some((c) => /FAIL|ERROR/.test(c.conclusion || c.state)) ? 'failed' : checks.some((c) => !c.conclusion && c.status !== 'COMPLETED') ? 'running' : 'success';
        out.mr = { id: '#' + m.number, state: m.state.toLowerCase() === 'open' ? 'open' : m.state.toLowerCase(), draft: m.isDraft, url: m.url, pipeline };
      }
    } catch {}
  }
  return out;
}

// ---------- which repos a chat actually works in ----------
// A new chat starts in the project's default folder, whose checked-out branch belongs to some other piece of work.
// So we read the chat itself (and its subagents). "Worked in" = edited files there or ran git write commands there
// (commit, push, checkout, worktree, glab mr create …). "Looked at" = read, grep'd, cd'd into. Only repos the chat
// worked in get a branch and merge request; a chat that only looked around shows the folder and nothing else.
const EDIT = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const LOOK = new Set(['Read', 'Grep', 'Glob', 'LS']);
// commands that change this repo's branch or history (not `merge-base`, `tag -l`, `worktree add` = another folder, or `mr merge --repo …`)
const GIT_WRITE = /^git\s+(?:-C\s+\S+\s+)?(?:commit|push|checkout|switch|merge|rebase|cherry-pick|reset|revert|am)(?=\s|$)|^(?:glab\s+mr|gh\s+pr)\s+create(?=\s|$)/;
const HOME = homeDir();
const expand = (p) => (/^~[\\/]/.test(p) ? path.join(HOME, p.slice(2)) : p);
const ABS_PATH = /(?:^|[\s"'=])((?:~|\/Users|\/home|[A-Za-z]:)[\\/][^\s"';|&)<>]+)/g;
const unq = (p) => p.replace(/^['"]|['"]$/g, '');
const rootCache = new Map();
function repoRoot(p) {
  let dir = p;
  while (dir && !fs.existsSync(dir) && dir !== path.dirname(dir)) dir = path.dirname(dir);
  try { if (!fs.statSync(dir).isDirectory()) dir = path.dirname(dir); } catch { return Promise.resolve(null); }
  if (!rootCache.has(dir)) rootCache.set(dir, sh('git', ['rev-parse', '--show-toplevel'], dir, 5000));
  return rootCache.get(dir);
}
// split a shell command into steps, following `cd` so each step knows its folder
export function bashSteps(cmd, cwd) {
  const out = []; let dir = cwd;
  for (const raw of cmd.split(/&&|\|\||;|\n|\|/)) {
    const seg = raw.trim().replace(/^\(+/, ''); if (!seg) continue;
    const cd = seg.match(/^cd\s+("[^"]+"|'[^']+'|\S+)/);
    if (cd) { dir = path.resolve(dir || path.parse(process.cwd()).root, gitBashToWin(expand(unq(cd[1])))); out.push({ dir, write: false }); continue; }
    const gc = seg.match(/^git\s+-C\s+("[^"]+"|'[^']+'|\S+)/);
    const at = gc ? path.resolve(dir || path.parse(process.cwd()).root, gitBashToWin(expand(unq(gc[1])))) : dir;
    if (GIT_WRITE.test(seg)) out.push({ dir: at, write: true });
    else if (gc) out.push({ dir: at, write: false });
    for (const m of seg.matchAll(ABS_PATH)) out.push({ dir: gitBashToWin(expand(m[1])), write: false });
  }
  return out;
}
// incremental scan: each file is read once, then only its new bytes
const scans = new Map(); // file -> { offset, carry, dirs: Map(dir -> {edits, writes, looks, last}), lastCwd, lastBranch }
let seq = 0;
function scanFile(f) {
  let st; try { st = fs.statSync(f); } catch { return null; }
  let s = scans.get(f);
  if (!s || st.size < s.offset) { s = { offset: 0, carry: '', dirs: new Map(), lastCwd: '', lastBranch: '' }; scans.set(f, s); }
  if (st.size === s.offset) return s;
  const fd = fs.openSync(f, 'r'), CH = 4 << 20, buf = Buffer.alloc(CH);
  const add = (dir, k) => { if (!dir) return; const r = s.dirs.get(dir) || { edits: 0, writes: 0, looks: 0, last: 0 }; r[k]++; r.last = ++seq; s.dirs.set(dir, r); };
  try {
    while (s.offset < st.size) {
      const n = fs.readSync(fd, buf, 0, Math.min(CH, st.size - s.offset), s.offset); if (!n) break;
      s.offset += n;
      const lines = (s.carry + buf.toString('utf8', 0, n)).split('\n'); s.carry = lines.pop();
      for (const line of lines) {
        const hasTool = line.includes('"tool_use"');
        if (!hasTool && !line.includes('"gitBranch"')) continue;
        if (!hasTool) { const c = line.match(/"cwd":"((?:[^"\\]|\\.)*)"/), b = line.match(/"gitBranch":"([^"]*)"/); if (c) { s.lastCwd = JSON.parse('"' + c[1] + '"'); s.lastBranch = b && b[1] !== 'HEAD' ? b[1] : ''; } continue; }
        let e; try { e = JSON.parse(line); } catch { continue; }
        if (e.cwd) { s.lastCwd = e.cwd; s.lastBranch = e.gitBranch && e.gitBranch !== 'HEAD' ? e.gitBranch : ''; }
        if (e.type !== 'assistant' || !Array.isArray(e.message?.content)) continue;
        const cwd = e.cwd || s.lastCwd || path.parse(process.cwd()).root, abs = (p) => path.resolve(cwd, expand(String(p)));
        for (const b of e.message.content) {
          if (b.type !== 'tool_use' || !b.input) continue;
          if (EDIT.has(b.name)) { const p = b.input.file_path || b.input.notebook_path; if (p) add(path.dirname(abs(p)), 'edits'); }
          else if (LOOK.has(b.name)) { const p = b.input.file_path || b.input.path; add(p ? path.dirname(abs(p)) : cwd, 'looks'); }
          else if (b.name === 'Bash' && typeof b.input.command === 'string') for (const x of bashSteps(b.input.command, cwd)) add(x.dir, x.write ? 'writes' : 'looks');
        }
      }
    }
  } finally { fs.closeSync(fd); }
  return s;
}
function subagentFiles(f) {
  const dir = path.join(f.slice(0, -'.jsonl'.length), 'subagents');
  try { return fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl')).map((x) => path.join(dir, x)); } catch { return []; }
}
async function scanWork(projectsDir, id) {
  const f = sessionFile(projectsDir, id); if (!f) return [];
  const main = scanFile(f); if (!main) return [];
  const all = [main, ...subagentFiles(f).map(scanFile).filter(Boolean)];
  const repos = new Map();
  for (const s of all) for (const [dir, v] of s.dirs) {
    const root = await repoRoot(dir); if (!root || samePath(root, HOME)) continue;
    const r = repos.get(root) || { root, edits: 0, writes: 0, looks: 0, last: 0 };
    r.edits += v.edits; r.writes += v.writes; r.looks += v.looks; r.last = Math.max(r.last, v.last);
    repos.set(root, r);
  }
  const lastRoot = main.lastCwd ? await repoRoot(main.lastCwd) : null;
  const worked = (r) => r.edits + r.writes;
  return [...repos.values()].map((r) => ({ ...r, worked: worked(r) > 0, branch: r.root === lastRoot ? main.lastBranch : '' }))
    .sort((a, b) => worked(b) - worked(a) || b.last - a.last);
}
// git status of the repo the chat worked in most, the other repos it worked in, and the ones it only looked at
export async function workStatus(projectsDir, { sessionId }, maxAge = 90000) {
  const repos = await scanWork(projectsDir, sessionId).catch(() => []);
  if (!repos.length) return { none: true };
  const worked = repos.filter((r) => r.worked), looked = repos.filter((r) => !r.worked).map((r) => ({ root: r.root }));
  if (!worked.length) return { root: looked[0].root, lookedOnly: true, others: [], looked: looked.slice(1) };
  const [main, ...rest] = worked;
  const st = (await gitStatus({ cwd: main.root, branch: main.branch }, maxAge)) || {};
  const others = await Promise.all(rest.map(async (r) => ({ root: r.root, edits: r.edits, branch: r.branch || (await sh('git', ['branch', '--show-current'], r.root, 5000)) || '' })));
  return { ...st, root: main.root, edits: main.edits, others, looked };
}
