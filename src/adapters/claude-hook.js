import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { MarkdownStream } from '../stream.js';

// One in-memory parser per live message. Never read transcript_path or persist replies.
export function messageDisplay(cfg, columns) {
  const active = new Map();
  const options = { ...cfg, compactFallback: true };
  return (event) => {
    if (!cfg.enabled || event?.hook_event_name !== 'MessageDisplay') return {};
    const { session_id, turn_id, message_id, index, final, delta } = event;
    const ids = [session_id, turn_id, message_id];
    if (
      !ids.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 256) ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      typeof final !== 'boolean' ||
      typeof delta !== 'string'
    )
      return {};
    const key = JSON.stringify(ids);
    let entry = active.get(key);
    if (!entry) {
      if (index !== 0 || (!final && active.size >= 64)) return {};
      entry = { parser: new MarkdownStream(options, columns), next: 0 };
    }
    if (index !== entry.next) {
      if (index < entry.next) return {};
      active.delete(key);
      // A batch was skipped: restore the held source, then leave this message native.
      const held = entry.parser.pendingSource();
      return held ? replacement(held + delta) : {};
    }
    active.delete(key);
    const text = entry.parser.feed(delta, final);
    if (!final) {
      entry.next++;
      active.set(key, entry);
    }
    return text === delta ? {} : replacement(text);
  };
}
function replacement(displayContent) {
  return { hookSpecificOutput: { hookEventName: 'MessageDisplay', displayContent } };
}

// Claude receives a per-launch settings object. No project or user config is edited.
export async function openHook(cfg, columns) {
  const display = messageDisplay(cfg, columns);
  const path = '/' + randomBytes(24).toString('hex');
  const server = createServer({ requestTimeout: 5000 }, async (req, res) => {
    if (req.method !== 'POST' || req.url !== path || req.headers.origin) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1024 * 1024) return res.end('{}');
        chunks.push(chunk);
      }
      const event = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      res.end(JSON.stringify(display(event)));
    } catch {
      res.end('{}');
    }
  });
  server.setTimeout(5000);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const hook = { type: 'http', url: `http://127.0.0.1:${server.address().port}${path}`, timeout: 5 };
  return {
    settings: { hooks: { MessageDisplay: [{ hooks: [hook] }] } },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
