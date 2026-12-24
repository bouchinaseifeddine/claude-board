// electron-builder hooks for the Mac app.
// afterPack: keep only this chip's Claude Code binary, write Contents/Resources/parts.json, ad-hoc sign the app
//            (identity is null: there is no paid Apple account, and an unsigned bundle fails `codesign --verify`).
// afterAllArtifactBuild: split each built app into the update parts (see updater.mjs) and publish them with the release.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const ARCH = { 0: 'ia32', 1: 'x64', 2: 'armv7l', 3: 'arm64', 4: 'universal' };
const SDK_SCOPE = 'Contents/Resources/app.asar.unpacked/node_modules/@anthropic-ai';

exports.afterPack = async (ctx) => {
  if (ctx.electronPlatformName !== 'darwin') return;
  const arch = ARCH[ctx.arch] || String(ctx.arch);
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  const scope = path.join(app, SDK_SCOPE);
  let sdk = null;
  for (const name of fs.existsSync(scope) ? fs.readdirSync(scope) : []) {
    const m = name.match(/^claude-agent-sdk-darwin-(.+)$/);
    if (!m) continue;
    if (m[1] !== arch) { fs.rmSync(path.join(scope, name), { recursive: true, force: true }); continue; }
    sdk = JSON.parse(fs.readFileSync(path.join(scope, name, 'package.json'), 'utf8')).version;
  }
  if (!sdk) throw new Error(`afterPack: the Claude Code binary for darwin-${arch} is missing (npm install @anthropic-ai/claude-agent-sdk-darwin-${arch})`);
  const electron = require(path.join(ROOT, 'node_modules', 'electron', 'package.json')).version;
  const parts = { version: ctx.packager.appInfo.version, arch, electron, sdk };
  fs.writeFileSync(path.join(app, 'Contents', 'Resources', 'parts.json'), JSON.stringify(parts, null, 2) + '\n');
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  console.log(`  • Mac ${arch}: kept Claude Code ${sdk} for this chip only, wrote parts.json, ad-hoc signed`);
};

const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

exports.afterAllArtifactBuild = async (result) => {
  if (process.platform !== 'darwin') return [];
  const { macPartOf, walkBundle } = await import(pathToFileURL(path.join(ROOT, 'updater.mjs')).href);
  const version = require(path.join(ROOT, 'package.json')).version;
  const outDir = result.outDir, extra = [];
  for (const dir of fs.readdirSync(outDir).filter((d) => /^mac(-|$)/.test(d))) {
    const appName = (fs.readdirSync(path.join(outDir, dir)).find((n) => n.endsWith('.app')));
    if (!appName) continue;
    const app = path.join(outDir, dir, appName);
    let info; try { info = JSON.parse(fs.readFileSync(path.join(app, 'Contents', 'Resources', 'parts.json'), 'utf8')); } catch { continue; }
    if (info.version !== version) continue; // left over from an older build
    const groups = { app: [], sdk: [], runtime: [] };
    for (const rel of walkBundle(app)) groups[macPartOf(rel)].push(rel);
    const manifest = { ...info, parts: {} };
    for (const [name, files] of Object.entries(groups)) {
      const asset = `Claude-Board-${version}-mac-${info.arch}-part-${name}.zip`, file = path.join(outDir, asset);
      fs.rmSync(file, { force: true });
      // -y keeps symlinks as symlinks (the frameworks need them), -X drops extra file attributes
      execFileSync('/usr/bin/zip', ['-q', '-y', '-X', file, '-@'], { cwd: app, input: files.join('\n') + '\n', maxBuffer: 64e6 });
      manifest.parts[name] = { asset, size: fs.statSync(file).size, sha256: sha256(file), files: files.length };
      extra.push(file);
    }
    const mf = path.join(outDir, `Claude-Board-${version}-mac-${info.arch}-parts.json`);
    fs.writeFileSync(mf, JSON.stringify(manifest, null, 2) + '\n');
    extra.push(mf);
    console.log(`  • Mac ${info.arch} update parts: ` + Object.entries(manifest.parts).map(([n, p]) => `${n} ${(p.size / 1048576).toFixed(1)} MB`).join(', '));
  }
  return extra;
};
