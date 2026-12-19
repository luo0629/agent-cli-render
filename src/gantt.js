const dayMs = 86400000;
const isoDate = /^\d{4}-\d\d-\d\d$/;
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

function parseDate(value) {
  if (!isoDate.test(value)) return;
  const time = Date.parse(value + 'T00:00:00Z');
  if (Number.isFinite(time) && new Date(time).toISOString().startsWith(value)) return time / dayMs;
}

export function formatDate(day, format) {
  const date = new Date(Math.round(day * dayMs));
  const pad = (n) => String(n).padStart(2, '0');
  const tokens = {
    Y: String(date.getUTCFullYear()).padStart(4, '0'),
    y: pad(date.getUTCFullYear() % 100),
    m: pad(date.getUTCMonth() + 1),
    d: pad(date.getUTCDate()),
    b: months[date.getUTCMonth()],
    H: pad(date.getUTCHours()),
    M: pad(date.getUTCMinutes()),
    '%': '%',
  };
  return format.replace(/%([YymdbHM%])/g, (_, key) => tokens[key]);
}

function duration(value) {
  if (/^\d{1,4}d$/.test(value)) return Number(value.slice(0, -1));
  if (/^\d{1,3}w$/.test(value)) return Number(value.slice(0, -1)) * 7;
  if (/^\d{1,4}h$/.test(value)) return Number(value.slice(0, -1)) / 24;
}

// Count whole hours to avoid rounding across midnight in chains of short tasks.
// An exclusive end may land on a weekend. Only snap it when the next task starts.
function advanceWorkingDays(start, days, isExcluded) {
  let day = Math.floor(start);
  const limit = day + 4000;
  while (day < limit && isExcluded(day)) day++;
  start = Math.max(start, day);
  let hours = Math.round((start - day + days) * 24);
  for (; day < limit; day++) {
    if (isExcluded(day)) continue;
    if (hours <= 24) return { start, end: day + hours / 24 };
    hours -= 24;
  }
}

function parseTask(spec, dates, previousEnd, isExcluded) {
  const fields = spec.split(',').map((s) => s.trim());
  const tags = new Set();
  while (/^(done|active|crit|milestone)$/i.test(fields[0])) tags.add(fields.shift().toLowerCase());
  const milestone = tags.has('milestone');
  let id;
  if (
    fields.length === 3 ||
    (fields.length === 2 && !isoDate.test(fields[0]) && !/^after\s/i.test(fields[0]))
  ) {
    id = fields.shift();
    if (!/^[\w-]+$/.test(id) || dates.has(id)) return;
  }
  if (fields.length < 1 || fields.length > 2) return;
  const last = fields.pop();
  const [from] = fields;
  let start = previousEnd;
  if (from !== undefined) {
    if (/^after\s/i.test(from)) {
      const dependencies = from.split(/\s+/).slice(1);
      if (dependencies.some((key) => !dates.has(key))) return;
      start = Math.max(...dependencies.map((key) => dates.get(key)));
    } else start = parseDate(from);
  }
  if (start === undefined) return;
  const days = duration(last);
  let end = days === undefined ? parseDate(last) : Math.round((start + days) * 24) / 24;
  // Fixed date pairs and explicitly dated zero-length milestones stay on the calendar.
  if (isExcluded && (days > 0 || !isoDate.test(from))) {
    const interval = advanceWorkingDays(start, days ?? 0, isExcluded);
    if (!interval) return;
    start = interval.start;
    if (days !== undefined) end = interval.end;
  }
  if (end === undefined || end > 2932896 || (milestone ? end < start : end <= start)) return;
  if (id) dates.set(id, end);
  return { start, end, milestone, tags };
}

export function parseGantt(src) {
  const lines = src
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('%%'));
  if (!/^gantt$/i.test(lines.shift())) return;
  let title = '',
    axisFormat = '%Y-%m-%d',
    showToday = true;
  const rows = [],
    excludedDays = new Set(),
    holidays = new Set();

  // Calendar directives apply to the entire chart, even when given after a task.
  for (const line of lines) {
    const directive =
      /^(title|section|dateFormat|axisFormat|excludes|todayMarker|weekday)\s+(.+)$/i.exec(line);
    if (!directive) {
      const task = /^([^:]+):(.+)$/.exec(line);
      if (!task) return;
      rows.push({ label: task[1].trim(), spec: task[2] });
    } else {
      const value = directive[2];
      switch (directive[1].toLowerCase()) {
        case 'title':
          title = value;
          break;
        case 'section':
          rows.push({ label: value, section: true });
          break;
        case 'dateformat':
          if (value !== 'YYYY-MM-DD') return;
          break;
        case 'axisformat':
          if (value.length > 24 || /[\x00-\x1f\x7f-\x9f<>&]/.test(value)) return;
          axisFormat = value;
          break;
        case 'weekday':
          if (!weekdays.includes(value.toLowerCase())) return;
          break;
        case 'todaymarker':
          if (!/^(?:on|off|[\w-]+\s*:\s*[\w.#%-]+(?:\s*[,;]\s*[\w-]+\s*:\s*[\w.#%-]+)*)$/i.test(value))
            return;
          showToday = value.toLowerCase() !== 'off';
          break;
        case 'excludes':
          for (const item of value.toLowerCase().split(/[,\s]+/)) {
            if (item === 'weekends') excludedDays.add(6).add(0);
            else if (weekdays.includes(item)) excludedDays.add(weekdays.indexOf(item));
            else {
              const day = parseDate(item);
              if (day === undefined) return;
              holidays.add(day);
            }
          }
          if (excludedDays.size === 7) return;
      }
    }
    if (rows.length > 60) return;
  }

  const dates = new Map();
  const isExcluded =
    excludedDays.size || holidays.size
      ? (day) => holidays.has(day) || excludedDays.has(new Date(day * dayMs).getUTCDay())
      : undefined;
  let previousEnd,
    rangeMin = Infinity,
    rangeMax = -Infinity;
  for (const [i, { label, section, spec }] of rows.entries()) {
    if (section) continue;
    const task = parseTask(spec, dates, previousEnd, isExcluded);
    if (!task) return;
    rows[i] = { label, ...task };
    previousEnd = task.end;
    rangeMin = Math.min(rangeMin, task.start);
    rangeMax = Math.max(rangeMax, task.end);
    if (rangeMax - rangeMin > 3650) return;
  }
  if (previousEnd === undefined) return;
  if (rangeMax === rangeMin) rangeMax++;
  return { title, rows, axisFormat, showToday, rangeMin, rangeMax };
}
