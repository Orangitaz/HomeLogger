'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const core = require('../public/core/schema.js');
const { loadAndMigrate } = require('../lib/startup');
const { startServer, runServerOnce, tmpDir, rm, png } = require('./helpers');

const sample = () => ({ areas: [{ id: 'a1' }], tasks: [{ id: 't1', areaId: 'a1' }], documents: [{ id: 'd1', fileId: 'aaaaaaaaaaaaaaaa' }] });

describe('schema core', () => {
  test('migrate runs steps in order on a copy', () => {
    const src = sample(); const m = { 2: d => { d.x = 1; return d; }, 3: d => { d.y = d.x + 1; return d; } };
    const r = core.migrate(src, 1, 3, m);
    assert.equal(r.db.y, 2); assert.equal(src.x, undefined); assert.equal(r.db.schemaVersion, 3);
  });
  test('invariants catch lost records and lost file references', () => {
    const a = sample(), b = sample();
    assert.deepEqual(core.checkInvariants(a, b), []);
    b.tasks = []; assert.ok(core.checkInvariants(a, b).length);
    const c = sample(); c.documents[0].fileId = ''; assert.ok(core.checkInvariants(a, c).length);
  });
});

describe('loadAndMigrate', () => {
  const setup = db => { const d = tmpDir('mig'); fs.mkdirSync(path.join(d, 'files')); fs.writeFileSync(path.join(d, 'files', 'aaaaaaaaaaaaaaaa'), 'x'); fs.writeFileSync(path.join(d, 'db.json'), JSON.stringify(db)); return { d, o: { dbFile: path.join(d, 'db.json'), filesDir: path.join(d, 'files'), backupsDir: path.join(d, 'backups'), appVersion: 't' } }; };
  test('same version: nothing happens, no backup', async () => {
    const { d, o } = setup(sample()); const r = await loadAndMigrate(Object.assign({ schemaVersion: 1 }, o));
    assert.equal(r.migrated, null); assert.equal(fs.existsSync(o.backupsDir), false); rm(d);
  });
  test('upgrade writes a verified backup first and keeps all data', async () => {
    const { d, o } = setup(sample());
    const r = await loadAndMigrate(Object.assign({ schemaVersion: 2, migrations: { 2: x => { x.tasks.forEach(t => t.prio = 'normal'); return x; } } }, o));
    assert.equal(r.db.tasks[0].prio, 'normal'); assert.ok(fs.existsSync(r.migrated.backup));
    assert.equal(JSON.parse(fs.readFileSync(o.dbFile)).schemaVersion, 2); rm(d);
  });
  test('a migration that loses data is refused and db.json is untouched', async () => {
    const { d, o } = setup(sample()); const before = fs.readFileSync(o.dbFile, 'utf8');
    await assert.rejects(() => loadAndMigrate(Object.assign({ schemaVersion: 2, migrations: { 2: x => { x.tasks = []; return x; } } }, o)), /nothing was changed/);
    assert.equal(fs.readFileSync(o.dbFile, 'utf8'), before); rm(d);
  });
  test('a migration that throws leaves db.json untouched', async () => {
    const { d, o } = setup(sample()); const before = fs.readFileSync(o.dbFile, 'utf8');
    await assert.rejects(() => loadAndMigrate(Object.assign({ schemaVersion: 2, migrations: { 2: () => { throw new Error('boom'); } } }, o)));
    assert.equal(fs.readFileSync(o.dbFile, 'utf8'), before); rm(d);
  });
  test('newer data than the app understands is refused', async () => {
    const { d, o } = setup(Object.assign(sample(), { schemaVersion: 99 }));
    await assert.rejects(() => loadAndMigrate(o), /schema version 99/); rm(d);
  });
  test('unreadable db.json is kept aside, not overwritten', async () => {
    const d = tmpDir('bad'); fs.writeFileSync(path.join(d, 'db.json'), '{broken');
    const r = await loadAndMigrate({ dbFile: path.join(d, 'db.json'), filesDir: path.join(d, 'files'), backupsDir: path.join(d, 'b'), appVersion: 't' });
    assert.equal(r.unreadable, true); assert.ok(fs.readdirSync(d).some(n => n.startsWith('db.json.unreadable-'))); rm(d);
  });
});

