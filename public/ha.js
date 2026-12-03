'use strict';
// Home Assistant (optional, server only). Settings keep the address and token on the server; the browser never sees the token.
// Linked entities are shown read-only on a place or an appliance. Nothing here edits your maintenance history.

const haOn = () => !LOCAL && !!(S.settings && S.settings.ha && S.settings.ha.configured);
const HA_NICE = { on: 'On', off: 'Off', open: 'Open', closed: 'Closed', locked: 'Locked', unlocked: 'Unlocked', home: 'Home', not_home: 'Away', unavailable: 'Unavailable', unknown: 'Unknown', heat: 'Heating', cool: 'Cooling', idle: 'Idle' };
const haValue = s => (HA_NICE[s.state] || s.state) + (s.unit && !HA_NICE[s.state] ? ' ' + s.unit : '');
const haItem = (col, id) => (col === 'locations' ? S.locations : S.appliances).find(x => x.id === id);

function haCardHtml(col, item) {
  if (!haOn()) return '';
  const ids = item.haEntities || [];
  return `<div class="card noprint" id="haCard" data-col="${col}" data-id="${item.id}"><div class="two" style="align-items:center"><b style="flex:1">🏠 Home Assistant</b><button class="btn sm sec" id="haLink">+ Link</button></div>
    <div id="haRows" class="small" style="margin-top:6px">${ids.length ? 'Loading…' : 'Nothing linked. Link a sensor, switch or door to see its live value here.'}</div></div>`;
}
async function haRefresh(card) {
  const col = card.dataset.col, it = haItem(col, card.dataset.id), rows = card.querySelector('#haRows'); if (!it) return;
  const ids = it.haEntities || []; if (!ids.length) return;
  try {
    const { states } = await api('GET', '/api/ha/states?ids=' + encodeURIComponent(ids.join(',')));
    rows.innerHTML = states.map(s => `<div class="row" style="padding:6px 0"><div class="grow"><div class="t">${esc(s.name)}</div><div class="s">${esc(s.id)}</div></div><b${s.state === 'unavailable' ? ' style="opacity:.6"' : ''}>${esc(haValue(s))}</b><button class="btn sm sec" data-haun="${esc(s.id)}" aria-label="Unlink ${esc(s.name)}">✕</button></div>`).join('')
      + '<div class="small" style="margin-top:4px"><a href="#" id="haReload">Refresh</a></div>';
  } catch (e) {
    rows.innerHTML = `<span style="color:var(--bad-t)">${esc(e.message)}</span> <a href="#" id="haReload">Try again</a>` + ids.map(i => `<div class="row" style="padding:6px 0"><div class="grow"><div class="s">${esc(i)}</div></div><button class="btn sm sec" data-haun="${esc(i)}" aria-label="Unlink ${esc(i)}">✕</button></div>`).join('');
  }
}
// The page is rebuilt as a string, so look for a fresh card after every render.
new MutationObserver(() => { const c = document.getElementById('haCard'); if (c && !c.dataset.done) { c.dataset.done = '1'; haRefresh(c); } }).observe(document.body, { childList: true, subtree: true });

