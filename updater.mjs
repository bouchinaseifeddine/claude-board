// In-app updates from the project's GitHub releases.
// check(): is there a newer release with a Mac zip?  install(): download it,
// unpack it, and swap the app bundle after Claude Board quits, then reopen it.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const REPO = 'bouchinaseifeddine/claude-board';
const API = process.env.CB_UPDATE_URL || `https://api.github.com/repos/${REPO}/releases/latest`;
const isMac = process.platform === 'darwin';

// How this install updates: 'mac' (zip swap), 'updater' (electron-updater: Windows NSIS, Linux AppImage), 'manual' (deb / unknown)
export function installKind(platform = process.platform, env = process.env) {
  if (platform === 'darwin') return 'mac';
  if (platform === 'win32') return 'updater';
  if (platform === 'linux') return env.APPIMAGE ? 'updater' : 'manual';
  return 'manual';
}
const ASSETS = {
  'darwin-arm64': /-mac-arm64\.zip$/i, 'darwin-x64': /-mac-x64\.zip$/i,
  'win32-x64': /-win-x64\.exe$/i, 'win32-arm64': /-win-arm64\.exe$/i,
  'linux-x64:updater': /-linux-x64\.AppImage$/i, 'linux-x64:manual': /-linux-x64\.deb$/i,
  'linux-arm64:updater': /-linux-arm64\.AppImage$/i, 'linux-arm64:manual': /-linux-arm64\.deb$/i,
};
// Pick the release asset for a platform+arch (null if none).
export function pickAsset(assets, platform = process.platform, arch = process.arch, env = process.env) {
  const kind = installKind(platform, env);
  const re = platform === 'linux' ? ASSETS[`linux-${arch}:${kind}`] : ASSETS[`${platform}-${arch}`];
  return re ? (assets || []).find((a) => re.test(a.name)) || null : null;
}
const dbg = (...a) => { if (process.env.CB_DEBUG) console.error('[update]', ...a); };

// ---------- Mac updates in parts ----------
// A Mac release also ships the app split in three parts, so an update only downloads what changed:
//   app     – our own code (app.asar, icons, every Info.plist): a few MB, changes every release
//   sdk     – the Claude Code binary for this chip: ~300 MB, changes when the Claude Agent SDK is bumped
//   runtime – Electron (Contents/MacOS, Contents/Frameworks): ~250 MB, changes when Electron is bumped
// Each installed app carries Contents/Resources/parts.json ({ version, arch, electron, sdk }) to compare with.
const SDK_DIR = /^Contents\/Resources\/app\.asar\.unpacked\/node_modules\/@anthropic-ai\/claude-agent-sdk-darwin-[^/]+(\/|$)/;
export function macPartOf(rel) {
  if (SDK_DIR.test(rel)) return 'sdk';
  if (path.posix.basename(rel) === 'Info.plist') return 'app';
  if (rel.startsWith('Contents/MacOS/') || rel.startsWith('Contents/Frameworks/')) return 'runtime';
  return 'app';
}
// which parts to download: always the app; the others only when their version differs
export function partsToFetch(manifest, local) {
  if (!manifest?.parts?.app || !local || manifest.arch !== local.arch) return null;
  const need = ['app'];
  if (!local.sdk || manifest.sdk !== local.sdk) need.push('sdk');
  if (!local.electron || manifest.electron !== local.electron) need.push('runtime');
  return need.every((n) => manifest.parts[n]) ? need : null;
}
// every file and symlink in a bundle, as paths relative to it (symlinked folders are not followed)
export function walkBundle(root) {
  const out = [];
  const walk = (rel) => {
    for (const d of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) walk(r); else out.push(r);
    }
  };
  walk('');
  return out;
}
export function readLocalParts(bundle) {
  try { return JSON.parse(fs.readFileSync(path.join(bundle, 'Contents', 'Resources', 'parts.json'), 'utf8')); } catch { return null; }
}
async function fileHash(file, algo = 'sha256', enc = 'hex') {
  const { createHash } = await import('node:crypto');
  const h = createHash(algo);
  await new Promise((res, rej) => fs.createReadStream(file).on('data', (c) => h.update(c)).on('end', res).on('error', rej));
  return h.digest(enc);
}
const getJson = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'Claude-Board-updater' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  return r.json();
};

