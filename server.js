// HomeLogger server: zero-dependency Node HTTP server with JSON storage.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');
const sched = require('./public/core/schedule.js');
const HA = require('./lib/homeassistant.js');
const core = require('./public/core/schema.js');
const archive = require('./lib/archive');
const { loadAndMigrate } = require('./lib/startup');
const { quarantineOrphans, purgeOld } = require('./lib/housekeeping');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA = process.env.DATA_DIR || '/data';
const PASSWORD = process.env.HOMELOGGER_PASSWORD || '';
const MAX_UPLOAD = 50 * 1024 * 1024;
const MAX_RESTORE = 20 * 1024 * 1024 * 1024;
const VERSION = (() => { try { return fs.readFileSync(path.join(__dirname, 'VERSION'), 'utf8').trim(); } catch { return '0.0.0'; } })();

const FILES = path.join(DATA, 'files');
const DB_FILE = path.join(DATA, 'db.json');
const BACKUPS = path.join(DATA, 'backups');
const QUARANTINE = path.join(DATA, 'quarantine');
const AUDIT_FILE = path.join(DATA, 'audit.log');
const FULL_BACKUP_DAYS = Math.max(0, parseFloat(process.env.HOMELOGGER_FULL_BACKUP_DAYS || '7'));
const SCHEMA_VERSION = core.SCHEMA_VERSION;
fs.mkdirSync(FILES, { recursive: true });
fs.mkdirSync(BACKUPS, { recursive: true });
fs.mkdirSync(QUARANTINE, { recursive: true });

