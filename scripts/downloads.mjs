// Chart renderer adapted from luo0629/agent-history-mcp (MIT, see LICENSE).
// Copyright (c) 2026 Neflibata (luo0629)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DAY_MS = 86_400_000;
const DEFAULT_PACKAGE = 'agent-cli-render';
const packages = new Map([
  ['codex-render', '2026-12-15'],
  [DEFAULT_PACKAGE, '2026-12-16'],
]);

function formatDay(time) {
  return new Date(time).toISOString().split('T')[0];
}

function parseDay(day) {
  const time = Date.parse(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(time) || formatDay(time) !== day) {
    throw new Error(`Invalid UTC date "${day}". Expected YYYY-MM-DD.`);
  }
  return time;
}

export function buildDateChunks(startDate, endDate, maxDaysPerChunk = 365) {
  const start = parseDay(startDate);
  const end = parseDay(endDate);
  if (start > end) throw new Error(`Start date ${startDate} is after end date ${endDate}.`);
  if (!Number.isSafeInteger(maxDaysPerChunk) || maxDaysPerChunk < 1) {
    throw new Error('Chunk size must be a positive integer number of days.');
  }

  const chunks = [];
  for (let chunkStart = start; chunkStart <= end; ) {
    const chunkEnd = Math.min(chunkStart + (maxDaysPerChunk - 1) * DAY_MS, end);
    chunks.push({ start: formatDay(chunkStart), end: formatDay(chunkEnd) });
    chunkStart = chunkEnd + DAY_MS;
  }
  return chunks;
}

export function computeCumulativeSeries(entries) {
  const firstIndex = entries.findIndex(({ downloads }) => downloads > 0);
  if (firstIndex === -1) {
    return { points: [], total: 0, last7d: 0, last30d: 0, peakDaily: 0, firstDay: null, lastDay: null };
  }

  const firstDay = entries[firstIndex].day;
  const lastDay = entries.at(-1).day;
  const end = parseDay(lastDay);
  const weekStart = end - 6 * DAY_MS;
  const monthStart = end - 29 * DAY_MS;
  const points = [{ day: formatDay(parseDay(firstDay) - DAY_MS), daily: 0, cumulative: 0 }];
  let total = 0;
  let last7d = 0;
  let last30d = 0;
  let peakDaily = 0;

  for (let i = firstIndex; i < entries.length; i++) {
    const { day, downloads } = entries[i];
    const time = parseDay(day);
    const daily = Math.max(0, downloads);
    total += daily;
    peakDaily = Math.max(peakDaily, daily);
    if (time >= weekStart) last7d += daily;
    if (time >= monthStart) last30d += daily;
    points.push({ day, daily, cumulative: total });
  }
  return { points, total, last7d, last30d, peakDaily, firstDay, lastDay };
}

export function computeNiceScale(maxValue, targetTicks = 4) {
  if (maxValue === 0) return { max: 10, step: 5, ticks: [0, 5, 10] };
  if (!Number.isFinite(maxValue) || maxValue < 0)
    throw new Error('Scale maximum must be nonnegative and finite.');
  if (!Number.isSafeInteger(targetTicks) || targetTicks < 1)
    throw new Error('Target ticks must be a positive integer.');

  const paddedMax = maxValue * 1.1;
  const minStep = Math.max(1, paddedMax / targetTicks);
  const magnitude = 10 ** Math.floor(Math.log10(minStep));
  const factor = [1, 2, 2.5, 5, 10].find((value) => value * magnitude >= minStep);
  const step = factor * magnitude;
  const intervals = Math.ceil(paddedMax / step);
  const ticks = Array.from({ length: intervals + 1 }, (_, index) => index * step);
  return { max: ticks.at(-1), step, ticks };
}

function formatCoord(x, y) {
  return `${Number(x.toFixed(2))} ${Number(y.toFixed(2))}`;
}

