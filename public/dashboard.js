'use strict';
// Dashboard: a set of widgets, each built only from the person's real data. Which ones show, and in what order, is
// saved in settings (so it follows them between the browser and, via the same server, other browsers).

const DASH_CSS = `.dash{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:4px 18px;align-items:start}
.dash .w{min-width:0}.dash .w.wide{grid-column:1/-1}
.dash .wh{display:flex;align-items:center;justify-content:space-between}
.dash .wh h2{margin-right:8px}.dash .wh a{font-size:13px;color:var(--link);cursor:pointer;text-decoration:none;margin-top:12px}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px}
.tile{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px;cursor:pointer}
.tile .n{font-size:22px;font-weight:700}.tile .l{font-size:13px;color:var(--mut)}
.bars{display:flex;align-items:flex-end;gap:8px;height:90px;margin-top:8px}
.bars div.c{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;font-size:11px;color:var(--mut)}
.bars div.c i{display:block;width:100%;background:var(--acc);border-radius:6px 6px 0 0;min-height:2px}
.cz{display:flex;align-items:center;gap:8px}.cz .grow{flex:1}`;
(function () { const st = document.createElement('style'); st.textContent = DASH_CSS; document.head.appendChild(st); })();

const wHead = (title, go) => `<div class="wh"><h2>${title}</h2>${go ? `<a data-go="${go[0]}">${go[1]} ›</a>` : ''}</div>`;
const monthKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');