const EMPTY = { locations: [], areas: [], tasks: [], records: [], documents: [], facts: [], projects: [], appliances: [], belongings: [], checks: [], contacts: [], deleted: [], settings: { webhook: '' }, reminderLog: {} };
const fresh = () => JSON.parse(JSON.stringify(EMPTY));
// Make any loaded/restored data safe to use: every collection is an array of objects that have an id.
function normalizeDb(d) {
  const out = Object.assign(fresh(), d);
  for (const c of [...COLS_ALL, 'deleted']) out[c] = Array.isArray(out[c]) ? out[c].filter(x => x && typeof x === 'object' && typeof x.id === 'string' || (c === 'deleted' && x && typeof x === 'object')) : [];
  if (!out.settings || typeof out.settings !== 'object' || Array.isArray(out.settings)) out.settings = { webhook: '' };
  if (!out.reminderLog || typeof out.reminderLog !== 'object' || Array.isArray(out.reminderLog)) out.reminderLog = {};
  return out;
}
const COLS_ALL = ['locations', 'areas', 'tasks', 'records', 'documents', 'facts', 'projects', 'appliances', 'belongings', 'checks', 'contacts'];
let db = fresh();

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  }, 100);
}
function saveNow() {
  clearTimeout(saveTimer);
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
const id = () => crypto.randomBytes(6).toString('hex');
const now = () => new Date().toISOString();

// ---- Audit log: one JSON line per important action (never contains passwords, tokens or file contents) ----
function audit(event, detail) {
  try {
    if (fs.existsSync(AUDIT_FILE) && fs.statSync(AUDIT_FILE).size > 5 * 1024 * 1024) fs.renameSync(AUDIT_FILE, AUDIT_FILE + '.1');
    fs.appendFileSync(AUDIT_FILE, JSON.stringify(Object.assign({ t: now(), event }, detail || {})) + '\n');
  } catch (e) { /* auditing must never break the app */ }
}
function readAudit(limit) {
  try {
    const lines = fs.readFileSync(AUDIT_FILE, 'utf8').split('\n').filter(Boolean);
    return lines.slice(-limit).map(l => { try { return JSON.parse(l); } catch { return { raw: l }; } }).reverse();
  } catch { return []; }
}
const ipOf = req => (req.socket && req.socket.remoteAddress) || '';

// ---- Login throttle: 5 wrong passwords lock that address out for a minute, doubling each time (max 15 min) ----
const failures = new Map();
function lockedFor(ip) { const f = failures.get(ip); return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0; }
function noteFailure(ip) {
  const f = failures.get(ip) || { n: 0, until: 0, level: 0 };
  if (Date.now() - (f.last || 0) > 15 * 60 * 1000) { f.n = 0; f.level = 0; }
  f.n++; f.last = Date.now();
  if (f.n >= 5) { f.level++; f.until = Date.now() + Math.min(15 * 60, 60 * Math.pow(2, f.level - 1)) * 1000; f.n = 0; audit('auth.lockout', { ip, seconds: Math.round((f.until - Date.now()) / 1000) }); }
  failures.set(ip, f);
}
setInterval(() => { for (const [k, f] of failures) if (Date.now() - (f.last || 0) > 3600 * 1000) failures.delete(k); }, 600 * 1000).unref();

// ---- Sync bookkeeping ----
// Every change is stamped with a server-side, strictly increasing counter (_s). Phones ask for
// "everything with _s greater than the last one I saw", so differences between device clocks
// never cause missed changes. Deletions are remembered as tombstones in db.deleted.
let lastS = 0;
const tick = () => (lastS = Math.max(Date.now(), lastS + 1));
const ts = x => x.updatedAt || x.createdAt || '';
const COLS = ['locations', 'areas', 'tasks', 'records', 'documents', 'facts', 'projects', 'appliances', 'belongings', 'checks', 'contacts'];
const HEX = /^[a-f0-9]{1,64}$/;
function stamp(item) { item._s = tick(); return item; }
function bury(col, item, at) {
  db.deleted = (db.deleted || []).filter(t => !(t.col === col && t.id === item.id));
  db.deleted.push({ col, id: item.id, at: at || now(), _s: tick() });
}
function bootstrapDb() {
  if (!Array.isArray(db.deleted)) db.deleted = [];
  for (const c of COLS) for (const x of db[c]) { if (x._s) lastS = Math.max(lastS, x._s); }
  for (const t of db.deleted) lastS = Math.max(lastS, t._s || 0);
  for (const c of COLS) for (const x of db[c]) if (!x._s) stamp(x);
  const cutoff = new Date(Date.now() - 365 * 864e5).toISOString();
  db.deleted = db.deleted.filter(t => t.at > cutoff);
}

// CORS: only the Android app (served from this origin inside its WebView) may call the API cross-origin.
const APP_ORIGIN = 'https://appassets.androidplatform.net';
function cors(req, res) {
  if (req.headers.origin !== APP_ORIGIN) return;
  res.setHeader('Access-Control-Allow-Origin', APP_ORIGIN);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Max-Age', '600');
}

const { LOCATION_LINKED, LOCATION_KINDS } = core;
const COLLECTIONS = {
  // Places in the home: building > floor > room, plus outdoor areas. Items link to them through `locationIds`.
  locations: ['parentId', 'kind', 'name', 'icon', 'notes', 'details', 'order', 'haEntities'],
  areas: ['name', 'icon', 'color', 'notes', 'coverId', 'details', 'order'],
  tasks: ['locationIds', 'applianceId', 'areaId', 'title', 'intervalMonths', 'intervalDays', 'nextDue', 'lastDone', 'notes', 'priority', 'estCost', 'remindDays', 'snoozedUntil', 'vendor', 'contactId'],
  records: ['locationIds', 'applianceId', 'taskId', 'contactId', 'skipped', 'areaId', 'projectId', 'type', 'date', 'title', 'vendor', 'notes', 'parts', 'cost'],
  documents: ['locationIds', 'areaId', 'recordId', 'projectId', 'factId', 'applianceId', 'belongingId', 'category', 'title', 'notes', 'expires', 'fileId', 'fileName', 'mime', 'size'],
  // Home info: shutoff locations, paint colors, sizes, contacts... (photos are documents with factId)
  facts: ['locationIds', 'category', 'title', 'value', 'notes', 'contactId'],
  // Upgrade projects with status, checklist and budget (before/after photos are documents with projectId)
  projects: ['locationIds', 'areaId', 'title', 'status', 'notes', 'startDate', 'endDate', 'budget', 'budgetLines', 'checklist', 'contactId'],
  // Appliance & system register (nameplate photos and manuals are documents with applianceId)
  appliances: ['locationIds', 'areaId', 'name', 'brand', 'model', 'serial', 'purchaseDate', 'warrantyEnd', 'price', 'store', 'notes', 'state', 'retiredDate', 'category', 'contactId', 'haEntities'],
  // Belongings inventory for insurance (photos are documents with belongingId)
  belongings: ['locationIds', 'room', 'name', 'qty', 'value', 'purchaseDate', 'serial', 'notes', 'itemType', 'condition'],
  // Seasonal checklist ticks: key = "<year>-<season>:<job>"
  checks: ['key', 'done'],
  // People and companies you call: plumber, electrician, insurance... Work entries, tasks, projects and equipment link through `contactId`.
  contacts: ['name', 'company', 'trade', 'phone', 'phone2', 'email', 'website', 'address', 'accountNo', 'favorite', 'notes'],
};

function publicSettings() {
  const st = Object.assign({}, db.settings), r = st.reminders;
  st.webhookSet = !!st.webhook; delete st.webhook;
  if (st.ha) st.ha = { url: st.ha.url || '', notify: st.ha.notify || '', tokenSet: !!st.ha.token, configured: !!(st.ha.url && st.ha.token) };
  if (r) { const n = r.ntfy || {}; st.reminders = Object.assign({}, r, { ntfy: { server: n.server || '', topic: n.topic || '', tokenSet: !!n.token } }); }
  return st;
}
const httpUrl = v => { try { const u = new URL(String(v)); return /^https?:$/.test(u.protocol) ? u.toString().replace(/\/$/, '') : ''; } catch { return ''; } };
function cleanSettings(body) {
  const o = {};
  if (typeof body.webhook === 'string' && body.webhook) o.webhook = httpUrl(body.webhook).slice(0, 500);
  if (body.clearWebhook) o.webhook = '';
  if (body.reminders && typeof body.reminders === 'object') {
    const r = body.reminders, n = r.ntfy && typeof r.ntfy === 'object' ? r.ntfy : null, cur = (db.settings.reminders && db.settings.reminders.ntfy) || {};
    o.reminders = {
      leadDays: Math.min(60, Math.max(0, parseInt(r.leadDays, 10) || 0)), hour: Math.min(23, Math.max(0, Number.isFinite(parseInt(r.hour, 10)) ? parseInt(r.hour, 10) : 8)),
      ntfy: n ? { server: httpUrl(n.server) || 'https://ntfy.sh', topic: /^[A-Za-z0-9_-]{1,64}$/.test(n.topic || '') ? n.topic : '',
        token: n.clearToken ? '' : typeof n.token === 'string' && n.token ? n.token.slice(0, 300) : cur.token || '' } : { server: '', topic: '', token: '' },
    };
  }
  if (body.ha && typeof body.ha === 'object') {
    const h = body.ha, cur = db.settings.ha || {};
    o.ha = { url: h.url ? HA.baseUrl(h.url) : '', notify: HA.SERVICE.test(String(h.notify || '')) ? String(h.notify) : '', token: h.clearToken ? '' : typeof h.token === 'string' && h.token.trim() ? h.token.trim().slice(0, 4000) : cur.token || '' };
    if (!h.url) o.ha.token = ''; // no address, no stored secret
  }
  if (body.dashboard && typeof body.dashboard === 'object') {
    const list = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && /^[a-z]{2,20}$/.test(x)).slice(0, 30) : []);
    o.dashboard = { order: list(body.dashboard.order), hidden: list(body.dashboard.hidden) };
  }
  return o;
}
const CLEAN = {
  locationIds: v => [...new Set((Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && HEX.test(x)))].slice(0, 40),
  parentId: v => (typeof v === 'string' && HEX.test(v) ? v : ''),
  applianceId: v => (typeof v === 'string' && HEX.test(v) ? v : ''),
  state: v => (v === 'retired' ? 'retired' : 'active'),
  'appliances.category': v => (core.APPLIANCE_CATEGORIES.includes(v) ? v : ''),
  budgetLines: v => (Array.isArray(v) ? v.filter(x => x && /^[a-z]{2,20}$/.test(x.type)).map(x => ({ type: x.type, amount: Math.max(0, Math.round((+x.amount || 0) * 100) / 100) })).filter(x => x.amount > 0).slice(0, 12) : []),
  itemType: v => (['Electronics','Furniture','Appliances','Kitchenware','Jewelry & valuables','Tools','Clothing','Art & decor','Sports & outdoor','Other'].includes(v) ? v : ''),
  condition: v => (['new','good','fair','poor'].includes(v) ? v : ''),
  priority: v => (sched.PRIORITIES.includes(v) ? v : 'normal'),
  intervalDays: v => { const n = parseInt(v, 10); return n > 0 && n <= 3650 ? String(n) : ''; },
  remindDays: v => (v === '' || v == null ? '' : Math.min(90, Math.max(0, parseInt(v, 10) || 0))),
  snoozedUntil: v => (sched.valid(v) ? v : ''),
  estCost: v => (v === '' || v == null ? '' : Number.isFinite(+v) && +v >= 0 ? +v : ''),
  taskId: v => (typeof v === 'string' && HEX.test(v) ? v : ''),
  contactId: v => (typeof v === 'string' && HEX.test(v) ? v : ''),
  // Home Assistant entities linked to a place or an appliance (read-only links; ids like sensor.garage_temperature).
  haEntities: v => (Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string' && HA.ENTITY.test(x)))].slice(0, 20) : []),
  favorite: v => !!v,
  phone: v => String(v || '').slice(0, 40), phone2: v => String(v || '').slice(0, 40),
  email: v => String(v || '').slice(0, 200),
  website: v => { const u = String(v || '').trim(); return !u ? '' : /^https?:\/\//i.test(u) ? httpUrl(u).slice(0, 300) : httpUrl('https://' + u).slice(0, 300); },
  skipped: v => !!v,
  kind: v => (LOCATION_KINDS.includes(v) ? v : 'room'),
  details: v => { const o = {}; if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v).slice(0, 60)) if (typeof x === 'string' || typeof x === 'number') o[String(k).slice(0, 60)] = String(x).slice(0, 500); return o; },
};
// Cleaners are looked up as 'collection.field' first, so a field name shared by several collections (like `category`) is cleaned per collection.
function pick(body, keys, col) {
  const o = {};
  for (const k of keys) if (body[k] !== undefined) { const f = CLEAN[col + '.' + k] || CLEAN[k]; o[k] = f ? f(body[k]) : body[k]; }
  return o;
}