export function buildMonotonePath(coords) {
  if (coords.length === 0) return '';
  const origin = `M ${formatCoord(coords[0].x, coords[0].y)}`;
  if (coords.length === 1) return origin;
  if (coords.length === 2) return `${origin} L ${formatCoord(coords[1].x, coords[1].y)}`;

  const slopes = coords.slice(1).map((right, index) => {
    const left = coords[index];
    if (right.x <= left.x) throw new Error('Curve x coordinates must be strictly increasing.');
    return (right.y - left.y) / (right.x - left.x);
  });
  const tangents = [slopes[0]];
  for (let i = 1; i < slopes.length; i++) {
    const left = slopes[i - 1];
    const right = slopes[i];
    tangents.push(Math.sign(left) === Math.sign(right) ? (left + right) / 2 : 0);
  }
  tangents.push(slopes.at(-1));

  // This conservative Fritsch–Carlson bound also keeps the Bézier control points ordered.
  for (let i = 0; i < slopes.length; i++) {
    const slope = slopes[i];
    if (slope === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }

    const relativeSum = (tangents[i] + tangents[i + 1]) / slope;
    if (relativeSum > 3) {
      tangents[i] *= 3 / relativeSum;
      tangents[i + 1] *= 3 / relativeSum;
    }
  }

  const segments = [origin];
  for (let i = 0; i < slopes.length; i++) {
    const left = coords[i];
    const right = coords[i + 1];
    const run = (right.x - left.x) / 3;
    const control1 = formatCoord(left.x + run, left.y + run * tangents[i]);
    const control2 = formatCoord(right.x - run, right.y - run * tangents[i + 1]);
    segments.push(`C ${control1} ${control2} ${formatCoord(right.x, right.y)}`);
  }
  return segments.join(' ');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const THEMES = {
  light: {
    canvas: '#ffffff',
    ink: '#000000',
    muted: '#666666',
    line: '#dd4528',
    legendBg: '#ffffff',
    legendStroke: '#000000',
  },
  dark: {
    canvas: '#0d1117',
    ink: '#ffffff',
    muted: '#8b949e',
    line: '#f06449',
    legendBg: '#0d1117',
    legendStroke: '#ffffff',
  },
};

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function formatCompact(value) {
  const safe = Math.max(0, Math.round(value));
  if (safe >= 1_000_000) {
    const millions = safe / 1_000_000;
    return `${millions >= 10 ? millions.toFixed(0) : millions.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (safe >= 10_000) {
    const thousands = safe / 1_000;
    return `${thousands >= 100 ? thousands.toFixed(0) : thousands.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return safe.toLocaleString('en-US');
}

function formatAxisTick(value) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(value));
}

function formatDateLabel(day, spanDays) {
  if (spanDays > 180) return day.slice(0, 7);
  const monthIndex = Number(day.slice(5, 7)) - 1;
  const dayNum = day.slice(8, 10);
  return `${MONTHS[monthIndex] ?? day.slice(5, 7)} ${dayNum}`;
}

function buildXAxisTicks(points, plotLeft, plotWidth) {
  if (points.length === 0) return [];
  const minTime = parseDay(points[0].day);
  const maxTime = parseDay(points.at(-1).day);
  const spanMs = Math.max(DAY_MS, maxTime - minTime);
  const spanDays = Math.round(spanMs / DAY_MS);

  const desiredCount = Math.min(6, Math.max(2, spanDays + 1));
  const rawTicks = [];
  for (let i = 0; i < desiredCount; i++) {
    const ratio = desiredCount === 1 ? 0 : i / (desiredCount - 1);
    const snappedDays = Math.round((ratio * spanMs) / DAY_MS);
    const time = Math.min(maxTime, minTime + snappedDays * DAY_MS);
    const day = formatDay(time);
    const x = plotLeft + ((time - minTime) / spanMs) * plotWidth;
    rawTicks.push({
      x,
      label: formatDateLabel(day, spanDays),
      isEdge: i === 0 || i === desiredCount - 1,
    });
  }

  const filtered = [];
  const minGapPx = 76;
  for (let i = 0; i < rawTicks.length; i++) {
    const tick = rawTicks[i];
    const prev = filtered.at(-1);
    if (!prev) {
      filtered.push(tick);
      continue;
    }
    if (tick.isEdge) {
      while (
        filtered.length > 1 &&
        (tick.x - filtered.at(-1).x < minGapPx || filtered.at(-1).label === tick.label)
      ) {
        filtered.pop();
      }
      if (filtered.at(-1).label !== tick.label || filtered.length === 1) {
        filtered.push(tick);
      }
    } else if (tick.x - prev.x >= minGapPx && tick.label !== prev.label) {
      filtered.push(tick);
    }
  }
  return filtered;
}

export function renderDownloadsChartSvg(series, options) {
  const packageName = options?.packageName ?? DEFAULT_PACKAGE;
  const themeName = options?.theme === 'dark' ? 'dark' : 'light';
  const palette = THEMES[themeName];
  const width = Math.max(560, Math.round(options?.width ?? 800));
  const height = Math.max(320, Math.round(options?.height ?? 533));

  const plotLeft = 76;
  const plotRight = width - 34;
  const plotTop = 64;
  const plotBottom = height - 66;
  const plotWidth = Math.max(160, plotRight - plotLeft);
  const plotHeight = Math.max(120, plotBottom - plotTop);

  const safePkg = escapeXml(packageName);
  const totalFormatted = formatCompact(series.total);
  const legendText = series.total > 0 ? `${packageName} (${totalFormatted})` : packageName;
  const legendWidth = Math.min(plotWidth - 24, Math.max(176, Math.round(legendText.length * 8.6 + 38)));
  const legendX = plotLeft + 14;
  const legendY = plotTop + 10;

  const { max: yMax, ticks: yTicks } = computeNiceScale(series.total, 4);
  const yTicksMarkup = yTicks
    .filter((tick) => tick > 0)
    .map((tick) => {
      const y = Number((plotBottom - (tick / yMax) * plotHeight).toFixed(2));
      return [
        `  <line x1="${plotLeft - 6}" y1="${y}" x2="${plotLeft}" y2="${y}" stroke="${palette.ink}" stroke-width="2" filter="url(#xkcdify)"/>`,
        `  <text x="${plotLeft - 12}" y="${Number((y + 5).toFixed(2))}" text-anchor="end" class="hand" fill="${palette.ink}" font-size="14.5">${escapeXml(formatAxisTick(tick))}</text>`,
      ].join('\n');
    })
    .join('\n');

  let lineMarkup = '';
  let xTicksMarkup = '';

  if (series.points.length >= 2) {
    const minTime = parseDay(series.points[0].day);
    const maxTime = parseDay(series.points.at(-1).day);
    const spanMs = Math.max(DAY_MS, maxTime - minTime);

    const coords = series.points.map((point) => {
      const x = plotLeft + ((parseDay(point.day) - minTime) / spanMs) * plotWidth;
      const y = plotBottom - (point.cumulative / yMax) * plotHeight;
      return { x, y };
    });

    const linePath = buildMonotonePath(coords);
    lineMarkup = `  <path d="${linePath}" fill="none" stroke="${palette.line}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" filter="url(#xkcdify)"/>`;

    const xTicks = buildXAxisTicks(series.points, plotLeft, plotWidth);
    xTicksMarkup = xTicks
      .map((tick, index) => {
        const x = Number(tick.x.toFixed(2));
        const anchor = index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle';
        return [
          `  <line x1="${x}" y1="${plotBottom}" x2="${x}" y2="${plotBottom + 6}" stroke="${palette.ink}" stroke-width="2" filter="url(#xkcdify)"/>`,
          `  <text x="${x}" y="${plotBottom + 24}" text-anchor="${anchor}" class="hand" fill="${palette.ink}" font-size="14.5">${escapeXml(tick.label)}</text>`,
        ].join('\n');
      })
      .join('\n');
  } else {
    const centerX = Number((plotLeft + plotWidth / 2).toFixed(2));
    const centerY = Number((plotTop + plotHeight / 2).toFixed(2));
    lineMarkup = `  <text x="${centerX}" y="${centerY}" text-anchor="middle" class="hand" fill="${palette.muted}" font-size="16">Waiting for npm download statistics...</text>`;
  }

  const titleX = Number((width / 2).toFixed(2));
  const yLabelY = Number((plotTop + plotHeight / 2).toFixed(2));
  const xLabelX = Number((plotLeft + plotWidth / 2).toFixed(2));
  const watermark = series.lastDay ? `api.npmjs.org · ${series.lastDay}` : 'api.npmjs.org';

  return (
    [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${safePkg} npm Download History (${escapeXml(totalFormatted)} total)">`,
      '  <defs>',
      `    <filter id="xkcdify" x="-10" y="-10" width="${width + 20}" height="${height + 20}" filterUnits="userSpaceOnUse">`,
      '      <feTurbulence type="fractalNoise" baseFrequency="0.05" result="noise"/>',
      '      <feDisplacementMap in="SourceGraphic" in2="noise" scale="4.5" xChannelSelector="R" yChannelSelector="G"/>',
      '    </filter>',
      '  </defs>',
      '  <style>',
      '    .hand { font-family: "Virgil", "Comic Neue", "Segoe Print", "Chalkboard SE", "Bradley Hand", "Comic Sans MS", cursive, sans-serif; }',
      '  </style>',
      `  <rect x="0" y="0" width="${width}" height="${height}" fill="${palette.canvas}"/>`,
      `  <g transform="translate(${titleX - 114}, 16)">`,
      `    <circle cx="11" cy="11" r="10.5" fill="${palette.line}" filter="url(#xkcdify)"/>`,
      `    <path d="M 11 5.5 L 11 14 M 7.5 11.2 L 11 14.8 L 14.5 11.2 M 7 16.5 L 15 16.5" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`,
      '  </g>',
      `  <text x="${titleX + 12}" y="34" text-anchor="middle" class="hand" fill="${palette.ink}" font-size="22" font-weight="700">Download History</text>`,
      `  <path d="M ${plotLeft} ${plotTop} L ${plotLeft} ${plotBottom} L ${plotRight} ${plotBottom}" fill="none" stroke="${palette.ink}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" filter="url(#xkcdify)"/>`,
      yTicksMarkup,
      xTicksMarkup,
      lineMarkup,
      `  <g transform="translate(${legendX}, ${legendY})">`,
      `    <rect x="0" y="0" width="${legendWidth}" height="34" rx="5" ry="5" fill="${palette.legendBg}" fill-opacity="0.88" stroke="${palette.legendStroke}" stroke-width="2" filter="url(#xkcdify)"/>`,
      `    <rect x="10" y="12" width="10" height="10" rx="2" ry="2" fill="${palette.line}" filter="url(#xkcdify)"/>`,
      `    <text x="27" y="22" class="hand" fill="${palette.ink}" font-size="14.5">${escapeXml(legendText)}</text>`,
      '  </g>',
      `  <text x="${xLabelX}" y="${height - 14}" text-anchor="middle" class="hand" fill="${palette.ink}" font-size="17">Date</text>`,
      `  <text x="${plotLeft}" y="${height - 14}" class="hand" fill="${palette.muted}" font-size="13.5">Last 30 days: ${formatCompact(series.last30d)}</text>`,
      `  <text x="22" y="${yLabelY}" text-anchor="middle" class="hand" fill="${palette.ink}" font-size="17" transform="rotate(-90 22 ${yLabelY})">Cumulative npm Downloads</text>`,
      `  <text x="${plotRight}" y="${height - 14}" text-anchor="end" class="hand" fill="${palette.muted}" font-size="13.5">${escapeXml(watermark)}</text>`,
      '</svg>',
      '',
    ]
      .filter((line) => line !== '')
      .join('\n') + '\n'
  );
}

async function request(path) {
  const url = `https://api.npmjs.org/downloads/${path}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`npm HTTP ${response.status}: ${path}`);
      return await response.json();
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((done) => setTimeout(done, 1000 * 2 ** attempt));
    }
  }
}

// Use npm's published reporting day, not yesterday: missing days can look like zeros.
export async function fetchHistory(get = request, previous = []) {
  const report = await get(`point/last-day/${[...packages.keys()].join(',')}`);
  const cutoff = Math.min(
    ...Array.from(packages, ([name, first]) => {
      const item = report[name];
      if (item === null) return parseDay(first) - DAY_MS;
      if (item?.package !== name) throw new Error(`Missing npm report for ${name}`);
      return parseDay(item.end);
    }),
  );
  const start = parseDay(packages.get('codex-render'));
  if (cutoff < start || (previous.length && cutoff < parseDay(previous.at(-1).day))) {
    throw new Error('Incomplete npm data; keeping the previous chart.');
  }
  // Preserve older reports, but refresh the last month to pick up corrections.
  const history = previous.slice(0, Math.max(0, previous.length - 30));
  const from = start + history.length * DAY_MS;
  const days = Array.from({ length: 1 + (cutoff - from) / DAY_MS }, (_, i) => ({
    day: formatDay(from + i * DAY_MS),
    downloads: 0,
  }));
  for (const [name, first] of packages) {
    const begin = Math.max(parseDay(first), from);
    if (begin > cutoff) continue;
    for (const chunk of buildDateChunks(formatDay(begin), formatDay(cutoff))) {
      const { package: pkg, downloads } = await get(`range/${chunk.start}:${chunk.end}/${name}`);
      const size = 1 + (parseDay(chunk.end) - parseDay(chunk.start)) / DAY_MS;
      if (pkg !== name || !Array.isArray(downloads) || downloads.length !== size) {
        throw new Error(`Incomplete range for ${name}`);
      }
      const offset = (parseDay(chunk.start) - from) / DAY_MS;
      for (const [i, row] of downloads.entries()) {
        const entry = days[offset + i];
        if (row.day !== entry.day || !Number.isSafeInteger(row.downloads) || row.downloads < 0) {
          throw new Error(`Invalid daily count for ${name} on ${entry.day}`);
        }
        entry.downloads += row.downloads;
      }
    }
  }
  return history.concat(days);
}

export function downloadBadge(total) {
  const value = total.toLocaleString('en-US');
  const right = 12 + value.length * 7;
  const width = 92 + right;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="npm downloads: ${value}">
  <title>Project npm downloads: ${value}</title>
  <clipPath id="badge"><rect width="${width}" height="20" rx="3"/></clipPath>
  <g clip-path="url(#badge)"><rect width="92" height="20" fill="#555"/><rect x="92" width="${right}" height="20" fill="#2563eb"/></g>
  <path fill="white" transform="translate(5 6) scale(.9)" d="M0 0h18v7H9v2H5V7H0z M2 2v3h1V3h1v2h1V2z M6 2v5h1V5h3V2z M11 2v3h1V3h1v2h1V3h1v2h1V2z" fill-rule="evenodd"/>
  <g font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle" fill="white">
    <text x="56" y="14">downloads</text><text x="${92 + right / 2}" y="14">${value}</text>
  </g>
</svg>\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2] || 'outputs/charts';
  await mkdir(dir, { recursive: true });
  const cache = join(dir, 'daily.json');
  const previous = await readFile(cache, 'utf8')
    .then(JSON.parse)
    .catch((error) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
  const history = await fetchHistory(request, previous);
  const series = computeCumulativeSeries(history);
  if (!series.total || series.total < computeCumulativeSeries(previous).total) {
    throw new Error('npm total dropped; check the source before replacing the chart.');
  }
  for (const theme of ['light', 'dark']) {
    await writeFile(join(dir, `downloads-${theme}.svg`), renderDownloadsChartSvg(series, { theme }));
  }
  await writeFile(join(dir, 'downloads-badge.svg'), downloadBadge(series.total));
  await writeFile(cache, JSON.stringify(history, null, 2) + '\n');
  console.log(
    `Through ${series.lastDay} UTC: ${series.total} total, ${series.last30d} in the last 30 days.`,
  );
}
