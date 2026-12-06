'use strict';
// My Home: buildings, floors, rooms and outdoor areas. Anything (appliances and systems, inventory, tasks, history, documents,
// projects, home info) can be linked to one or more places. Moving or deleting a place never loses history.

const LOC_KINDS = {
  building: { icon: '🏠', label: 'Building' }, floor: { icon: '🪜', label: 'Floor' }, room: { icon: '🚪', label: 'Room' },
  outdoor: { icon: '🌳', label: 'Outdoor' }, other: { icon: '📍', label: 'Other' },
};
const ROOM_SUGGEST = ['Kitchen', 'Living room', 'Dining room', 'Bedroom', 'Primary bedroom', 'Bathroom', 'Laundry', 'Office', 'Garage', 'Pantry', 'Hallway', 'Basement', 'Attic', 'Mudroom', 'Closet'];
const OUTDOOR_SUGGEST = ['Front yard', 'Back yard', 'Driveway', 'Deck / patio', 'Shed', 'Roof', 'Fence', 'Garden', 'Pool'];
// Linkable collections: what they are called, how to open a row, and which field holds the name.
const LOC_TYPES = [
  { col: 'appliances', label: 'Appliances & systems', icon: '🔌', name: x => x.name, attr: 'data-appl', sub: x => [x.brand, x.model].filter(Boolean).join(' ') },
  { col: 'belongings', label: 'Inventory', icon: '🛋️', name: x => x.name, attr: 'data-bel', sub: x => x.room || '' },
  { col: 'tasks', label: 'Maintenance', icon: '⏰', name: x => x.title, attr: 'data-task', sub: x => (x.nextDue ? 'due ' + fmt(x.nextDue) : 'no date') },
  { col: 'records', label: 'History', icon: '🔧', name: x => x.title, attr: 'data-rec', sub: x => fmt(x.date) },
  { col: 'documents', label: 'Documents', icon: '📄', name: x => x.title, attr: 'data-doc', sub: x => x.category || '' },
  { col: 'projects', label: 'Projects', icon: '🏗️', name: x => x.title, attr: 'data-proj', sub: x => x.status || '' },
  { col: 'facts', label: 'Home info', icon: '🆘', name: x => x.title, attr: 'data-fact', sub: x => x.category || '' },
];
const locTypeOf = col => LOC_TYPES.find(t => t.col === col);

// ----- tree helpers (robust to loops and dangling parents, which sync from two devices could in theory create) -----
const locOf = id => (S.locations || []).find(l => l.id === id);
function locKids(parentId) {
  return (S.locations || []).filter(l => (l.parentId || '') === (parentId || '') && l.id !== parentId)
    .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || String(a.name).localeCompare(String(b.name)));
}
function locRoots() {
  const ids = new Set((S.locations || []).map(l => l.id)), seen = new Set(), reach = id => { if (seen.has(id)) return; seen.add(id); locKids(id).forEach(k => reach(k.id)); };
  const roots = (S.locations || []).filter(l => !l.parentId || !ids.has(l.parentId));
  roots.forEach(r => reach(r.id));
  const loose = (S.locations || []).filter(l => !seen.has(l.id)); // only in a loop: show them at the top so nothing is hidden
  return [...roots, ...loose].sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || String(a.name).localeCompare(String(b.name)));
}
function locPath(id) { // from the top down, ending with the place itself
  const out = []; const seen = new Set();
  for (let l = locOf(id); l && !seen.has(l.id); l = locOf(l.parentId)) { seen.add(l.id); out.unshift(l); }
  return out;
}
function locWithin(id) { // the place and everything inside it
  const out = new Set([id]); const stack = [id];
  while (stack.length) for (const k of locKids(stack.pop())) if (!out.has(k.id)) { out.add(k.id); stack.push(k.id); }
  return out;
}
const locKindIcon = l => (LOC_KINDS[l.kind] || LOC_KINDS.room).icon;
// Text form (search results, labels): a line icon has no text, so the type's emoji stands in.
const locIcon = l => l.icon && !/^ic:/.test(l.icon) ? l.icon : locKindIcon(l);
// HTML form (rows, headers, pickers): draws the line icon when one was chosen.
const locIconHtml = l => iconHtml(l.icon, locKindIcon(l));
function locFlat(parentId, depth, out, seen) { // indented list for pickers
  out = out || []; seen = seen || new Set();
  for (const l of parentId ? locKids(parentId) : locRoots()) { if (seen.has(l.id)) continue; seen.add(l.id); out.push({ l, depth: depth || 0 }); locFlat(l.id, (depth || 0) + 1, out, seen); }
  return out;
}
function itemsAt(col, id, deep) {
  const set = deep === false ? new Set([id]) : locWithin(id);
  return (S[col] || []).filter(x => (x.locationIds || []).some(i => set.has(i)));
}
function locStats(id) {
  const tasks = itemsAt('tasks', id).filter(t => t.nextDue), over = tasks.filter(t => days(t.nextDue) < 0).length, soon = tasks.filter(t => { const n = days(t.nextDue); return n >= 0 && n <= 14; }).length;
  return { over, soon, equip: itemsAt('appliances', id).length, inv: itemsAt('belongings', id).length, rooms: locWithin(id).size - 1 };
}
const locNames = ids => (ids || []).map(i => locOf(i)).filter(Boolean).map(l => l.name);