function send(res, code, obj, headers) {
  const body = typeof obj === 'string' ? obj : JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, headers || {}));
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function authed(req) {
  if (!PASSWORD) return true;
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const pw = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':');
  const a = Buffer.from(pw), b = Buffer.from(PASSWORD);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function removeFile(fileId) {
  if (!fileId || !/^[a-f0-9]+$/.test(fileId)) return;
  fs.unlink(path.join(FILES, fileId), () => {});
}

function deleteDoc(d) { removeFile(d.fileId); }
const fileExists = fid => HEX.test(fid || '') && fs.existsSync(path.join(FILES, fid));

// Remove items whose parent (area, work entry, project, home-info item) no longer exists, e.g. after a sync merge.
// Locations: keep the tree and the links tidy (no dangling ids, no loops).
function tidyLocations() {
  const conIds = new Set(db.contacts.map(c => c.id));
  for (const c of ['tasks', 'records', 'projects', 'appliances', 'facts']) for (const x of db[c]) if (x.contactId && !conIds.has(x.contactId)) { x.contactId = ''; stamp(x); }
  const taskIds = new Set(db.tasks.map(t => t.id));
  for (const r of db.records) if (r.taskId && !taskIds.has(r.taskId)) { r.taskId = ''; stamp(r); }
  const apIds = new Set(db.appliances.map(a => a.id));
  for (const c of ['tasks', 'records']) for (const x of db[c]) if (x.applianceId && !apIds.has(x.applianceId)) { x.applianceId = ''; stamp(x); }
  const ids = new Set(db.locations.map(l => l.id));
  for (const l of db.locations) {
    if (l.parentId && !ids.has(l.parentId)) { l.parentId = ''; stamp(l); }
    const seen = new Set([l.id]); let p = l.parentId;
    while (p) { if (seen.has(p)) { l.parentId = ''; stamp(l); break; } seen.add(p); const n = db.locations.find(x => x.id === p); p = n ? n.parentId : ''; }
  }
  for (const c of LOCATION_LINKED) for (const x of db[c]) {
    if (!Array.isArray(x.locationIds)) { x.locationIds = []; continue; }
    const ok = x.locationIds.filter(i => ids.has(i));
    if (ok.length !== x.locationIds.length) { x.locationIds = ok; stamp(x); }
  }
}
function dropOrphans() {
  tidyLocations();
  const ids = c => new Set(db[c].map(x => x.id));
  const keep = (col, bad) => { db[col] = db[col].filter(x => { if (!bad(x)) return true; bury(col, x); if (col === 'documents') deleteDoc(x); return false; }); };
  const areaIds = ids('areas');
  keep('tasks', t => t.areaId && !areaIds.has(t.areaId));
  keep('records', r => r.areaId && !areaIds.has(r.areaId));
  keep('projects', p => p.areaId && !areaIds.has(p.areaId));
  for (const x of db.appliances) if (x.areaId && !areaIds.has(x.areaId)) { x.areaId = ''; x.updatedAt = now(); stamp(x); } // keep the appliance, just unlink
  const rec = ids('records'), pro = ids('projects'), fac = ids('facts'), app = ids('appliances'), bel = ids('belongings');
  keep('documents', d => (d.areaId && !areaIds.has(d.areaId)) || (d.recordId && !rec.has(d.recordId)) || (d.projectId && !pro.has(d.projectId)) || (d.factId && !fac.has(d.factId)) || (d.applianceId && !app.has(d.applianceId)) || (d.belongingId && !bel.has(d.belongingId)));
}

// Deleting something also deletes what hangs off it (and its files). Every removal leaves a tombstone for sync.
function cascade(col, item) {
  const drop = (c, pred) => {
    const gone = db[c].filter(pred);
    db[c] = db[c].filter(x => !gone.includes(x));
    gone.forEach(x => { bury(c, x); if (c === 'documents') deleteDoc(x); });
    return new Set(gone.map(x => x.id));
  };
  if (col === 'locations') {
    // Nothing is lost when a place is deleted: its rooms move up one level and everything linked to it moves to its parent.
    const up = item.parentId && db.locations.some(l => l.id === item.parentId) ? item.parentId : '';
    for (const l of db.locations) if (l.parentId === item.id) { l.parentId = up; l.updatedAt = now(); stamp(l); }
    for (const c of LOCATION_LINKED) for (const x of db[c]) if ((x.locationIds || []).includes(item.id)) {
      x.locationIds = [...new Set(x.locationIds.map(i => (i === item.id ? up : i)).filter(Boolean))]; x.updatedAt = now(); stamp(x);
    }
  } else if (col === 'appliances') {
    drop('documents', d => d.applianceId === item.id);
    for (const c of ['tasks', 'records']) for (const x of db[c]) if (x.applianceId === item.id) { x.applianceId = ''; x.updatedAt = now(); stamp(x); } // keep the history, just unlink
  } else if (col === 'areas') {
    drop('tasks', t => t.areaId === item.id);
    const recs = drop('records', r => r.areaId === item.id);
    const projs = drop('projects', p => p.areaId === item.id);
    drop('documents', d => d.areaId === item.id || recs.has(d.recordId) || projs.has(d.projectId));
    if (item.coverId) removeFile(item.coverId);
    for (const x of db.appliances) if (x.areaId === item.id) { x.areaId = ''; x.updatedAt = now(); stamp(x); }
  } else if (col === 'contacts') {
    for (const c of ['tasks', 'records', 'projects', 'appliances', 'facts']) for (const x of db[c]) if (x.contactId === item.id) { x.contactId = ''; x.updatedAt = now(); stamp(x); } // keep everything, just unlink
  } else if (col === 'belongings') drop('documents', d => d.belongingId === item.id);
  else if (col === 'records') drop('documents', d => d.recordId === item.id);
  else if (col === 'facts') drop('documents', d => d.factId === item.id);
  else if (col === 'projects') {
    drop('documents', d => d.projectId === item.id);
    for (const r of db.records) if (r.projectId === item.id) { r.projectId = ''; r.updatedAt = now(); stamp(r); } // keep the work entries, just unlink
  }
}

