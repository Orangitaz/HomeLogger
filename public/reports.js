'use strict';
// Reports hub: each report is a clean, printable page (Print / Save as PDF) and, where it is a table, a spreadsheet (CSV) too.
// They read the same data as the rest of the app, so numbers always agree with the Expenses, Maintenance and Equipment screens.

const REPORTS = [
  ['binder', '📘', 'Home binder', 'Everything in one document: home info, systems, schedules, work history, projects, documents. Good for a new owner or an inspector.'],
  ['maintenance', '🔧', 'Maintenance summary', 'What got done, what it cost, what is overdue and coming up.'],
  ['costs', '💵', 'Cost summary', 'Spending by type, place, appliance, project and vendor, with every entry listed.'],
  ['register', '🔌', 'Appliance & systems register', 'Every appliance and system with model, serial, age, warranty and who services it.'],
  ['insurance', '🛡️', 'Insurance inventory', 'Belongings by room with values, photos and receipts noted.'],
  ['projects', '🏗️', 'Project budgets', 'Planned vs. actual for every project.'],
  ['directory', '📇', 'Contacts directory', 'Everyone you call, with phone numbers and what they do.'],
];

function renderReportHub() {
  return '<p class="small" style="margin-top:0">Pick a report. Each one can be printed or saved as a PDF; tables can also be saved as spreadsheets.</p>'
    + REPORTS.map(([k, i, t, d]) => `<div class="row" data-rpk="${k}"><div class="thumb">${i}</div><div class="grow"><div class="t">${esc(t)}</div><div class="s">${esc(d)}</div></div></div>`).join('');
}
const repYears = () => [...new Set(S.records.filter(r => r.date).map(r => r.date.slice(0, 4)))].sort().reverse();
function repShell(title, sub, controls, body, csvId) {
  return `<div class="noprint"><div class="card"><a href="#" id="rpBack">‹ All reports</a>${controls ? '<div style="margin-top:8px">' + controls + '</div>' : ''}
    <div class="actions" style="margin-bottom:0"><button class="btn" id="printRep">🖨️ Print / Save as PDF</button>${csvId ? `<button class="btn sec" id="${csvId}">⬇️ Spreadsheet (CSV)</button>` : ''}</div></div></div>
    <div class="rep"><h1>${esc(title)}</h1><div class="small">${esc(sub)}${sub ? ' · ' : ''}Prepared ${esc(fmt(today()))}</div>${body}</div>`;
}
const repYearSel = (cur, id) => `<label style="margin-top:0">Period</label><select id="${id || 'rpYear'}">${[...repYears().map(y => [y, y]), ['all', 'All time']].map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
const repYear = o => (o.year && (o.year === 'all' || repYears().includes(o.year)) ? o.year : repYears().includes(String(new Date().getFullYear())) ? String(new Date().getFullYear()) : repYears()[0] || 'all');
const inYear = (d, y) => y === 'all' || String(d || '').startsWith(y);
const itemName = r => { const a = r.applianceId && S.appliances.find(x => x.id === r.applianceId); return a ? a.name : ''; };
const placeName = r => { const l = (r.locationIds || [])[0]; return l && locOf(l) ? locOf(l).name : ''; };

function reportMaintenance(o) {
  const y = repYear(o), recs = S.records.filter(r => (r.type || 'maintenance') === 'maintenance' && inYear(r.date, y));
  const done = recs.filter(r => !r.skipped), skipped = recs.filter(r => r.skipped), spent = done.reduce((s, r) => s + recCost(r), 0);
  const open = S.tasks.filter(t => t.nextDue).sort((a, b) => a.nextDue.localeCompare(b.nextDue));
  const overdue = open.filter(t => days(t.nextDue) < 0), upcoming = open.filter(t => days(t.nextDue) >= 0 && days(t.nextDue) <= 90);
  const by = {}; for (const r of done) { const k = itemName(r) || placeName(r) || 'General'; (by[k] = by[k] || { n: 0, c: 0, last: '' }); by[k].n++; by[k].c += recCost(r); if (r.date > by[k].last) by[k].last = r.date; }
  const taskLine = t => `<tr><td><b>${esc(t.title)}</b>${t.priority === 'high' || t.priority === 'critical' ? ' <span class="small">(' + esc(t.priority) + ')</span>' : ''}</td><td>${esc(((t.applianceId && (S.appliances.find(a => a.id === t.applianceId) || {}).name) || ''))}</td><td class="nw">${fmt(t.nextDue)}</td><td class="nw">${esc(HLSchedule.intervalLabel(t))}</td></tr>`;
  let h = `<div class="two" style="margin:10px 0"><div><b id="rpDone">${done.length}</b> completed</div><div><b>${skipped.length}</b> skipped</div><div><b>${money(spent)}</b> spent</div><div><b id="rpOver">${overdue.length}</b> overdue</div></div>`;
  h += '<h2>Overdue</h2>' + (overdue.length ? `<table><tr><th>Task</th><th>Item</th><th>Was due</th><th>Repeats</th></tr>${overdue.map(taskLine).join('')}</table>` : '<div class="small">Nothing overdue.</div>');
  h += '<h2>Coming up (90 days)</h2>' + (upcoming.length ? `<table><tr><th>Task</th><th>Item</th><th>Due</th><th>Repeats</th></tr>${upcoming.map(taskLine).join('')}</table>` : '<div class="small">Nothing scheduled.</div>');
  const keys = Object.keys(by).sort((a, b) => by[b].c - by[a].c);
  h += '<h2>By appliance or place</h2>' + (keys.length ? `<table><tr><th>Name</th><th class="r">Jobs</th><th class="r">Cost</th><th>Last done</th></tr>${keys.map(k => `<tr><td><b>${esc(k)}</b></td><td class="r">${by[k].n}</td><td class="r">${money(by[k].c)}</td><td class="nw">${fmt(by[k].last)}</td></tr>`).join('')}</table>` : '<div class="small">No maintenance logged in this period.</div>');
  h += '<h2>Everything done</h2>' + (done.length ? `<table><tr><th>Date</th><th>Work</th><th>Who</th><th class="r">Cost</th></tr>${done.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map(r => `<tr><td class="nw">${fmt(r.date)}</td><td><b>${esc(r.title)}</b>${itemName(r) ? '<br><span class="small">' + esc(itemName(r)) + '</span>' : ''}</td><td>${esc(r.vendor || '')}</td><td class="r">${recCost(r) ? money(recCost(r)) : ''}</td></tr>`).join('')}</table>` : '<div class="small">Nothing.</div>');
  return { html: repShell('Maintenance summary', y === 'all' ? 'All time' : y, repYearSel(y), h, 'rpCsv'), csv: () => csvOf([['Date', 'Work', 'Appliance / system', 'Place', 'Vendor', 'Cost', 'Skipped']].concat(recs.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map(r => [r.date, r.title, itemName(r), placeName(r), r.vendor || '', recCost(r) ? recCost(r).toFixed(2) : '', r.skipped ? 'yes' : '']))), name: 'maintenance-' + y };
}
function reportCosts(o) {
  const y = repYear(o), rows = expRows(y, 'all'), total = rows.reduce((s, r) => s + recCost(r), 0), g = expGroups(rows);
  const tbl = (title, list) => `<h2>${title}</h2><table>${list.map(([n, v]) => `<tr><td>${esc(n)}</td><td class="r">${money(v)}</td><td class="r">${total ? Math.round(100 * v / total) : 0}%</td></tr>`).join('')}</table>`;
  let h = `<div class="two" style="margin:10px 0"><div><b id="rpTotal">${money(total)}</b> total</div><div><b>${rows.length}</b> entries</div><div><b>${rows.length ? money(total / rows.length) : '—'}</b> average</div></div>`;
  if (rows.length) h += tbl('By type', g.type) + tbl('By place', g.place) + tbl('By appliance or system', g.item) + tbl('By project', g.project) + tbl('By vendor', g.vendor)
    + `<h2>Every entry</h2><table><tr><th>Date</th><th>Type</th><th>What</th><th>Vendor</th><th class="r">Cost</th></tr>${rows.map(r => `<tr><td class="nw">${fmt(r.date)}</td><td>${esc(REC_TYPES[r.type || 'maintenance'] || r.type)}</td><td>${esc(r.title)}</td><td>${esc(r.vendor || '')}</td><td class="r">${money(recCost(r))}</td></tr>`).join('')}</table>`;
  else h += '<div class="small">No costs recorded in this period.</div>';
  return { html: repShell('Cost summary', y === 'all' ? 'All time' : y, repYearSel(y), h, 'rpCsv'), csv: () => expensesCsv(rows), name: 'costs-' + y, rawCsv: true };
}
function reportRegister() {
  const list = S.appliances.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const yrs = x => { if (!x.purchaseDate) return ''; const n = (Date.now() - new Date(x.purchaseDate + 'T12:00:00')) / 31557600000; return n < 1 ? 'under 1 yr' : Math.floor(n) + ' yr'; };
  const who = x => { const c = x.contactId && conOf(x.contactId); return c ? conLabel(c) + (c.phone ? ' ' + c.phone : '') : ''; };
  const place = x => (typeof locNames === 'function' && (x.locationIds || []).length ? locNames(x.locationIds).join(', ') : '');
  const typ = x => (typeof catOf === 'function' && catOf(x) ? (APPL_CATS[catOf(x)] || {}).label || catOf(x) : '');
  const w = x => { const i = warrantyInfo(x); return i ? i.txt : ''; };
  const h = `<div class="two" style="margin:10px 0"><div><b>${list.length}</b> items</div><div><b>${list.filter(x => x.state === 'retired').length}</b> retired</div></div>` + (list.length ? `<table><tr><th>Name</th><th>Model / serial</th><th>Where</th><th>Age</th><th>Warranty</th><th>Serviced by</th></tr>${list.map(x => `<tr><td><b>${esc(x.name)}</b>${x.state === 'retired' ? ' <span class="small">(retired)</span>' : ''}<br><span class="small">${esc(typ(x))}</span></td><td>${esc([x.brand, x.model && 'Model ' + x.model, x.serial && 'S/N ' + x.serial].filter(Boolean).join(' · '))}</td><td>${esc(place(x))}</td><td class="nw">${esc(yrs(x))}</td><td class="nw">${esc(w(x))}</td><td>${esc(who(x))}</td></tr>`).join('')}</table>` : '<div class="small">Nothing listed yet.</div>');
  return { html: repShell('Appliance & systems register', '', '', h, 'rpCsv'), csv: () => csvOf([['Name', 'Type', 'Brand', 'Model', 'Serial', 'Where', 'Bought', 'Warranty ends', 'Retired', 'Serviced by']].concat(list.map(x => [x.name, typ(x), x.brand || '', x.model || '', x.serial || '', place(x), x.purchaseDate || '', x.warrantyEnd || '', x.state === 'retired' ? 'yes' : '', who(x)]))), name: 'appliances' };
}
function reportInsurance(o) {
  const body = reportInventory({ costs: true, photos: o.photos !== false });
  const ctl = `<label class="pick"><input type="checkbox" id="rpPhotos" ${o.photos !== false ? 'checked' : ''}><span>Include photos</span></label>`;
  return { html: repShell('Insurance inventory', '', ctl, body, 'rpCsv'), csv: () => belongingsCsv(), name: 'inventory', rawCsv: true };
}
function reportProjects() {
  const list = S.projects.slice().sort((a, b) => String(a.title).localeCompare(String(b.title)));
  const rows = list.map(p => { const budget = projBudget(p), spent = projSpent(p); return { p, budget, spent, left: budget ? budget - spent : null }; });
  const tb = rows.reduce((s, r) => s + r.budget, 0), ts = rows.reduce((s, r) => s + r.spent, 0);
  const h = `<div class="two" style="margin:10px 0"><div><b>${list.length}</b> projects</div><div><b>${money(tb)}</b> budgeted</div><div><b id="rpSpent">${money(ts)}</b> spent</div></div>` + (list.length ? `<table><tr><th>Project</th><th>Status</th><th class="r">Budget</th><th class="r">Spent</th><th class="r">Left</th></tr>${rows.map(r => `<tr><td><b>${esc(r.p.title)}</b>${r.p.contactId && conOf(r.p.contactId) ? '<br><span class="small">' + esc(conOf(r.p.contactId).name) + '</span>' : ''}</td><td>${esc(PSTATUS[r.p.status || 'planned'])}</td><td class="r">${r.budget ? money(r.budget) : ''}</td><td class="r">${money(r.spent)}</td><td class="r"${r.left !== null && r.left < 0 ? ' style="font-weight:700"' : ''}>${r.left === null ? '' : (r.left < 0 ? '−' : '') + money(Math.abs(r.left))}</td></tr>`).join('')}</table>` : '<div class="small">No projects yet.</div>');
  return { html: repShell('Project budgets', '', '', h, 'rpCsv'), csv: () => csvOf([['Project', 'Status', 'Budget', 'Spent', 'Left']].concat(rows.map(r => [r.p.title, PSTATUS[r.p.status || 'planned'], r.budget || '', r.spent.toFixed(2), r.left === null ? '' : r.left.toFixed(2)]))), name: 'projects' };
}
function reportDirectory() {
  const list = S.contacts.slice().sort((a, b) => String(a.trade || '~').localeCompare(String(b.trade || '~')) || String(a.name).localeCompare(String(b.name)));
  const h = list.length ? `<table><tr><th>Name</th><th>Does</th><th>Phone</th><th>Email / address</th></tr>${list.map(c => `<tr><td><b>${esc(conLabel(c))}</b>${c.favorite ? ' ⭐' : ''}</td><td>${esc(c.trade || '')}</td><td class="nw">${esc([c.phone, c.phone2].filter(Boolean).join(', '))}</td><td>${esc([c.email, c.address].filter(Boolean).join(' · '))}</td></tr>`).join('')}</table>` : '<div class="small">No contacts yet.</div>';
  return { html: repShell('Contacts directory', '', '', h, 'rpCsv'), csv: () => csvOf([['Name', 'Company', 'Trade', 'Phone', 'Other phone', 'Email', 'Address', 'Website', 'Account #', 'Notes']].concat(list.map(c => [c.name, c.company, c.trade, c.phone, c.phone2, c.email, c.address, c.website, c.accountNo, c.notes]))), name: 'contacts' };
}
const csvOf = rows => rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const REPORT_FNS = { maintenance: reportMaintenance, costs: reportCosts, register: reportRegister, insurance: reportInsurance, projects: reportProjects, directory: reportDirectory };
let repCsv = null;
function renderReportKind(o) {
  const f = REPORT_FNS[o.kind]; if (!f) return renderReportHub();
  const r = f(o); repCsv = r; return r.html;
}

document.addEventListener('click', e => {
  if (view.name !== 'report') return;
  const t = e.target.closest('[data-rpk]');
  if (t) { view.rep = t.dataset.rpk === 'binder' ? { kind: 'binder', area: '', photos: true, costs: true, inv: false } : { kind: t.dataset.rpk }; return render(); }
  if (e.target.closest('#rpBack')) { e.preventDefault(); view.rep = null; return render(); }
  if (e.target.closest('#rpCsv') && repCsv) saveTextFile('homelogger-' + repCsv.name + '.csv', 'text/csv', repCsv.csv());
});
document.addEventListener('change', e => {
  if (view.name !== 'report' || !view.rep) return;
  if (e.target.id === 'rpYear') { view.rep.year = e.target.value; render(); }
  if (e.target.id === 'rpPhotos') { view.rep.photos = e.target.checked; render(); }
});

// ---- Settings: Security & activity (server mode only) ----
const AUDIT_WORDS = { 'backup.full': 'Full backup made', 'backup.failed': 'Backup failed', 'files.quarantined': 'Unused files set aside', 'auth.fail': 'Wrong password tried', 'auth.lockout': 'Sign-in locked after wrong passwords', 'restore': 'Data restored from a backup', 'delete': 'Something deleted', 'migration': 'Data upgraded', 'startup': 'Server started', 'ha.test': 'Home Assistant tested', 'reminders.sent': 'Reminders sent', 'reminders.test': 'Test reminder sent', 'settings.update': 'Settings changed' };
function securityCardHtml() {
  if (LOCAL) return '';
  return `<h2>Security &amp; activity</h2><div class="card" id="secCard"><div class="small" id="secBody">Loading…</div>
    <div class="actions"><button class="btn sec" id="secCheck">Check my data</button></div><div class="small" id="secCheckOut" style="margin-top:6px"></div></div>`;
}
async function mountSecurity() {
  const body = document.getElementById('secBody'); if (!body) return;
  try {
    const [v, b, a] = await Promise.all(['/api/version', '/api/backups', '/api/audit?limit=8'].map(u => fetch(u).then(r => r.json())));
    const last = (b || []).find(x => x.kind === 'full');
    const when = t => new Date(t).toLocaleString();
    body.innerHTML = `<div><b>Password:</b> ${v.auth ? 'on ✓' : 'off — anyone on your network can open HomeLogger. Set HOMELOGGER_PASSWORD on the server to turn it on.'}</div>
      <div style="margin-top:4px"><b>Backups:</b> ${last ? 'latest full backup ' + esc(when(last.createdAt)) + ' (' + (b || []).length + ' kept)' : 'no full backup yet — use “Download full backup” above'}</div>
      <div style="margin-top:8px"><b>Recent activity</b></div>` + ((a || []).length ? (a || []).map(e => `<div class="row" style="padding:4px 0"><div class="grow s">${esc(AUDIT_WORDS[e.event] || e.event || 'Activity')}</div><div class="s">${esc(e.t ? when(e.t) : '')}</div></div>`).join('') : '<div class="s">Nothing yet.</div>');
  } catch (e) { body.textContent = 'Could not load: ' + e.message; }
}
document.addEventListener('click', async e => {
  if (!e.target.closest('#secCheck')) return;
  const out = document.getElementById('secCheckOut'); out.textContent = 'Checking…';
  try {
    const r = await (await fetch('/api/check')).json();
    out.innerHTML = r.ok ? '✓ Everything lines up. ' + Object.values(r.counts).reduce((x, y) => x + y, 0) + ' records checked.' : '<span style="color:var(--bad-t)">' + r.issues.map(esc).join('<br>') + '</span>';
  } catch (er) { out.textContent = 'Check failed: ' + er.message; }
});