// ----- My Home screen -----
// Branches can be collapsed on My Home; the choice is remembered on this device only.
const locCollapsed = () => { try { return new Set(JSON.parse(localStorage.getItem('hl-lc')) || []); } catch (e) { return new Set(); } };
function locToggle(id) { const c = locCollapsed(); c.has(id) ? c.delete(id) : c.add(id); try { localStorage.setItem('hl-lc', JSON.stringify([...c])); } catch (e) {} }
function locRow(l, depth, nav) {
  const st = locStats(l.id), k = LOC_KINDS[l.kind] || LOC_KINDS.room, hasKids = !!nav && locKids(l.id).length, shut = hasKids && locCollapsed().has(l.id);
  const bits = [st.rooms ? st.rooms + (st.rooms === 1 ? ' place' : ' places') : '', st.equip ? st.equip + (st.equip === 1 ? ' appliance' : ' appliances') : '', st.inv ? st.inv + ' items' : ''].filter(Boolean).join(' · ');
  return `<div class="row" data-loc="${l.id}" style="margin-left:${Math.min(depth, 4) * 18}px">${hasKids ? `<button class="ltog" data-ltog="${l.id}" aria-expanded="${!shut}" aria-label="${shut ? 'Expand' : 'Collapse'} ${esc(l.name)}">${shut ? '▸' : '▾'}</button>` : nav ? '<span class="ltog"></span>' : ''}<div class="thumb">${locIconHtml(l)}</div><div class="grow"><div class="t">${esc(l.name)}</div><div class="s">${esc(k.label)}${bits ? ' · ' + esc(bits) : ''}</div></div>
    ${st.over ? '<span class="pill bad">' + st.over + ' overdue</span>' : st.soon ? '<span class="pill warn">' + st.soon + ' due soon</span>' : ''}</div>`;
}
function renderMyHome() {
  let h = '<div class="quick"><button data-go="info"><span>🆘</span>Home info</button><button data-go="season"><span>🍂</span>This season</button></div>';
  if ((S.appliances || []).length) {
    const act = S.appliances.filter(x => x.state !== 'retired'), soonW = act.filter(x => { const w = warrantyInfo(x); return w && w.n >= 0 && w.n <= 90; }).length, unplaced = act.filter(x => !(x.locationIds || []).length).length;
    h += `<div class="row" data-go="appliances" role="link" tabindex="0"><div class="thumb">🔌</div><div class="grow"><div class="t">Appliances &amp; Systems · ${act.length}</div><div class="s">${esc([soonW ? soonW + ' warranty ending soon' : '', unplaced ? unplaced + ' not linked to a place' : ''].filter(Boolean).join(' · ') || 'Appliances, HVAC, plumbing, electrical, roof and more')}</div></div><span class="small" aria-hidden="true">›</span></div>`;
  }
  if (!(S.locations || []).length) {
    h += `<div class="empty"><div class="big">🏡</div><p><b>Set up your home</b><br>Add your house, its floors and rooms, and outdoor spaces. Then link equipment, inventory, maintenance and documents to the places they belong.</p>
      <button class="btn" data-x="quickhouse">Set up my home</button> <button class="btn sec" data-x="newloc">Add one place</button></div>`;
  } else {
    const roots = locRoots(), seen = new Set();
    const section = (title, list) => {
      if (!list.length) return '';
      let out = '<h2>' + title + '</h2>';
      const walk = (l, d) => { if (seen.has(l.id)) return; seen.add(l.id); out += locRow(l, d, true); if (!locCollapsed().has(l.id)) locKids(l.id).forEach(k => walk(k, d + 1)); };
      list.forEach(l => walk(l, 0));
      return out;
    };
    h += section('Buildings', roots.filter(l => l.kind === 'building')) + section('Outdoor', roots.filter(l => l.kind === 'outdoor')) + section('Other places', roots.filter(l => l.kind !== 'building' && l.kind !== 'outdoor'));
    h += '<div class="actions" style="margin-top:14px"><button class="btn sec" data-x="newloc">+ Add a place</button><button class="btn sec" data-x="quickrooms">+ Add several rooms</button></div>';
  }
  return h + '<button class="fab" id="fabLoc" aria-label="Add a place">+</button>';
}

