// Where optional tools live per OS (pure, testable): adb, Tailscale, whisper.cpp.
import path from 'node:path';

const J = (plat) => (plat === 'win32' ? path.win32.join : path.posix.join);

export function adbCandidates({ plat = process.platform, env = process.env, home = '' } = {}) {
  const j = J(plat), exe = plat === 'win32' ? 'adb.exe' : 'adb';
  const sdk = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT].filter(Boolean).map((d) => j(d, 'platform-tools', exe));
  if (plat === 'win32') return [...sdk, env.LOCALAPPDATA && j(env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', exe)].filter(Boolean);
  if (plat === 'darwin') return [...sdk, j(home, 'Library/Android/sdk/platform-tools/adb'), '/opt/homebrew/bin/adb', '/usr/local/bin/adb'];
  return [...sdk, j(home, 'Android/Sdk/platform-tools/adb'), '/usr/bin/adb', '/usr/local/bin/adb'];
}

export function tailscaleCandidates({ plat = process.platform, env = process.env } = {}) {
  if (plat === 'win32') {
    const pf = [env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)']].filter(Boolean);
    return pf.map((d) => path.win32.join(d, 'Tailscale', 'tailscale.exe'));
  }
  if (plat === 'darwin') return ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale'];
  return ['/usr/bin/tailscale', '/usr/local/bin/tailscale', '/snap/bin/tailscale'];
}

export function whisperCandidates({ plat = process.platform, env = process.env, home = '' } = {}) {
  if (plat === 'win32') {
    const j = path.win32.join, la = env.LOCALAPPDATA || j(home, 'AppData', 'Local');
    const dirs = [j(la, 'whisper.cpp'), j(la, 'whisper.cpp', 'Release'), j(home, 'whisper.cpp'), j(home, 'whisper.cpp', 'Release'), j(home, 'whisper.cpp', 'build', 'bin', 'Release'), 'C:\\whisper.cpp', 'C:\\whisper.cpp\\Release'];
    return dirs.flatMap((d) => ['whisper-cli.exe', 'main.exe'].map((f) => j(d, f)));
  }
  const dirs = plat === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : ['/usr/bin', '/usr/local/bin', path.posix.join(home, '.local/bin'), '/snap/bin'];
  return dirs.map((d) => path.posix.join(d, 'whisper-cli'));
}

export function whisperInstallHint(plat = process.platform) {
  if (plat === 'darwin') return 'Voice needs whisper.cpp: run “brew install whisper-cpp” in Terminal, or choose the whisper-cli file below.';
  if (plat === 'win32') return 'Voice needs whisper.cpp: download the Windows release zip (whisper-bin-x64.zip), unzip it, then choose whisper-cli.exe below.';
  return 'Voice needs whisper.cpp: install it from your distro (for example the whisper.cpp package) or build it from source, then choose the whisper-cli file below if it is not found.';
}