const DASH_WIDGETS = [
  { id: 'attention', title: 'Needs attention', wide: false, render() {
    const att = attention(), over = att.filter(x => x.n < 0);
    if (!att.length) return wHead('Needs attention') + '<div class="banner" style="border-color:color-mix(in srgb,var(--acc) 40%,transparent);background:color-mix(in srgb,var(--acc) 8%,transparent)"><b>✓ All caught up</b><div class="small">Nothing is overdue, and no warranty or document is about to expire.</div></div>';
    return wHead('Needs attention') + `<div class="banner ${over.length ? 'bad' : ''}"><b>${over.length ? over.length + ' overdue · ' : ''}${att.length} need attention</b></div>` +
      att.slice(0, 6).map(x => x.kind === 'task' ? taskRow(x.t, true) : x.kind === 'warranty' ? `<div class="row" data-appl="${x.x.id}"><div class="thumb">🔌</div><div class="grow"><div class="t">${esc(x.x.name)}</div><div class="s">Warranty ends ${fmt(x.x.warrantyEnd)}</div></div><span class="pill warn">${x.n}d left</span></div>` :
        `<div class="row" data-doc="${x.d.id}"><div class="thumb">📄</div><div class="grow"><div class="t">${esc(x.d.title)}</div><div class="s">${esc(x.d.category || '')} · expires ${fmt(x.d.expires)}</div></div><span class="pill ${x.n < 0 ? 'bad' : 'warn'}">${x.n < 0 ? 'Expired' : x.n + 'd left'}</span></div>`).join('') +
      (att.length > 6 ? `<div class="small" style="margin:4px 0 12px">+ ${att.length - 6} more</div>` : '');
  } },
  { id: 'coming', title: 'Coming up', render() {
    const t = S.tasks.filter(x => x.nextDue && days(x.nextDue) > 14 && days(x.nextDue) <= 60).sort((a, b) => a.nextDue < b.nextDue ? -1 : 1);
    return t.length ? wHead('Coming up · next 60 days') + t.slice(0, 5).map(x => taskRow(x, true)).join('') : '';
  } },
  { id: 'season', title: 'This season', wide: true, render: () => seasonCard() },
  { id: 'rooms', title: 'Places', render() {
    const L = S.locations || [];
    if (!L.length) return wHead('Places') + '<div class="card"><p class="small" style="margin-top:0">Organise your home by building, floor and room, and link equipment, inventory and maintenance to where they are.</p><button class="btn" data-go="myhome">Set up my home</button></div>';
    const rooms = L.filter(l => l.kind === 'room' || l.kind === 'outdoor' || l.kind === 'other').map(l => ({ l, st: locStats(l.id) }))
      .sort((a, b) => (b.st.over - a.st.over) || (b.st.soon - a.st.soon) || (b.st.equip + b.st.inv) - (a.st.equip + a.st.inv));
    return wHead('Places', ['myhome', 'All']) + (rooms.length ? rooms.slice(0, 5).map(x => locRow(x.l, 0)).join('') : L.slice(0, 5).map(l => locRow(l, 0)).join(''));
  } },
  { id: 'projects', title: 'Projects in progress', render() {
    const p = S.projects.filter(x => x.status === 'active'); if (!p.length) return '';
    return wHead('Projects in progress', ['projects', 'All']) + p.slice(0, 4).map(x => {
      const sp = projSpent(x), b = num(x.budget), pc = projPct(x);
      return `<div class="row" data-proj="${x.id}"><div class="thumb">🏗️</div><div class="grow"><div class="t">${esc(x.title)}</div><div class="s">${sp || b ? money(sp) + (b ? ' of ' + money(b) : ' spent') : 'No costs yet'}${pc != null ? ' · ' + pc + '% of steps' : ''}</div>${bar(pc != null ? pc : b ? Math.min(100, Math.round(100 * sp / b)) : null)}</div>${b && sp > b ? '<span class="pill bad">Over budget</span>' : ''}</div>`;
    }).join('');
  } },
  { id: 'recent', title: 'Recent activity', render() {
    const r = S.records.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 5);
    return r.length ? wHead('Recent activity') + r.map(recRow).join('') : wHead('Recent activity') + '<div class="small" style="margin-bottom:8px">Nothing logged yet. Mark a task done or log work to see it here.</div>';
  } },
  { id: 'spending', title: 'Spending', render() {
    const costly = S.records.filter(r => recCost(r) && r.date); if (!costly.length) return '';
    const now = new Date(), months = []; for (let i = 5; i >= 0; i--) months.push(new Date(now.getFullYear(), now.getMonth() - i, 1));
    const tot = months.map(d => costly.filter(r => r.date.startsWith(monthKey(d))).reduce((s, r) => s + recCost(r), 0)), max = Math.max(...tot, 1), sp = spend(S.records);
    return wHead('Spending', ['report', 'Report']) + `<div class="card"><div class="two"><div><div class="small">This year</div><div class="big2">${money(sp.yr)}</div></div><div><div class="small">All time</div><div class="big2">${money(sp.all)}</div></div></div>
      <div class="bars" aria-label="Spending by month, last 6 months">${months.map((d, i) => `<div class="c"><span>${tot[i] ? '$' + Math.round(tot[i]).toLocaleString() : ''}</span><i style="height:${Math.round(70 * tot[i] / max)}%"></i><span>${d.toLocaleString(undefined, { month: 'short' })}</span></div>`).join('')}</div></div>`;
  } },
  { id: 'glance', title: 'At a glance', wide: true, render() {
    const val = S.belongings.reduce((s, b) => s + num(b.value) * (num(b.qty) || 1), 0);
    const tiles = [['myhome', (S.locations || []).length, 'Places'], ['appliances', S.appliances.length, 'Equipment'], ['belongings', S.belongings.length, 'Inventory items' + (val ? ' · ' + money(val).replace(/\.00$/, '') : '')],
      ['docs', S.documents.length, 'Documents'], ['report', S.records.length, 'History entries'], ['myhome', S.tasks.length, 'Maintenance tasks']];
    return wHead('At a glance') + '<div class="tiles">' + tiles.map(([g, n, l]) => `<div class="tile" data-go="${g}"><div class="n">${n}</div><div class="l">${esc(l)}</div></div>`).join('') + '</div>';
  } },
  { id: 'areas', title: 'Systems & areas', wide: true, render() { return S.areas.length ? wHead('Systems & areas') + areaGrid() : ''; } },
];
const DASH_DEFAULT = ['attention', 'coming', 'season', 'rooms', 'projects', 'recent', 'spending', 'glance', 'areas'];