// Merge a push from a phone; returns the file ids the server still needs.
function mergePush(body) {
  const need = new Set();
  const tomb = (col, id_) => db.deleted.find(t => t.col === col && t.id === id_);
  for (const t of Array.isArray(body.deleted) ? body.deleted : []) {
    if (!t || typeof t !== 'object' || !Object.prototype.hasOwnProperty.call(COLLECTIONS, t.col) || !Array.isArray(db[t.col]) || !HEX.test(t.id || '') || typeof t.at !== 'string') continue;
    const list = db[t.col];
    const i = list.findIndex(x => x.id === t.id);
    if (i >= 0) {
      if (ts(list[i]) > t.at) continue; // edited after it was deleted elsewhere: keep it
      const [gone] = list.splice(i, 1);
      if (t.col === 'documents') deleteDoc(gone);
      if (t.col === 'areas' && gone.coverId) removeFile(gone.coverId);
    }
    const old = tomb(t.col, t.id);
    if (!old || old.at < t.at) bury(t.col, { id: t.id }, t.at);
  }
  for (const col of COLS) {
    const incoming = body.items && Array.isArray(body.items[col]) ? body.items[col] : [];
    for (const x of incoming) {
      if (!x || !HEX.test(x.id || '')) continue;
      const stampTs = typeof x.updatedAt === 'string' ? x.updatedAt : (x.createdAt || now());
      const t = tomb(col, x.id);
      if (t && t.at >= stampTs) continue; // deleted more recently than this edit
      if (t) db.deleted = db.deleted.filter(y => y !== t);
      const existing = db[col].find(y => y.id === x.id);
      let item = existing;
      if (!existing) {
        item = Object.assign({ id: x.id, createdAt: x.createdAt || now(), updatedAt: stampTs }, pick(x, COLLECTIONS[col], col));
        db[col].push(stamp(item));
      } else if (stampTs > ts(existing)) {
        if (col === 'areas' && x.coverId && existing.coverId && x.coverId !== existing.coverId) removeFile(existing.coverId);
        Object.assign(existing, pick(x, COLLECTIONS[col], col), { updatedAt: stampTs });
        stamp(existing);
      } else continue;
      const fid = col === 'documents' ? item.fileId : col === 'areas' ? item.coverId : '';
      if (fid && HEX.test(fid) && !fileExists(fid)) need.add(fid);
    }
  }
  dropOrphans();
  // Ask again for any file the server still lacks (e.g. an earlier upload was interrupted).
  for (const d of db.documents) if (d.fileId && HEX.test(d.fileId) && !fileExists(d.fileId)) need.add(d.fileId);
  for (const a of db.areas) if (a.coverId && HEX.test(a.coverId) && !fileExists(a.coverId)) need.add(a.coverId);
  return [...need];
}


function addMonths(dateStr, m) {
  const d = new Date(dateStr + 'T12:00:00');
  const day = d.getDate();
  d.setMonth(d.getMonth() + m);
  if (d.getDate() !== day) d.setDate(0);
  return d.toISOString().slice(0, 10);
}

function backupNow() {
  const name = 'db-' + new Date().toISOString().slice(0, 10) + '.json';
  fs.writeFileSync(path.join(BACKUPS, name), JSON.stringify(db));
  const all = fs.readdirSync(BACKUPS).filter(f => f.startsWith('db-')).sort();
  while (all.length > 14) fs.unlinkSync(path.join(BACKUPS, all.shift()));
}

// ---- Full backups (database + every file, verified) ----
const httpError = (status, message) => Object.assign(new Error(message), { status });
const stampName = () => new Date().toISOString().replace(/[:.]/g, '-');
const KEEP = { manual: 3, weekly: 4, 'pre-restore': 3, 'pre-migration': 5 };
let busy = '';
async function withLock(name, fn) {
  if (busy) throw httpError(409, 'Another backup, restore or cleanup is running (' + busy + '). Try again in a moment.');
  busy = name;
  try { return await fn(); } finally { busy = ''; }
}
function pruneBackups(kind) {
  const all = fs.readdirSync(BACKUPS).filter(f => f.startsWith(kind + '-') && f.endsWith('.tar.gz')).sort();
  while (all.length > (KEEP[kind] || 3)) { try { fs.unlinkSync(path.join(BACKUPS, all.shift())); } catch {} }
}
async function makeFullBackup(kind) {
  saveNow();
  const out = path.join(BACKUPS, kind + '-' + stampName() + '.tar.gz');
  const manifest = await archive.createArchive({ dbJson: JSON.stringify(db), filesDir: FILES, out, appVersion: VERSION, schemaVersion: SCHEMA_VERSION });
  await archive.verifyArchive(out); // read it back and check every checksum
  pruneBackups(kind);
  return { path: out, manifest };
}
function listBackups() {
  return fs.readdirSync(BACKUPS).filter(f => /\.(tar\.gz|json)$/.test(f)).map(f => {
    const st = fs.statSync(path.join(BACKUPS, f));
    return { name: f, kind: f.endsWith('.tar.gz') ? 'full' : 'database', size: st.size, createdAt: st.mtime.toISOString() };
  }).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1);
}
async function scheduledBackups() {
  if (!FULL_BACKUP_DAYS || busy) return;
  const last = fs.readdirSync(BACKUPS).filter(f => f.startsWith('weekly-') && f.endsWith('.tar.gz')).map(f => fs.statSync(path.join(BACKUPS, f)).mtimeMs).sort().pop() || 0;
  if (Date.now() - last < FULL_BACKUP_DAYS * 864e5) return;
  try {
    const r = await withLock('weekly backup', () => makeFullBackup('weekly'));
    audit('backup.full', { kind: 'weekly', file: path.basename(r.path), files: Object.keys(r.manifest.files).length, missing: r.manifest.missingFiles.length });
  } catch (e) { audit('backup.failed', { kind: 'weekly', error: String(e.message || e) }); console.error('Weekly full backup failed:', e.message); }
}
// Files nothing refers to are moved aside (never deleted straight away); old leftovers are purged.
async function housekeeping() {
  if (busy) return;
  try {
    await withLock('cleanup', async () => {
      const moved = quarantineOrphans({ referenced: archive.referencedFileIds(db), filesDir: FILES, quarantineDir: QUARANTINE, graceMs: 24 * 3600e3 });
      purgeOld(QUARANTINE, 30);
      purgeOld(DATA, 7, n => n.startsWith('files.replaced-') || n.startsWith('restore-'));
      purgeOld(BACKUPS, 1, n => n.startsWith('upload-'));
      if (moved) audit('files.quarantined', { count: moved });
    });
  } catch (e) { /* try again next time */ }
}

