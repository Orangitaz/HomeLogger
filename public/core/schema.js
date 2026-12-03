'use strict';
// Schema version and migrations. Plain JavaScript that runs unchanged in Node (server) and in the browser (phone app).
// Rules: migrations only ADD (new fields, new collections, links). They never delete or rewrite user records.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HLCore = Object.assign(root.HLCore || {}, factory());
})(typeof self !== 'undefined' ? self : this, function () {
  // 1 = the data layout of HomeLogger 1.0 to 1.8 (areas, tasks, records, documents, facts, projects, appliances, belongings, checks).
  // 2 = HomeLogger 2.0: adds `locations` (buildings, floors, rooms, outdoor) and a `locationIds` list on everything that can live somewhere.
  // 3 = HomeLogger 2.5: adds `contacts` (people and companies). Facts filed under "Contacts" are COPIED into it (the originals stay).
  const SCHEMA_VERSION = 4;
  // Collections whose items can be linked to one or more locations.
  const LOCATION_LINKED = ['tasks', 'records', 'documents', 'facts', 'projects', 'appliances', 'belongings'];
  const LOCATION_KINDS = ['building', 'floor', 'room', 'outdoor', 'other'];
  // Types of equipment. Stored as the key in `category`; an empty value means "not set" (the app guesses from the name).
  const APPLIANCE_CATEGORIES = ['kitchen', 'laundry', 'hvac', 'water', 'electrical', 'structure', 'outdoor', 'safety', 'garage', 'other'];
  // 4 = HomeLogger 2.8: the old "areas" become places. Each area gets a place (reusing a place with the same name), its items are linked to it,
  //     its details move to the place and its cover photo becomes a photo document. The `areas` list is KEPT (hidden) as an archive.
  // target version -> function(db) that upgrades a COPY of the data by one version.
  const DETAIL_LABELS = [['brand', 'Brand / model'], ['serial', 'Serial number'], ['installed', 'Installed / purchased'], ['warranty', 'Warranty until'], ['location', 'Location in home'], ['installer', 'Installer / contractor'], ['notes', 'Notes']];
  const MIGRATIONS = {
    4: db => {
      const now = new Date().toISOString();
      db.locations = db.locations || []; db.documents = db.documents || [];
      const nm = s => String(s || '').trim().toLowerCase();
      const map = {};
      for (const a of db.areas || []) {
        if (!a || !a.id) continue;
        let loc = db.locations.find(l => nm(l.name) === nm(a.name));
        if (!loc) {
          const at = a.updatedAt || a.createdAt || now;
          loc = { id: a.id, createdAt: a.createdAt || at, updatedAt: at, parentId: '', kind: 'other', name: a.name || 'Area', icon: a.icon || '🏠', notes: '', details: {}, order: a.order == null ? 1e6 : a.order, haEntities: [] };
          db.locations.push(loc);
        } else loc.updatedAt = now;
        // The old info tab (brand, serial...) becomes plain text in the place's notes so nothing is lost.
        const lines = [a.notes]; for (const [k, l] of DETAIL_LABELS) if (a.details && a.details[k]) lines.push(l + ': ' + a.details[k]);
        const extra = lines.filter(Boolean).join('\n');
        if (extra && !String(loc.notes || '').includes(extra)) loc.notes = [loc.notes, extra].filter(Boolean).join('\n');
        map[a.id] = loc.id;
        if (a.coverId && !db.documents.some(d => d.fileId === a.coverId && (d.locationIds || []).includes(loc.id))) {
          db.documents.push({ id: 'cv' + a.id, createdAt: now, updatedAt: now, locationIds: [loc.id], category: 'Photo', title: (a.name || 'Area') + ' photo', notes: '', fileId: a.coverId, fileName: 'cover', mime: 'image/jpeg', size: 0, areaId: '', recordId: '', projectId: '', factId: '', applianceId: '', belongingId: '', expires: '' });
        }
      }
      for (const c of ['tasks', 'records', 'documents', 'projects', 'appliances']) for (const x of db[c] || []) {
        if (!x || !x.areaId || !map[x.areaId]) continue;
        x.locationIds = Array.isArray(x.locationIds) ? x.locationIds : [];
        if (!x.locationIds.includes(map[x.areaId])) x.locationIds.push(map[x.areaId]);
        x.updatedAt = now;
      }
    },
    3: db => {
      if (!Array.isArray(db.contacts)) db.contacts = [];
      const have = new Set(db.contacts.map(c => c.id));
      for (const f of db.facts || []) {
        if (!f || f.category !== 'Contacts' || have.has(f.id)) continue;
        const text = [f.value, f.notes].filter(Boolean).join('\n');
        const phone = (String(f.value || '').match(/\+?\d[\d\s().-]{6,}\d/) || [''])[0].trim();
        const at = f.updatedAt || f.createdAt || new Date().toISOString();
        db.contacts.push({ id: f.id, createdAt: f.createdAt || at, updatedAt: at, name: f.title || 'Contact', company: '', trade: '', phone, phone2: '', email: '', website: '', address: '', accountNo: '', favorite: false, notes: phone ? String(text).replace(phone, '').replace(/^[\s,;:-]+/, '') : text, locationIds: [] });
        f.contactId = f.id; // the info page hides facts that now live in Contacts
      }
    },
    2: db => {
      if (!Array.isArray(db.locations)) db.locations = [];
      for (const c of LOCATION_LINKED) for (const x of db[c] || []) if (x && typeof x === 'object' && !Array.isArray(x.locationIds)) x.locationIds = [];
    },
  };

  const isColl = (k, v) => Array.isArray(v) && k !== 'deleted';
  const clone = x => JSON.parse(JSON.stringify(x));

  function migrate(db, fromVersion, toVersion, migrations) {
    migrations = migrations || MIGRATIONS;
    const copy = clone(db), applied = [];
    for (let v = fromVersion + 1; v <= toVersion; v++) {
      if (typeof migrations[v] !== 'function') throw new Error('no migration to schema version ' + v);
      migrations[v](copy);
      copy.schemaVersion = v; applied.push(v);
    }
    return { db: copy, applied };
  }

  // Everything that existed before must still exist after. Returns a list of problems (empty = fine).
  function checkInvariants(before, after) {
    const problems = [];
    const fileIds = d => new Set(((d && d.documents) || []).map(x => x && x.fileId).filter(Boolean));
    for (const [k, v] of Object.entries(before || {})) {
      if (!isColl(k, v)) continue;
      const ids = new Set(((after || {})[k] || []).map(x => x && x.id));
      const lost = v.filter(x => x && x.id && !ids.has(x.id)).length;
      if (lost) problems.push(lost + ' ' + k + ' record(s) would be lost');
    }
    const fa = fileIds(after);
    let lostFiles = 0; for (const f of fileIds(before)) if (!fa.has(f)) lostFiles++;
    if (lostFiles) problems.push(lostFiles + ' file link(s) would be lost');
    return problems;
  }

  return { SCHEMA_VERSION, MIGRATIONS, LOCATION_LINKED, LOCATION_KINDS, APPLIANCE_CATEGORIES, migrate, checkInvariants };
});
