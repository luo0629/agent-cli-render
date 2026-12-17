import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { defaults } from '../config.js';
import { MarkdownStream, render } from '../stream.js';

const screenWidth = () => process.stdout.columns || 88;
function remember(map, id, value, limit) {
  if (!map || !id) return;
  map.set(id, value);
  if (map.size > limit) map.delete(map.keys().next().value);
}

export function transformMessagesPayload(
  payload,
  cfg = defaults,
  columns = screenWidth,
  roles,
  partTypes,
) {
  const options = { ...cfg, compactFallback: true };
  let changed = false;
  for (const entry of Array.isArray(payload) ? payload : [payload]) {
    const info = entry?.info;
    remember(roles, info?.id, info?.role, 1024);
    if (!Array.isArray(entry?.parts)) continue;
    for (const part of entry.parts) {
      remember(partTypes, part?.id, part?.type, 2048);
      if (
        !cfg.enabled ||
        info?.role !== 'assistant' ||
        part?.type !== 'text' ||
        typeof part.text !== 'string' ||
        !part.text
      )
        continue;
      const text = render(part.text, options, columns);
      if (text !== part.text) {
        part.text = text;
        changed = true;
      }
    }
  }
  return { payload, changed };
}

// Keep event IDs, retry instructions, comments and the original line endings.
function parseFrame(raw) {
  const lines = raw.split(/\r?\n/);
  const data = lines.filter((line) => line.startsWith('data:'));
  if (!data.length) return;
  let msg;
  try {
    msg = JSON.parse(data.map((line) => line.slice(5)).join('\n'));
  } catch {
    return;
  }
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  return {
    msg,
    encode() {
      const first = lines.indexOf(data[0]);
      return lines
        .filter((line, i) => i === first || !line.startsWith('data:'))
        .map((line, i) => (i === first ? 'data: ' + JSON.stringify(msg) : line))
        .join(eol);
    },
  };
}

// History and event connections share only metadata. Each SSE reader has its
// own Markdown buffers, so a reconnect cannot append to a previous response.
export function createEventFilter(
  cfg = defaults,
  columns = screenWidth,
  roles = new Map(),
  partTypes = new Map(),
) {
  const streams = new Map();
  const options = { ...cfg, compactFallback: true };
  const seedMessages = (payload) => transformMessagesPayload(payload, cfg, columns, roles, partTypes);
  function flush(sessionID, emit) {
    for (const [key, current] of streams) {
      if (current.properties.sessionID !== sessionID) continue;
      streams.delete(key);
      const tail = current.parser.feed('', true);
      if (tail) {
        current.properties.delta = tail;
        emit(current.frame.encode());
      }
    }
  }
  function handleFrame(raw, emit) {
    const frame = parseFrame(raw);
    const event = frame?.msg?.payload ?? frame?.msg;
    if (!event || !cfg.enabled) return emit(raw);
    const sync = event.type === 'sync' ? event.syncEvent : null;
    const type = sync?.type ?? event.type;
    const props = (sync ? sync.data : event.properties) ?? {};
    if (sync ? /^message\.updated\./.test(type) : type === 'message.updated') {
      remember(roles, props.info?.id, props.info?.role, 1024);
    } else if (sync ? /^message\.part\.updated\./.test(type) : type === 'message.part.updated') {
      const part = props.part;
      remember(partTypes, part?.id, part?.type, 2048);
      if (part?.type === 'step-finish') flush(part.sessionID, emit);
      if (
        part?.type === 'text' &&
        roles.get(part.messageID) === 'assistant' &&
        typeof part.text === 'string' &&
        part.text
      ) {
        // The final full snapshot replaces deltas, including any held tail.
        if (part.time?.end) streams.delete(JSON.stringify([part.sessionID, part.messageID, part.id]));
        const text = render(part.text, options, columns);
        if (text !== part.text) {
          part.text = text;
          return emit(frame.encode());
        }
      }
    } else if (event.type === 'message.part.delta') {
      const { sessionID, messageID, partID, field, delta } = props;
      if (
        field !== 'text' ||
        typeof delta !== 'string' ||
        roles.get(messageID) !== 'assistant' ||
        partTypes.get(partID) !== 'text'
      )
        return emit(raw);
      const key = JSON.stringify([sessionID, messageID, partID]);
      let current = streams.get(key);
      if (!current) {
        if (streams.size >= 64) return emit(raw);
        current = { parser: new MarkdownStream(options, columns) };
        streams.set(key, current);
      }
      current.frame = frame;
      current.properties = props;
      const text = current.parser.feed(delta);
      if (!text) return;
      if (text !== delta) {
        props.delta = text;
        return emit(frame.encode());
      }
    } else if (
      event.type === 'session.idle' ||
      (event.type === 'session.status' && props.status?.type === 'idle')
    ) {
      flush(props.sessionID, emit);
    }
    emit(raw);
  }
  return { seedMessages, handleFrame };
}

