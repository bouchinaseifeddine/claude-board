import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import * as P from '../platform.mjs';

test('samePath / isInside', () => {
  const base = path.join(os.tmpdir(), 'a');
  assert.ok(P.samePath(base, base + path.sep));
  assert.ok(!P.samePath(base, base + 'b'));
  assert.ok(P.isInside(path.join(base, 'b', 'c'), base));
  assert.ok(P.isInside(base, base));
  assert.ok(!P.isInside(base + 'x', base));
  if (P.isWin) assert.ok(P.samePath('C:\\Foo', 'c:\\foo'));
});

test('gitBashToWin', () => {
  if (P.isWin) {
    assert.equal(P.gitBashToWin('/c/Users/x'), 'C:\\Users\\x');
    assert.equal(P.gitBashToWin('/d'), 'D:\\');
  } else assert.equal(P.gitBashToWin('/c/Users/x'), '/c/Users/x');
});

test('findBin', () => {
  assert.ok(path.isAbsolute(P.findBin('node')) || P.findBin('node') === null);
  assert.equal(P.findBin('definitely-not-a-real-bin-xyz'), null);
  assert.equal(P.findBin('node', [path.dirname(process.execPath)]) !== null, true);
});

test('info / candidates / sdk name', () => {
  const i = JSON.parse(JSON.stringify(P.info()));
  assert.equal(i.platform, process.platform);
  assert.ok(i.labels.fileManager);
  assert.ok(P.claudeCandidates(os.homedir()).length >= 4);
  assert.match(P.sdkPackageName(), new RegExp(`^@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`));
});

test('run', async () => {
  const r = await P.run(process.execPath, ['-e', 'console.log("hi")']);
  assert.equal(r.stdout.trim(), 'hi');
});