// ----- A single place -----
function renderLocation() {
  const l = locOf(view.id); if (!l) { view = { name: 'myhome' }; return renderMyHome(); }
  const k = LOC_KINDS[l.kind] || LOC_KINDS.room, d = l.details || {};
  const FIELDS = LOC_FIELDS.filter(f => d[f.key]);
  let h = `<div class="hero"><div class="bigic">${locIconHtml(l)}</div><div class="grow"><div class="big2" style="overflow-wrap:anywhere">${esc(l.name)}</div><div class="small">${esc(k.label)}${locPath(l.id).length > 1 ? ' · ' + esc(locPath(l.id).slice(0, -1).map(x => x.name).join(' › ')) : ''}</div></div>
    <button class="btn sec sm" id="editLoc">Edit</button></div>`;
  { const st = locStats(l.id), spent = itemsAt('records', l.id).reduce((a, r) => a + recCost(r), 0), photo = itemsAt('documents', l.id, false).find(d => (d.mime || '').startsWith('image/'));
    const bits = [st.over ? `<span class="pill bad">${st.over} overdue</span>` : '', st.soon ? `<span class="pill warn">${st.soon} due soon</span>` : '', st.equip ? `<span class="pill">${st.equip === 1 ? '1 appliance or system' : st.equip + ' appliances &amp; systems'}</span>` : '', st.inv ? `<span class="pill">${st.inv} item${st.inv === 1 ? '' : 's'}</span>` : '', spent ? `<span class="pill">${money(spent)} spent</span>` : ''].filter(Boolean);
    if (photo) h += `<img class="locphoto" data-doc="${photo.id}" src="${fileUrl(photo.fileId)}" alt="${esc(photo.title)}">`;
    h += (bits.length ? '<div class="chips" style="margin:0 0 10px">' + bits.join(' ') + '</div>' : ''); }
  if (FIELDS.length || l.notes) h += `<div class="card" style="margin-bottom:10px"><dl class="kv">${FIELDS.map(f => `<dt>${esc(f.label)}</dt><dd>${esc(d[f.key])}</dd>`).join('')}${l.notes ? '<dt>Notes</dt><dd>' + esc(l.notes) + '</dd>' : ''}</dl></div>`;
  const kids = locKids(l.id);
  h += `<h2>Places inside</h2>` + (kids.length ? kids.map(x => locRow(x, 0)).join('') : '<div class="small" style="margin-bottom:8px">Nothing inside yet.</div>');
  h += '<div class="actions" style="margin:0 0 6px"><button class="btn sec" data-x="newloc" data-parent="' + l.id + '">+ Add a place here</button><button class="btn sec" data-x="quickrooms" data-parent="' + l.id + '">+ Several rooms</button></div>';
  let any = false;
  const ORDER = ['appliances', 'tasks', 'records', 'documents', 'belongings', 'projects', 'facts'];
  for (const t of LOC_TYPES.slice().sort((p, q) => (ORDER.indexOf(p.col) + 1 || 99) - (ORDER.indexOf(q.col) + 1 || 99))) {
    const items = itemsAt(t.col, l.id);
    if (!items.length) continue; any = true;
    h += `<h2>${t.icon} ${t.label} · ${items.length}</h2>` + items.slice(0, 12).map(x => locItemRow(t, x)).join('') + (items.length > 12 ? `<div class="small" style="margin:2px 2px 8px">+ ${items.length - 12} more</div>` : '');
  }
  if (!any) h += '<div class="empty small">Nothing is linked to this place yet.</div>';
  h += haCardHtml('locations', l);
  h += `<div class="actions" style="margin-top:14px"><button class="btn" id="locAttach">📎 Add photo or file</button><button class="btn sec" id="linkHere">🔗 Link existing items</button></div>`;
  return h;
}
function locItemRow(t, x) {
  if (t.col === 'tasks') return taskRow(x, true);
  if (t.col === 'records') return recRow(x);
  if (t.col === 'documents') return docRow(x);
  if (t.col === 'appliances' && typeof applRow === 'function') return applRow(x);
  if (t.col === 'belongings' && typeof belRow === 'function') return belRow(x);
  if (t.col === 'facts' && typeof factRow === 'function') return factRow(x);
  const where = locNames(x.locationIds).join(', ');
  return `<div class="row" ${t.attr}="${x.id}"><div class="thumb">${t.icon}</div><div class="grow"><div class="t">${esc(t.name(x))}</div><div class="s">${esc([t.sub(x), where].filter(Boolean).join(' · '))}</div></div></div>`;
}

