import { configureCells } from './cells.js';

// Read consecutive cursor positions in one round trip. The initial report
// gives us the actual starting column, even after a shell prompt.
const sample = '∧─█·◆∨∮∬';
const report = /\x1b\[(\d+);(\d+)R/g;
const query = '\x1b[6n';
async function probe(input, output) {
  const raw = input.isRaw,
    flowing = input.readableFlowing;
  let reply = '',
    done;
  try {
    input.setRawMode(true);
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 250);
      function read(chunk) {
        reply += chunk.toString('latin1');
        if (reply.length > 2048 || (reply.match(report)?.length ?? 0) >= sample.length + 1) resolve();
      }
      done = () => {
        clearTimeout(timer);
        input.off('data', read);
      };
      input.on('data', read);
      input.resume();
      // Conceal the samples, restore cursor and attributes, erase the probe.
      const scan = query + [...sample].join(query) + query;
      output.write(`\x1b7\x1b[8m${scan}\x1b[28m\x1b8\x1b[${sample.length * 2}X`);
    });
  } finally {
    done?.();
    input.pause();
    input.setRawMode(!!raw);
    const rest = reply.replace(report, '');
    if (rest) input.unshift(Buffer.from(rest, 'latin1'));
    if (flowing) input.resume();
  }
  const positions = [...reply.matchAll(report)];
  if (positions.length !== sample.length + 1 || positions.some((p) => p[1] !== positions[0][1])) return;
  const sizes = positions.slice(1).map((p, i) => Number(p[2]) - Number(positions[i][2]));
  if (sizes.some((n) => n !== 1 && n !== 2)) return;
  const [general, box, bar, dot, diamond, vee, contour, doubleIntegral] = sizes;
  return { general, box, bar, dot, diamond, vee, contour, doubleIntegral };
}

export async function calibrate(input = process.stdin, output = process.stdout, env = process.env) {
  const wt = !!(env.WT_SESSION || env.WT_PROFILE_ID);
  const forced = env.AGENT_CLI_RENDER_AMBIGUOUS_WIDTH;
  let sizes;
  if (forced === '1' || forced === '2') sizes = { general: Number(forced) };
  else if (
    wt &&
    input.isTTY &&
    output.isTTY &&
    output.columns > sample.length * 2 &&
    !env.TMUX &&
    !env.STY
  ) {
    try {
      sizes = await probe(input, output);
    } catch {
      // A terminal can reject raw mode or cursor reports. Keep narrow defaults.
    }
  }
  configureCells(sizes);
}