const parse = (v) => String(v || '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
export function newer(a, b) { // is version a newer than b?
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

export async function check(current) {
  const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Claude-Board-updater' }, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return { current, latest: current, available: false };
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  const rel = await r.json();
  const latest = String(rel.tag_name || '').replace(/^v/i, '');
  const asset = pickAsset(rel.assets);
  const info = {
    current, latest, available: !!asset && newer(latest, current),
    notes: String(rel.body || '').slice(0, 4000), page: rel.html_url || `https://github.com/${REPO}/releases/latest`,
    kind: installKind(), url: asset?.browser_download_url || null, size: asset?.size || 0, fullSize: asset?.size || 0, name: asset?.name || null, published: rel.published_at || null,
  };
  if (isMac && info.available) {
    const find = (re) => (rel.assets || []).find((a) => re.test(a.name));
    info.checksums = find(/^latest-mac\.yml$/i)?.browser_download_url || null;
    const m = find(new RegExp(`-mac-${process.arch}-parts\\.json$`, 'i'));
    const local = readLocalParts(bundlePath() || '');
    if (m && local) {
      try {
        const manifest = await getJson(m.browser_download_url);
        const need = partsToFetch(manifest, local);
        if (need) {
          const url = (n) => find(new RegExp(`^${manifest.parts[n].asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`))?.browser_download_url;
          if (need.every(url)) {
            info.parts = need.map((n) => ({ name: n, ...manifest.parts[n], url: url(n) }));
            info.size = info.parts.reduce((s, p) => s + p.size, 0);
          }
        }
      } catch (e) { dbg('parts manifest', e.message); }
    }
  }
  return info;
}

// Where the running app lives: …/Claude Board.app
export function bundlePath() {
  if (!isMac && !(process.env.CB_UPDATE_URL && process.env.CB_UPDATE_TARGET)) return null;
  if (process.env.CB_UPDATE_URL && process.env.CB_UPDATE_TARGET) return process.env.CB_UPDATE_TARGET; // tests only
  const p = process.execPath.split(path.sep);
  const i = p.findIndex((s) => s.endsWith('.app'));
  return i < 0 ? null : p.slice(0, i + 1).join(path.sep);
}

async function download(url, file, total, onProgress) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Claude-Board-updater' }, redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error(`Download failed (${r.status})`);
  const size = +r.headers.get('content-length') || total || 0;
  const out = fs.createWriteStream(file);
  out.on('error', () => {});
  let got = 0, last = 0;
  dbg('download start', size);
  // read until we have every byte (don't wait for the server to close the stream), give up if it stalls
  const reader = r.body.getReader();
  for (;;) {
    let timer;
    const stall = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('The download stopped. Check your connection and try again.')), 60000); });
    let chunk;
    try { chunk = await Promise.race([reader.read(), stall]); } finally { clearTimeout(timer); }
    if (chunk.done) break;
    got += chunk.value.length;
    if (!out.write(chunk.value)) { dbg('wait drain', got); await new Promise((res) => out.once('drain', res)); }
    if (Date.now() - last > 250) { last = Date.now(); onProgress?.({ got, size }); }
    if (size && got >= size) { dbg('all bytes', got); break; }
  }
  reader.cancel().catch(() => {});
  dbg('loop done', got);
  await new Promise((res, rej) => { out.once('error', rej); out.end(res); });
  dbg('file closed');
  onProgress?.({ got, size });
  if (size && got !== size) throw new Error('The download was incomplete. Please try again.');
}

// Download + unpack + verify, then hand over to a small script that swaps the
// app once this process has quit and opens the new one.
async function installWithUpdater(info, onProgress) {
  const mod = await import('electron-updater');
  const au = (mod.autoUpdater || mod.default?.autoUpdater);
  if (!au) throw new Error('The updater is not available in this build.');
  au.autoDownload = false; au.autoInstallOnAppQuit = false; au.allowPrerelease = false;
  au.on('download-progress', (p) => onProgress?.({ phase: 'download', got: p.transferred, size: p.total }));
  onProgress?.({ phase: 'download', got: 0, size: info.size });
  const r = await au.checkForUpdates();
  if (!r?.isUpdateAvailable) throw new Error('No update found by the updater.');
  await au.downloadUpdate();
  onProgress?.({ phase: 'restart', version: info.latest });
  setTimeout(() => au.quitAndInstall(false, true), 500);
  return { version: info.latest };
}

