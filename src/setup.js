import { emitKeypressEvents } from 'node:readline';
import { appearance } from './appearance.js';
import { pad, width, wrap, rule as horizontal } from './cells.js';
import { calibrate } from './terminal-width.js';
import { loadConfig } from './config.js';
import { integrationStatus, manageProfile, profilePath } from './profile.js';

const integrated = (item) => ['enabled', 'legacy-codex', 'legacy-ai'].includes(item.integration);

export function createSetupState(items, { locale = 'zh' } = {}) {
  const returning = items.some(integrated);
  return {
    items: items.map((item) => ({ ...item, checked: returning ? integrated(item) : item.ready })),
    cursor: Math.max(
      0,
      items.findIndex((item) => item.ready),
    ),
    notice: null,
    locale,
  };
}

function unavailable({ label, statusCode, minVersion }, locale) {
  const en = locale === 'en';
  if (statusCode === 'missing')
    return en ? `Install ${label} before enabling it.` : `未检测到 ${label}，请先安装后再接入。`;
  if (statusCode === 'outdated')
    return en ? `Upgrade ${label} to ≥ ${minVersion}.` : `${label} 需升级至 ≥ ${minVersion}。`;
  return en ? `${label} is incompatible. Check for updates.` : `${label} 接口不兼容，请检查更新。`;
}

export function reduceSetupKey(state, key) {
  const name = typeof key === 'string' ? key : key?.name;
  if (['escape', 'q', 'ctrl+c'].includes(name) || (key?.ctrl && name === 'c'))
    return { state, action: 'cancel' };
  if (['return', 'enter'].includes(name)) return { state, action: 'submit' };
  const { items, cursor } = state;
  const next = (changes) => ({ state: { ...state, notice: null, ...changes }, action: null });
  if (items.length && ['up', 'k', 'down', 'j'].includes(name)) {
    const delta = name === 'up' || name === 'k' ? -1 : 1;
    return next({ cursor: (cursor + items.length + delta) % items.length });
  }
  if (name === 'a') {
    const checked = items.some((item) => item.ready && !item.checked);
    return next({ items: items.map((item) => (item.ready ? { ...item, checked } : item)) });
  }
  if (name === 'space' && items[cursor]) {
    const item = items[cursor];
    if (!item.checked && !item.ready) return next({ notice: unavailable(item, state.locale) });
    return next({ items: items.with(cursor, { ...item, checked: !item.checked }) });
  }
  return { state, action: null };
}

const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' });
function middle(text, limit) {
  if (width(text) <= limit) return text;
  const chars = Array.from(graphemes.segment(text), ({ segment }) => segment);
  let left = '',
    right = '';
  const half = Math.floor((limit - width('…')) / 2);
  while (chars.length && width(left + chars[0]) <= half) left += chars.shift();
  const remaining = limit - width(left) - width('…');
  while (chars.length && width(chars.at(-1) + right) <= remaining) right = chars.pop() + right;
  return `${left}…${right}`;
}

function palette(theme, color) {
  const p = appearance(theme);
  const light = p.name === 'light';
  function paint(hex) {
    const rgb = hex
      .slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16))
      .join(';');
    return (text, bold = false) => (color ? `\x1b[${bold ? '1;' : ''}38;2;${rgb}m${text}\x1b[0m` : text);
  }
  return {
    teal: paint(light ? '#087e77' : '#0fbc98'),
    sky: paint(p.heading[0]),
    amber: paint(p.decision[light ? 2 : 1]),
    rose: paint(p.error[light ? 2 : 1]),
    text: paint(p.fg),
    slate: paint(p['_text-sec']),
    muted: paint(p['_text-muted']),
    line: paint(p['_inner-stroke']),
  };
}

function availability(item, en, c) {
  const version = item.version ? `v${middle(item.version, 20)}` : '';
  if (item.ready) return c.teal(`● ${version || (en ? 'Ready' : '可用')}`);
  if (item.statusCode === 'missing') return c.muted(en ? '○ Not installed' : '○ 未安装');
  const reason =
    item.statusCode === 'outdated'
      ? `${en ? 'needs' : '需'} ≥ ${item.minVersion}`
      : en
        ? 'Incompatible'
        : '接口不兼容';
  return c.amber(`▲ ${version ? `${version} (${reason})` : reason}`);
}