// ----- Forms -----
const LOC_FIELDS = [
  { key: 'size', label: 'Size', ph: 'e.g. 12 × 14 ft' }, { key: 'ceiling', label: 'Ceiling height', ph: 'e.g. 8 ft' },
  { key: 'flooring', label: 'Flooring', ph: 'e.g. oak hardwood' }, { key: 'wallPaint', label: 'Wall paint', ph: 'brand, colour, finish' },
  { key: 'trimPaint', label: 'Trim / ceiling paint', ph: 'brand, colour, finish' }, { key: 'windows', label: 'Windows', ph: 'count, sizes' },
];
function locParentOptions(selected, excludeId) {
  const banned = excludeId ? locWithin(excludeId) : new Set();
  return '<option value="">— top level —</option>' + locFlat().filter(x => !banned.has(x.l.id)).map(x => `<option value="${x.l.id}" ${x.l.id === selected ? 'selected' : ''}>${'  '.repeat(x.depth)}${esc(x.l.name)}</option>`).join('');
}
// The icons offered in Edit place (any emoji can also be typed).
const PLACE_EMOJI = ['🏠', '🚪', '🪜', '🪟', '🛏️', '🛁', '🚿', '🍳', '🛋️', '🧺', '🚗', '🌳', '🌱', '📦', '🔥', '❄️', '🌡️', '💧', '⚡', '🔌', '📶', '☀️', '🔧', '🔑', '🪴', '🏊', '🧊', '🎮', '🧸', '🛠️'];
function locationForm(l, parentId, kind) {
  l = l || {}; const d = l.details || {};
  let k = l.kind || kind || 'room';
  const el = sheet(`<h3>${l.id ? 'Edit place' : 'New place'}</h3>
    <label>Type</label><div class="chips" id="lkinds">${Object.entries(LOC_KINDS).map(([key, v]) => `<span class="chip ${k === key ? 'on' : ''}" data-k="${key}">${v.icon} ${v.label}</span>`).join('')}</div>
    <label>Name</label><input name="name" value="${esc(l.name)}" placeholder="e.g. Kitchen, Upstairs, Back yard">
    <label>Inside</label><select name="parentId">${locParentOptions(l.parentId || parentId || '', l.id)}</select>
    <label id="icLbl">Icon (optional)</label><input type="hidden" name="icon" value="${esc(l.icon)}">
    <div class="chips icpick" id="icpick" role="group" aria-labelledby="icLbl"><span class="chip ${l.icon ? '' : 'on'}" data-ic="" aria-label="Default icon for the type">Default</span>${PLACE_EMOJI.map(e => `<span class="chip ic1 ${l.icon === e ? 'on' : ''}" data-ic="${e}">${e}</span>`).join('')}</div>
    <input id="icEmoji" maxlength="4" aria-label="Or type an emoji" placeholder="or type an emoji" value="${l.icon && !/^ic:/.test(l.icon) ? esc(l.icon) : ''}">
    <h2>Profile</h2>${LOC_FIELDS.map(f => `<label>${f.label}</label><input name="d_${f.key}" value="${esc(d[f.key])}" placeholder="${esc(f.ph)}">`).join('')}
    <label>Notes</label><textarea name="notes">${esc(l.notes)}</textarea>
    <div class="actions">${l.id ? '<button class="btn bad" id="delLoc" style="flex:0 0 auto">Delete</button>' : ''}<button class="btn sec" id="cancel">Cancel</button><button class="btn" id="ok">Save</button></div>
    ${l.id ? '<div class="actions" style="margin-top:8px"><button class="btn sec" id="moveAll">Move everything here to another place…</button></div>' : ''}`,
  el => {
    el.querySelector('#cancel').onclick = el.close;
    const icHidden = el.querySelector('[name=icon]'), icBox = el.querySelector('#icEmoji');
    el.querySelector('#icpick').addEventListener('click', e => { const c = e.target.closest('[data-ic]'); if (!c) return; icHidden.value = c.dataset.ic; icBox.value = ''; el.querySelectorAll('#icpick .chip').forEach(x => x.classList.toggle('on', x === c)); });
    icBox.addEventListener('input', () => { icHidden.value = icBox.value.trim(); el.querySelectorAll('#icpick .chip').forEach(x => x.classList.toggle('on', !icHidden.value && x.dataset.ic === '')); });
    el.querySelector('#lkinds').onclick = e => { const x = e.target.dataset.k; if (!x) return; k = x; el.querySelectorAll('#lkinds .chip').forEach(c => c.classList.toggle('on', c.dataset.k === x)); };
    el.querySelector('#ok').onclick = async () => {
      const name = val(el, 'name'); if (!name) return toast('Give it a name');
      const details = {}; for (const f of LOC_FIELDS) { const v = val(el, 'd_' + f.key); if (v) details[f.key] = v; }
      const body = { name, kind: k, parentId: val(el, 'parentId'), icon: val(el, 'icon'), notes: val(el, 'notes'), details };
      try {
        const saved = l.id ? await api('PUT', '/api/locations/' + l.id, body) : await api('POST', '/api/locations', body);
        el.close(); await load(); if (!l.id) go({ name: 'location', id: saved.id }); else render();
      } catch (e) { toast(e.message || 'Could not save'); }
    };
    const del = el.querySelector('#delLoc');
    if (del) del.onclick = async () => {
      const n = (S.locations || []).filter(x => x.parentId === l.id).length, linked = LOC_TYPES.reduce((a, t) => a + itemsAt(t.col, l.id, false).length, 0);
      if (!confirm('Delete "' + l.name + '"?\n\nNothing else is deleted: ' + (n ? n + ' place(s) inside move up one level, and ' : '') + (linked ? linked + ' linked item(s)' : 'anything linked') + ' move to ' + (l.parentId && locOf(l.parentId) ? '"' + locOf(l.parentId).name + '"' : 'no place (they stay in your lists)') + '.')) return;
      await api('DELETE', '/api/locations/' + l.id); el.close(); await load();
      go(l.parentId && locOf(l.parentId) ? { name: 'location', id: l.parentId } : { name: 'myhome' }); toast('Place deleted');
    };
    const mv = el.querySelector('#moveAll');
    if (mv) mv.onclick = () => { el.close(); moveContentsSheet(l); };
  });
  return el;
}
// Quick add: several rooms in one go (tap suggestions, or type your own, comma separated).
function quickRoomsSheet(parentId) {
  const parent = parentId ? locOf(parentId) : null, outdoor = parent && parent.kind === 'outdoor';
  const sugg = outdoor ? OUTDOOR_SUGGEST : ROOM_SUGGEST, have = new Set(locKids(parentId).map(x => x.name.toLowerCase()));
  sheet(`<h3>Add several places${parent ? ' to ' + esc(parent.name) : ''}</h3>
    <div class="chips" id="qr">${sugg.filter(n => !have.has(n.toLowerCase())).map(n => `<span class="chip" data-n="${esc(n)}">${esc(n)}</span>`).join('')}</div>
    <label>Or type names, separated by commas</label><input name="more" placeholder="e.g. Guest room, Sunroom">
    <div class="actions"><button class="btn sec" id="cancel">Cancel</button><button class="btn" id="ok">Add</button></div>`,
  el => {
    el.querySelector('#cancel').onclick = el.close;
    el.querySelector('#qr').onclick = e => { if (e.target.dataset.n) e.target.classList.toggle('on'); };
    el.querySelector('#ok').onclick = async () => {
      const names = [...el.querySelectorAll('#qr .chip.on')].map(c => c.dataset.n).concat(val(el, 'more').split(',').map(x => x.trim()).filter(Boolean));
      const uniq = [...new Set(names)].slice(0, 40); if (!uniq.length) return toast('Pick or type at least one');
      for (const n of uniq) await api('POST', '/api/locations', { name: n, kind: outdoor ? 'outdoor' : 'room', parentId: parentId || '' });
      el.close(); await load(); render(); toast(uniq.length + ' added');
    };
  });
}
// Quick start: a building with its floors.
function quickHouseSheet() {
  const FL = ['Main floor', 'Upstairs', 'Basement', 'Attic', 'Garage'];
  sheet(`<h3>Set up my home</h3><label>Building name</label><input name="b" value="Main house">
    <label>Floors / levels</label><div class="chips" id="fl">${FL.map((n, i) => `<span class="chip ${i < 2 ? 'on' : ''}" data-n="${n}">${n}</span>`).join('')}</div>
    <label><input type="checkbox" name="yard" checked style="width:auto;margin-right:8px">Also add Outdoor (yard, driveway, roof…)</label>
    <p class="small">You can rename, add rooms and rearrange anything afterwards.</p>
    <div class="actions"><button class="btn sec" id="cancel">Cancel</button><button class="btn" id="ok">Create</button></div>`,
  el => {
    el.querySelector('#cancel').onclick = el.close;
    el.querySelector('#fl').onclick = e => { if (e.target.dataset.n) e.target.classList.toggle('on'); };
    el.querySelector('#ok').onclick = async () => {
      const name = val(el, 'b') || 'Main house';
      const b = await api('POST', '/api/locations', { name, kind: 'building' });
      let i = 0; for (const c of el.querySelectorAll('#fl .chip.on')) await api('POST', '/api/locations', { name: c.dataset.n, kind: 'floor', parentId: b.id, order: i++ });
      if (el.querySelector('[name=yard]').checked) await api('POST', '/api/locations', { name: 'Outdoor', kind: 'outdoor', icon: '🌳' });
      el.close(); await load(); go({ name: 'location', id: b.id });
    };
  });
}
function newLocationMenu(parentId) {
  sheet(`<h3>Add a place</h3><div class="actions" style="flex-direction:column">${Object.entries(LOC_KINDS).map(([k, v]) => `<button class="btn sec" data-k="${k}">${v.icon} ${v.label}</button>`).join('')}</div>`,
    el => el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { el.close(); locationForm(null, parentId, b.dataset.k); }));
}

