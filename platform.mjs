// Single place for OS differences. No dependencies.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

export const isMac = process.platform === 'darwin';
export const isWin = process.platform === 'win32';
export const isLinux = process.platform === 'linux';
export const binExt = isWin ? '.exe' : '';

export const labels = {
  fileManager: isMac ? 'Finder' : isWin ? 'File Explorer' : 'Files',
  trash: isWin ? 'Recycle Bin' : 'Trash',
  modKey: isMac ? '⌘' : 'Ctrl',
  device: isMac ? 'Mac' : isWin ? 'PC' : 'computer',
  trayName: isMac ? 'menu bar' : isWin ? 'system tray' : 'tray',
};

export const homeDir = () => os.homedir();

const norm = (p) => {
  let s = path.resolve(String(p ?? ''));
  if (s.length > 1 && s.endsWith(path.sep) && path.parse(s).root !== s) s = s.slice(0, -1);
  return isWin ? s.toLowerCase() : s;
};
export const samePath = (a, b) => !!a && !!b && norm(a) === norm(b);
export const isInside = (child, parent) => {
  if (!child || !parent) return false;
  const c = norm(child), p = norm(parent);
  if (c === p) return true;
  const prefix = p.endsWith(path.sep) ? p : p + path.sep;
  return c.startsWith(prefix);
};

// "/c/Users/x" (git-bash style) -> "C:\Users\x" on Windows; identity elsewhere
export function gitBashToWin(p) {
  if (!isWin || typeof p !== 'string') return p;
  const m = /^\/([a-zA-Z])(?:\/(.*))?$/.exec(p);
  if (!m) return p;
  return m[1].toUpperCase() + ':\\' + (m[2] || '').replace(/\//g, '\\');
}

function isFile(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }

// absolute path of an executable or null: PATH (+PATHEXT on Windows), then extraPaths (folders or full paths)
export function findBin(name, extraPaths = []) {
  if (!name) return null;
  const exts = isWin ? ['', ...(process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)] : [''];
  const hasExt = isWin && path.extname(name) !== '';
  const dirs = (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean);
  const tryIn = (dir) => {
    for (const e of (hasExt ? [''] : exts)) {
      const f = path.join(dir, name + e);
      if (isFile(f)) return f;
    }
    return null;
  };
  if (path.isAbsolute(name)) return isFile(name) ? name : null;
  for (const d of dirs) { const f = tryIn(d.replace(/^"|"$/g, '')); if (f) return f; }
  for (const x of extraPaths) {
    if (!x) continue;
    if (isFile(x) && path.basename(x).toLowerCase().startsWith(name.toLowerCase())) return x;
    const f = tryIn(x); if (f) return f;
  }
  return null;
}

const winQuote = (a) => {
  const s = String(a);
  if (s === '') return '""';
  if (!/[\s"&|<>^()%!,;=]/.test(s)) return s;
  return '"' + s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1').replace(/%/g, '%%') + '"';
};

// promise wrapper around execFile; resolves { stdout, stderr }, rejects with the execFile error
export function run(bin, args = [], opts = {}) {
  const needsShell = isWin && /\.(cmd|bat)$/i.test(bin);
  return new Promise((resolve, reject) => {
    const cb = (err, stdout, stderr) => err ? reject(Object.assign(err, { stdout, stderr })) : resolve({ stdout, stderr });
    const o = { windowsHide: true, maxBuffer: 16 * 1024 * 1024, ...opts };
    if (needsShell) execFile(winQuote(bin), args.map(winQuote), { ...o, shell: true }, cb);
    else execFile(bin, args, o, cb);
  });
}

export function claudeCandidates(home = homeDir()) {
  if (isWin) {
    const up = process.env.USERPROFILE || home;
    const ad = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const la = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return [
      path.join(up, '.local', 'bin', 'claude.exe'),
      path.join(up, '.claude', 'local', 'claude.exe'),
      path.join(ad, 'npm', 'claude.cmd'),
      path.join(la, 'npm', 'claude.cmd'),
      path.join(la, 'Programs', 'claude', 'claude.exe'),
      path.join(la, 'Microsoft', 'WinGet', 'Links', 'claude.exe'),
    ];
  }
  return [
    path.join(home, '.local', 'bin', 'claude'),
    path.join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ];
}

function isMusl() {
  if (!isLinux) return false;
  try { return !process.report.getReport().header.glibcVersionRuntime; } catch { return false; }
}
export const sdkPackageName = () => `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}${isMusl() ? '-musl' : ''}`;

export const downloadLinks = {
  tailscale: isMac ? 'https://tailscale.com/download/mac' : isWin ? 'https://tailscale.com/download/windows' : 'https://tailscale.com/download/linux',
  whisper: isMac ? 'https://github.com/ggml-org/whisper.cpp#quick-start' : isWin ? 'https://github.com/ggml-org/whisper.cpp/releases' : 'https://github.com/ggml-org/whisper.cpp#quick-start',
};

export const info = () => ({ platform: process.platform, arch: process.arch, labels: { ...labels }, downloadLinks: { ...downloadLinks } });
