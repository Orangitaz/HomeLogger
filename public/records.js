'use strict';
// Records and More hubs, plus the sub-navigation strip shown inside My Home and Records.
// These are navigation pages only: they read existing data and link to the existing screens. They store nothing.

const SUBNAV = {
  myhome: [['myhome', 'Places'], ['appliances', 'Appliances & Systems']],
  records: [['records', 'Overview'], ['docs', 'Documents'], ['belongings', 'Inventory'], ['projects', 'Projects'], ['expenses', 'Expenses'], ['contacts', 'Contacts'], ['info', 'Home info'], ['report', 'Reports']],
};
// Screens that show the strip, and which tab they light up.
const SUBNAV_TAB = { document: 'docs', belonging: 'belongings', myhome: 'myhome', appliances: 'appliances', warranties: 'appliances', labels: 'appliances', records: 'records', docs: 'docs', belongings: 'belongings', projects: 'projects', expenses: 'expenses', contacts: 'contacts', info: 'info', report: 'report' };
function subNavHtml() {
  const tab = SUBNAV_TAB[view.name]; if (!tab) return '';
  const sec = sectionOf(view.name), list = SUBNAV[sec]; if (!list) return '';
  return '<nav class="subnav noprint" aria-label="' + esc(TITLES[sec]) + ' sections">' + list.map(([v, t]) => `<button data-go="${v}"${v === tab ? ' aria-current="page" class="on"' : ''}>${esc(t)}</button>`).join('') + '</nav>';
}

// ---- Phase 4: links between records, deep links to detail sheets, and the hub's "needs attention" block ----
// Screens from which opening a document or inventory item uses its own address (#/document/<id>, #/belonging/<id>).
const DEEP_FROM = ['docs', 'belongings', 'search', 'records', 'document', 'belonging', 'home'];
// Chips that jump from a document to what it is filed to (place, appliance, work entry, project, inventory item).
function filedToHtml(d) {
  const c = [];
  for (const id of d.locationIds || []) { const l = locOf(id); if (l) c.push(`<span class="chip" data-loc="${l.id}" role="button" tabindex="0">📍 ${esc(l.name)}</span>`); }
  const ap = d.applianceId && S.appliances.find(x => x.id === d.applianceId); if (ap) c.push(`<span class="chip" data-appl="${ap.id}" role="button" tabindex="0">🔌 ${esc(ap.name)}</span>`);
  const r = d.recordId && S.records.find(x => x.id === d.recordId); if (r) c.push(`<span class="chip" data-rec="${r.id}" role="button" tabindex="0">🔧 ${esc(r.title || 'Work entry')}</span>`);
  const p = d.projectId && S.projects.find(x => x.id === d.projectId); if (p) c.push(`<span class="chip" data-proj="${p.id}" role="button" tabindex="0">🏗️ ${esc(p.title)}</span>`);
  const b = d.belongingId && S.belongings.find(x => x.id === d.belongingId); if (b) c.push(`<span class="chip" data-bel="${b.id}" role="button" tabindex="0">🛋️ ${esc(b.name)}</span>`);
  return c.length ? '<div class="small" style="margin:8px 0 4px">Go to</div><div class="chips" data-xl>' + c.join('') + '</div>' : '';
}
// A deep-link route shows the list screen with the detail sheet open on top. Closing the sheet goes back to the list.
let deepShown = '';
function openDeep() {
  const kind = view.name;
  if (kind !== 'document' && kind !== 'belonging') { deepShown = ''; return; }
  const key = kind + view.id; if (deepShown === key) return; deepShown = key;
  const item = kind === 'document' ? S.documents.find(d => d.id === view.id) : S.belongings.find(b => b.id === view.id);
  if (!item) { deepShown = ''; toast('That item no longer exists'); view = { name: kind === 'document' ? 'docs' : 'belongings' }; return render(); }
  document.querySelectorAll('.sheet-bg').forEach(x => x.remove());
  (kind === 'document' ? docView : belongingView)(item);
  const watch = bg => new MutationObserver((m, o) => {
    if (document.body.contains(bg)) return; o.disconnect();
    setTimeout(() => {   // an Edit button closes this sheet and opens another one: keep following
      const next = [...document.querySelectorAll('.sheet-bg')].pop();
      if (next) return watch(next);
      if (view.name === kind && view.id === item.id) { deepShown = ''; if (depth > 0) history.back(); else { view = { name: kind === 'document' ? 'docs' : 'belongings' }; render(); } }
    }, 0);
  }).observe(document.body, { childList: true });
  const first = [...document.querySelectorAll('.sheet-bg')].pop(); if (first) watch(first);
}
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.chip[data-loc],.chip[data-appl],.chip[data-rec],.chip[data-proj],.chip[data-bel]')) { e.preventDefault(); e.target.click(); } });