// ----- Linking things to places -----
// From the item side: tick the places an item lives in.
function locPickerSheet(col, item) {
  const flat = locFlat(), cur = new Set(item.locationIds || []), t = locTypeOf(col);
  if (!flat.length) return sheet('<h3>📍 Places</h3><p class="small">Add your rooms first in My Home, then link things to them.</p><div class="actions"><button class="btn" id="go">Open My Home</button></div>', el => { el.querySelector('#go').onclick = () => { el.close(); navTo('myhome'); }; });
  sheet(`<h3>📍 Where is “${esc(t ? t.name(item) : item.title || item.name)}”?</h3><p class="small" style="margin-top:0">Pick every place it belongs to. Its history stays with it wherever you move it.</p>
    ${flat.map(x => `<label class="pick" style="padding-left:${4 + x.depth * 18}px"><input type="checkbox" value="${x.l.id}" ${cur.has(x.l.id) ? 'checked' : ''}> ${locIconHtml(x.l)} ${esc(x.l.name)}</label>`).join('')}
    <div class="actions"><button class="btn sec" id="cancel">Cancel</button><button class="btn" id="ok">Save</button></div>`,
  el => {
    el.querySelector('#cancel').onclick = el.close;
    el.querySelector('#ok').onclick = async () => {
      const ids = [...el.querySelectorAll('input:checked')].map(i => i.value);
      await api('PUT', '/api/' + col + '/' + item.id, { locationIds: ids }); el.close(); await load(); render(); toast('Places saved');
    };
  });
}
const locLine = (col, x) => {
  const n = locNames(x.locationIds);
  return `<div class="row" data-locedit="${col}:${x.id}" style="margin:8px 0"><div class="thumb">📍</div><div class="grow"><div class="s">Place</div><div class="t">${n.length ? esc(n.join(', ')) : '<span class="small">Not linked to a place</span>'}</div></div><span class="pill">Change</span></div>`;
};
// From the place side: tick existing items to link here.
function linkHereSheet(l, type) {
  type = type || LOC_TYPES[0].col; const t = locTypeOf(type);
  const list = (S[type] || []).filter(x => !(x.locationIds || []).includes(l.id));
  sheet(`<h3>Link to ${esc(l.name)}</h3><div class="chips" id="lt">${LOC_TYPES.map(x => `<span class="chip ${x.col === type ? 'on' : ''}" data-c="${x.col}">${x.icon} ${x.label}</span>`).join('')}</div>
    ${list.length ? list.map(x => `<label class="pick"><input type="checkbox" value="${x.id}"> ${t.icon} ${esc(t.name(x))} <span class="small">${esc(t.sub(x))}</span></label>`).join('') : '<div class="empty small">Nothing left to link in this list.</div>'}
    <div class="actions"><button class="btn sec" id="cancel">Cancel</button><button class="btn" id="ok" ${list.length ? '' : 'disabled'}>Link ticked</button></div>`,
  el => {
    el.querySelector('#cancel').onclick = el.close;
    el.querySelector('#lt').onclick = e => { const c = e.target.dataset.c; if (c) { el.close(); linkHereSheet(l, c); } };
    el.querySelector('#ok').onclick = async () => {
      const ids = [...el.querySelectorAll('input:checked')].map(i => i.value); if (!ids.length) return toast('Tick something first');
      for (const id of ids) { const x = S[type].find(y => y.id === id); await api('PUT', '/api/' + type + '/' + id, { locationIds: [...(x.locationIds || []), l.id] }); }
      el.close(); await load(); render(); toast(ids.length + ' linked');
    };
  });
}
// Move everything linked to one place over to another (history entries keep their dates, costs and files).
function moveContentsSheet(l) {
  const flat = locFlat().filter(x => x.l.id !== l.id);
  if (!flat.length) return toast('Add another place first');
  sheet(`<h3>Move everything from “${esc(l.name)}”</h3><p class="small" style="margin-top:0">Appliances, systems, inventory, tasks, history, documents, projects and home info linked here will be linked to the place you choose instead. Nothing is deleted.</p>
    <label>Move to</label><select name="to">${flat.map(x => `<option value="${x.l.id}">${'  '.repeat(x.depth)}${esc(x.l.name)}</option>`).join('')}</select>
    <div class="actions"><button class="btn sec" id="cancel">Cancel</button><button class="btn" id="ok">Move</button></div>`,
  el => {
    el.querySelector('#cancel').onclick = el.close;
    el.querySelector('#ok').onclick = async () => {
      const to = val(el, 'to'); let n = 0;
      for (const t of LOC_TYPES) for (const x of S[t.col].filter(y => (y.locationIds || []).includes(l.id))) {
        await api('PUT', '/api/' + t.col + '/' + x.id, { locationIds: [...new Set(x.locationIds.map(i => (i === l.id ? to : i)))] }); n++;
      }
      el.close(); await load(); render(); toast(n + ' moved');
    };
  });
}