async function haSetLinks(card, ids) {
  await api('PUT', '/api/' + card.dataset.col + '/' + card.dataset.id, { haEntities: ids });
  await load(); render();
}
async function haPicker(card) {
  const it = haItem(card.dataset.col, card.dataset.id); let all = [], q = '', dom = 'all';
  sheet(`<h3>Link an entity</h3><input id="haQ" type="search" placeholder="Search by name or id…"><div class="chips" id="haDoms"></div><div id="haList" class="small" style="max-height:50vh;overflow:auto">Loading…</div><div class="actions"><button class="btn sec" id="cancel">Close</button></div>`, async el => {
    el.querySelector('#cancel').onclick = el.close;
    const draw = () => {
      const have = new Set(it.haEntities || []), doms = [...new Set(all.map(e => e.domain))].sort();
      el.querySelector('#haDoms').innerHTML = ['all', ...doms].map(d => `<span class="chip ${dom === d ? 'on' : ''}" data-hadom="${d}">${d === 'all' ? 'All' : d}</span>`).join('');
      const list = all.filter(e => !have.has(e.id) && (dom === 'all' || e.domain === dom) && (!q || (e.name + ' ' + e.id).toLowerCase().includes(q))).slice(0, 60);
      el.querySelector('#haList').innerHTML = list.length ? list.map(e => `<div class="row" data-hapick="${esc(e.id)}" style="padding:6px 0"><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${esc(e.id)}</div></div><span>${esc(haValue(e))}</span></div>`).join('') : 'No matching entities.';
    };
    el.addEventListener('input', e => { if (e.target.id === 'haQ') { q = e.target.value.toLowerCase().trim(); draw(); } });
    el.addEventListener('click', async e => {
      const d = e.target.closest('[data-hadom]'), p = e.target.closest('[data-hapick]');
      if (d) { dom = d.dataset.hadom; draw(); }
      if (p) { el.close(); await haSetLinks(card, [...(it.haEntities || []), p.dataset.hapick]); toast('Linked'); }
    });
    try { all = (await api('GET', '/api/ha/entities')).entities; draw(); } catch (err) { el.querySelector('#haList').textContent = err.message; }
  });
}
document.addEventListener('click', async e => {
  const card = e.target.closest('#haCard');
  if (e.target.closest('#haLink')) return haPicker(document.getElementById('haCard'));
  if (e.target.closest('#haReload')) { e.preventDefault(); const c = document.getElementById('haCard'); c.querySelector('#haRows').textContent = 'Loading…'; return haRefresh(c); }
  const un = e.target.closest('[data-haun]');
  if (un && card) { const it = haItem(card.dataset.col, card.dataset.id); return haSetLinks(card, (it.haEntities || []).filter(x => x !== un.dataset.haun)); }
});

// ---- Settings ----
function haSettingsCard() {
  if (LOCAL) return '<h2>Home Assistant</h2><div class="card"><p class="small" style="margin:0">Home Assistant is set up on your HomeLogger server (Settings there). This phone app does not talk to it directly.</p></div>';
  const h = (S.settings && S.settings.ha) || {};
  return `<h2>Home Assistant (optional)</h2><div class="card" id="haSet"><p class="small" style="margin-top:0">Show live sensors, switches and doors on a place or appliance, and send reminders through your Home Assistant notify service. HomeLogger only reads from Home Assistant, and the token stays on this server. Leave it empty and nothing changes.</p>
    <label>Home Assistant address</label><input id="haUrl" placeholder="http://homeassistant.local:8123" value="${esc(h.url || '')}" autocapitalize="off" autocorrect="off">
    <label>Long-lived access token ${h.tokenSet ? '(saved, leave blank to keep)' : ''}</label><input id="haTok" type="password" autocomplete="off" placeholder="Profile → Security → Long-lived access tokens">
    <label>Notify service for reminders (optional)</label><input id="haNotify" placeholder="mobile_app_your_phone" value="${esc(h.notify || '')}" autocapitalize="off">
    <div class="actions"><button class="btn" id="haSave">Save</button><button class="btn sec" id="haTest">Test connection</button>${h.url ? '<button class="btn bad" id="haOff">Remove</button>' : ''}</div>
    <div class="small" id="haOut" style="margin-top:8px;white-space:pre-wrap"></div></div>`;
}
function mountHA() {
  const c = document.getElementById('haSet'); if (!c) return;
  const out = t => { document.getElementById('haOut').textContent = t; }, v = id => document.getElementById(id).value.trim();
  const ha = extra => ({ ha: Object.assign({ url: v('haUrl'), token: v('haTok'), notify: v('haNotify') }, extra || {}) });
  document.getElementById('haSave').onclick = async () => { try { await api('PUT', '/api/settings', ha()); await load(); render(); toast('Saved'); } catch (e) { out('Could not save: ' + e.message); } };
  document.getElementById('haTest').onclick = async () => {
    out('Testing…');
    try { const r = await api('POST', '/api/ha/test', { url: v('haUrl'), token: v('haTok') }); out('Connected to Home Assistant ' + r.version + (r.name ? ' (' + r.name + ')' : '') + '.\nPress Save to keep these settings.'); } catch (e) { out(e.message); }
  };
  const off = document.getElementById('haOff');
  if (off) off.onclick = async () => { if (!confirm('Remove the Home Assistant connection? Links on places and appliances are kept.')) return; await api('PUT', '/api/settings', { ha: { url: '', clearToken: true } }); await load(); render(); };
}