function recordsHubItems() {
  const docsExp = S.documents.filter(d => d.expires && days(d.expires) <= 60).length;
  const invVal = S.belongings.reduce((s, b) => s + num(b.value) * (num(b.qty) || 1), 0);
  const activeProj = S.projects.filter(p => (p.status || 'planned') === 'active').length;
  const sp = typeof spend === 'function' ? spend(S.records) : { yr: 0 };
  const info = S.facts.filter(f => f.category !== 'Codes & access' && !f.contactId).length;
  const n = (c, one, many) => c ? c + ' ' + (c === 1 ? one : many) : 'Nothing yet';
  return [
    ['docs', '📁', 'Documents', n(S.documents.length, 'document', 'documents') + (docsExp ? ' · ' + docsExp + ' expiring soon' : '') + ' · receipts, manuals, warranties, photos'],
    ['belongings', '🛋️', 'Inventory', n(S.belongings.length, 'item', 'items') + (invVal ? ' · ' + money(invVal) : '') + ' · belongings for insurance'],
    ['projects', '🏗️', 'Projects', n(S.projects.length, 'project', 'projects') + (activeProj ? ' · ' + activeProj + ' in progress' : '') + ' · budgets and checklists'],
    ['expenses', '💵', 'Expenses', (sp.yr ? money(sp.yr) + ' this year' : n(S.records.filter(r => num(r.cost) > 0).length, 'cost logged', 'costs logged')) + ' · by year, category, place and contractor'],
    ['contacts', '📇', 'Contacts', n(S.contacts.length, 'contact', 'contacts') + ' · contractors and service providers'],
    ['info', '🆘', 'Home information', n(info, 'item', 'items') + ' · shutoffs, breakers, utilities, paint, sizes'],
    ['report', '📄', 'Reports', 'Printable and CSV: binder, maintenance, costs, register, insurance, projects, directory'],
  ];
}
// Things worth a look, each linking to the list already filtered. Only shown when there is something to show.
function recordsAttention() {
  const exp = S.documents.filter(d => d.expires && days(d.expires) <= 60), un = S.documents.filter(d => !docLinked(d)), dup = S.documents.filter(dupDocs());
  const overBudget = S.projects.filter(p => p.status !== 'done' && projBudget(p) > 0 && S.records.filter(r => r.projectId === p.id).reduce((a, r) => a + recCost(r), 0) > projBudget(p));
  const rows = [
    exp.length && ['docs', { df: 'expiring' }, '⏳', exp.length + ' document' + (exp.length === 1 ? '' : 's') + ' expiring or expired', 'Warranties, policies and permits to renew'],
    un.length && ['docs', { df: 'unlinked' }, '📎', un.length + ' document' + (un.length === 1 ? '' : 's') + ' not filed to anything', 'Link them to a place, appliance or project'],
    dup.length && ['docs', { df: 'duplicates' }, '🗂️', dup.length + ' possible duplicate' + (dup.length === 1 ? '' : 's'), 'Same file added more than once'],
    overBudget.length && ['projects', {}, '💵', overBudget.length + ' project' + (overBudget.length === 1 ? '' : 's') + ' over budget', 'Actual spending is above the budget'],
  ].filter(Boolean);
  if (!rows.length) return '';
  return '<h2>Needs attention</h2>' + rows.map(([v, o, ic, t, s]) => `<div class="row" data-gov='${JSON.stringify(Object.assign({ name: v }, o))}' role="link" tabindex="0"><div class="thumb">${ic}</div><div class="grow"><div class="t">${esc(t)}</div><div class="s">${esc(s)}</div></div><span class="pill">View</span></div>`).join('');
}
document.addEventListener('click', e => { const g = e.target.closest('[data-gov]'); if (g) { e.stopImmediatePropagation(); try { go(JSON.parse(g.dataset.gov)); } catch (x) {} } }, true);
function renderRecords() {
  return '<p class="small" style="margin:2px 2px 12px">Everything you keep about your home, in one place. Each item links back to the place, appliance or project it belongs to.</p>'
    + recordsAttention() + '<h2>Browse</h2>'
    + recordsHubItems().map(([v, ic, t, s]) => `<div class="row" data-go="${v}" role="link" tabindex="0"><div class="thumb">${ic}</div><div class="grow"><div class="t">${esc(t)}</div><div class="s">${esc(s)}</div></div><span class="small" aria-hidden="true">›</span></div>`).join('');
}

