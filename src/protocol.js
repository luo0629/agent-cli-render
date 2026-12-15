import { MarkdownStream, render } from './stream.js';
import { defaults } from './config.js';
// Exactly one direction of the bridge uses this function. Do not traverse arbitrary
// nested payloads: tool results, approvals, user messages and patches are opaque.
export function createFilter(cfg = defaults, columns = () => process.stdout.columns || 88) {
  const streams = new Map();
  function flush(key, write) {
    const current = streams.get(key);
    if (!current) return;
    streams.delete(key);
    const delta = current.parser.feed('', true);
    if (delta) write(JSON.stringify({ ...current.last, params: { ...current.last.params, delta } }));
  }
  return function handle(line, write) {
    if (
      !cfg.enabled ||
      (!line.includes('agentMessage') &&
        !line.includes('turn/completed') &&
        !line.includes('item/completed') &&
        !line.includes('thread/closed'))
    )
      return write(line);
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return write(line);
    }
    const p = m.params;
    const key = JSON.stringify([p?.threadId, p?.turnId, p?.itemId ?? p?.item?.id]);
    if (m.method === 'item/agentMessage/delta' && typeof p?.delta === 'string') {
      let current = streams.get(key);
      if (!current) {
        current = { parser: new MarkdownStream(cfg, columns) };
        streams.set(key, current);
      }
      current.last = m;
      const delta = current.parser.feed(p.delta);
      if (delta) write(delta === p.delta ? line : JSON.stringify({ ...m, params: { ...p, delta } }));
      return;
    }
    let changed = false;
    const patch = (item) => {
      if (item?.type !== 'agentMessage' || typeof item.text !== 'string') return;
      const text = render(item.text, cfg, columns);
      if (text !== item.text) {
        changed = true;
        item.text = text;
      }
    };
    if (m.method === 'item/completed') flush(key, write);
    if (['turn/completed', 'thread/closed'].includes(m.method)) {
      for (const [id, s] of streams) {
        const q = s.last.params;
        if (q.threadId === p.threadId && (m.method === 'thread/closed' || q.turnId === p.turn?.id))
          flush(id, write);
      }
    }
    if (m.method === 'item/started' || m.method === 'item/completed') patch(p?.item);
    if (m.method === 'turn/completed' && Array.isArray(p?.turn?.items)) p.turn.items.forEach(patch);
    if (!m.method && m.result) {
      const page = (rows) => {
        if (!Array.isArray(rows)) return;
        for (const r of rows) {
          if (Array.isArray(r?.items)) r.items.forEach(patch);
          patch(r?.item);
          patch(r);
        }
      };
      page(m.result.thread?.turns);
      page(m.result.data);
    }
    write(changed ? JSON.stringify(m) : line);
  };
}
