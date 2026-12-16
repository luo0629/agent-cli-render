import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
export const defaults = Object.freeze({
  width: 0,
  margin: 8,
  mermaid: 'auto',
  graphics: 'auto',
  tmuxPassthrough: false,
  imageRoot: '',
  math: true,
  diagramSource: 'hidden',
  theme: 'auto',
  scale: 1,
  headings: true,
  nodeWidth: 28,
  tables: 'auto',
  alerts: true,
  enabled: true,
});
export function configPath(forWrite = false) {
  const override =
    process.env.AGENT_CLI_RENDER_CONFIG ||
    process.env.AI_RENDER_CONFIG ||
    process.env.CODEX_RENDER_CONFIG;
  if (override) return resolve(override);
  const file = join(homedir(), '.agent-cli-render', 'config.json');
  if (forWrite || existsSync(file)) return file;
  for (const dir of ['.ai-render', '.codex-render']) {
    const legacy = join(homedir(), dir, 'config.json');
    if (existsSync(legacy)) return legacy;
  }
  return file;
}
export function validate(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected a JSON object');
  for (const key of Object.keys(value))
    if (!Object.hasOwn(defaults, key)) throw Error('Unknown option: ' + key);
  const o = { ...defaults, ...value };
  for (const [key, min, max] of [
    ['width', 24, 500],
    ['margin', 0, 32],
    ['nodeWidth', 6, 80],
  ]) {
    const v = o[key];
    if (key === 'width' && v === 0) continue;
    if (!Number.isInteger(v) || v < min || v > max)
      throw Error(`Invalid ${key}: expected ${min}..${max}`);
  }
  if (!['auto', 'light', 'dark'].includes(o.theme)) throw Error('Invalid theme');
  if (!Number.isFinite(o.scale) || o.scale < 0.75 || o.scale > 1.5)
    throw Error('Invalid scale: expected 0.75..1.5');
  if (!['auto', 'sixel', 'kitty', 'off'].includes(o.graphics)) throw Error('Invalid graphics mode');
  if (typeof o.imageRoot !== 'string' || (o.imageRoot && !isAbsolute(o.imageRoot)))
    throw Error('imageRoot must be an absolute directory');
  if (!['hidden', 'below', 'only'].includes(o.diagramSource)) throw Error('Invalid diagramSource');
  if (!['auto', 'compact', 'native', 'off'].includes(o.mermaid)) throw Error('Invalid mermaid mode');
  if (!['auto', 'grid', 'stack', 'off'].includes(o.tables)) throw Error('Invalid tables mode');
  for (const k of ['alerts', 'enabled', 'headings', 'tmuxPassthrough', 'math'])
    if (typeof o[k] !== 'boolean') throw Error(`Expected a boolean: ${k}`);
  return o;
}
export function loadConfig(file = configPath()) {
  if (!existsSync(file)) return { ...defaults };
  try {
    return validate(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')));
  } catch (e) {
    throw Error(`${file}: ${e.message}`);
  }
}
export function initConfig() {
  const file = configPath(true);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(loadConfig(), null, 2) + '\n', { flag: 'wx' });
  return file;
}
export function available(o, columns = process.stdout.columns || 88) {
  return Math.max(16, Math.min(500, o.width || columns) - o.margin);
}