// Restore from an uploaded file already saved on disk: a full .tar.gz archive, or a database-only .json backup.
async function restoreFromUpload(up) {
  return withLock('restore', async () => {
    const tag = stampName();
    const upgrade = (data, have) => {
      if (have > SCHEMA_VERSION) throw httpError(409, 'This backup is from a newer HomeLogger (schema ' + have + '). Update HomeLogger first.');
      if (have === SCHEMA_VERSION) return data;
      const before = normalizeDb(data), r = core.migrate(before, have, SCHEMA_VERSION), problems = core.checkInvariants(before, r.db);
      if (problems.length) throw httpError(422, 'Restore stopped, nothing was changed (' + problems.join('; ') + ').');
      return r.db;
    };
    // Build the new database completely before anything on disk is touched.
    const prepare = data => {
      const next = normalizeDb(Object.assign({}, data, { deleted: [], schemaVersion: SCHEMA_VERSION }));
      for (const c of COLS) for (const x of next[c]) stamp(x);
      return next;
    };
    const adopt = (next, mode) => {
      const prev = db;
      db = next;
      try { saveNow(); } catch (e) { db = prev; throw e; }
      audit('restore', { mode, counts: archive.countsOf(db) });
    };
    if (archive.isGzipFile(up)) {
      const dest = path.join(DATA, 'restore-' + tag);
      try {
        let x;
        try { x = await archive.extractArchive(up, dest); } catch (e) { throw httpError(400, 'This backup file cannot be used: ' + e.message); }
        const next = prepare(upgrade(x.db, Number.isInteger(x.manifest.schemaVersion) ? x.manifest.schemaVersion : (x.db.schemaVersion || 1)));
        const pre = await makeFullBackup('pre-restore'); // keep a way back
        const old = path.join(DATA, 'files.replaced-' + tag);
        fs.renameSync(FILES, old);
        try { fs.renameSync(path.join(dest, 'files'), FILES); } catch (e) { fs.renameSync(old, FILES); throw e; }
        try { adopt(next, 'full'); } catch (e) { fs.rmSync(FILES, { recursive: true, force: true }); fs.renameSync(old, FILES); throw e; }
        return { ok: true, mode: 'full', counts: archive.countsOf(db), missingFiles: x.manifest.missingFiles || [], safetyBackup: path.basename(pre.path) };
      } finally { fs.rmSync(dest, { recursive: true, force: true }); }
    }
    if (fs.statSync(up).size > 200e6) throw httpError(413, 'Database backup is too large');
    let data; try { data = JSON.parse(fs.readFileSync(up, 'utf8')); } catch { throw httpError(400, 'Not a HomeLogger backup'); }
    if (!data || !Array.isArray(data.areas)) throw httpError(400, 'Not a HomeLogger backup');
    const next = prepare(upgrade(data, Number.isInteger(data.schemaVersion) ? data.schemaVersion : 1));
    const pre = await makeFullBackup('pre-restore');
    adopt(next, 'database');
    return { ok: true, mode: 'database', counts: archive.countsOf(db), safetyBackup: path.basename(pre.path) };
  });
}

// Summary for dashboards (Home Assistant etc.): GET /api/status. Dates use the server's local time zone (set TZ on the container).
function statusSummary() {
  const d0 = new Date(), pad = n => String(n).padStart(2, '0');
  const today = d0.getFullYear() + '-' + pad(d0.getMonth() + 1) + '-' + pad(d0.getDate());
  const plus = n => { const d = new Date(d0.getTime() + n * 864e5); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const area = id => (db.areas.find(a => a.id === id) || {}).name || '';
  const t = x => ({ title: x.title, area: area(x.areaId), due: x.nextDue });
  const withDue = db.tasks.filter(x => x.nextDue).sort((a, b) => a.nextDue < b.nextDue ? -1 : 1);
  const overdue = withDue.filter(x => x.nextDue < today), soon = withDue.filter(x => x.nextDue >= today && x.nextDue <= plus(14));
  const warr = db.appliances.filter(x => x.warrantyEnd && x.warrantyEnd >= today && x.warrantyEnd <= plus(45)).sort((a, b) => a.warrantyEnd < b.warrantyEnd ? -1 : 1).map(x => ({ name: x.name, ends: x.warrantyEnd }));
  const docs = db.documents.filter(x => x.expires && x.expires <= plus(45)).sort((a, b) => a.expires < b.expires ? -1 : 1).map(x => ({ title: x.title, expires: x.expires }));
  const next = withDue.find(x => x.nextDue >= today);
  return {
    app: 'HomeLogger', version: VERSION, date: today,
    overdue_tasks: overdue.length, due_soon_tasks: soon.length, warranties_ending: warr.length, documents_expiring: docs.length,
    needs_attention: overdue.length + soon.length + warr.length + docs.length,
    next_task: next ? t(next) : null,
    overdue: overdue.slice(0, 20).map(t), due_soon: soon.slice(0, 20).map(t), warranties: warr.slice(0, 20), documents: docs.slice(0, 20),
  };
}

// ---- Reminders: one digest per day via ntfy and/or webhook. Never logs URLs or tokens. ----
function todayStr(off) { const d = new Date(Date.now() + (off || 0) * 864e5), p = v => String(v).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
function remCfg() {
  const r = db.settings.reminders || {}, n = r.ntfy || {};
  const ha = db.settings.ha || {};
  return { haNotify: ha.url && ha.token && ha.notify ? { url: ha.url, token: ha.token, service: ha.notify } : null, leadDays: Number.isInteger(r.leadDays) ? r.leadDays : 7, hour: Number.isInteger(r.hour) ? r.hour : 8, ntfy: n.topic ? n : null, webhook: db.settings.webhook || '' };
}
// Returns the lines that should be sent today. With record=true, remembers them so they are not repeated.
function buildReminders(today, record) {
  const cfg = remCfg(), log = db.reminderLog, lines = [], keys = [];
  const add = (key, text, repeat) => {
    const last = log[key];
    if (last && (!repeat || sched.diffDays(today, last) < repeat)) return;
    lines.push(text); keys.push(key);
  };
  const where = t => { const ap = t.applianceId && db.appliances.find(x => x.id === t.applianceId); return ap ? ' (' + ap.name + ')' : ''; };
  for (const t of db.tasks) {
    const st = sched.stage(t, today, cfg.leadDays);
    if (!st) continue;
    const pr = t.priority === 'critical' || t.priority === 'high' ? ' [' + t.priority + ']' : '';
    const base = t.id + ':' + t.nextDue + ':';
    if (st === 'overdue') add(base + 'overdue', 'Overdue: ' + t.title + where(t) + ' - was due ' + t.nextDue + pr, 7);
    else if (st === 'due') add(base + 'due', 'Due today: ' + t.title + where(t) + pr);
    else add(base + 'soon', 'Coming up: ' + t.title + where(t) + ' - ' + t.nextDue + pr);
  }
  for (const d of db.documents) for (const n of [30, 7]) {
    if (d.expires && sched.valid(d.expires) && d.expires >= today && sched.diffDays(d.expires, today) <= n) { add('doc:' + d.id + ':' + d.expires + ':' + n, 'Expiring: ' + d.title + ' - ' + d.expires); break; }
  }
  for (const x of db.appliances) for (const n of [30, 7]) {
    if (x.warrantyEnd && sched.valid(x.warrantyEnd) && x.warrantyEnd >= today && sched.diffDays(x.warrantyEnd, today) <= n) { add('war:' + x.id + ':' + x.warrantyEnd + ':' + n, 'Warranty ends: ' + x.name + ' - ' + x.warrantyEnd); break; }
  }
  if (record) { for (const k of keys) log[k] = today; for (const k of Object.keys(log)) if (sched.diffDays(today, log[k]) > 400) delete log[k]; }
  return { lines, keys };
}
async function post(url, opts) {
  const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(10000), redirect: 'error' }, opts));
  if (!r.ok) throw new Error('HTTP ' + r.status);
}
async function sendReminder(title, text) {
  const cfg = remCfg(); let sent = 0, failed = 0;
  if (cfg.ntfy) {
    try {
      const h = { Title: title, 'Content-Type': 'text/plain; charset=utf-8' };
      if (cfg.ntfy.token) h.Authorization = 'Bearer ' + cfg.ntfy.token;
      await post((cfg.ntfy.server || 'https://ntfy.sh').replace(/\/$/, '') + '/' + cfg.ntfy.topic, { method: 'POST', headers: h, body: text });
      sent++;
    } catch (e) { failed++; console.warn('Reminder via ntfy failed: ' + e.message); }
  }
  if (cfg.haNotify) {
    try { await HA.notify(cfg.haNotify, cfg.haNotify.service, title, text); sent++; } catch (e) { failed++; console.warn('Reminder via Home Assistant failed: ' + e.message); }
  }
  if (cfg.webhook) {
    let host = '';
    try {
      host = new URL(cfg.webhook).host;
      await post(cfg.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app: 'HomeLogger', title, count: text.split('\n').length, items: text.split('\n'), text }) });
      sent++;
    } catch (e) { failed++; console.warn('Reminder webhook to ' + host + ' failed: ' + e.message); }
  }
  return { sent, failed, configured: !!(cfg.ntfy || cfg.webhook || cfg.haNotify) };
}
// A few seconds of caching so a page full of linked entities makes one request to Home Assistant, not many.
let haCache = { at: 0, key: '', data: null };
async function haStates() {
  const cfg = db.settings.ha || {}, key = (cfg.url || '') + '|' + (cfg.token || '');
  if (haCache.data && haCache.key === key && Date.now() - haCache.at < 5000) return haCache.data;
  const data = await HA.states(cfg); haCache = { at: Date.now(), key, data }; return data;
}
let remRunning = false;
async function runReminders(dateOverride, force) {
  if (remRunning) return { skipped: 'busy' };
  remRunning = true;
  try {
    const cfg = remCfg(), today = dateOverride || todayStr();
    if (!cfg.ntfy && !cfg.webhook && !cfg.haNotify) return { skipped: 'not configured', lines: [] };
    if (!force && (db.reminderLog.__lastRun === today || new Date().getHours() < cfg.hour)) return { skipped: 'not time' };
    const { lines, keys } = buildReminders(today, false);
    if (!lines.length) { db.reminderLog.__lastRun = today; save(); return { sent: 0, lines: [] }; }
    const r = await sendReminder('HomeLogger: ' + lines.length + (lines.length === 1 ? ' reminder' : ' reminders'), lines.join('\n'));
    if (r.sent > 0) { for (const k of keys) db.reminderLog[k] = today; db.reminderLog.__lastRun = today; save(); audit('reminders.sent', { count: lines.length }); }
    return Object.assign({ lines }, r);
  } finally { remRunning = false; }
}
const alertCheck = () => runReminders(null, false).catch(e => console.warn('Reminder run failed: ' + e.message));

