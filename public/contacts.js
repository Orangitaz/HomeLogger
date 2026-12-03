'use strict';
// Contacts: the people and companies you call. Work entries, recurring tasks, projects and equipment can point to a
// contact (`contactId`), so a contact page shows everything they have done for you and what it cost.

const TRADES = ['General contractor', 'Plumber', 'Electrician', 'HVAC', 'Roofer', 'Handyman', 'Appliance repair', 'Landscaper / lawn', 'Pest control', 'Cleaner', 'Inspector', 'Insurance', 'Utility', 'Emergency', 'Neighbor / family', 'Other'];
const conOf = id => (S.contacts || []).find(c => c.id === id);
const telHref = p => 'tel:' + String(p || '').replace(/[^\d+]/g, '');
const conLabel = c => c.company && c.company !== c.name ? c.name + ' (' + c.company + ')' : c.name;

// Drop-down used in the task, work entry, project and equipment forms. Picking a contact also fills an empty "vendor" box.
function contactPick(selected, label) {
  const list = (S.contacts || []).slice().sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
  if (!list.length && !selected) return '';
  return `<label>${esc(label || 'Contact (optional)')}</label><select name="contactId"><option value="">— none —</option>${list.map(c => `<option value="${c.id}"${c.id === selected ? ' selected' : ''}>${esc(conLabel(c))}${c.trade ? ' · ' + esc(c.trade) : ''}</option>`).join('')}</select>`;
}
document.addEventListener('change', e => {
  if (e.target.name !== 'contactId') return;
  const c = conOf(e.target.value), sh = e.target.closest('.sheet'), v = sh && sh.querySelector('[name=vendor]');
  if (c && v && !v.value.trim()) v.value = c.name;
});

// Everything linked to a contact. Entries that only mention the name in the free-text vendor box also count.
function conWork(c) {
  const names = [c.name, c.company].filter(Boolean).map(x => x.toLowerCase());
  const records = S.records.filter(r => !r.skipped && (r.contactId === c.id || (!r.contactId && r.vendor && names.includes(String(r.vendor).trim().toLowerCase())))).sort((a, b) => (a.date < b.date ? 1 : -1));
  return { records, spent: records.reduce((s, r) => s + recCost(r), 0), tasks: S.tasks.filter(t => t.contactId === c.id), projects: S.projects.filter(p => p.contactId === c.id), appliances: S.appliances.filter(a => a.contactId === c.id) };
}

function conRow(c) {
  const w = conWork(c);
  return `<div class="row" data-contact="${c.id}"><div class="thumb">${c.favorite ? '⭐' : '📇'}</div><div class="grow"><div class="t">${esc(conLabel(c))}</div><div class="s">${esc([c.trade, c.phone].filter(Boolean).join(' · '))}${w.records.length ? ' · ' + w.records.length + ' job' + (w.records.length === 1 ? '' : 's') : ''}</div></div>${c.phone ? `<a class="btn sm" href="${esc(telHref(c.phone))}" data-stop="1" aria-label="Call ${esc(c.name)}">📞</a>` : ''}</div>`;
}
function conFiltered() {
  const q = (view.cq || '').toLowerCase().trim(), t = view.ct || 'all';
  return S.contacts.filter(c => (t === 'all' || (t === 'fav' ? c.favorite : c.trade === t)) && (!q || [c.name, c.company, c.trade, c.phone, c.email, c.notes].some(x => String(x || '').toLowerCase().includes(q))))
    .sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
}
function conListHtml() {
  const l = conFiltered();
  return l.length ? l.map(conRow).join('') : '<div class="empty"><div class="big">📇</div><p>' + (S.contacts.length ? 'No contacts match.' : 'Your go-to people: plumber, electrician, insurance, the neighbor with the ladder.<br>Add them once, then pick them when you log work.') + '</p></div>';
}
function renderContacts() {
  const trades = [...new Set(S.contacts.map(c => c.trade).filter(Boolean))].sort(), nFav = S.contacts.filter(c => c.favorite).length;
  const t = view.ct || 'all';
  return `<input id="cq" type="search" placeholder="Search contacts…" value="${esc(view.cq || '')}" style="margin-bottom:8px">`
    + '<div class="chips">' + [['all', 'All'], ...(nFav ? [['fav', '⭐ Favorites']] : []), ...trades.map(x => [x, x])].map(([k, l]) => `<span class="chip ${t === k ? 'on' : ''}" data-ct="${esc(k)}">${esc(l)}</span>`).join('') + '</div>'
    + `<div id="conList">${conListHtml()}</div><button class="fab" id="fabContact">+</button>`;
}

