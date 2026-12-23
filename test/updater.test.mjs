import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickAsset, installKind, newer } from '../updater.mjs';

const assets = ['Claude-Board-1.2.0-mac-arm64.zip', 'Claude-Board-1.2.0-mac-x64.zip', 'Claude-Board-1.2.0-win-x64.exe',
  'Claude-Board-1.2.0-linux-x64.AppImage', 'Claude-Board-1.2.0-linux-x64.deb', 'latest.yml'].map((name) => ({ name }));

test('mac asset per arch', () => {
  assert.match(pickAsset(assets, 'darwin', 'arm64').name, /mac-arm64\.zip$/);
  assert.match(pickAsset(assets, 'darwin', 'x64').name, /mac-x64\.zip$/);
});
test('windows and linux', () => {
  assert.match(pickAsset(assets, 'win32', 'x64').name, /win-x64\.exe$/);
  assert.match(pickAsset(assets, 'linux', 'x64', { APPIMAGE: '/x.AppImage' }).name, /\.AppImage$/);
  assert.match(pickAsset(assets, 'linux', 'x64', {}).name, /\.deb$/);
  assert.equal(pickAsset(assets, 'freebsd', 'x64'), null);
  assert.equal(pickAsset(assets, 'win32', 'ia32'), null);
});
test('installKind', () => {
  assert.equal(installKind('darwin', {}), 'mac');
  assert.equal(installKind('win32', {}), 'updater');
  assert.equal(installKind('linux', { APPIMAGE: '1' }), 'updater');
  assert.equal(installKind('linux', {}), 'manual');
});
test('newer', () => { assert.ok(newer('1.2.0', '1.1.6')); assert.ok(!newer('1.1.6', '1.1.6')); });
