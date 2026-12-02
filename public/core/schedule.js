(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.HLSchedule = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Dates are plain 'YYYY-MM-DD' strings in the person's own calendar (no time zones involved).
  const PRIORITIES = ['low', 'normal', 'high', 'critical'];
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  const parse = s => new Date(String(s).slice(0, 10) + 'T00:00:00Z');
  const valid = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(parse(s));
  function addDays(s, n) { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  function addMonths(s, m) { // Jan 31 + 1 month = Feb 28/29, never March
    const d = parse(s), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + m);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return iso(d);
  }
  const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 864e5); // a - b
  const int = v => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : 0; };
  // The next date after doing (or skipping) something on `from`.
  function advance(task, from) {
    if (!valid(from)) return '';
    if (int(task.intervalDays)) return addDays(from, int(task.intervalDays));
    if (int(task.intervalMonths)) return addMonths(from, int(task.intervalMonths));
    return '';
  }
  function intervalLabel(task) {
    const d = int(task.intervalDays), m = int(task.intervalMonths);
    if (d) return d % 7 === 0 ? (d === 7 ? 'every week' : 'every ' + d / 7 + ' weeks') : d === 1 ? 'every day' : 'every ' + d + ' days';
    if (m) return m === 1 ? 'every month' : m % 12 === 0 ? (m === 12 ? 'every year' : 'every ' + m / 12 + ' years') : 'every ' + m + ' months';
    return 'one-time';
  }
  // Where a task stands today: 'overdue' | 'due' | 'soon' (within the lead time) | null. Snoozed tasks are quiet.
  function stage(task, today, leadDays) {
    if (!valid(task.nextDue)) return null;
    if (valid(task.snoozedUntil) && task.snoozedUntil > today) return null;
    const n = diffDays(task.nextDue, today);
    if (n < 0) return 'overdue';
    if (n === 0) return 'due';
    const lead = task.remindDays !== undefined && task.remindDays !== '' && Number.isFinite(+task.remindDays) ? +task.remindDays : leadDays;
    return n <= lead ? 'soon' : null;
  }
  return { PRIORITIES, addDays, addMonths, diffDays, advance, intervalLabel, stage, valid };
});
