'use strict';
// Universal Add: one + button everywhere. It knows where you are (a place, a system, a project, a piece of equipment)
// and fills that in for whatever you create, so new things land in the right spot without extra steps.

function addContext() {
  const v = view || {}, c = { label: '', areaId: '', locationIds: [], projectId: '', applianceId: '', primary: 'rec' };
  const byView = { appliances: 'appl', warranties: 'appl', belongings: 'bel', docs: 'doc', projects: 'proj', info: 'fact', myhome: 'place', contacts: 'contact', contact: 'contact' };
  if (byView[v.name]) c.primary = byView[v.name];
  if (v.name === 'location') { const l = locOf(v.id); if (l) { c.locationIds = [l.id]; c.label = '📍 ' + l.name; c.primary = 'appl'; } }
  else if (v.name === 'area') { const a = areaOf(v.id); if (a) { c.areaId = a.id; c.label = (a.icon || '') + ' ' + a.name; c.primary = 'rec'; } }
  else if (v.name === 'project') { const p = S.projects.find(x => x.id === v.id); if (p) { c.projectId = p.id; c.areaId = p.areaId || ''; c.locationIds = (p.locationIds || []).slice(); c.label = '🏗️ ' + p.title; c.primary = 'rec'; } }
  else if (v.name === 'equipment') { const x = S.appliances.find(y => y.id === v.id); if (x) { c.applianceId = x.id; c.areaId = x.areaId || ''; c.locationIds = (x.locationIds || []).slice(); c.label = '🔌 ' + x.name; c.primary = 'task'; } }
  return c;
}
// Fill in the current context on anything newly created, but never override what the form chose.
const CTX_FIELDS = {
  locationIds: ['tasks', 'records', 'documents', 'facts', 'projects', 'appliances', 'belongings'],
  areaId: ['tasks', 'records', 'documents', 'projects', 'appliances'],
  projectId: ['records', 'documents'],
  applianceId: ['tasks', 'records', 'documents'],
};
function ctxBody(method, url, body) {
  if (method !== 'POST' || !body || typeof body !== 'object' || body instanceof Blob) return body;
  const m = /^\/api\/([a-z]+)$/.exec(String(url).split('?')[0]); if (!m) return body;
  const col = m[1], c = addContext(), out = Object.assign({}, body);
  for (const [k, cols] of Object.entries(CTX_FIELDS)) {
    if (!cols.includes(col)) continue;
    const want = c[k]; if (!want || (Array.isArray(want) && !want.length)) continue;
    if (out[k] === undefined || out[k] === '' || (Array.isArray(out[k]) && !out[k].length)) out[k] = want;
  }
  return out;
}

function addSheet() {
  const c = addContext();
  const opts = {
    rec: ['🔧 Log work (maintenance, repair, upgrade)', () => recordForm(c.areaId, null, c.projectId ? { projectId: c.projectId } : undefined)],
    task: ['⏰ Recurring maintenance task', () => taskForm(c.areaId)],
    appl: ['🔌 Appliance or system', () => applianceForm()],
    bel: ['🛋️ Inventory item', () => belongingForm()],
    doc: ['📎 Document / receipt / photo', () => docForm(c.areaId)],
    proj: ['🏗️ Project', () => projectForm()],
    fact: ['🆘 Home info (shutoff, breaker, paint…)', () => factForm()],
    place: ['📍 Place (room, floor, outdoor)', () => newLocationMenu(view.name === 'location' ? view.id : '')],
    area: ['🧰 System / area (HVAC, roof…)', () => areaForm()],
    contact: ['📇 Contact (plumber, insurance…)', () => contactForm()],
  };
  const order = [c.primary, ...Object.keys(opts).filter(k => k !== c.primary)];
  sheet(`<h3>Add</h3>${c.label ? `<p class="small" style="margin:-6px 0 10px">Adding to <b>${esc(c.label)}</b> — it will be filed there automatically.</p>` : ''}
    <div class="actions" style="flex-direction:column">${order.map((k, i) => `<button class="btn ${i ? 'sec' : ''}" data-k="${k}">${opts[k][0]}</button>`).join('')}</div>`,
  el => el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { el.close(); opts[b.dataset.k][1](); }));
}
document.addEventListener('click', e => { if (e.target.closest('#fabGlobal, #hdrAdd')) addSheet(); });
