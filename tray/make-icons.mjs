// Dev tool: builds the colored tray icons for Windows (tray.ico) and Linux (tray-color.png) from tray.svg.
// Needs macOS `sips` once to rasterize the SVG, plus the pngjs dev dependency. Run: node tray/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { PNG } = createRequire(import.meta.url)('pngjs');
const dir = path.dirname(fileURLToPath(import.meta.url));
const COLOR = [0xe8, 0x46, 0x1c];
function render(size) {
  const tmp = path.join(dir, `.tmp-${size}.png`);
  execFileSync('sips', ['-s', 'format', 'png', '-z', String(size), String(size), path.join(dir, 'tray.svg'), '--out', tmp], { stdio: 'ignore' });
  const png = PNG.sync.read(fs.readFileSync(tmp)); fs.unlinkSync(tmp);
  for (let i = 0; i < png.data.length; i += 4) { png.data[i] = COLOR[0]; png.data[i + 1] = COLOR[1]; png.data[i + 2] = COLOR[2]; }
  return PNG.sync.write(png);
}
const sizes = [16, 24, 32, 48, 64], imgs = sizes.map(render);
fs.writeFileSync(path.join(dir, 'tray-color.png'), imgs[sizes.indexOf(32)]);
// ICO with PNG payloads
const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let off = 6 + 16 * sizes.length; const ents = [];
sizes.forEach((s, i) => { const e = Buffer.alloc(16); e[0] = s; e[1] = s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(imgs[i].length, 8); e.writeUInt32LE(off, 12); off += imgs[i].length; ents.push(e); });
fs.writeFileSync(path.join(dir, 'tray.ico'), Buffer.concat([head, ...ents, ...imgs]));