const PAGE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const SAFE_INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'application/pdf', 'text/plain']);
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.js': 'text/javascript' };

const server = http.createServer(async (req, res) => {
  try {
    cors(req, res);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (p === '/api/health') return send(res, 200, { ok: true }); // for container health checks; reveals nothing
    const ip = ipOf(req);
    if (PASSWORD) {
      const wait = lockedFor(ip);
      if (wait) { res.writeHead(429, { 'Retry-After': String(wait) }); return res.end('Too many wrong passwords. Try again in ' + wait + ' seconds.'); }
    }
    if (!authed(req)) {
      // A request with credentials that are wrong counts against the lockout; the browser's first, header-less request does not.
      if (req.headers.authorization) { noteFailure(ip); audit('auth.fail', { ip }); }
      // No login pop-up for the app (it sends the Origin header); browsers get the normal prompt.
      res.writeHead(401, req.headers.origin ? {} : { 'WWW-Authenticate': 'Basic realm="HomeLogger"' });
      return res.end('Authentication required');
    }
    if (PASSWORD) failures.delete(ip);

    if (!p.startsWith('/api/')) {
      let f = p === '/' ? '/index.html' : p;
      const full = path.join(__dirname, 'public', path.normalize(f).replace(/^(\.\.[/\\])+/, ''));
      if (!full.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
      return fs.readFile(full, (err, buf) => {
        if (err) { res.writeHead(404); return res.end('Not found'); }
        const h = { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
        if (full.endsWith('.html')) { h['Content-Security-Policy'] = PAGE_CSP; h['X-Frame-Options'] = 'DENY'; }
        res.writeHead(200, h);
        res.end(buf);
      });
    }

    const parts = p.split('/').filter(Boolean).slice(1); // after "api"
    const [a, b] = parts;

    if (a === 'version') return send(res, 200, { version: VERSION, schemaVersion: SCHEMA_VERSION, auth: !!PASSWORD });
    if (a === 'audit' && req.method === 'GET') return send(res, 200, readAudit(Math.min(1000, parseInt(url.searchParams.get('limit') || '200', 10) || 200)));
    if (a === 'backups' && req.method === 'GET') return send(res, 200, listBackups());
    // Read-only health check: finds links pointing at things that no longer exist. Changes nothing.
    if (a === 'check' && req.method === 'GET') {
      const ids = c => new Set((db[c] || []).map(x => x.id));
      const L = ids('locations'), A = ids('appliances'), P = ids('projects'), C = ids('contacts'), T = ids('tasks');
      const issues = [];
      const chk = (col, field, set, label) => { const n = (db[col] || []).filter(x => x[field] && !set.has(x[field])).length; if (n) issues.push(n + ' ' + col + ' point at a missing ' + label); };
      chk('tasks', 'locationId', L, 'place'); chk('tasks', 'applianceId', A, 'appliance'); chk('tasks', 'contactId', C, 'contact');
      chk('records', 'taskId', T, 'task'); chk('records', 'contactId', C, 'contact'); chk('records', 'projectId', P, 'project');
      chk('projects', 'contactId', C, 'contact'); chk('appliances', 'locationId', L, 'place'); chk('appliances', 'contactId', C, 'contact');
      const missing = (db.documents || []).filter(d => d.fileId && !fileExists(d.fileId)).length;
      if (missing) issues.push(missing + ' documents have no file on disk');
      const counts = {}; for (const k of COLS_ALL) counts[k] = (db[k] || []).length;
      return send(res, 200, { ok: !issues.length, issues, counts });
    }

    if (a === 'all' && req.method === 'GET') return send(res, 200, Object.assign({}, db, { deleted: undefined, reminderLog: undefined, settings: publicSettings() }));

    if (a === 'settings' && req.method === 'PUT') {
      const body = JSON.parse((await readBody(req, 1e6)).toString() || '{}');
      db.settings = Object.assign({}, db.settings, cleanSettings(body));
      save();
      audit('settings.update', { keys: Object.keys(cleanSettings(body)) });
      return send(res, 200, publicSettings());
    }

    // ---- Home Assistant (optional). Settings hold the address and token; nothing here changes your data. ----
    if (a === 'ha') {
      const cfg = db.settings.ha || {};
      const fail = e => { if (e instanceof HA.HAError) throw httpError(e.code === 502 ? 502 : e.code, e.message); throw e; };
      if (b === 'test' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req, 1e5)).toString() || '{}');
        // Test what is typed in the form (falling back to the saved token) without saving it.
        const trial = { url: body.url ? HA.baseUrl(body.url) : cfg.url, token: typeof body.token === 'string' && body.token.trim() ? body.token.trim() : cfg.token };
        try { const r = await HA.check(trial); audit('ha.test', { ok: true }); return send(res, 200, r); } catch (e) { audit('ha.test', { ok: false }); fail(e); }
      }
      if (b === 'entities' && req.method === 'GET') { try { return send(res, 200, { entities: await haStates() }); } catch (e) { fail(e); } }
      if (b === 'states' && req.method === 'GET') {
        const ids = String(new URL(req.url, 'http://x').searchParams.get('ids') || '').split(',').filter(x => HA.ENTITY.test(x)).slice(0, 60);
        try { const all = await haStates(); return send(res, 200, { states: ids.map(id => all.find(s => s.id === id) || { id, name: id, state: 'unavailable', unit: '', missing: true }) }); } catch (e) { fail(e); }
      }
    }

    if (a === 'reminders' && b === 'preview' && req.method === 'GET') return send(res, 200, { lines: buildReminders(todayStr(), false).lines });
    if (a === 'reminders' && b === 'test' && req.method === 'POST') {
      const r = await sendReminder('HomeLogger test', 'Reminders are working.');
      audit('reminders.test', { sent: r.sent, failed: r.failed });
      return send(res, 200, r);
    }
    if (a === 'reminders' && b === 'run' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 1e5)).toString() || '{}');
      return send(res, 200, await runReminders(process.env.HOMELOGGER_TEST === '1' && sched.valid(body.date) ? body.date : null, true));
    }

    if (a === 'status' && req.method === 'GET') return send(res, 200, statusSummary());

    if (a === 'backup' && b === 'full' && req.method === 'GET') {
      const r = await withLock('manual backup', () => makeFullBackup('manual'));
      audit('backup.full', { kind: 'manual', file: path.basename(r.path), files: Object.keys(r.manifest.files).length, missing: r.manifest.missingFiles.length });
      res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': fs.statSync(r.path).size, 'Content-Disposition': 'attachment; filename="homelogger-backup-' + new Date().toISOString().slice(0, 10) + '.tar.gz"', 'Cache-Control': 'no-store' });
      return fs.createReadStream(r.path).pipe(res);
    }
    if (a === 'backup' && !b && req.method === 'GET') { // database only (older format; use /api/backup/full to include files)
      return send(res, 200, JSON.stringify(db, null, 2), { 'Content-Disposition': 'attachment; filename="homelogger-backup-' + new Date().toISOString().slice(0, 10) + '.json"' });
    }
    if (a === 'restore' && req.method === 'POST') {
      const up = path.join(BACKUPS, 'upload-' + stampName() + '.tmp');
      let n = 0;
      const limit = new Transform({ transform(c, e, cb) { n += c.length; n > MAX_RESTORE ? cb(new Error('Backup file is too large')) : cb(null, c); } });
      try {
        await pipeline(req, limit, fs.createWriteStream(up));
        return send(res, 200, await restoreFromUpload(up));
      } finally { fs.rm(up, { force: true }, () => {}); }
    }

    // Sync with the Android app: push its changes, get everything newer than `since` back.
    if (a === 'sync' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 50e6)).toString() || '{}');
      const needFiles = mergePush(body);
      let since = Number(body.since) || 0;
      if (since > lastS) since = 0; // server data was reset; send everything
      const out = { now: lastS, needFiles, items: {}, deleted: [] };
      for (const c of COLS) out.items[c] = db[c].filter(x => !since || (x._s || 0) > since).map(x => { const y = Object.assign({}, x); delete y._s; return y; });
      out.deleted = db.deleted.filter(t => !since || t._s > since).map(t => ({ col: t.col, id: t.id, at: t.at }));
      save();
      return send(res, 200, out);
    }

    // Files: raw upload, stream download
    if (a === 'files') {
      if (req.method === 'POST') {
        const buf = await readBody(req, MAX_UPLOAD);
        if (!buf.length) return send(res, 400, { error: 'empty file' });
        const want = url.searchParams.get('id');
        if (want && !/^[a-f0-9]{8,64}$/.test(want)) return send(res, 400, { error: 'bad id' });
        const fid = want || crypto.randomBytes(12).toString('hex');
        if (!want || !fileExists(fid)) fs.writeFileSync(path.join(FILES, fid), buf);
        return send(res, 200, { fileId: fid, size: buf.length });
      }
      if (req.method === 'GET' && b && /^[a-f0-9]+$/.test(b)) {
        let fp = path.join(FILES, b);
        if (!fs.existsSync(fp)) { res.writeHead(404); return res.end(); }
        const doc = db.documents.find(d => d.fileId === b);
        const claimed = String((doc && doc.mime) || '').toLowerCase().split(';')[0].trim();
        const inline = SAFE_INLINE.has(claimed) && url.searchParams.get('download') !== '1';
        // Only images, PDFs and plain text are ever shown in the browser. Anything else (HTML, SVG, scripts…) is forced to download.
        const name = String((doc && doc.fileName) || 'file').replace(/[\r\n"\\]/g, '_');
        const h = {
          'Content-Type': inline ? claimed : 'application/octet-stream',
          'Content-Length': fs.statSync(fp).size,
          'Content-Disposition': (inline ? 'inline' : 'attachment') + '; filename="' + name.replace(/[^\x20-\x7e]/g, '_') + '"; filename*=UTF-8\'\'' + encodeURIComponent(name),
          'Cache-Control': 'private, max-age=3600',
          'Cross-Origin-Resource-Policy': 'same-origin',
        };
        if (claimed !== 'application/pdf') h['Content-Security-Policy'] = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:";
        res.writeHead(200, h);
        return fs.createReadStream(fp).pipe(res);
      }
    }

    // Generic CRUD
    if (COLLECTIONS[a]) {
      const list = db[a];
      const keys = COLLECTIONS[a];
      if (req.method === 'POST' && !b) {
        const body = JSON.parse((await readBody(req, 5e6)).toString() || '{}');
        const created = now();
        const item = Object.assign({ id: id(), createdAt: created, updatedAt: created }, pick(body, keys, a));
        if (a === 'locations') { if (!String(item.name || '').trim()) throw httpError(400, 'A place needs a name'); if (item.parentId && !list.some(l => l.id === item.parentId)) throw httpError(400, 'Parent not found'); if (!item.kind) item.kind = 'room'; }
        if (LOCATION_LINKED.includes(a)) { const ok = new Set(db.locations.map(l => l.id)); item.locationIds = (item.locationIds || []).filter(i => ok.has(i)); }
        list.push(stamp(item));
        save();
        return send(res, 200, item);
      }
      const item = list.find(x => x.id === b);
      if (!item) return send(res, 404, { error: 'not found' });
      if (req.method === 'PUT') {
        const body = JSON.parse((await readBody(req, 5e6)).toString() || '{}');
        if (a === 'areas' && body.coverId && item.coverId && body.coverId !== item.coverId) removeFile(item.coverId);
        const patch = pick(body, keys, a);
        if (a === 'locations') {
          if (patch.name !== undefined && !String(patch.name).trim()) throw httpError(400, 'A place needs a name');
          if (patch.parentId) { // never move a place inside itself or one of its own children
            if (!list.some(l => l.id === patch.parentId)) throw httpError(400, 'Parent not found');
            for (let p = patch.parentId, n = 0; p && n < 50; n++) { if (p === item.id) throw httpError(400, 'A place cannot be moved inside itself'); const q = list.find(l => l.id === p); p = q ? q.parentId : ''; }
          }
        }
        if (patch.locationIds) { const ok = new Set(db.locations.map(l => l.id)); patch.locationIds = patch.locationIds.filter(i => ok.has(i)); }
        Object.assign(item, patch, { updatedAt: now() });
        stamp(item);
        save();
        return send(res, 200, item);
      }
      if (req.method === 'DELETE') {
        const idx = list.indexOf(item);
        list.splice(idx, 1);
        bury(a, item);
        cascade(a, item);
        audit('delete', { col: a, id: item.id, title: String(item.title || item.name || '').slice(0, 80) });
        if (a === 'documents') deleteDoc(item);
        save();
        return send(res, 200, { ok: true });
      }
    }

    // Skip this occurrence: roll forward without marking it done; history keeps a "Skipped" entry.
    if (a === 'tasks' && b && parts[2] === 'skip' && req.method === 'POST') {
      const t = db.tasks.find(x => x.id === b);
      if (!t) return send(res, 404, { error: 'not found' });
      const body = JSON.parse((await readBody(req, 1e6)).toString() || '{}');
      const from = t.nextDue || todayStr();
      t.nextDue = sched.advance(t, from) || '';
      t.snoozedUntil = '';
      t.updatedAt = now(); stamp(t);
      const created = now();
      const rec = { id: id(), createdAt: created, updatedAt: created, applianceId: t.applianceId || '', taskId: t.id, skipped: true, areaId: t.areaId, type: 'maintenance', date: todayStr(), title: 'Skipped: ' + t.title, vendor: '', notes: String(body.notes || '').slice(0, 500), parts: '', locationIds: (t.locationIds || []).slice() };
      db.records.push(stamp(rec));
      save();
      return send(res, 200, { task: t, record: rec });
    }

    // Mark a task done: sets lastDone, rolls nextDue forward, optionally logs a record.
    if (a === 'tasks' && b && parts[2] === 'done' && req.method === 'POST') {
      const t = db.tasks.find(x => x.id === b);
      if (!t) return send(res, 404, { error: 'not found' });
      const body = JSON.parse((await readBody(req, 1e6)).toString() || '{}');
      const date = body.date || new Date().toISOString().slice(0, 10);
      t.lastDone = date;
      t.nextDue = sched.advance(t, date);
      t.snoozedUntil = '';
      t.updatedAt = now();
      stamp(t);
      let rec = null;
      if (body.log !== false) {
        const created = now();
        const con = t.contactId && db.contacts.find(x => x.id === t.contactId);
        rec = { id: id(), createdAt: created, updatedAt: created, applianceId: t.applianceId || '', taskId: t.id, contactId: t.contactId || '', areaId: t.areaId, type: 'maintenance', date, title: t.title, vendor: body.vendor || t.vendor || (con ? con.name : ''), notes: body.notes || '', parts: '', cost: body.cost != null && body.cost !== '' && +body.cost >= 0 ? +body.cost : '', locationIds: (t.locationIds || []).slice() };
        db.records.push(stamp(rec));
      }
      save();
      return send(res, 200, { task: t, record: rec });
    }

    send(res, 404, { error: 'not found' });
  } catch (e) {
    if (res.headersSent) return res.end();
    send(res, e.status || (e instanceof SyntaxError ? 400 : 500), { error: e instanceof SyntaxError ? 'Invalid JSON' : String(e.message || e) });
  }
});