// ----- Events -----
document.addEventListener('click', e => {
  const q = s => e.target.closest(s); let el;
  if ((el = q('[data-loc]'))) return go({ name: 'location', id: el.dataset.loc });
  if ((el = q('[data-locedit]'))) {
    const [col, id] = el.dataset.locedit.split(':'), item = (S[col] || []).find(x => x.id === id); if (!item) return;
    const sh = q('.sheet-bg'); if (sh) sh.remove(); return locPickerSheet(col, item);
  }
  if (q('#fabLoc')) return newLocationMenu(view.name === 'location' ? view.id : '');
  if (q('#editLoc')) return locationForm(locOf(view.id));
  if (q('#locAttach')) { const l = locOf(view.id); return attachFilesSheet({ title: 'Add to ' + l.name, meta: { locationIds: [l.id], areaId: '' }, cats: ['Photo', 'Receipt', 'Manual', 'Warranty', 'Other'] }); }
  if (q('#linkHere')) return linkHereSheet(locOf(view.id));
  if ((el = q('[data-x]')) && ['newloc', 'quickrooms', 'quickhouse'].includes(el.dataset.x) && !q('.sheet')) {
    const x = el.dataset.x, parent = el.dataset.parent || '';
    return x === 'quickhouse' ? quickHouseSheet() : x === 'quickrooms' ? quickRoomsSheet(parent) : newLocationMenu(parent);
  }
});

// Collapse / expand a branch without opening the place.
document.addEventListener('click', e => {
  const t = e.target.closest('[data-ltog]'); if (!t) return;
  e.stopImmediatePropagation(); locToggle(t.dataset.ltog); render();
}, true);