function events(source, res, filter) {
  const headers = { ...source.headers };
  delete headers['content-length'];
  res.writeHead(200, headers);
  res.flushHeaders();
  let pending = '';
  const write = (frame) => {
    if (!res.write(frame)) source.pause();
  };
  res.on('drain', () => source.resume());
  source.setEncoding('utf8').on('data', (chunk) => {
    pending += chunk;
    let match;
    while ((match = /\r?\n\r?\n/.exec(pending))) {
      const end = match.index + match[0].length;
      const raw = pending.slice(0, end);
      pending = pending.slice(end);
      try {
        filter.handleFrame(raw, write);
      } catch {
        write(raw);
      }
    }
  });
  source.on('end', () => res.end(pending));
}

function messages(source, res, transform) {
  const chunks = [];
  let size = 0;
  function collect(chunk) {
    size += chunk.length;
    if (size <= 32 * 1024 * 1024) return chunks.push(chunk);
    source.off('data', collect);
    source.off('end', finish);
    res.writeHead(200, source.headers);
    for (const part of chunks) res.write(part);
    res.write(chunk);
    source.pipe(res);
  }
  function finish() {
    let body = Buffer.concat(chunks);
    const headers = { ...source.headers };
    try {
      const { payload, changed } = transform(JSON.parse(body.toString('utf8')));
      if (changed) body = Buffer.from(JSON.stringify(payload));
      delete headers['content-encoding'];
      delete headers['transfer-encoding'];
      headers['content-length'] = body.length;
    } catch {
      // Preserve the exact upstream bytes on malformed or unexpected responses.
    }
    res.writeHead(200, headers).end(body);
  }
  source.on('data', collect).on('end', finish);
}

export async function openProxy(upstreamUrl, password, cfg = defaults, columns) {
  const upstream = new URL(upstreamUrl);
  const authorization = 'Basic ' + Buffer.from('opencode:' + password).toString('base64');
  const roles = new Map(),
    partTypes = new Map();
  const server = createServer((req, res) => {
    if (req.headers.origin !== undefined) return res.writeHead(403).end();
    if (req.headers.authorization !== authorization) return res.writeHead(401).end();
    let path;
    try {
      path = new URL(req.url, 'http://127.0.0.1').pathname;
    } catch {
      return res.writeHead(400).end();
    }
    const isEvent = req.method === 'GET' && (path === '/global/event' || path === '/event');
    const isMessages = req.method === 'GET' && /^\/session\/[^/]+\/message(?:\/[^/]+)?$/.test(path);
    const headers = { ...req.headers, host: upstream.host };
    if (isEvent || isMessages) headers['accept-encoding'] = 'identity';
    function fail() {
      if (!res.headersSent) res.writeHead(502).end();
      else res.destroy();
    }
    const outgoing = request(upstream, { method: req.method, path: req.url, headers }, (source) => {
      source.on('error', fail);
      const type = source.headers['content-type'] ?? '';
      const encoding = source.headers['content-encoding'];
      if (source.statusCode === 200 && (!encoding || encoding === 'identity')) {
        if (isEvent && /^text\/event-stream\b/i.test(type))
          return events(source, res, createEventFilter(cfg, columns, roles, partTypes));
        if (isMessages && /^application\/json\b/i.test(type))
          return messages(source, res, (payload) =>
            transformMessagesPayload(payload, cfg, columns, roles, partTypes),
          );
      }
      res.writeHead(source.statusCode, source.headers);
      source.pipe(res);
    });
    outgoing.on('error', fail);
    req.on('close', () => {
      if (!req.complete) outgoing.destroy();
    });
    res.on('close', () => outgoing.destroy());
    req.pipe(outgoing);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