function badge(item, en, c) {
  if (item.integration === 'error') return c.rose(en ? 'Read error' : '读取失败');
  if (!item.checked)
    return integrated(item)
      ? c.rose(en ? '→ Disable' : '→ 将停用')
      : c.muted(en ? 'Disabled' : '未接入');
  if (item.integration === 'enabled') return c.sky(en ? 'Enabled' : '已接入');
  if (integrated(item)) return c.amber(en ? 'Migrate' : '将迁移');
  return c.teal(en ? '→ Enable' : '→ 将接入', true);
}

export function renderSetupFrame(
  state,
  {
    version,
    profile,
    width: cols = 82,
    theme = 'auto',
    color = !process.env.NO_COLOR,
    locale = state.locale ?? 'zh',
  } = {},
) {
  const en = locale === 'en';
  const c = palette(theme, color);
  const size = Math.min(78, Math.max(58, cols - 4));
  const line = horizontal(size - 2 * width('│'));
  const inner = width(line) - 4;
  const lines = [];
  const rule = (left, right) => lines.push(c.line(left + line + right));
  const edge = c.line('│');
  const row = (text = '') => lines.push(`${edge}  ${pad(text, inner)}  ${edge}`);
  rule('╭', '╮');
  row(`${c.teal('>_', true)} ${c.text('Agent CLI Render', true)}  ${c.muted(`v${version}`)}`);
  const subtitle = en ? 'Choose which CLIs to enhance.' : '选择要接入终端渲染增强的 Agent CLI';
  const hint = en ? ' Keep using the same commands.' : ' · 接入后可直接运行原命令';
  row(c.slate(width(subtitle + hint) <= inner ? subtitle + hint : subtitle));
  rule('├', '┤');
  const target = en ? 'Shell profile' : 'Shell 配置';
  row(`${c.muted(target)}  ${c.sky(middle(profile, inner - width(target) - 2))}`);

  const cmdWidth = Math.max(6, ...state.items.map((item) => width(item.command)));
  for (const [i, item] of state.items.entries()) {
    row();
    const focused = i === state.cursor;
    const pointer = focused ? c.teal('❯', true) : ' ';
    const box = item.checked ? c.teal('[✓]') : c.muted(item.ready ? '[ ]' : '[–]');
    const label = c.text(pad(item.label, 11), focused);
    const left = `${pointer} ${box}  ${label}  ${c.muted(pad(item.command, cmdWidth))}`;
    const status = availability(item, en, c);
    const right = badge(item, en, c);
    const gap = inner >= 66 ? 6 : 2;
    const full = left + ' '.repeat(gap) + status;
    if (width(full) + width(right) + 2 <= inner) row(pad(full, inner - width(right)) + right);
    else {
      row(pad(left, inner - width(right)) + right);
      row('       ' + status);
    }
  }
  row();
  if (state.notice) {
    const notice =
      locale === state.locale ? state.notice : unavailable(state.items[state.cursor], locale);
    for (const line of wrap(notice, inner)) row(c.amber(line.trim()));
  }
  rule('├', '┤');
  const labels = en
    ? ['Move', 'Toggle', 'All', 'Apply', 'Quit']
    : ['移动', '勾选', '全选', '保存生效', '退出'];
  const hints = ['↑↓', 'Space', 'a', 'Enter', 'Esc'].map(
    (key, i) => `${c.sky(key, true)} ${c.slate(labels[i])}`,
  );
  const divider = c.line('  ·  ');
  if (width(hints.join(divider)) > inner) row(hints.splice(0, 3).join(divider));
  row(hints.join(divider));
  rule('╰', '╯');
  return lines.join('\n');
}

export function applySetupChanges(state, profile, { manageProfileFn = manageProfile, script } = {}) {
  if (state.items.some((item) => item.integration === 'error')) throw Error('无法读取 Shell 配置。');
  return state.items.map(({ id, integration, checked }) => {
    const change = (action) => manageProfileFn(action, profile, script, id);
    if (integration === (checked ? 'enabled' : 'disabled'))
      return { id, status: 'unchanged', detail: `already ${integration}` };
    if (!checked) return { id, status: 'disabled', detail: change('disable') };
    if (integration === 'legacy-codex') {
      change('disable');
      change('enable');
      return { id, status: 'migrated', detail: 'migrated' };
    }
    return { id, status: 'enabled', detail: change('enable') };
  });
}