describe('old data shapes load in the real server', () => {
  const shapes = {
    'v1.0 (areas, tasks, records only)': { areas: [{ id: 'aaaaaaaaaaaa', name: 'Kitchen' }], tasks: [{ id: 'bbbbbbbbbbbb', areaId: 'aaaaaaaaaaaa', title: 'T' }], records: [{ id: 'cccccccccccc', areaId: 'aaaaaaaaaaaa', title: 'R', date: '2024-01-01' }], documents: [] },
    'v1.3 (no appliances or belongings)': { areas: [], tasks: [], records: [], documents: [], facts: [], projects: [{ id: 'dddddddddddd', title: 'P' }] },
    'v1.6 (everything, with nulls)': { areas: [], tasks: [], records: [], documents: [], facts: [], projects: [], appliances: [{ id: 'eeeeeeeeeeee', name: 'Fridge' }], belongings: [{ id: 'ffffffffffff', name: 'TV' }], checks: [], settings: null },
  };
  for (const [name, db] of Object.entries(shapes)) test(name, async () => {
    const d = tmpDir('shape'); fs.writeFileSync(path.join(d, 'db.json'), JSON.stringify(db));
    const s = await startServer({ dataDir: d });
    try {
      const all = await s.api('GET', '/api/all');
      for (const c of Object.keys(db)) if (Array.isArray(db[c])) assert.equal(all[c].length, db[c].length, c);
      for (const c of ['appliances', 'belongings', 'checks', 'facts', 'projects']) assert.ok(Array.isArray(all[c]), c);
      await s.api('POST', '/api/areas', { name: 'New' });
    } finally { await s.stop(); rm(d); }
  });
  test('the server refuses to start on data from a newer version and changes nothing', async () => {
    const d = tmpDir('newer'); const txt = JSON.stringify({ areas: [], schemaVersion: 99 }); fs.writeFileSync(path.join(d, 'db.json'), txt);
    const r = await runServerOnce(d);
    assert.notEqual(r.code, 0); assert.match(r.output, /schema version 99/);
    assert.equal(fs.readFileSync(path.join(d, 'db.json'), 'utf8'), txt); rm(d);
  });
});

describe('real migration 1 -> 3 (locations, contacts)', () => {
  test('adds locations and locationIds, keeps every record and the file link, writes a verified backup first', async () => {
    const d = tmpDir('v2'); const fid = 'aaaaaaaaaaaaaaaa'; fs.mkdirSync(path.join(d, 'files')); fs.writeFileSync(path.join(d, 'files', fid), 'bytes');
    const old = { areas: [{ id: 'aaaaaaaaaaaa', name: 'Kitchen' }], tasks: [{ id: 'bbbbbbbbbbbb', areaId: 'aaaaaaaaaaaa', title: 'T' }], records: [{ id: 'cccccccccccc', title: 'R', date: '2024-01-01' }],
      documents: [{ id: 'dddddddddddd', title: 'Doc', fileId: fid }], facts: [], projects: [], appliances: [{ id: 'eeeeeeeeeeee', name: 'Fridge' }], belongings: [{ id: 'ffffffffffff', name: 'TV' }], checks: [] };
    fs.writeFileSync(path.join(d, 'db.json'), JSON.stringify(old));
    const s = await startServer({ dataDir: d });
    try {
      const all = await s.api('GET', '/api/all');
      assert.deepEqual(all.locations.map(l => l.id), ['aaaaaaaaaaaa'], 'the old area became a place');
      for (const c of ['tasks', 'records', 'documents', 'appliances', 'belongings']) for (const x of all[c]) assert.deepEqual(x.locationIds, x.areaId ? ['aaaaaaaaaaaa'] : [], c);
      assert.equal(all.tasks[0].areaId, 'aaaaaaaaaaaa'); assert.equal(all.documents[0].fileId, fid);
      assert.equal((await s.api('GET', '/api/version')).schemaVersion, 4);
      const b = fs.readdirSync(path.join(d, 'backups')).filter(n => n.startsWith('pre-migration-v1-to-v4'));
      assert.equal(b.length, 1);
      const { verifyArchive } = require('../lib/archive'); const m = (await verifyArchive(path.join(d, 'backups', b[0]))).manifest;
      assert.equal(m.counts.tasks, 1); assert.ok(m.files[fid]);
    } finally { await s.stop(); rm(d); }
  });
});

describe('migration 2 -> 3 (contacts)', () => {
  test('copies facts filed under Contacts into contacts, keeps the originals, backs up first', async () => {
    const d = tmpDir('v3');
    const old = { schemaVersion: 2, locations: [], areas: [], tasks: [], records: [], documents: [], projects: [], appliances: [], belongings: [], checks: [],
      facts: [{ id: 'aaaaaaaaaaaa', category: 'Contacts', title: 'Joe the plumber', value: '555-123-4567', notes: 'Cash only', locationIds: [], createdAt: '2025-01-01T00:00:00.000Z' }, { id: 'bbbbbbbbbbbb', category: 'Shutoffs', title: 'Water', value: 'Basement', locationIds: [] }] };
    fs.writeFileSync(path.join(d, 'db.json'), JSON.stringify(old));
    const s = await startServer({ dataDir: d });
    try {
      const all = await s.api('GET', '/api/all');
      assert.equal(all.contacts.length, 1);
      assert.deepEqual([all.contacts[0].name, all.contacts[0].phone, all.contacts[0].notes], ['Joe the plumber', '555-123-4567', 'Cash only']);
      assert.equal(all.facts.length, 2, 'the original facts are untouched');
      assert.equal(all.facts.find(f => f.id === 'aaaaaaaaaaaa').contactId, 'aaaaaaaaaaaa');
      assert.equal(fs.readdirSync(path.join(d, 'backups')).filter(n => n.startsWith('pre-migration-v2-to-v4')).length, 1);
    } finally { await s.stop(); rm(d); }
  });
});
