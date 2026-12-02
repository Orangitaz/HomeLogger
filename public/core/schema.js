'use strict';
// Schema version and migrations. Plain JavaScript that runs unchanged in Node (server) and in the browser (phone app).
// Rules: migrations only ADD (new fields, new collections, links). They never delete or rewrite user records.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HLCore = Object.assign(root.HLCore || {}, factory());
})(typeof self !== 'undefined' ? self : this, function () {
  // 1 = the data layout of HomeLogger 1.0 to 1.8 (areas, tasks, records, documents, facts, projects, appliances, belongings, checks).
  // 2 = HomeLogger 2.0: adds `locations` (buildings, floors, rooms, outdoor) and a `locationIds` list on everything that can live somewhere.
  const SCHEMA_VERSION = 2;
  // Collections whose items can be linked to one or more locations.
  const LOCATION_LINKED = ['tasks', 'records', 'documents', 'facts', 'projects', 'appliances', 'belongings'];
  const LOCATION_KINDS = ['building', 'floor', 'room', 'outdoor', 'other'];
  // Types of equipment. Stored as the key in `category`; an empty value means "not set" (the app guesses from the name).
  const APPLIANCE_CATEGORIES = ['kitchen', 'laundry', 'hvac', 'water', 'electrical', 'structure', 'outdoor', 'safety', 'garage', 'other'];
  // target version -> function(db) that upgrades a COPY of the data by one version.
  const MIGRATIONS = {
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
