// A computer that never used Claude Code has no ~/.claude/projects: nothing may throw.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { tokenUsage } from '../usage.mjs';
import { question } from '../insight.mjs';

const missing = path.join(os.tmpdir(), 'cb-no-such-projects-' + process.pid);

test('usage works without a projects folder', async () => {
  const u = await tokenUsage(missing);
  assert.ok(u && typeof u === 'object');
});

test('card question works without a projects folder', () => {
  assert.doesNotThrow(() => question(missing, 'no-such-session'));
});