export async function install(info, { workDir, onProgress, relaunchArgs = [] }) {
  const kind = installKind();
  if (kind === 'manual') throw new Error(`This install (${process.platform === 'linux' ? '.deb' : process.platform}) can't update itself. Download the new version from ${info?.page || `https://github.com/${REPO}/releases/latest`}.`);
  if (kind === 'updater') return installWithUpdater(info, onProgress);
  if (!isMac) throw new Error('Updates are not supported on this platform.');
  const target = bundlePath();
  if (!target) throw new Error('Updates only work in the installed app.');
  if (!info?.url) throw new Error('This release has no Mac download.');
  try { fs.accessSync(path.dirname(target), fs.constants.W_OK); }
  catch { throw new Error(`Claude Board can't write to ${path.dirname(target)}. Download the new version from GitHub instead.`); }

  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });

  // 1) only the parts that changed; 2) if that is not possible or fails, the whole app
  let fresh = null;
  if (info.parts?.length) {
    try { fresh = await fromParts(info, target, workDir, onProgress); }
    catch (e) { dbg('parts failed, falling back to the full download', e.message); fs.rmSync(path.join(workDir, 'assembled'), { recursive: true, force: true }); }
  }
  if (!fresh) fresh = await fromZip(info, workDir, onProgress);

  onProgress?.({ phase: 'unpack' });
  const { stdout } = await run('/usr/bin/defaults', ['read', path.join(fresh, 'Contents', 'Info.plist'), 'CFBundleShortVersionString']);
  const ver = stdout.trim();
  if (info.latest && ver !== info.latest) throw new Error(`The download is version ${ver}, expected ${info.latest}.`);
  await run('/usr/bin/xattr', ['-cr', fresh]).catch(() => {});
  // The download was checked against its checksum above. The app is ad-hoc signed (no paid Apple account),
  // so sign it here: that is what macOS needs to run it, and it can't fail on how the release was built.
  dbg('sign', ver);
  await run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', fresh], { maxBuffer: 16e6 });
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', fresh]).catch((e) => { throw new Error(`The new version could not be signed on this Mac (${String(e.stderr || e.message).trim().split('\n').pop()}).`); });

  // swap script: waits for us to quit, keeps the old app until the new one is in place
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  const script = path.join(workDir, 'swap.sh');
  const test = !!(process.env.CB_UPDATE_URL && process.env.CB_UPDATE_TARGET);
  fs.writeFileSync(script, `#!/bin/bash
while kill -0 ${process.pid} 2>/dev/null; do sleep 0.5; done
sleep 0.5
OLD=${q(target)}; NEW=${q(fresh)}; BAK="$OLD.previous"
rm -rf "$BAK"
if mv "$OLD" "$BAK" && /usr/bin/ditto "$NEW" "$OLD"; then rm -rf "$BAK"; else rm -rf "$OLD"; mv "$BAK" "$OLD"; fi
unset CB_SHOT CB_EVAL CB_WAIT CB_UPDATE_URL CB_UPDATE_TARGET CB_FAKE_VERSION
${test && process.env.CB_UPDATE_NO_OPEN ? '# test run: no relaunch' : `/usr/bin/open -n "$OLD"${relaunchArgs.length ? ' --args ' + relaunchArgs.map(q).join(' ') : ''}`}
rm -rf ${q(workDir)}
`, { mode: 0o755 });
  const child = spawn('/bin/bash', [script], { detached: true, stdio: 'ignore' });
  child.unref();
  onProgress?.({ phase: 'restart', version: ver });
  return { version: ver, parts: info.parts && fresh.includes(`${path.sep}assembled${path.sep}`) ? info.parts.map((p) => p.name) : null };
}

// Download the changed parts, check each against the manifest, and build the new app
// from them plus the unchanged parts of the installed one.
async function fromParts(info, target, workDir, onProgress) {
  const total = info.parts.reduce((s, p) => s + p.size, 0);
  let done = 0;
  const zips = [];
  for (const p of info.parts) {
    const file = path.join(workDir, `part-${p.name}.zip`);
    onProgress?.({ phase: 'download', got: done, size: total, parts: true });
    await download(p.url, file, p.size, (x) => onProgress?.({ phase: 'download', got: done + x.got, size: total, parts: true }));
    if ((await fileHash(file)) !== p.sha256) throw new Error(`The ${p.name} part did not match its checksum.`);
    done += p.size; zips.push({ name: p.name, file });
  }
  onProgress?.({ phase: 'unpack' });
  const fresh = path.join(workDir, 'assembled', path.basename(target));
  const fetched = new Set(info.parts.map((p) => p.name));
  for (const rel of walkBundle(target)) {
    if (fetched.has(macPartOf(rel))) continue;
    const src = path.join(target, rel), dst = path.join(fresh, rel), st = fs.lstatSync(src);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (st.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(src), dst);
    else { fs.copyFileSync(src, dst, fs.constants.COPYFILE_FICLONE); fs.chmodSync(dst, st.mode & 0o7777); }
  }
  for (const z of zips) await run('/usr/bin/unzip', ['-q', '-o', z.file, '-d', fresh], { maxBuffer: 16e6 });
  const got = readLocalParts(fresh);
  if (!got || got.version !== info.latest) throw new Error('The assembled app has the wrong version.');
  return fresh;
}

// The whole app as one zip, checked against the sha512 in latest-mac.yml when the release has one.
async function fromZip(info, workDir, onProgress) {
  if (!info?.url) throw new Error('This release has no Mac download.');
  const zip = path.join(workDir, 'update.zip'), out = path.join(workDir, 'unpacked');
  const size = info.fullSize || info.size;
  onProgress?.({ phase: 'download', got: 0, size });
  await download(info.url, zip, size, (p) => onProgress?.({ phase: 'download', ...p }));
  if (info.checksums) {
    let want = null;
    try {
      const r = await fetch(info.checksums, { headers: { 'User-Agent': 'Claude-Board-updater' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
      const yml = r.ok ? await r.text() : '';
      const i = yml.indexOf(`url: ${info.name}`);
      want = i < 0 ? null : yml.slice(i).match(/sha512:\s*(\S+)/)?.[1] || null;
    } catch (e) { dbg('checksums', e.message); }
    if (want && (await fileHash(zip, 'sha512', 'base64')) !== want) throw new Error('The download did not match its checksum. Please try again.');
  }
  onProgress?.({ phase: 'unpack' });
  fs.mkdirSync(out);
  await run('/usr/bin/ditto', ['-x', '-k', zip, out]);
  const app = fs.readdirSync(out).find((n) => n.endsWith('.app'));
  if (!app) throw new Error('The download did not contain the app.');
  return path.join(out, app);
}