function dashLayout() {
  const saved = (S.settings && S.settings.dashboard) || {}, known = DASH_WIDGETS.map(w => w.id);
  const order = [...(saved.order || []).filter(i => known.includes(i)), ...DASH_DEFAULT.filter(i => !(saved.order || []).includes(i))];
  return { order, hidden: new Set((saved.hidden || []).filter(i => known.includes(i))) };
}
function renderDashboard() {
  const lay = dashLayout();
  const parts = lay.order.filter(id => !lay.hidden.has(id)).map(id => {
    const w = DASH_WIDGETS.find(x => x.id === id), html = w.render();
    return html ? `<section class="w ${w.wide ? 'wide' : ''}" data-w="${id}">${html}</section>` : '';
  }).filter(Boolean);
  const empty = !S.areas.length && !(S.locations || []).length && !S.tasks.length && !S.appliances.length;
  return `<div class="cz" style="margin-bottom:4px"><div class="grow small">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div><button class="btn sec sm" id="dashCustomize">⚙️ Customize</button></div>` +
    (empty ? `<div class="empty"><div class="big">🏡</div><p><b>Welcome to HomeLogger</b><br>Start by setting up your home, adding a system you maintain, or the equipment you own.</p><button class="btn" data-go="myhome">Set up my home</button> <button class="btn sec" data-go="appliances">Add equipment</button></div>` : '') +
    `<div class="dash">${parts.join('')}</div><button class="fab" id="fabDash" aria-label="Add">+</button>`;
}
function dashCustomizeSheet() {
  const lay = dashLayout(); let order = lay.order.slice(); const hidden = new Set(lay.hidden);
  const draw = el => {
    el.querySelector('#dl').innerHTML = order.map((id, i) => {
      const w = DASH_WIDGETS.find(x => x.id === id);
      return `<div class="row" style="margin-bottom:6px"><label class="pick" style="flex:1;border:0;padding:0"><input type="checkbox" data-id="${id}" ${hidden.has(id) ? '' : 'checked'}> ${esc(w.title)}</label>
        <button class="btn sec sm" data-mv="${i}:-1" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>▲</button><button class="btn sec sm" data-mv="${i}:1" aria-label="Move down" ${i === order.length - 1 ? 'disabled' : ''}>▼</button></div>`;
    }).join('');
  };
  sheet(`<h3>Customize dashboard</h3><p class="small" style="margin-top:0">Choose what to show and the order. Widgets with no data stay hidden until you have some.</p><div id="dl"></div>
    <div class="actions"><button class="btn sec" id="reset">Reset</button><button class="btn" id="ok">Done</button></div>`,
  el => {
    draw(el);
    el.onclick = e => {
      const mv = e.target.closest('[data-mv]');
      if (mv) { const [i, d] = mv.dataset.mv.split(':').map(Number); const j = i + d; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; draw(el); }
      const cb = e.target.closest('input[data-id]'); if (cb) { cb.checked ? hidden.delete(cb.dataset.id) : hidden.add(cb.dataset.id); }
    };
    el.querySelector('#reset').onclick = () => { order = DASH_DEFAULT.slice(); hidden.clear(); draw(el); };
    el.querySelector('#ok').onclick = async () => {
      try { S.settings = await api('PUT', '/api/settings', { dashboard: { order, hidden: [...hidden] } }); } catch (e) { toast('Could not save'); }
      el.close(); await load(); render();
    };
  });
}
document.addEventListener('click', e => { if (e.target.closest('#dashCustomize')) dashCustomizeSheet(); });

function dashAddSheet() {
  const items = [['place', '📍 Place (room, floor, outdoor)', () => newLocationMenu('')], ['area', '🧰 System / area (HVAC, roof…)', () => areaForm()], ['appl', '🔌 Equipment', () => applianceForm()],
    ['bel', '🛋️ Inventory item', () => belongingForm()], ['proj', '🏗️ Project', () => projectForm()], ['doc', '📎 Document / receipt', () => docForm('')]];
  sheet('<h3>Add</h3><div class="actions" style="flex-direction:column">' + items.map(([k, l], i) => `<button class="btn ${i ? 'sec' : ''}" data-k="${k}">${l}</button>`).join('') + '</div>',
    el => el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { el.close(); items.find(x => x[0] === b.dataset.k)[2](); }));
}
document.addEventListener('click', e => { if (e.target.closest('#fabDash')) dashAddSheet(); });