function renderContact() {
  const c = conOf(view.id); if (!c) return '<div class="empty">This contact no longer exists.</div>';
  const w = conWork(c), link = (href, icon, txt) => `<a class="btn sec" href="${esc(href)}"${/^https?:/.test(href) ? ' target="_blank" rel="noopener"' : ''}>${icon} ${txt}</a>`;
  const btns = [c.phone && link(telHref(c.phone), '📞', 'Call'), c.phone && link('sms:' + telHref(c.phone).slice(4), '💬', 'Text'), c.email && link('mailto:' + c.email, '✉️', 'Email'),
    c.address && link('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(c.address), '🗺️', 'Map'), c.website && link(c.website, '🌐', 'Website')].filter(Boolean);
  let h = `<div class="card"><div class="t" style="font-size:1.2em"><b>${esc(c.name)}</b>${c.favorite ? ' ⭐' : ''}</div><div class="small">${esc([c.company !== c.name ? c.company : '', c.trade].filter(Boolean).join(' · '))}</div>
    <dl class="kv">${c.phone ? '<dt>Phone</dt><dd>' + esc(c.phone) + '</dd>' : ''}${c.phone2 ? '<dt>Other phone</dt><dd>' + esc(c.phone2) + '</dd>' : ''}${c.email ? '<dt>Email</dt><dd>' + esc(c.email) + '</dd>' : ''}${c.address ? '<dt>Address</dt><dd>' + esc(c.address) + '</dd>' : ''}${c.accountNo ? '<dt>Account #</dt><dd>' + esc(c.accountNo) + '</dd>' : ''}${c.notes ? '<dt>Notes</dt><dd>' + esc(c.notes) + '</dd>' : ''}</dl>
    ${btns.length ? '<div class="actions" style="margin:8px 0 0;flex-wrap:wrap">' + btns.join('') + '</div>' : ''}<div class="actions" style="margin-bottom:0"><button class="btn" id="conEdit">Edit</button></div></div>`;
  h += `<div class="card"><div class="two"><div><div class="small">Jobs</div><div class="big2" id="conJobs">${w.records.length}</div></div><div><div class="small">Total spent</div><div class="big2" id="conSpent">${money(w.spent)}</div></div><div><div class="small">Last used</div><div class="big2" style="font-size:1.1em">${w.records[0] ? fmt(w.records[0].date) : '—'}</div></div></div></div>`;
  if (w.appliances.length) h += '<h2>Services these</h2>' + w.appliances.map(a => `<div class="row" data-appl="${a.id}"><div class="thumb">🔌</div><div class="grow"><div class="t">${esc(a.name)}</div></div></div>`).join('');
  if (w.projects.length) h += '<h2>Projects</h2>' + w.projects.map(p => `<div class="row" data-proj="${p.id}"><div class="thumb">🏗️</div><div class="grow"><div class="t">${esc(p.title)}</div></div></div>`).join('');
  if (w.tasks.length) h += '<h2>Recurring tasks</h2>' + w.tasks.map(t => taskRow(t, false)).join('');
  h += '<h2>Work history</h2>' + (w.records.length ? w.records.map(recRow).join('') : '<div class="empty small">Nothing logged yet. Pick this contact when you log work and it shows up here.</div>');
  return h;
}

function contactForm(c) {
  c = c || {};
  sheet(`<h3>${c.id ? 'Edit contact' : 'New contact'}</h3>
    <label>Name</label><input name="name" value="${esc(c.name)}" placeholder="e.g. Joe Martinez">
    <label>Company (optional)</label><input name="company" value="${esc(c.company)}">
    <label>What they do</label><input name="trade" list="trades" value="${esc(c.trade)}" placeholder="Plumber, insurance, utility…"><datalist id="trades">${TRADES.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    <div class="two"><div style="flex:1"><label>Phone</label><input name="phone" type="tel" value="${esc(c.phone)}"></div><div style="flex:1"><label>Other phone</label><input name="phone2" type="tel" value="${esc(c.phone2)}"></div></div>
    <label>Email</label><input name="email" type="email" value="${esc(c.email)}" autocapitalize="off">
    <label>Address</label><input name="address" value="${esc(c.address)}">
    <label>Website</label><input name="website" value="${esc(c.website)}" autocapitalize="off">
    <label>Account / policy number (optional)</label><input name="accountNo" value="${esc(c.accountNo)}">
    <label>Notes</label><textarea name="notes">${esc(c.notes)}</textarea>
    <label class="pick"><input type="checkbox" name="favorite" ${c.favorite ? 'checked' : ''}><span>⭐ Favorite (shown first and on Home info)</span></label>
    <div class="actions">${c.id ? '<button class="btn bad" id="del">Delete</button>' : ''}<button class="btn sec" id="cancel">Cancel</button><button class="btn" id="ok">Save</button></div>`,
  el => {
    el.querySelector('#cancel').onclick = el.close;
    if (c.id) el.querySelector('#del').onclick = async () => {
      const w = conWork(c), n = w.records.filter(r => r.contactId === c.id).length + w.tasks.length + w.projects.length + w.appliances.length;
      if (!confirm('Delete "' + c.name + '"?\n\n' + (n ? n + ' linked item(s) keep their history and just lose the link.' : 'Nothing is linked to this contact.'))) return;
      await api('DELETE', '/api/contacts/' + c.id); el.close(); await load(); go({ name: 'contacts' }); toast('Deleted');
    };
    el.querySelector('#ok').onclick = async () => {
      const name = val(el, 'name'); if (!name) return toast('Give them a name');
      const body = { name, company: val(el, 'company'), trade: val(el, 'trade'), phone: val(el, 'phone'), phone2: val(el, 'phone2'), email: val(el, 'email'), address: val(el, 'address'), website: val(el, 'website'), accountNo: val(el, 'accountNo'), notes: val(el, 'notes'), favorite: el.querySelector('[name=favorite]').checked };
      const rec = c.id ? await api('PUT', '/api/contacts/' + c.id, body) : await api('POST', '/api/contacts', body);
      el.close(); await load(); if (!c.id && view.name !== 'contacts') { /* created from an Add menu: stay where we are */ } render(); toast('Saved');
    };
  });
}

document.addEventListener('input', e => {
  if (e.target.id !== 'cq' || view.name !== 'contacts') return;
  view.cq = e.target.value; document.getElementById('conList').innerHTML = conListHtml();
});
document.addEventListener('click', e => {
  const q = s => e.target.closest(s); let el;
  if (q('[data-stop]')) return; // tapping Call must not open the contact page
  if (q('#infoPrint')) { if (LOCAL && typeof AndroidBridge.printPage === 'function') AndroidBridge.printPage('HomeLogger info'); else window.print(); return; }
  if (q('#fabContact')) return contactForm();
  if (q('#conEdit')) return contactForm(conOf(view.id));
  if (view.name === 'contacts' && (el = q('[data-ct]'))) { view.ct = el.dataset.ct; return render(); }
  if ((el = q('[data-contact]'))) return go({ name: 'contact', id: el.dataset.contact });
});
