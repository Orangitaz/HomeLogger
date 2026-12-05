'use strict';
// Android-app mode (data in the phone's IndexedDB), exercised in a browser with a stand-in AndroidBridge.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');
const { chromium } = require('playwright');

describe('phone (local) mode', () => {
  let s, browser, page, errors;
  const call = (m, u, b) => page.evaluate(([m, u, b]) => api(m, u, b), [m, u, b]);
  before(async () => {
    s = await startServer();
    browser = await chromium.launch();
    page = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage(); errors = [];
    await page.addInitScript(() => { window.AndroidBridge = { printPage() {}, scanBarcode() {}, ocrImage() {} }; });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push('console: ' + m.text()); });
    page.on('dialog', d => d.accept());
    await page.goto(s.base + '/#/home'); await page.waitForSelector('#nav');
  });
  after(async () => { await browser.close(); await s.stop(); });

  test('runs in local mode, new data starts at the current schema', async () => {
    assert.equal(await page.evaluate(() => LOCAL), true);
    assert.equal((await call('GET', '/api/all')).schemaVersion, 4);
  });

  test('More tab shows a download banner only when a newer version exists', async () => {
    await page.evaluate(() => { UPDATE = null; go({ name: 'more' }); });
    await page.waitForSelector('.row[data-focus]'); assert.equal(await page.locator('#app .banner').count(), 0, 'nothing shown when there is no update');
    await page.evaluate(() => { UPDATE = '9.9.9'; UPDATE_URL = 'https://example.invalid/x.apk'; UPDATE_FILE = 'homelogger-9_9_9.apk'; render(); });
    await page.waitForSelector('#app .banner'); assert.match(await page.innerText('#app'), /Version 9\.9\.9 is available/);
    assert.equal(await page.getAttribute('#app .banner a.btn', 'href'), 'https://example.invalid/x.apk');
    await page.evaluate(() => { UPDATE = null; });
  });

  test('project budget lines and new expense types work on the phone', async () => {
    const p = await call('POST', '/api/projects', { title: 'Deck', budgetLines: [{ type: 'supplies', amount: '99.999' }, { type: 'BAD!', amount: 4 }] });
    assert.deepEqual(p.budgetLines, [{ type: 'supplies', amount: 100 }]);
    const r = await call('POST', '/api/records', { title: 'Boards', type: 'supplies', cost: 20, projectId: p.id });
    assert.equal(r.type, 'supplies');
    await page.evaluate(async () => { await load(); view = { name: 'expenses' }; render(); });
    assert.match(await page.innerText('#expTotal'), /20\.00/);
    await call('DELETE', '/api/records/' + r.id); await call('DELETE', '/api/projects/' + p.id);
  });

  test('inventory categories and the document library work on the phone', async () => {
    const b = await call('POST', '/api/belongings', { name: 'Drill', itemType: 'Tools', condition: 'poor' });
    assert.deepEqual([b.itemType, b.condition], ['Tools', 'poor']);
    assert.equal((await call('PUT', '/api/belongings/' + b.id, { itemType: 'nope' })).itemType, '');
    await page.evaluate(async () => { await load(); view = { name: 'docs' }; render(); });
    assert.match(await page.innerText('#app'), /documents/);
    await call('DELETE', '/api/belongings/' + b.id);
  });

  test('contacts and document/info categories work on the phone', async () => {
    const c = await call('POST', '/api/contacts', { name: 'Joe', phone: '555', website: 'javascript:x', favorite: 1 });
    assert.deepEqual([c.name, c.website, c.favorite], ['Joe', '', true]);
    const f = await call('POST', '/api/facts', { title: 'Main', category: 'Shutoffs' }); assert.equal(f.category, 'Shutoffs');
    const d = await call('POST', '/api/documents', { title: 'Deed', category: 'Deed', fileId: 'ab12' }); assert.equal(d.category, 'Deed');
    const r = await call('POST', '/api/records', { title: 'Fix', contactId: c.id }); await call('DELETE', '/api/contacts/' + c.id);
    assert.equal((await call('GET', '/api/all')).records.find(x => x.id === r.id).contactId, '');
    for (const [col, x] of [['facts', f], ['documents', d], ['records', r]]) await call('DELETE', '/api/' + col + '/' + x.id);
  });

  test('Home Assistant links sync as data and the phone explains HA lives on the server', async () => {
    const x = await call('POST', '/api/appliances', { name: 'Pump', haEntities: ['switch.sump_pump', 'bad id', 'switch.sump_pump'] });
    assert.deepEqual(x.haEntities, ['switch.sump_pump']);
    await page.evaluate(async () => { await load(); view = { name: 'settings' }; render(); });
    assert.match(await page.innerText('#app'), /set up on your HomeLogger server/);
    assert.equal(await page.locator('#haCard').count(), 0);
    await call('DELETE', '/api/appliances/' + x.id);
  });

  test('places, links, validation, cascade and task history all work on the phone', async () => {
    const h = await call('POST', '/api/locations', { name: 'House', kind: 'building' });
    const r = await call('POST', '/api/locations', { name: 'Den', kind: 'room', parentId: h.id });
    await assert.rejects(() => call('PUT', '/api/locations/' + h.id, { parentId: r.id }));
    await assert.rejects(() => call('POST', '/api/locations', { name: ' ' }));
    const ap = await call('POST', '/api/appliances', { name: 'TV', locationIds: [r.id, 'nope', r.id] });
    assert.deepEqual(ap.locationIds, [r.id]);
    const t = await call('POST', '/api/tasks', { title: 'Dust', intervalMonths: '1', locationIds: [r.id] });
    const done = await call('POST', '/api/tasks/' + t.id + '/done', {});
    assert.deepEqual(done.record.locationIds, [r.id]);
    await call('DELETE', '/api/locations/' + r.id);
    const all = await call('GET', '/api/all');
    assert.deepEqual(all.appliances[0].locationIds, [h.id]); assert.deepEqual(all.records[0].locationIds, [h.id]);
    assert.equal(all.records.length, 1);
    const st = await call('PUT', '/api/settings', { dashboard: { order: ['season', '<x>'], hidden: ['spending'] } });
    assert.deepEqual(st.dashboard, { order: ['season'], hidden: ['spending'] });
  });

  test('equipment links work on the phone: task done keeps it, delete unlinks but keeps history, state validated, labels use a homelogger:// code', async () => {
    const ap = await call('POST', '/api/appliances', { name: 'Boiler', state: 'weird' }); assert.equal(ap.state, 'active');
    const t = await call('POST', '/api/tasks', { title: 'Bleed radiators', intervalMonths: '12', applianceId: ap.id });
    const done = await call('POST', '/api/tasks/' + t.id + '/done', {}); assert.equal(done.record.applianceId, ap.id);
    assert.equal(await page.evaluate(id => labelLink('equipment', id), ap.id), 'homelogger://equipment/' + ap.id);
    await page.evaluate(async () => { await load(); });
    assert.equal(await page.evaluate(code => openFromCode(code), 'homelogger://equipment/' + ap.id), true);
    assert.match(page.url(), new RegExp('#/equipment/' + ap.id));
    await call('DELETE', '/api/appliances/' + ap.id);
    const all = await call('GET', '/api/all');
    assert.equal(all.tasks.find(x => x.id === t.id).applianceId, ''); assert.ok(all.records.some(r => r.id === done.record.id));
  });

  test('maintenance on the phone: priority, custom repeat, done with cost, skip, snooze, history linked to the task', async () => {
    const t = await call('POST', '/api/tasks', { title: 'Phone filter', intervalDays: '14', nextDue: '2026-03-01', priority: 'high', estCost: '9', snoozedUntil: 'nope' });
    assert.deepEqual([t.priority, t.intervalDays, t.estCost, t.snoozedUntil], ['high', '14', 9, '']);
    const d = await call('POST', '/api/tasks/' + t.id + '/done', { date: '2026-03-01', cost: 5 });
    assert.equal(d.task.nextDue, '2026-03-15'); assert.equal(d.record.taskId, t.id); assert.equal(d.record.cost, 5);
    const k = await call('POST', '/api/tasks/' + t.id + '/skip', {});
    assert.equal(k.task.nextDue, '2026-03-29'); assert.equal(k.record.skipped, true);
    assert.equal((await call('GET', '/api/all')).records.filter(r => r.taskId === t.id).length, 2);
    await page.evaluate(() => { go({ name: 'maintenance' }); });
    await page.waitForSelector('#mStats');
    assert.deepEqual(errors, []);
  });

  test('old phone data (before places) upgrades on open: nothing lost, old copy kept', async () => {
    await page.evaluate(() => idb.put('kv', 'db', { areas: [{ id: 'aaaaaaaaaaaa', name: 'Kitchen', createdAt: 'x', updatedAt: 'x' }], tasks: [{ id: 'bbbbbbbbbbbb', areaId: 'aaaaaaaaaaaa', title: 'Filter' }],
      records: [{ id: 'cccccccccccc', title: 'Fixed', date: '2024-01-01', cost: 5 }], documents: [], facts: [], projects: [], appliances: [{ id: 'dddddddddddd', name: 'Fridge' }], belongings: [], checks: [], deleted: [], settings: { webhook: '' } }));
    await page.reload(); await page.waitForSelector('#nav');
    const all = await call('GET', '/api/all');
    assert.equal(all.schemaVersion, 4); assert.deepEqual(all.locations.map(l => l.name), ['Kitchen']);
    assert.equal(all.tasks.length, 1); assert.deepEqual(all.tasks[0].locationIds, ['aaaaaaaaaaaa']); assert.deepEqual(all.appliances[0].locationIds, []); assert.equal(all.records[0].cost, 5);
    assert.equal(await page.evaluate(async () => !!(await idb.get('kv', 'db-before-v1'))), true);
    assert.deepEqual(errors, []);
  });

  test('data from a newer app version is refused, not touched', async () => {
    await page.evaluate(() => idb.put('kv', 'db', { areas: [], schemaVersion: 99, tasks: [] }));
    await page.reload(); await page.waitForSelector('#app');
    assert.match(await page.locator('#app').innerText(), /newer HomeLogger/);
    assert.equal(await page.evaluate(async () => (await idb.get('kv', 'db')).schemaVersion), 99);
    await page.evaluate(() => idb.put('kv', 'db', null)); await page.evaluate(() => idb.del('kv', 'db'));
  });

  test('restoring an old backup file upgrades it; a bad one is rejected and data stays', async () => {
    await page.reload(); await page.waitForSelector('#nav');
    const old = JSON.stringify({ areas: [{ id: 'aaaaaaaaaaaa', name: 'Roof' }], tasks: [], records: [], documents: [], facts: [], projects: [], appliances: [{ id: 'eeeeeeeeeeee', name: 'Pump' }], belongings: [] });
    await page.evaluate(async t => { await localRestore(new File([t], 'b.json')); await load(); }, old);
    const all = await call('GET', '/api/all');
    assert.equal(all.schemaVersion, 4); assert.equal(all.areas[0].name, 'Roof'); assert.deepEqual(all.appliances[0].locationIds, []); assert.equal(all.locations[0].name, 'Roof');
    const bad = await page.evaluate(async () => { try { await localRestore(new File(['{"nope":1}'], 'b.json')); return 'accepted'; } catch (e) { return e.message; } });
    assert.match(bad, /Not a HomeLogger backup/);
    assert.equal((await call('GET', '/api/all')).areas[0].name, 'Roof');
  });

  test('sync with the server carries places and links both ways', async () => {
    await page.evaluate(([base]) => localStorage.setItem('hl-sync', JSON.stringify({ url: base, password: '' })), [s.base]);
    const loc = await call('POST', '/api/locations', { name: 'Phone room', kind: 'room' });
    const ap = (await call('GET', '/api/all')).appliances[0]; await call('PUT', '/api/appliances/' + ap.id, { locationIds: [loc.id] });
    await s.api('POST', '/api/locations', { name: 'Server room', kind: 'room' });
    await page.evaluate(() => syncNow());
    await page.waitForFunction(() => !syncing, null, { timeout: 15000 });
    const srv = await s.api('GET', '/api/all');
    assert.ok(srv.locations.some(l => l.name === 'Phone room')); assert.deepEqual(srv.appliances.find(a => a.id === ap.id).locationIds, [loc.id]);
    assert.ok((await call('GET', '/api/all')).locations.some(l => l.name === 'Server room'));
    assert.deepEqual(errors, []);
  });
});