async function init() {
  try {
    const r = await loadAndMigrate({ dbFile: DB_FILE, filesDir: FILES, backupsDir: BACKUPS, appVersion: VERSION, normalize: normalizeDb, log: m => console.log(m) });
    if (r.db) db = r.db;
    if (r.migrated) audit('migration', { from: r.migrated.from, to: r.migrated.to, backup: path.basename(r.migrated.backup) });
  } catch (e) { console.error('HomeLogger cannot start: ' + e.message); process.exit(1); }
  db.schemaVersion = SCHEMA_VERSION;
  bootstrapDb();
  backupNow();
  setInterval(backupNow, 24 * 3600 * 1000).unref();
  setTimeout(scheduledBackups, 60 * 1000).unref();
  setInterval(scheduledBackups, 6 * 3600 * 1000).unref();
  setTimeout(housekeeping, 5 * 60 * 1000).unref();
  setInterval(housekeeping, 24 * 3600 * 1000).unref();
  setInterval(alertCheck, 15 * 60 * 1000).unref();
  setTimeout(alertCheck, 10000).unref();
  server.listen(PORT, () => {
    console.log('HomeLogger ' + VERSION + ' listening on ' + PORT + ', data in ' + DATA);
    if (!PASSWORD) console.warn('WARNING: no password is set (HOMELOGGER_PASSWORD). Anyone who can reach this port can read and change everything, including documents.');
    audit('startup', { version: VERSION, schema: SCHEMA_VERSION, passwordSet: !!PASSWORD });
  });
}
init();
