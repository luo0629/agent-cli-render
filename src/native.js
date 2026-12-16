import { spawn } from 'node:child_process';
import { constants, accessSync, openSync, closeSync, readSync, realpathSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(new URL('../bin/agent-cli-render.js', import.meta.url));
export function executable(file) {
  try {
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
// Resolve Homebrew and standalone links, but don't mistake a shell function's
// wrapper script (possibly agent-cli-render itself) for the official binary.
export function binary(file, platform) {
  if (!executable(file)) return;
  let fd;
  try {
    const real = realpathSync(file);
    if (real === realpathSync(self) || real === realpathSync(process.execPath)) return;
    fd = openSync(real, 'r');
    const bytes = Buffer.alloc(4);
    if (readSync(fd, bytes) !== 4) return;
    const magic = bytes.toString('hex');
    if (
      platform === 'win32'
        ? magic.startsWith('4d5a')
        : platform === 'linux'
          ? magic === '7f454c46'
          : ['cffaedfe', 'feedfacf', 'cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca'].includes(magic)
    )
      return real;
  } catch {
    /* Continue through PATH if a link is missing or unreadable. */
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
export function native({ exe, launcher }, args) {
  const p = spawn(launcher ? process.execPath : exe, launcher ? [launcher, ...args] : args, {
    stdio: 'inherit',
  });
  p.once('error', (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  p.once('exit', (code, signal) => {
    if (signal && process.platform !== 'win32') process.kill(process.pid, signal);
    else process.exitCode = code ?? 1;
  });
  return p;
}
