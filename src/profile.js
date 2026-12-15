import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const start = '# >>> codex-render managed v1 >>>';
const stop = '# <<< codex-render managed v1 <<<';
export const entry = fileURLToPath(new URL('../bin/codex-render.js', import.meta.url));
export function profilePath(custom) {
  if (custom) {
    if (extname(custom).toLowerCase() !== '.ps1') throw Error('Expected a .ps1 path');
    return resolve(custom);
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
const quoted = (s) => "'" + s.replaceAll("'", "''") + "'";
const digest = (s) => createHash('sha256').update(s).digest('hex');
function section(original, file, eol) {
  if (/[\r\n]/.test(file)) throw Error('Invalid script path');
  // Use an absolute entry point, not a package resolved from the current project.
  const lines = [
    'if (-not (Test-Path Function:\\codex) -and -not (Test-Path Alias:\\codex)) {',
    '  function global:codex {',
    '    if ($MyInvocation.ExpectingInput) { $input | & codex.cmd @args; return }',
    `    $entry = ${quoted(file)}`,
    '    if (Test-Path -LiteralPath $entry -PathType Leaf) {',
    '      & node.exe $entry --as-codex @args',
    '    } else {',
    '      & codex.cmd @args',
    '    }',
    '  }',
    '}',
  ].join(eol);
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
  return { original: text.slice(0, first - prefix.length) + rest.slice(m[1].length), body: m[4] };
}
export function manageProfile(action, file, script = entry) {
  const present = existsSync(file);
  const raw = present ? readFileSync(file) : Buffer.alloc(0);
  const encoding = raw[0] === 255 && raw[1] === 254 ? 'utf16le' : 'utf8';
  const text = raw.toString(encoding);
  if (
    !raw.equals(Buffer.from(text, encoding)) ||
    text.includes('\0') ||
    /SIG # Begin signature block/i.test(text)
  )
    throw Error('Unsupported or signed profile. No changes.');
  const block = existing(text);
  if (action === 'status') return block ? 'enabled' : 'disabled';
  if (action === 'disable' && !block) return 'already disabled';
  if (action === 'enable' && block) {
    if (!block.body.includes(quoted(script)))
      throw Error('A different installation is enabled. Disable it first.');
    return 'already enabled';
  }
  const next =
    action === 'enable'
      ? text + section(text, script, text.includes('\r\n') || !text.includes('\n') ? '\r\n' : '\n')
      : block.original;
  if (!present) mkdirSync(dirname(file), { recursive: true });
  if (present) {
    const backup = file + '.codex-render.original-' + digest(raw).slice(0, 10) + '.bak';
    if (action === 'enable' && !existsSync(backup)) writeFileSync(backup, raw, { flag: 'wx' });
    if (!readFileSync(file).equals(raw)) throw Error('Concurrent change detected; retry.');
  }
  writeFileSync(file, Buffer.from(next, encoding), { flag: present ? 'w' : 'wx' });
  return action === 'enable' ? 'enabled' : 'disabled';
}
