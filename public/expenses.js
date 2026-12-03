'use strict';
// Expenses: every cost you have recorded (work logs, finished tasks, project spending) in one place.
// There is no separate expense database: an expense is a history entry with a cost, so totals always agree with
// equipment pages, project budgets and reports.

const expYears = () => [...new Set(S.records.filter(r => recCost(r) > 0 && r.date).map(r => r.date.slice(0, 4)))].sort().reverse();
function expRows(year, type) {
  return S.records.filter(r => recCost(r) > 0 && !r.skipped && (year === 'all' || (r.date || '').startsWith(year)) && (type === 'all' || (r.type || 'maintenance') === type))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}
function expGroups(rows) {
  const by = (keyFn) => { const m = {}; for (const r of rows) { const k = keyFn(r) || 'None'; m[k] = (m[k] || 0) + recCost(r); } return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  return {
    type: by(r => REC_TYPES[r.type || 'maintenance'] || r.type),
    place: by(r => { const l = (r.locationIds || [])[0]; return l && locOf(l) ? locOf(l).name : (areaOf(r.areaId) || {}).name || 'No place'; }),
    item: by(r => { const a = r.applianceId && S.appliances.find(x => x.id === r.applianceId); return a ? a.name : 'Not tied to an item'; }),
    project: by(r => { const p = r.projectId && S.projects.find(x => x.id === r.projectId); return p ? p.title : 'No project'; }),
    vendor: by(r => r.vendor || 'No vendor'),
  };
}
function expensesCsv(rows) {
  const out = [['Date', 'Type', 'What', 'Vendor', 'Cost', 'Place', 'Appliance / system', 'Project', 'Notes']];
  for (const r of rows) {
    const l = (r.locationIds || [])[0], a = r.applianceId && S.appliances.find(x => x.id === r.applianceId), p = r.projectId && S.projects.find(x => x.id === r.projectId);
    out.push([r.date || '', REC_TYPES[r.type || 'maintenance'] || r.type, r.title, r.vendor || '', recCost(r).toFixed(2), l && locOf(l) ? locOf(l).name : '', a ? a.name : '', p ? p.title : '', r.notes || '']);
  }
  return out.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
function renderExpenses() {
  const years = expYears(), year = view.year && (view.year === 'all' || years.includes(view.year)) ? view.year : (years.includes(String(new Date().getFullYear())) ? String(new Date().getFullYear()) : years[0] || 'all');
  const type = view.etype || 'all', by = view.by || 'type';
  const rows = expRows(year, type), total = rows.reduce((s, r) => s + recCost(r), 0), g = expGroups(rows);
  let h = '<div class="chips" id="expYears">' + [...years, 'all'].map(y => `<span class="chip ${y === year ? 'on' : ''}" data-eyear="${y}">${y === 'all' ? 'All time' : y}</span>`).join('') + '</div>';
  h += '<div class="chips">' + [['all', 'All types'], ...Object.entries(REC_TYPES)].map(([k, l]) => `<span class="chip ${k === type ? 'on' : ''}" data-etype="${k}">${l}</span>`).join('') + '</div>';
  const mon = {}; for (const r of rows) { const k = (r.date || '').slice(0, 7); mon[k] = (mon[k] || 0) + recCost(r); }
  const months = Object.keys(mon).sort(), max = Math.max(1, ...Object.values(mon));
  h += `<div class="card"><div class="two"><div><div class="small">${year === 'all' ? 'All time' : year}</div><div class="big2" id="expTotal">${money(total)}</div></div><div><div class="small">Entries</div><div class="big2">${rows.length}</div></div><div><div class="small">Average</div><div class="big2">${rows.length ? money(total / rows.length) : '—'}</div></div></div>`
    + (months.length > 1 ? '<div style="margin-top:10px">' + months.map(m => `<div class="small" style="display:flex;gap:8px;align-items:center"><span style="width:64px">${m}</span><div class="prog" style="flex:1"><div style="width:${Math.round(100 * mon[m] / max)}%"></div></div><span style="width:90px;text-align:right">${money(mon[m])}</span></div>`).join('') + '</div>' : '') + '</div>';
  if (rows.length) {
    h += '<h2>Where it went</h2><div class="chips">' + [['type', 'Type'], ['place', 'Place'], ['item', 'Appliance / system'], ['project', 'Project'], ['vendor', 'Vendor']].map(([k, l]) => `<span class="chip ${k === by ? 'on' : ''}" data-eby="${k}">${l}</span>`).join('') + '</div>';
    h += '<div class="card" id="expBreak">' + g[by].map(([n, v]) => `<div class="small" style="display:flex;gap:8px;margin:3px 0"><span class="grow" style="flex:1">${esc(n)}</span><b>${money(v)}</b><span style="width:42px;text-align:right">${Math.round(100 * v / total)}%</span></div>`).join('') + '</div>';
    h += '<h2>Entries</h2>' + rows.map(r => `<div class="row" data-rec="${r.id}"><div class="thumb">${(REC_TYPES[r.type || 'maintenance'] || '🔧').split(' ')[0]}</div><div class="grow"><div class="t">${esc(r.title)}</div><div class="s">${fmt(r.date)}${r.vendor ? ' · ' + esc(r.vendor) : ''}</div></div><b>${money(recCost(r))}</b></div>`).join('');
    h += '<div class="actions"><button class="btn sec" id="expCsv">⬇️ Export spreadsheet (CSV)</button></div>';
  } else h += '<div class="empty"><div class="big">💵</div><p>Nothing recorded here yet.<br>Costs you enter when logging work, finishing a task or on a project show up here.</p></div>';
  return h + '<div class="actions"><button class="btn" id="expAdd">+ Add expense</button></div>';
}
document.addEventListener('click', e => {
  const q = s => e.target.closest(s); let el;
  if (view.name !== 'expenses') return;
  if ((el = q('[data-eyear]'))) { view.year = el.dataset.eyear; return render(); }
  if ((el = q('[data-etype]'))) { view.etype = el.dataset.etype; return render(); }
  if ((el = q('[data-eby]'))) { view.by = el.dataset.eby; return render(); }
  if (q('#expAdd')) return recordForm('', null, { type: 'supplies', heading: 'Add expense' });
  if (q('#expCsv')) { const y = view.year || 'all'; return saveTextFile('homelogger-expenses-' + y + '.csv', 'text/csv', expensesCsv(expRows(y, view.etype || 'all'))); }
});
