#!/usr/bin/env node
'use strict';
// Dry-run the data migrations on a COPY of a backup and report what would change. Never writes to the input.
// Usage: node tools/migrate-check.js <db.json | backup.tar.gz>
const fs = require('fs'), os = require('os'), path = require('path');
const core = require('../public/core/schema.js');
const { extractArchive, isGzipFile, countsOf, referencedFileIds } = require('../lib/archive');
(async () => {
  const file = process.argv[2];
  if (!file) { console.error('usage: node tools/migrate-check.js <db.json | backup.tar.gz>'); process.exit(2); }
  let db, fileIds = null;
  if (isGzipFile(file)) { const r = await extractArchive(file, null); db = r.db; fileIds = new Set(r.fileIds); }
  else db = JSON.parse(fs.readFileSync(file, 'utf8'));
  const from = Number.isInteger(db.schemaVersion) ? db.schemaVersion : 1;
  console.log('Data schema version:', from, '| this app understands up to', core.SCHEMA_VERSION);
  if (from > core.SCHEMA_VERSION) { console.error('FAIL: data is newer than this app.'); process.exit(1); }
  const { db: out, applied } = core.migrate(db, from, core.SCHEMA_VERSION, core.MIGRATIONS);
  const problems = core.checkInvariants(db, out);
  console.log('Migrations applied:', applied && applied.length ? applied.join(', ') : 'none');
  console.log('Records before:', JSON.stringify(countsOf(db)));
  console.log('Records after: ', JSON.stringify(countsOf(out)));
  if (fileIds) {
    const missing = [...referencedFileIds(out)].filter(f => !fileIds.has(f));
    console.log('Referenced files missing from the archive:', missing.length ? missing.join(', ') : 'none');
  }
  if (problems.length) { console.error('FAIL:', problems.join('; ')); process.exit(1); }
  console.log('OK: nothing lost.');
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
