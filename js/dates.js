// Date helpers. Due dates are local calendar days stored as 'YYYY-MM-DD'.

export function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const todayStr = () => toDateStr(new Date());

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

// Add months, clamping to the last day of the target month (Jan 31 + 1 month = Feb 28/29).
export function addMonths(s, n) {
  const d = parseDate(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toDateStr(d);
}

export function daysBetween(a, b) {
  return Math.round((parseDate(b) - parseDate(a)) / 86400000);
}

// Next occurrence for a recurrence rule {freq, interval}.
export function nextOccurrence(s, rule) {
  const n = Math.max(1, Number(rule.interval) || 1);
  switch (rule.freq) {
    case 'daily': return addDays(s, n);
    case 'weekdays': {
      let d = addDays(s, 1);
      while ([0, 6].includes(parseDate(d).getDay())) d = addDays(d, 1);
      return d;
    }
    case 'weekly': return addDays(s, 7 * n);
    case 'monthly': return addMonths(s, n);
    case 'yearly': return addMonths(s, 12 * n);
    default: return addDays(s, n);
  }
}

export function recurrenceLabel(rule) {
  if (!rule) return '';
  const n = Math.max(1, Number(rule.interval) || 1);
  if (rule.freq === 'weekdays') return 'Weekdays';
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[rule.freq];
  return n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
}

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const SHORT = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const LONG_Y = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

// Human label for a due date relative to today.
export function dueLabel(s) {
  const t = todayStr();
  const diff = daysBetween(t, s);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return WEEKDAY.format(parseDate(s));
  if (parseDate(s).getFullYear() !== new Date().getFullYear()) return LONG_Y.format(parseDate(s));
  return SHORT.format(parseDate(s));
}

// "in 3 months" style hint for far-off tasks.
export function distanceLabel(s) {
  const diff = daysBetween(todayStr(), s);
  if (diff < 0) return `${-diff} day${diff === -1 ? '' : 's'} overdue`;
  if (diff < 14) return '';
  if (diff < 60) return `in ${Math.round(diff / 7)} weeks`;
  if (diff < 365) return `in ${Math.round(diff / 30.4)} months`;
  const y = (diff / 365).toFixed(1).replace(/\.0$/, '');
  return `in ${y} year${y === '1' ? '' : 's'}`;
}

export function formatReminder(iso) {
  const d = new Date(iso);
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(d);
}

// Value for <input type="datetime-local"> from an ISO timestamp, and back.
export function isoToLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${toDateStr(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export const localInputToIso = (v) => (v ? new Date(v).toISOString() : null);

// Group label for the Planned view: Overdue, Today, Tomorrow, This week, Next week,
// Later this month, then one group per month (with year once it is not this year).
export function plannedGroup(s) {
  const t = todayStr();
  const diff = daysBetween(t, s);
  if (diff < 0) return { key: '0', label: 'Overdue' };
  if (diff === 0) return { key: '1', label: 'Today' };
  if (diff === 1) return { key: '2', label: 'Tomorrow' };
  const now = parseDate(t);
  const dow = (now.getDay() + 6) % 7; // Monday = 0
  const toEndOfWeek = 6 - dow;
  if (diff <= toEndOfWeek) return { key: '3', label: 'Later this week' };
  if (diff <= toEndOfWeek + 7) return { key: '4', label: 'Next week' };
  const d = parseDate(s);
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
    return { key: '5', label: 'Later this month' };
  }
  const sameYear = d.getFullYear() === now.getFullYear();
  const label = new Intl.DateTimeFormat(undefined, sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' }).format(d);
  return { key: `6-${s.slice(0, 7)}`, label };
}
