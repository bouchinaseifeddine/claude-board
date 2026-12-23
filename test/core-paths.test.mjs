import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { bashSteps } from '../insight.mjs';
import { homeDir } from '../platform.mjs';

test('bashSteps follows cd, ~ and absolute home paths', () => {
  const base = path.resolve(path.parse(process.cwd()).root, 'work');
  const steps = bashSteps('cd sub && git commit -m x', base);
  assert.equal(steps[0].dir, path.join(base, 'sub'));
  assert.deepEqual(steps[1], { dir: path.join(base, 'sub'), write: true });
  const h = bashSteps('cd ~/proj', base);
  assert.equal(h[0].dir, path.join(homeDir(), 'proj'));
  const lin = bashSteps('ls /home/bob/x /Users/al/y', base).map((s) => s.dir);
  assert.ok(lin.includes('/home/bob/x') && lin.includes('/Users/al/y'));
  const win = bashSteps('type C:\\Users\\al\\f.txt', base).map((s) => s.dir);
  assert.ok(win.includes('C:\\Users\\al\\f.txt'));
});
