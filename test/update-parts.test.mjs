import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { macPartOf, partsToFetch, walkBundle } from '../updater.mjs';

test('files go to the right update part', () => {
  const sdk = 'Contents/Resources/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude';
  assert.equal(macPartOf(sdk), 'sdk');
  assert.equal(macPartOf('Contents/Resources/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs'), 'app');
  assert.equal(macPartOf('Contents/Resources/app.asar'), 'app');
  assert.equal(macPartOf('Contents/Resources/parts.json'), 'app');
  assert.equal(macPartOf('Contents/Info.plist'), 'app');
  assert.equal(macPartOf('Contents/MacOS/Claude Board'), 'runtime');
  assert.equal(macPartOf('Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework'), 'runtime');
  assert.equal(macPartOf('Contents/Frameworks/Claude Board Helper.app/Contents/Info.plist'), 'app');
});

const manifest = { version: '1.2.2', arch: 'arm64', electron: '45.7.0', sdk: '0.3.341', parts: { app: {}, sdk: {}, runtime: {} } };
test('only changed parts are downloaded', () => {
  assert.deepEqual(partsToFetch(manifest, { arch: 'arm64', electron: '45.7.0', sdk: '0.3.341' }), ['app']);
  assert.deepEqual(partsToFetch(manifest, { arch: 'arm64', electron: '45.7.0', sdk: '0.3.300' }), ['app', 'sdk']);
  assert.deepEqual(partsToFetch(manifest, { arch: 'arm64', electron: '44.0.0', sdk: '0.3.341' }), ['app', 'runtime']);
});
test('no parts update across chips or without a manifest', () => {
  assert.equal(partsToFetch(manifest, { arch: 'x64', electron: '45.7.0', sdk: '0.3.341' }), null);
  assert.equal(partsToFetch(manifest, null), null);
  assert.equal(partsToFetch({ ...manifest, parts: { app: {} } }, { arch: 'arm64', electron: '1', sdk: '0.3.341' }), null);
});
test('walkBundle lists files and symlinks, not through linked folders', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-walk-'));
  fs.mkdirSync(path.join(d, 'A/Versions/1'), { recursive: true });
  fs.writeFileSync(path.join(d, 'A/Versions/1/bin'), 'x');
  fs.symlinkSync('1', path.join(d, 'A/Versions/Current'));
  assert.deepEqual(walkBundle(d).sort(), ['A/Versions/1/bin', 'A/Versions/Current']);
  fs.rmSync(d, { recursive: true, force: true });
});
