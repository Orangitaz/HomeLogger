'use strict';
// Load db.json, and upgrade it if needed. An upgrade always starts with a verified full backup,
// runs on a copy, checks nothing was lost, and only then replaces db.json.
const fs = require('fs');
const path = require('path');
const { createArchive, verifyArchive } = require('./archive');
const core = require('../public/core/schema.js');

function stampName() { return new Date().toISOString().replace(/[:.]/g, '-'); }

async function loadAndMigrate(o) {
  const { dbFile, filesDir, backupsDir, appVersion, normalize } = o;
  const schema = o.schemaVersion || core.SCHEMA_VERSION;
  const migrations = o.migrations || core.MIGRATIONS;
  const log = o.log || (() => {});
  if (!fs.existsSync(dbFile)) return { db: null, migrated: null };
  const text = fs.readFileSync(dbFile, 'utf8');
  let raw;
  try { raw = JSON.parse(text); } catch (e) {
    try { fs.copyFileSync(dbFile, dbFile + '.unreadable-' + Date.now()); } catch {}
    log('db.json could not be read (' + e.message + '); a copy was kept next to it.');
    return { db: null, migrated: null, unreadable: true };
  }
  const db = normalize ? normalize(raw) : raw;
  const have = Number.isInteger(db.schemaVersion) ? db.schemaVersion : 1;
  if (have > schema) throw new Error('This data is schema version ' + have + ' but this HomeLogger only understands up to ' + schema + '. Update HomeLogger; nothing was changed.');
  if (have === schema) { db.schemaVersion = schema; return { db, migrated: null }; }
  fs.mkdirSync(backupsDir, { recursive: true });
  const out = path.join(backupsDir, 'pre-migration-v' + have + '-to-v' + schema + '-' + stampName() + '.tar.gz');
  await createArchive({ dbJson: text, filesDir, out, appVersion, schemaVersion: have });
  await verifyArchive(out);
  const { db: upgraded, applied } = core.migrate(db, have, schema, migrations);
  const problems = core.checkInvariants(db, upgraded);
  if (problems.length) throw new Error('Migration stopped, nothing was changed (' + problems.join('; ') + '). Your backup is ' + out);
  const tmp = dbFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(upgraded)); fs.renameSync(tmp, dbFile);
  log('Upgraded data from schema v' + have + ' to v' + schema + ' (backup: ' + out + ')');
  return { db: upgraded, migrated: { from: have, to: schema, backup: out, applied } };
}

module.exports = { loadAndMigrate };
