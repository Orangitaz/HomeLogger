'use strict';
// Records and More hubs, plus the sub-navigation strip shown inside My Home and Records.
// These are navigation pages only: they read existing data and link to the existing screens. They store nothing.

const SUBNAV = {
  myhome: [['myhome', 'Places'], ['appliances', 'Appliances & Systems']],
  records: [['records', 'Overview'], ['docs', 'Documents'], ['belongings', 'Inventory'], ['projects', 'Projects'], ['expenses', 'Expenses'], ['contacts', 'Contacts'], ['info', 'Home info'], ['report', 'Reports']],
};
// Screens that show the strip, and which tab they light up.
const SUBNAV_TAB = { myhome: 'myhome', appliances: 'appliances', warranties: 'appliances', labels: 'appliances', records: 'records', docs: 'docs', belongings: 'belongings', projects: 'projects', expenses: 'expenses', contacts: 'contacts', info: 'info', report: 'report' };
function subNavHtml() {
  const tab = SUBNAV_TAB[view.name]; if (!tab) return '';
  const sec = sectionOf(view.name), list = SUBNAV[sec]; if (!list) return '';
  return '<nav class="subnav noprint" aria-label="' + esc(TITLES[sec]) + ' sections">' + list.map(([v, t]) => `<button data-go="${v}"${v === tab ? ' aria-current="page" class="on"' : ''}>${esc(t)}</button>`).join('') + '</nav>';
}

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
function renderRecords() {
  return '<p class="small" style="margin:2px 2px 12px">Everything you keep about your home, in one place. Each item links back to the place, appliance or project it belongs to.</p>'
    + recordsHubItems().map(([v, ic, t, s]) => `<div class="row" data-go="${v}" role="link" tabindex="0"><div class="thumb">${ic}</div><div class="grow"><div class="t">${esc(t)}</div><div class="s">${esc(s)}</div></div><span class="small" aria-hidden="true">›</span></div>`).join('');
}

const MORE_ITEMS = [
  ['settings', '', '⚙️', 'Settings and backups', 'Download a full backup, restore, appearance'],
  ['settings', 'sync', '🔄', 'Sync with TrueNAS', 'Android: keep this phone and your server in step'],
  ['settings', 'reminders', '🔔', 'Reminders', 'ntfy, webhook, Home Assistant notify, phone notifications'],
  ['settings', 'ha', '🏠', 'Home Assistant', 'Optional: live sensor values on places and appliances'],
  ['settings', 'security', '🛡️', 'Security and activity', 'Password status, recent activity, backups, data check'],
];
const MORE_FOCUS = { sync: '#syUrl', reminders: '#remCard, #notifyCard', ha: '#haSet', security: '#secCard' };
function renderMore() {
  const items = MORE_ITEMS.filter(x => x[1] !== 'sync' || LOCAL).filter(x => !LOCAL || !['ha', 'security'].includes(x[1]));
  return '<p class="small" style="margin:2px 2px 12px">Settings and administration. Everyday browsing lives in My Home, Maintenance and Records.</p>'
    + items.map(([v, f, ic, t, s]) => `<div class="row" data-go="${v}" data-focus="${f}" role="link" tabindex="0"><div class="thumb">${ic}</div><div class="grow"><div class="t">${esc(t)}</div><div class="s">${esc(s)}</div></div><span class="small" aria-hidden="true">›</span></div>`).join('')
    + '<div class="small" style="margin:14px 2px" id="moreVer">HomeLogger ' + (LOCAL ? esc(APP_VERSION) : '') + '</div>';
}
function mountMore() { if (!LOCAL) fetch('/api/version').then(r => r.json()).then(v => { const e = document.getElementById('moreVer'); if (e) e.textContent = 'HomeLogger ' + v.version; }).catch(() => {}); }
// After a screen is drawn, scroll to the card the user asked for (More -> Settings shortcuts).
function applyViewFocus() {
  if (!view.focus) return;
  const sel = MORE_FOCUS[view.focus], el = sel && document.querySelector(sel); view.focus = '';
  if (el) { const c = el.closest('.card') || el; c.scrollIntoView({ block: 'start' }); }
}
// Row-style links activate with the keyboard too.
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.row[role=link]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('click', e => {
  const f = e.target.closest('[data-focus]'); if (f && f.dataset.go) { e.stopImmediatePropagation(); go({ name: f.dataset.go, focus: f.dataset.focus }); }
}, true);
