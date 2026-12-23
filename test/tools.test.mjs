import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adbCandidates, tailscaleCandidates, whisperCandidates, whisperInstallHint } from '../tools.mjs';

test('adb candidates per OS', () => {
  const w = adbCandidates({ plat: 'win32', env: { LOCALAPPDATA: 'C:\\L', ANDROID_HOME: 'D:\\sdk' }, home: 'C:\\u' });
  assert.deepEqual(w, ['D:\\sdk\\platform-tools\\adb.exe', 'C:\\L\\Android\\Sdk\\platform-tools\\adb.exe']);
  const l = adbCandidates({ plat: 'linux', env: { ANDROID_SDK_ROOT: '/s' }, home: '/home/x' });
  assert.ok(l.includes('/s/platform-tools/adb') && l.includes('/home/x/Android/Sdk/platform-tools/adb'));
  assert.ok(adbCandidates({ plat: 'darwin', env: {}, home: '/Users/x' }).includes('/opt/homebrew/bin/adb'));
});
test('tailscale candidates per OS', () => {
  assert.ok(tailscaleCandidates({ plat: 'win32', env: {} })[0].endsWith('Tailscale\\tailscale.exe'));
  assert.ok(tailscaleCandidates({ plat: 'linux', env: {} }).includes('/usr/bin/tailscale'));
  assert.ok(tailscaleCandidates({ plat: 'darwin', env: {} })[0].includes('Tailscale.app'));
});
test('whisper candidates and hints', () => {
  assert.ok(whisperCandidates({ plat: 'win32', env: { LOCALAPPDATA: 'C:\\L' }, home: 'C:\\u' }).some((p) => p.endsWith('main.exe')));
  assert.ok(whisperCandidates({ plat: 'linux', env: {}, home: '/h' }).includes('/h/.local/bin/whisper-cli'));
  assert.match(whisperInstallHint('darwin'), /brew/);
  assert.match(whisperInstallHint('win32'), /zip/);
});