const MORE_ITEMS = [
  ['settings', 'backup', '⚙️', 'Backups and appearance', 'Download a full backup, restore, theme, app updates'],
  ['settings', 'sync', '🔄', 'Sync with TrueNAS', 'Android: keep this phone and your server in step'],
  ['settings', 'reminders', '🔔', 'Reminders', 'ntfy, webhook, Home Assistant notify, phone notifications'],
  ['settings', 'ha', '🏠', 'Home Assistant', 'Optional: live sensor values on places and appliances'],
  ['settings', 'security', '🛡️', 'Security and activity', 'Password status, recent activity, backups, data check'],
];
function renderMore() {
  const items = MORE_ITEMS.filter(x => x[1] !== 'sync' || LOCAL).filter(x => !LOCAL || !['ha', 'security'].includes(x[1]));
  const upd = !LOCAL ? '' : UPDATE
    ? `<div class="banner"><b>Version ${esc(UPDATE)} is available</b><p class="small" style="margin:6px 0 10px">Install it over the current app. Your data stays on the phone.</p><a class="btn" href="${esc(UPDATE_URL)}">Download update</a><div class="small" style="margin-top:6px">${esc(UPDATE_FILE)}</div></div>`
    : `<div class="card"><div class="row" style="margin:0"><div class="thumb">⬆️</div><div class="grow"><div class="t">App updates</div><div class="s">Installed: ${esc(APP_VERSION)}${APP_VERSION === 'dev' ? '' : ' · no newer version found'}</div></div><button class="btn sec sm" id="updCheck">Check now</button></div></div>`;
  return upd + '<p class="small" style="margin:2px 2px 12px">Settings and administration. Everyday browsing lives in My Home, Maintenance and Records.</p>'
    + items.map(([v, f, ic, t, s]) => `<div class="row" data-go="${v}" data-focus="${f}" role="link" tabindex="0"><div class="thumb">${ic}</div><div class="grow"><div class="t">${esc(t)}</div><div class="s">${esc(s)}</div></div><span class="small" aria-hidden="true">›</span></div>`).join('')
    + '<div class="small" style="margin:14px 2px" id="moreVer">HomeLogger ' + (LOCAL ? esc(APP_VERSION) : '') + '</div>';
}
function mountMore() { const uc = document.getElementById('updCheck'); if (uc) uc.onclick = async () => { uc.disabled = true; uc.textContent = 'Checking…'; await checkUpdate(); if (!UPDATE) { uc.disabled = false; uc.textContent = 'Check now'; toast('You have the latest version'); } }; if (!LOCAL) fetch('/api/version').then(r => r.json()).then(v => { const e = document.getElementById('moreVer'); if (e) e.textContent = 'HomeLogger ' + v.version; }).catch(() => {}); }
// Row-style links activate with the keyboard too.
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.row[role=link]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('click', e => {
  const f = e.target.closest('[data-focus]'); if (f && f.dataset.go) { e.stopImmediatePropagation(); go({ name: f.dataset.go, only: f.dataset.focus }); }
}, true);