async function select(state, options) {
  const { stdin, stdout } = process;
  const { promise, resolve, reject } = Promise.withResolvers();
  let erase = '';
  let done = false;
  let fits = true;
  // Like the PTY renderer, refresh ConPTY dimensions even while raw input is idle.
  const refresh = () => stdout._refreshSize?.();
  const sizePoll = process.platform === 'win32' ? setInterval(refresh, 300).unref() : undefined;
  function draw() {
    try {
      const cols = stdout.columns || 80;
      const frame = renderSetupFrame(state, { ...options, width: cols });
      const height = frame.split('\n').length;
      // Never accept a submission when the target or pending changes are offscreen.
      fits = cols >= 58 && (!stdout.rows || stdout.rows >= height);
      stdout.write(erase + (fits ? frame : `请扩大终端至 58 列、${height} 行 · Esc 退出`));
      const up = fits ? height - 1 : 0;
      erase = `\r${up ? `\x1b[${up}A` : ''}\x1b[J`;
    } catch (e) {
      reject(e);
    }
  }
  function keypress(_, key) {
    if (done) return;
    const result = reduceSetupKey(state, key);
    if (sizePoll && result.action === 'submit') refresh();
    if (!fits && result.action !== 'cancel') return;
    if (result.action) {
      done = true;
      resolve(result.action === 'submit' ? state : null);
    } else if (result.state !== state) {
      state = result.state;
      draw();
    }
  }
  const cancel = () => resolve(null);
  try {
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.on('keypress', keypress).once('end', cancel).once('error', reject);
    stdin.resume();
    stdout.on('resize', draw);
    process.once('SIGINT', cancel).once('SIGTERM', cancel);
    stdout.write('\x1b[?25l');
    draw();
    return await promise;
  } finally {
    clearInterval(sizePoll);
    process.off('SIGINT', cancel).off('SIGTERM', cancel);
    stdout.off('resize', draw);
    stdin.off('keypress', keypress).off('end', cancel).off('error', reject);
    stdin.pause();
    stdout.write(erase + '\x1b[?25h');
    stdin.setRawMode(false);
  }
}

export async function runSetup({ profileFile, version, adapters }) {
  const profile = profilePath(profileFile);
  if (/[\x00-\x1f\x7f-\x9f]/.test(profile)) throw Error('Shell 配置路径中含有控制字符。');
  const { theme } = loadConfig();
  const items = Array.from(adapters.values(), (adapter) => {
    const item = adapter.probe();
    return { ...item, integration: integrationStatus(profile, item.id) };
  });
  await calibrate();
  const state = await select(createSetupState(items), { profile, version, theme });
  if (!state) return console.log('已取消，未修改 Shell 配置。');

  // Another shell may have changed the selection while this prompt was open.
  if (items.some((item) => integrationStatus(profile, item.id) !== item.integration))
    throw Error('Shell 接入状态已改变，请重新运行 agent-render 确认。');
  const results = applySetupChanges(state, profile);
  const changed = results.some(({ status }) => status !== 'unchanged');
  const commands = state.items.filter((item) => item.checked && item.ready).map((item) => item.command);
  console.log(`Shell 配置：${profile}`);
  for (const [i, { status }] of results.entries()) {
    const item = state.items[i];
    const summary = {
      enabled: item.integration === 'legacy-ai' ? '已迁移' : '已接入',
      migrated: '已迁移',
      disabled: '已停用',
      unchanged: item.checked ? '已接入（未更改）' : '未接入（未更改）',
    };
    console.log(`  ${pad(item.label, 13)}${summary[status]}`);
  }
  if (changed) console.log('请重新打开终端使改动生效。');
  if (commands.length)
    console.log(`直接运行 ${commands.join(' 或 ')}，或用 agent-render graphics-test 测试图形显示。`);
}
