import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDateChunks,
  computeCumulativeSeries,
  fetchHistory,
  downloadBadge,
  renderDownloadsChartSvg,
} from '../scripts/downloads.mjs';

const legacy = 'codex-render';
const current = 'agent-cli-render';
const first = '2026-12-15';
const second = '2026-12-16';
const third = '2026-12-17';
const oldRows = [
  { day: first, downloads: 611 },
  { day: second, downloads: 8 },
  { day: third, downloads: 1 },
];
const newRows = [
  { day: second, downloads: 17 },
  { day: third, downloads: 0 },
];
function source(end, rows = newRows) {
  return (path) => {
    if (path.startsWith('point/last-day/'))
      return {
        [legacy]: { package: legacy, end: third },
        [current]: end ? { package: current, end } : null,
      };
    const [, dates, name] = path.split('/');
    const [start, stop] = dates.split(':');
    assert.equal(start, name === legacy ? first : second);
    return {
      package: name,
      downloads: (name === legacy ? oldRows : rows).filter((row) => row.day <= stop),
    };
  };
}

test('npm daily counts are summed across both package names only up to the common cutoff', async () => {
  assert.deepEqual(await fetchHistory(source(null)), [oldRows[0]]);
  assert.deepEqual(await fetchHistory(source(second)), [oldRows[0], { day: second, downloads: 25 }]);
  const history = await fetchHistory(source(third));
  assert.deepEqual(
    history.map((d) => d.downloads),
    [611, 25, 1],
  );
  assert.deepEqual(await fetchHistory(source(third), history), history);
  await assert.rejects(fetchHistory(source(null), history), /Incomplete npm data/);
});

test('refuse partial, duplicate, or invalid reports rather than undercounting', async () => {
  await assert.rejects(fetchHistory(source(third, [])), /Incomplete range/);
  for (const row of [newRows[0], { day: third, downloads: -1 }, { day: third, downloads: '4' }]) {
    await assert.rejects(fetchHistory(source(third, [newRows[0], row])), /Invalid daily count/);
  }
});

test('long ranges are contiguous and daily refresh preserves archived totals', async () => {
  assert.deepEqual(buildDateChunks('2027-01-01', '2028-01-01'), [
    { start: '2027-01-01', end: '2027-12-31' },
    { start: '2028-01-01', end: '2028-01-01' },
  ]);
  const days = Array.from({ length: 32 }, (_, i) => ({
    day: new Date(Date.parse(first) + i * 86400000).toISOString().slice(0, 10),
    downloads: 1,
  }));
  const history = await fetchHistory((path) => {
    if (path.startsWith('point/'))
      return Object.fromEntries(
        [legacy, current].map((name) => [name, { package: name, end: days.at(-1).day }]),
      );
    assert.ok(path.startsWith(`range/${third}:`));
    return { package: path.split('/').at(-1), downloads: days.slice(2) };
  }, days);
  const stats = computeCumulativeSeries(history);
  assert.equal(stats.total, 62);
  assert.equal(stats.last30d, 60);
});

test('the chart and badge show the same cumulative count, with only the project name', async () => {
  const series = computeCumulativeSeries(await fetchHistory(source(third)));
  assert.match(downloadBadge(series.total), /downloads: 637/);
  for (const theme of ['dark', 'light']) {
    const svg = renderDownloadsChartSvg(series, { theme });
    assert.match(svg, /agent-cli-render \(637\)/);
    assert.match(svg, /2026-12-17/);
    assert.doesNotMatch(svg, /codex-render|NaN|Infinity/);
  }
});
