'use strict';
// Equipment profile (details, maintenance, timeline, files) and printable QR labels for equipment and places.

// ----- QR codes (vendor/qrcode.js, MIT) -----
function qrSvg(text, opts) {
  const q = qrcode(0, 'M'); q.addData(String(text)); q.make();
  const n = q.getModuleCount(), m = 2; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
  const size = n + m * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${esc((opts && opts.alt) || 'QR code')}" ${opts && opts.cls ? 'class="' + opts.cls + '"' : ''}><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
// What a label encodes: a link that opens this item. On the server that is its web address; in the phone app, the
// server address if sync is set up, otherwise a homelogger:// code the app's own scanner understands.
function labelLink(kind, id) {
  const base = !LOCAL ? location.origin : ((syncCfg() || {}).url || '').replace(/\/+$/, '');
  return base ? base + '/#/' + kind + '/' + id : 'homelogger://' + kind + '/' + id;
}
function openFromCode(code) {
  const m = /(?:#\/|homelogger:\/\/)(equipment|location)\/([a-f0-9]{6,32})\s*$/.exec(String(code || ''));
  if (!m) return false;
  const exists = m[1] === 'equipment' ? S.appliances.some(x => x.id === m[2]) : !!locOf(m[2]);
  if (!exists) { toast('That label is not in this data'); return true; }
  go({ name: m[1], id: m[2] }); return true;
}

// ----- Equipment page -----
const LABEL_SIZES = { sheet: ['Sheet of labels (Letter, 3 across)', 'letter'], small: ['Roll label 2.25 × 1.25 in', '2.25in 1.25in'], large: ['Large label 4 × 2 in', '4in 2in'] };

function equipTimeline(x) {
  const ev = [], t = today();
  if (x.purchaseDate) ev.push({ d: x.purchaseDate, icon: '🛒', t: 'Purchased', s: [x.store, x.price ? money(num(x.price)) : ''].filter(Boolean).join(' · ') });
  if (x.warrantyEnd) ev.push({ d: x.warrantyEnd, icon: '🛡️', t: days(x.warrantyEnd) < 0 ? 'Warranty ended' : 'Warranty ends' });
  for (const r of S.records.filter(r => r.applianceId === x.id)) ev.push({ d: r.date, icon: (REC_TYPES[r.type] || '🔧').split(' ')[0], t: r.title, s: [r.vendor, recCost(r) ? money(recCost(r)) : ''].filter(Boolean).join(' · '), attr: 'data-rec', id: r.id });
  for (const k of S.tasks.filter(k => k.applianceId === x.id && k.nextDue)) ev.push({ d: k.nextDue, icon: '⏰', t: k.title, s: 'Maintenance due', attr: 'data-task', id: k.id });
  for (const d of S.documents.filter(d => d.applianceId === x.id)) ev.push({ d: String(d.createdAt || '').slice(0, 10), icon: (d.mime || '').startsWith('image/') ? '📷' : '📄', t: d.title, s: d.category ? d.category + ' added' : 'File added', attr: 'data-doc', id: d.id });
  if (x.state === 'retired' && x.retiredDate) ev.push({ d: x.retiredDate, icon: '📦', t: 'Retired' });
  const ok = ev.filter(e => e.d);
  return { upcoming: ok.filter(e => e.d > t).sort((a, b) => (a.d < b.d ? -1 : 1)), past: ok.filter(e => e.d <= t).sort((a, b) => (a.d < b.d ? 1 : -1)) };
}
const tlRow = e => `<div class="row" ${e.attr ? e.attr + '="' + e.id + '"' : ''}><div class="thumb">${e.icon}</div><div class="grow"><div class="t">${esc(e.t)}</div><div class="s">${esc(e.s || '')}</div></div><span class="pill">${esc(fmt(e.d))}</span></div>`;

function renderEquipment() {
  const x = S.appliances.find(y => y.id === view.id); if (!x) { view = { name: 'appliances' }; return renderAppliances(); }
  const w = warrantyInfo(x), a = areaOf(x.areaId), tasks = S.tasks.filter(t => t.applianceId === x.id).sort((p, q) => String(p.nextDue || '9').localeCompare(String(q.nextDue || '9')));
  const docs = applPhotos(x), imgs = docs.filter(d => (d.mime || '').startsWith('image/')), files = docs.filter(d => !(d.mime || '').startsWith('image/'));
  const tl = equipTimeline(x), spent = S.records.filter(r => r.applianceId === x.id).reduce((s, r) => s + recCost(r), 0);
  const retired = x.state === 'retired';
  let h = `<div class="hero"><div class="bigic">🔌</div><div class="grow"><div class="big2" style="overflow-wrap:anywhere">${esc(x.name)}</div><div class="small">${APPL_CATS[catOf(x)][0]} ${esc(APPL_CATS[catOf(x)][1])}${[x.brand, x.model].filter(Boolean).length ? ' · ' + esc([x.brand, x.model].filter(Boolean).join(' ')) : ''}</div></div>${retired ? '<span class="pill">Retired</span>' : w ? '<span class="pill ' + w.cls + '">' + esc(w.txt) + '</span>' : ''}</div>
    <div class="actions" style="margin:0 0 10px"><button class="btn sec" id="eqEdit">Edit</button><button class="btn sec" id="eqLabel">🏷️ Label</button><button class="btn sec" id="eqLog">🔧 Log work</button></div>`;
  const rows = [['Serial', x.serial], ['Purchased', x.purchaseDate && fmt(x.purchaseDate)], ['Price', num(x.price) && money(num(x.price))], ['Store', x.store], ['Warranty', x.warrantyEnd && (w ? w.txt : fmt(x.warrantyEnd))], ['System / area', a && a.name], ['Spent on upkeep', spent && money(spent)], ['Notes', x.notes]].filter(r => r[1]);
  if (rows.length) h += `<div class="card" style="margin-bottom:8px"><dl class="kv">${rows.map(r => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl></div>`;
  h += locLine('appliances', x);
  h += `<h2>Maintenance · ${tasks.length}</h2>` + (tasks.length ? tasks.map(t => taskRow(t, false)).join('') : '<div class="small" style="margin-bottom:8px">No recurring tasks for this yet.</div>');
  h += `<div class="actions" style="margin:6px 0 0"><button class="btn sec" id="eqTask">+ Add task</button>${applTaskList(x) ? '<button class="btn sec" id="eqSuggest">🛠️ Suggested tasks</button>' : ''}</div>`;
  h += '<h2>Photos &amp; manuals</h2>' + (docs.length ? (imgs.length ? '<div class="phs">' + imgs.map(d => `<img data-doc="${d.id}" src="${fileUrl(d.fileId)}" alt="${esc(d.title)}">`).join('') + '</div>' : '') + files.map(docRow).join('') : '<div class="small">No photos or manuals yet.</div>');
  h += '<div class="actions" style="margin:6px 0 0"><button class="btn sec" id="eqPhoto">📎 Add photo / manual</button></div>';
  h += '<h2>Timeline</h2>';
  if (tl.upcoming.length) h += '<div class="small" style="margin:0 0 4px">Coming up</div>' + tl.upcoming.map(tlRow).join('') + '<div class="small" style="margin:10px 0 4px">History</div>';
  h += tl.past.length ? tl.past.map(tlRow).join('') : '<div class="small">Nothing yet. Work you log on this item, files you add and key dates appear here.</div>';
  h += haCardHtml('appliances', x);
  h += `<div class="actions" style="margin-top:18px"><button class="btn sec" id="eqRetire">${retired ? '↩︎ Mark as in use' : '📦 Retire (keep history)'}</button><button class="btn bad" id="eqDel">Delete</button></div>`;
  return h;
}

// ----- Labels -----
function labelCard(kind, item) {
  const link = labelLink(kind, item.id);
  const title = kind === 'equipment' ? item.name : item.name;
  const sub = kind === 'equipment' ? [item.brand, item.model].filter(Boolean).join(' ') : (LOC_KINDS[item.kind] || {}).label || '';
  const where = kind === 'equipment' ? locNames(item.locationIds).join(', ') : locPath(item.id).slice(0, -1).map(l => l.name).join(' › ');
  return `<div class="lbl">${qrSvg(link, { alt: 'QR code for ' + title })}<div class="lt"><b>${esc(title)}</b><span>${esc(sub)}</span><span>${esc(where)}</span><i>HomeLogger · ${esc(item.id.slice(-4))}</i></div></div>`;
}
function renderLabels() {
  const size = view.size || 'sheet', pre = view.id;
  const eq = S.appliances.filter(x => x.state !== 'retired'), pl = S.locations || [];
  const picked = view.sel || (pre ? [pre] : [...eq.map(x => x.id), ...pl.map(l => l.id)]);
  const chosen = [...eq.filter(x => picked.includes(x.id)).map(x => ['equipment', x]), ...pl.filter(l => picked.includes(l.id)).map(l => ['location', l])];
  const pageSize = LABEL_SIZES[size][1];
  let h = `<style id="pageStyle">@page{size:${pageSize};margin:${size === 'sheet' ? '0.5in' : '0'}}</style>
    <div class="noprint"><div class="card" style="margin-bottom:10px"><p class="small" style="margin-top:0">Print, cut and stick these on the appliance or at the place. Scanning one with a phone camera opens it in HomeLogger${LOCAL && !(syncCfg() || {}).url ? ' (in this app, use ⌖ Scan label on the Appliances &amp; Systems screen)' : ''}.</p>
    <label>Label size</label><select id="lblSize">${Object.entries(LABEL_SIZES).map(([k, v]) => `<option value="${k}" ${k === size ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
    <label>Which labels</label>${eq.length || pl.length ? '' : '<div class="small">Add an appliance, system or place first.</div>'}
    <div style="max-height:220px;overflow:auto">${eq.map(x => `<label class="pick"><input type="checkbox" data-lbl="${x.id}" ${picked.includes(x.id) ? 'checked' : ''}> 🔌 ${esc(x.name)}</label>`).join('')}${pl.map(l => `<label class="pick"><input type="checkbox" data-lbl="${l.id}" ${picked.includes(l.id) ? 'checked' : ''}> ${esc(locIcon(l))} ${esc(l.name)}</label>`).join('')}</div>
    <div class="actions"><button class="btn sec" id="lblAll">Select all</button><button class="btn sec" id="lblNone">None</button><button class="btn" id="lblPrint" ${chosen.length ? '' : 'disabled'}>🖨️ Print ${chosen.length}</button></div></div></div>
    <div class="labels labels-${size}">${chosen.map(([k, i]) => labelCard(k, i)).join('')}</div>`;
  return h;
}
(function () {
  const st = document.createElement('style');
  st.textContent = `.labels{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start}
.lbl{display:flex;align-items:center;gap:8px;background:#fff;color:#000;border:1px dashed #999;border-radius:6px;padding:6px;overflow:hidden;break-inside:avoid}
.lbl svg{flex:none}.lbl .lt{display:flex;flex-direction:column;min-width:0;font-size:11px;line-height:1.25;overflow-wrap:anywhere}.lbl .lt b{font-size:13px}.lbl .lt i{font-size:9px;color:#444;margin-top:2px}
.labels-sheet .lbl{width:2.4in;height:1.2in}.labels-sheet .lbl svg{width:1in;height:1in}
.labels-small .lbl{width:2.25in;height:1.25in}.labels-small .lbl svg{width:1.05in;height:1.05in}
.labels-large .lbl{width:4in;height:2in}.labels-large .lbl svg{width:1.8in;height:1.8in}.labels-large .lt{font-size:15px}.labels-large .lt b{font-size:20px}
@media print{.labels{gap:0}.lbl{border:1px dotted #bbb;border-radius:0}.labels-small .lbl,.labels-large .lbl{border:0;page-break-after:always}}`;
  document.head.appendChild(st);
})();

// ----- Events -----
document.addEventListener('click', async e => {
  const q = s => e.target.closest(s); let el;
  if ((el = q('[data-cat]')) && view.name === 'appliances') { view.cat = el.dataset.cat; return render(); }
  if (q('#scanLabel')) { const r = await scanBarcodeCode(); if (r.err) return toast('Scan cancelled'); if (!openFromCode(r.value)) toast('That is not a HomeLogger label'); return; }
  if (view.name === 'labels') {
    if ((el = q('[data-lbl]'))) { const sel = [...document.querySelectorAll('[data-lbl]:checked')].map(i => i.dataset.lbl); view.sel = sel; return render(); }
    if (q('#lblAll')) { view.sel = [...S.appliances.filter(x => x.state !== 'retired').map(x => x.id), ...(S.locations || []).map(l => l.id)]; return render(); }
    if (q('#lblNone')) { view.sel = []; return render(); }
    if (q('#lblPrint')) { if (LOCAL && typeof AndroidBridge.printPage === 'function') AndroidBridge.printPage('HomeLogger labels'); else window.print(); return; }
  }
  if (view.name !== 'equipment') return;
  const x = S.appliances.find(y => y.id === view.id); if (!x) return;
  if (q('#eqEdit')) return applianceForm(x);
  if (q('#eqLabel')) return go({ name: 'labels', id: x.id });
  if (q('#eqLog')) return recordForm(x.areaId || '', null, {});
  if (q('#eqTask')) return taskForm(x.areaId || '');
  if (q('#eqSuggest')) return applianceTasksSheet(x);
  if (q('#eqPhoto')) return attachFilesSheet({ title: 'Add to ' + x.name, meta: { applianceId: x.id, areaId: '' }, cats: ['Photo', 'Manual', 'Warranty', 'Receipt', 'Other'] });
  if (q('#eqRetire')) { const r = x.state === 'retired'; await api('PUT', '/api/appliances/' + x.id, { state: r ? 'active' : 'retired', retiredDate: r ? '' : today() }); await load(); render(); return toast(r ? 'Marked as in use' : 'Retired. History kept.'); }
  if (q('#eqDel')) {
    if (!confirm('Delete "' + x.name + '" and its photos and manuals?\n\nIts maintenance tasks and history entries are kept (they just stop pointing at it).\nTo keep the record of this equipment, use Retire instead.')) return;
    await api('DELETE', '/api/appliances/' + x.id); await load(); go({ name: 'appliances' }); toast('Deleted');
  }
});
document.addEventListener('change', e => { if (e.target.id === 'lblSize' && view.name === 'labels') { view.size = e.target.value; render(); } });
