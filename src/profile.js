import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, extname, basename } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const start = '# >>> codex-render managed v1 >>>';
const stop = '# <<< codex-render managed v1 <<<';
export const entry = fileURLToPath(new URL('../bin/codex-render.js', import.meta.url));
const isPowerShell = (file) => extname(file).toLowerCase() === '.ps1';
export function profilePath(custom, platform = process.platform, env = process.env) {
  if (custom) {
    if (platform === 'win32' ? !isPowerShell(custom) : !['.bashrc', '.zshrc'].includes(basename(custom)))
      throw Error(platform === 'win32' ? 'Expected a .ps1 path' : 'Expected a .bashrc or .zshrc path');
    return resolve(custom);
  }
  if (platform !== 'win32') {
    const shell = basename(env.SHELL || '');
    if (shell === 'bash') return resolve(homedir(), '.bashrc');
    if (shell === 'zsh') return resolve(env.ZDOTDIR || homedir(), '.zshrc');
    throw Error('Unknown login shell. Pass --profile-file ~/.bashrc or --profile-file ~/.zshrc');
  }
  for (const shell of ['pwsh.exe', 'powershell.exe']) {
    const r = spawnSync(
      shell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $PROFILE.CurrentUserAllHosts',
      ],
      { windowsHide: true, encoding: 'utf8' },
    );
    if (!r.status && r.stdout?.trim().toLowerCase().endsWith('.ps1')) return r.stdout.trim();
  }
  throw Error('Profile not found. Pass --profile-file $PROFILE.CurrentUserAllHosts');
}
const shellQuote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
const quoted = (s) => "'" + s.replaceAll("'", "''") + "'";
const digest = (s) => createHash('sha256').update(s).digest('hex');
function section(original, file, eol, powershell) {
  if (/[\r\n]/.test(file)) throw Error('Invalid script path');
  // Use an absolute entry point, not a package resolved from the current project.
  const lines = (
    powershell
      ? [
          'if (-not (Test-Path Function:\\codex) -and -not (Test-Path Alias:\\codex)) {',
          '  function global:codex {',
          `    $entry = ${quoted(file)}`,
          '    if (Test-Path -LiteralPath $entry -PathType Leaf) {',
          '      if ($MyInvocation.ExpectingInput) { $input | & node.exe $entry --as-codex @args }',
          '      else { & node.exe $entry --as-codex @args }',
          '    } else {',
          '      $native = (Get-Command codex -CommandType Application,ExternalScript -ErrorAction Stop | Select-Object -First 1).Source',
          '      if ($MyInvocation.ExpectingInput) { $input | & $native @args } else { & $native @args }',
          '    }',
          '  }',
          '}',
        ]
      : [
          'if ! alias codex >/dev/null 2>&1 && ! typeset -f codex >/dev/null 2>&1; then',
          '  function codex {',
          `    local entry=${shellQuote(file)}`,
          '    if [ -f "$entry" ]; then',
          '      command node "$entry" --as-codex "$@"',
          '    else',
          '      command codex "$@"',
          '    fi',
          '  }',
          'fi',
        ]
  ).join(eol);
  const addBreak = original.length > 0 && !original.endsWith('\n');
  return (
    (addBreak ? eol : '') +
    start +
    eol +
    `# ${addBreak ? 1 : 0} ${digest(lines)}` +
    eol +
    lines +
    eol +
    stop +
    eol
  );
}
function existing(text) {
  const first = text.indexOf(start),
    end = text.indexOf(stop);
  if (first < 0 && end < 0) return;
  const refuse = () => {
    throw Error(
      'Managed profile block modified or duplicated. Inspect the profile manually; nothing written.',
    );
  };
  if (first < 0 || end <= first || first !== text.lastIndexOf(start) || end !== text.lastIndexOf(stop))
    refuse();
  const part = text.slice(first + start.length, end);
  const m = /^(\r?\n)# ([01]) ([a-f0-9]{64})\1([\s\S]*)\1$/.exec(part);
  if (!m || digest(m[4]) !== m[3]) refuse();
  const prefix = m[2] === '1' ? m[1] : '';
  if (!text.slice(0, first).endsWith(prefix)) refuse();
  const rest = text.slice(end + stop.length);
  if (rest && !rest.startsWith(m[1])) refuse();
  const before = text.slice(0, first - prefix.length),
    after = rest.slice(m[1].length);
  return { original: before + after, before, after, eol: m[1], body: m[4] };
}
export function manageProfile(action, file, script = entry) {
  const powershell = isPowerShell(file);
  const present = existsSync(file);
  const raw = present ? readFileSync(file) : Buffer.alloc(0);
  const encoding = raw[0] === 255 && raw[1] === 254 ? 'utf16le' : 'utf8';
  const text = raw.toString(encoding);
  if (
    (!powershell && (encoding !== 'utf8' || text.includes('\r'))) ||
    !raw.equals(Buffer.from(text, encoding)) ||
    text.includes('\0') ||
    /SIG # Begin signature block/i.test(text)
  )
    throw Error('Unsupported or signed profile. No changes.');
  const block = existing(text);
  if (action === 'status') return block ? 'enabled' : 'disabled';
  if (action === 'disable' && !block) return 'already disabled';
  if (action === 'enable' && block) {
    if (!block.body.includes(powershell ? quoted(script) : shellQuote(script)))
      throw Error('A different installation is enabled. Disable it first.');
  }
  const next =
    action === 'enable'
      ? block
        ? block.before + section(block.before, script, block.eol, powershell) + block.after
        : text +
          section(
            text,
            script,
            powershell && (text.includes('\r\n') || !text.includes('\n')) ? '\r\n' : '\n',
            powershell,
          )
      : block.original;
  if (next === text) return 'already enabled';
  if (!present) mkdirSync(dirname(file), { recursive: true });
  if (present) {
    const backup = file + '.codex-render.original-' + digest(raw).slice(0, 10) + '.bak';
    if (action === 'enable' && !existsSync(backup))
      writeFileSync(backup, raw, { flag: 'wx', mode: 0o600 });
    if (!readFileSync(file).equals(raw)) throw Error('Concurrent change detected; retry.');
  }
  writeFileSync(file, Buffer.from(next, encoding), { flag: present ? 'w' : 'wx', mode: 0o600 });
  return action === 'enable' ? 'enabled' : 'disabled';
}
