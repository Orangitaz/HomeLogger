'use strict';
// Maintenance section: schedule overview, task page with history, and the reminder settings card.

const PRI_CLS = { critical: 'bad', high: 'warn', normal: '', low: '' };
const taskHistory = t => S.records.filter(r => r.taskId === t.id).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
const isSnoozed = t => !!(t.snoozedUntil && t.snoozedUntil > today());
const addD = (d, n) => HLSchedule.addDays(d, n);

function maintStats() {
  const open = S.tasks.filter(t => t.nextDue);
  const overdue = open.filter(t => days(t.nextDue) < 0 && !isSnoozed(t));
  const soon = open.filter(t => { const n = days(t.nextDue); return n >= 0 && n <= 14 && !isSnoozed(t); });
  const est = open.filter(t => days(t.nextDue) <= 90).reduce((s, t) => s + num(t.estCost), 0);
  const yr = String(new Date().getFullYear());
  const spent = S.records.filter(r => r.type === 'maintenance' && !r.skipped && (r.date || '').startsWith(yr)).reduce((s, r) => s + num(r.cost), 0);
  return { overdue, soon, est, spent };
}

// Filters: each task falls in exactly one of Overdue / Due soon (next 14 days) / Upcoming (later) unless it is snoozed or has no date.
const MFILTERS = [['attention', 'Needs attention'], ['overdue', 'Overdue'], ['soon', 'Due soon'], ['upcoming', 'Upcoming'], ['completed', 'Completed'], ['all', 'All'], ['snoozed', 'Snoozed']];
const taskBucket = t => { if (!t.nextDue || isSnoozed(t)) return ''; const n = days(t.nextDue); return n < 0 ? 'overdue' : n <= 14 ? 'soon' : 'upcoming'; };
const mfMatch = {
  attention: t => ['overdue', 'soon'].includes(taskBucket(t)), overdue: t => taskBucket(t) === 'overdue', soon: t => taskBucket(t) === 'soon',
  upcoming: t => taskBucket(t) === 'upcoming', all: () => true, snoozed: isSnoozed,
};
// Completed work: the history rows you already have (done tasks, repairs, upgrades...). Skipped occurrences are shown as skipped.
function completedFeed() {
  const kind = view.cdone === 'tasks' ? r => !!r.taskId : () => true;
  return S.records.filter(kind).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
}
function feedRow(r) {
  const t = r.taskId && S.tasks.find(x => x.id === r.taskId), ap = r.applianceId && S.appliances.find(x => x.id === r.applianceId), pl = (r.locationIds || []).map(locOf).filter(Boolean)[0];
  const ty = (REC_TYPES[r.type] || '🔧').split(' ')[0];
  const where = [ap && ap.name, pl && pl.name, r.vendor].filter(Boolean).join(' · ');
  return `<div class="row" data-rec="${r.id}"><div class="thumb">${r.skipped ? '⏭️' : ty}</div><div class="grow"><div class="t">${esc(r.skipped ? 'Skipped: ' + (t ? t.title : r.title) : (r.title || (t && t.title) || 'Work'))}</div><div class="s">${esc(fmt(r.date))}${where ? ' · ' + esc(where) : ''}</div></div>${recCost(r) ? `<span class="pill">${money(recCost(r))}</span>` : ''}</div>`;
}
function renderMaintenance() {
  const st = maintStats(), f = MFILTERS.some(x => x[0] === view.filter) ? view.filter : 'attention', g = view.group || 'date', pf = view.pri || '';
  const count = k => k === 'completed' ? S.records.length : S.tasks.filter(mfMatch[k]).length;
  const chip = (attr, v, cur, label, n) => `<span class="chip ${cur === v ? 'on' : ''}" data-m${attr}="${v}" role="button" tabindex="0">${label}${n === undefined ? '' : ' · ' + n}</span>`;
  const top = `<div class="two" id="mStats"><div><div class="small">Overdue</div><div class="big2">${st.overdue.length}</div></div><div><div class="small">Due in 14 days</div><div class="big2">${st.soon.length}</div></div>
    <div><div class="small">Est. cost, next 90 days</div><div class="big2">${money(st.est)}</div></div><div><div class="small">Maintenance spend this year</div><div class="big2">${money(st.spent)}</div></div></div>
    <div class="chips" id="mFilter">${MFILTERS.map(([k, l]) => chip('f', k, f, l, count(k))).join('')}</div>`;
  if (f === 'completed') {
    const feed = completedFeed(), months = [];
    for (const r of feed) { const k = r.date ? new Date(r.date + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'No date'; let o = months.find(x => x[0] === k); if (!o) months.push(o = [k, []]); o[1].push(r); }
    return top + `<div class="chips"><span class="small">Show</span>${chip('c', 'all', view.cdone || 'all', 'All work')}${chip('c', 'tasks', view.cdone || 'all', 'Recurring tasks only')}</div>`
      + (months.length ? months.map(([k, rs]) => `<h2>${esc(k)}</h2><div class="card">${rs.map(feedRow).join('')}</div>`).join('') : '<div class="empty">No completed work yet. When you mark a task done or log work, it appears here, newest first.</div>');
  }
  let list = S.tasks.filter(mfMatch[f]);
  if (pf) list = list.filter(t => (t.priority || 'normal') === pf);
  list.sort((a, b) => (a.nextDue || '9999').localeCompare(b.nextDue || '9999') || HLSchedule.PRIORITIES.indexOf(b.priority || 'normal') - HLSchedule.PRIORITIES.indexOf(a.priority || 'normal'));
  const groupKey = t => {
    if (g === 'place') { const l = (t.locationIds || []).map(locOf).filter(Boolean)[0]; return l ? l.name : 'No place'; }
    if (g === 'appliance') { const x = S.appliances.find(a => a.id === t.applianceId); return x ? x.name : 'Not tied to an appliance or system'; }
    if (!t.nextDue) return 'No date';
    const n = days(t.nextDue); return n < 0 ? 'Overdue' : new Date(t.nextDue + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  };
  const groups = []; for (const t of list) { const k = groupKey(t); let o = groups.find(x => x[0] === k); if (!o) groups.push(o = [k, []]); o[1].push(t); }
  if (g !== 'date') groups.sort((a, b) => a[0].localeCompare(b[0]));
  const empty = { attention: 'Nothing needs attention right now.', overdue: 'Nothing is overdue.', soon: 'Nothing is due in the next 14 days.', upcoming: 'Nothing scheduled further out.', snoozed: 'No snoozed tasks.', all: 'No tasks yet. Add one with the + button.' }[f];
  return top + `<div class="chips">${chip('p', '', pf, 'Any priority')}${HLSchedule.PRIORITIES.slice().reverse().map(p => chip('p', p, pf, p[0].toUpperCase() + p.slice(1))).join('')}</div>
    <div class="chips"><span class="small">Group by</span>${chip('g', 'date', g, 'Date')}${chip('g', 'place', g, 'Place')}${chip('g', 'appliance', g, 'Appliance or system')}</div>
    ${groups.length ? groups.map(([k, ts]) => `<h2>${esc(k)}</h2><div class="card">${ts.map(t => taskRow(t, true)).join('')}</div>`).join('') : '<div class="empty">' + empty + '</div>'}`;
}

// Plain-language reminder status for one task. Uses the same lead-time rule as the reminder engine (core/schedule.js).
function reminderStatus(t) {
  if (!t.nextDue) return 'None (no due date)';
  if (isSnoozed(t)) return 'Quiet until ' + fmt(t.snoozedUntil);
  const own = t.remindDays !== undefined && t.remindDays !== '' && Number.isFinite(+t.remindDays) ? +t.remindDays : null;
  let lead, channel;
  if (LOCAL) { const c = notifyCfg(); lead = own === null ? +c.lead || 0 : own; channel = NOTIFY() ? (c.on ? 'phone notification' : '') : ''; }
  else {
    const s = S.settings || {}, r = s.reminders || {}, ha = s.ha || {};
    lead = own === null ? (Number.isInteger(r.leadDays) ? r.leadDays : 7) : own;
    channel = (r.ntfy && r.ntfy.topic) || s.webhookSet || (ha.configured && ha.notify) ? 'reminder message' : '';
  }
  if (!channel) return 'Not sent: reminders are off or not set up (More › Reminders)';
  const when = HLSchedule.addDays(t.nextDue, -lead);
  return days(when) <= 0 ? 'Active: ' + channel + ' ' + (lead ? lead + ' days ahead' : 'on the due date') : 'Starts ' + fmt(when) + (lead ? ' (' + lead + ' days ahead)' : ' (on the due date)');
}
function renderTask() {
  const t = S.tasks.find(x => x.id === view.id);
  if (!t) return '<div class="empty">This task no longer exists.</div>';
  const di = dueInfo(t.nextDue), ap = S.appliances.find(x => x.id === t.applianceId), h = taskHistory(t), done = h.filter(r => !r.skipped);
  const total = done.reduce((s, r) => s + num(r.cost), 0), costed = done.filter(r => num(r.cost) > 0);
  const row = (k, v) => v ? `<div class="kv"><span>${k}</span><b>${v}</b></div>` : '';
  return `<div class="card"><div class="two"><div><span class="pill ${di.cls}">${esc(di.txt)}</span> ${isSnoozed(t) ? '<span class="pill">snoozed to ' + fmt(t.snoozedUntil) + '</span>' : ''}</div></div>
    ${row('Repeats', esc(HLSchedule.intervalLabel(t)))}${row('Next due', t.nextDue ? fmt(t.nextDue) : '')}${row('Last done', t.lastDone ? fmt(t.lastDone) : '')}
    ${row('Priority', `<span class="pill ${PRI_CLS[t.priority || 'normal']}">${esc(t.priority || 'normal')}</span>`)}
    ${row('Estimated cost', num(t.estCost) ? money(t.estCost) : '')}${row('Reminder', esc(reminderStatus(t)))}${row('Vendor', esc(t.vendor || ''))}
    ${ap ? row('Appliance or system', `<a href="${hashOf({ name: 'equipment', id: ap.id })}" data-eq-link="${ap.id}">${esc(ap.name)}</a>`) : ''}
    ${(t.locationIds || []).length ? row('Place', (t.locationIds || []).map(locOf).filter(Boolean).map(l => `<a href="${hashOf({ name: 'location', id: l.id })}">${esc(l.name)}</a>`).join(', ')) : ''}
    ${t.notes ? `<p style="white-space:pre-wrap">${esc(t.notes)}</p>` : ''}
    <div class="actions"><button class="btn" id="tkDone">Done</button><button class="btn sec" id="tkSkip">Skip this time</button><button class="btn sec" id="tkSnooze">Snooze</button><button class="btn sec" id="tkEdit">Edit</button></div></div>
    <h2>History · ${done.length} done${total ? ' · ' + money(total) + ' total' + (costed.length ? ' · avg ' + money(total / costed.length) : '') : ''}</h2>
    <div class="card" id="tkHist">${h.length ? h.map(r => `<div class="row" data-rec="${r.id}"><div class="grow"><div class="t">${esc(r.skipped ? 'Skipped' : 'Done')} · ${esc(fmt(r.date))}</div><div class="s">${esc([r.vendor, r.notes].filter(Boolean).join(' · '))}</div></div>${num(r.cost) ? `<span class="pill">${money(r.cost)}</span>` : ''}</div>`).join('') : '<div class="small">Nothing yet. Each time you mark it done, an entry is added here and kept.</div>'}</div>`;
}

function snoozeSheet(t) {
  const opts = [['Tomorrow', 1], ['In 3 days', 3], ['In a week', 7], ['In 2 weeks', 14], ['In a month', 30]];
  sheet(`<h3>Snooze: ${esc(t.title)}</h3><p class="small">Quiets reminders and the dashboard. The due date stays the same.</p>
    <div class="more-grid">${opts.map(([l, n]) => `<button data-sn="${n}">${l}</button>`).join('')}</div>
    <label>Or pick a date</label><input type="date" name="sdate" min="${addD(today(), 1)}">
    <div class="actions">${isSnoozed(t) ? '<button class="btn sec" id="unsn">Clear snooze</button>' : ''}<button class="btn sec" id="cancel">Cancel</button><button class="btn" id="ok">Snooze</button></div>`,
  el => {
    const set = async v => { await api('PUT', '/api/tasks/' + t.id, { snoozedUntil: v }); el.close(); await load(); render(); toast(v ? 'Snoozed' : 'Snooze cleared'); };
    el.querySelectorAll('[data-sn]').forEach(b => b.onclick = () => set(addD(today(), +b.dataset.sn)));
    el.querySelector('#cancel').onclick = el.close;
    el.querySelector('#ok').onclick = () => { const v = val(el, 'sdate'); if (!v) return toast('Pick a date'); set(v); };
    if (el.querySelector('#unsn')) el.querySelector('#unsn').onclick = () => set('');
  });
}

document.addEventListener('click', async e => {
  const q = s => e.target.closest(s); let el;
  if (view.name === 'maintenance') {
    if ((el = q('[data-mf]'))) { view.filter = el.dataset.mf; return render(); }
    if ((el = q('[data-mp]'))) { view.pri = el.dataset.mp; return render(); }
    if ((el = q('[data-mg]'))) { view.group = el.dataset.mg; return render(); }
    if ((el = q('[data-mc]'))) { view.cdone = el.dataset.mc; return render(); }
  }
  if (view.name === 'task') {
    const t = S.tasks.find(x => x.id === view.id); if (!t) return;
    if (q('#tkDone')) return doneForm(t);
    if (q('#tkEdit')) return taskForm(t.areaId, t);
    if (q('#tkSnooze')) return snoozeSheet(t);
    if (q('#tkSkip')) {
      if (!confirm('Skip this time? The next due date moves forward and "Skipped" is noted in the history.')) return;
      await api('POST', '/api/tasks/' + t.id + '/skip', {}); await load(); render(); return toast('Skipped');
    }
    if ((el = q('[data-eq-link]'))) { e.preventDefault(); return go({ name: 'equipment', id: el.dataset.eqLink }); }
  }
});

// ----- Reminders (server only; the phone app has its own, see notify.js) -----
function remindersCard() {
  if (LOCAL && typeof NOTIFY === 'function' && NOTIFY()) return '';
  if (LOCAL) return '<h2>Reminders</h2><div class="card"><p class="small" style="margin:0">Reminders are sent by your HomeLogger server (ntfy or a webhook). This version of the app cannot show notifications itself; open the Maintenance section to see what is due.</p></div>';
  const r = S.settings.reminders || {}, n = r.ntfy || {};
  return `<h2>Reminders</h2><div class="card" id="remCard"><p class="small" style="margin-top:0">One message a day with what is coming up, due or overdue (overdue repeats weekly), plus documents and warranties ending within 30 and 7 days. Secrets are stored on the server and never shown again.</p>
    <label>ntfy server</label><input id="rnServer" placeholder="https://ntfy.sh" value="${esc(n.server || '')}" autocapitalize="off">
    <label>ntfy topic</label><input id="rnTopic" placeholder="my-home-reminders" value="${esc(n.topic || '')}" autocapitalize="off">
    <label>ntfy access token ${n.tokenSet ? '(saved, leave blank to keep)' : '(optional)'}</label><input id="rnToken" aria-label="ntfy access token" type="password" autocomplete="off">
    <label>Webhook ${S.settings.webhookSet ? '(saved, leave blank to keep)' : '(Home Assistant, etc.)'}</label><input id="hook" placeholder="https://…" autocomplete="off">
    <div class="two"><div style="flex:1"><label>Default lead time (days)</label><input id="rnLead" aria-label="Default lead time in days" type="number" min="0" max="60" value="${r.leadDays === undefined ? 7 : r.leadDays}"></div>
    <div style="flex:1"><label>Send after (hour, 0–23)</label><input id="rnHour" aria-label="Send after hour" type="number" min="0" max="23" value="${r.hour === undefined ? 8 : r.hour}"></div></div>
    <div class="actions"><button class="btn" id="rnSave">Save</button><button class="btn sec" id="rnTest">Send test</button><button class="btn sec" id="rnPreview">Preview</button>${S.settings.webhookSet ? '<button class="btn sec" id="rnClearHook">Remove webhook</button>' : ''}${n.tokenSet ? '<button class="btn sec" id="rnClearTok">Remove token</button>' : ''}</div>
    <div class="small" id="rnOut" style="margin-top:8px;white-space:pre-wrap"></div></div>`;
}
function mountReminders() {
  const c = $('#remCard'); if (!c) return;
  const out = t => { $('#rnOut').textContent = t; };
  const body = extra => Object.assign({ reminders: { leadDays: $('#rnLead').value, hour: $('#rnHour').value, ntfy: { server: $('#rnServer').value.trim(), topic: $('#rnTopic').value.trim(), token: $('#rnToken').value.trim() } } }, $('#hook').value.trim() ? { webhook: $('#hook').value.trim() } : {}, extra || {});
  const save = async extra => { try { await api('PUT', '/api/settings', body(extra)); await load(); return true; } catch (err) { out('Could not save: ' + err.message); return false; } };
  $('#rnSave').onclick = async () => { if (await save()) { render(); toast('Saved'); } };
  $('#rnTest').onclick = async () => { if (!(await save())) return; const r = await api('POST', '/api/reminders/test', {}); out(!r.configured ? 'Set an ntfy topic or a webhook first.' : r.failed ? 'Sent ' + r.sent + ', failed ' + r.failed + '. Check the server log.' : 'Test sent.'); };
  $('#rnPreview').onclick = async () => { const r = await api('GET', '/api/reminders/preview'); out(r.lines.length ? r.lines.join('\n') : 'Nothing to remind about right now.'); };
  if ($('#rnClearHook')) $('#rnClearHook').onclick = async () => { await save({ clearWebhook: true }); render(); };
  if ($('#rnClearTok')) $('#rnClearTok').onclick = async () => { await api('PUT', '/api/settings', { reminders: { leadDays: $('#rnLead').value, hour: $('#rnHour').value, ntfy: { server: $('#rnServer').value.trim(), topic: $('#rnTopic').value.trim(), clearToken: true } } }); await load(); render(); };
}

// Filter chips are keyboard-operable.
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.chip[role=button]')) { e.preventDefault(); e.target.click(); } });
