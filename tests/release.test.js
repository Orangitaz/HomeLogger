'use strict';
// Release-candidate check: a realistic home is built, fully backed up, restored into a brand-new server, and then
// every screen and the data check are run against the restored copy. Nothing may be lost or broken on the way.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, png, sha, today } = require('./helpers');
const { chromium } = require('playwright');

describe('release candidate: backup, restore, and every screen on the restored copy', () => {
  let a, b, br, ids = {}, img = png(6), errs = [];
  before(async () => {
    a = await startServer(); b = await startServer();
    const house = await a.api('POST', '/api/locations', { name: 'House', kind: 'building' });
    const room = await a.api('POST', '/api/locations', { name: 'Kitchen', kind: 'room', parentId: house.id });
    const con = await a.api('POST', '/api/contacts', { name: 'Joe Plumbing', trade: 'Plumber', phone: '555-0101' });
    const ap = await a.api('POST', '/api/appliances', { name: 'Dishwasher', brand: 'Bosch', category: 'kitchen', locationIds: [room.id], warrantyEnd: today(30), contactId: con.id });
    const t = await a.api('POST', '/api/tasks', { title: 'Clean filter', intervalMonths: '1', nextDue: today(-2), applianceId: ap.id, locationIds: [room.id], contactId: con.id, estCost: 10, priority: 'high' });
    const done = await a.api('POST', '/api/tasks/' + t.id + '/done', { date: today(-10), cost: 25, vendor: 'Joe' });
    await a.api('POST', '/api/tasks/' + t.id + '/skip', {});
    const pr = await a.api('POST', '/api/projects', { title: 'Remodel', status: 'active', budget: 500, locationIds: [room.id] });
    await a.api('POST', '/api/records', { title: 'Paint', cost: 300, date: today(-3), projectId: pr.id, type: 'upgrade', locationIds: [room.id] });
    const fid = await a.upload(img);
    const doc = await a.api('POST', '/api/documents', { title: 'Dishwasher manual', category: 'Manual', fileId: fid, fileName: 'm.png', mime: 'image/png', applianceId: ap.id, recordId: done.record.id, locationIds: [room.id] });
    const bel = await a.api('POST', '/api/belongings', { name: 'TV', value: 800, locationIds: [room.id] });
    await a.api('POST', '/api/facts', { title: 'Water shutoff', category: 'Shutoffs', value: 'Basement', locationIds: [house.id] });
    ids = { house, room, ap, t, pr, doc, bel, con };
    br = await chromium.launch();
  });
  after(async () => { await br.close(); await a.stop(); await b.stop(); });

  test('full backup restores into a new server with identical data and file bytes', async () => {
    const backup = Buffer.from(await (await a.api('GET', '/api/backup/full', undefined, { raw: true })).arrayBuffer());
    const before = await a.api('GET', '/api/all');
    await b.api('POST', '/api/restore', backup);
    const after = await b.api('GET', '/api/all');
    for (const col of ['locations', 'tasks', 'records', 'documents', 'facts', 'projects', 'appliances', 'belongings', 'contacts'])
      assert.deepEqual(after[col].map(x => x.id).sort(), before[col].map(x => x.id).sort(), col);
    assert.equal(after.schemaVersion, before.schemaVersion);
    const d = after.documents.find(x => x.id === ids.doc.id);
    assert.deepEqual([d.applianceId, d.recordId, d.locationIds], [ids.ap.id, ids.doc.recordId, [ids.room.id]]);
    const bytes = Buffer.from(await (await b.api('GET', '/api/files/' + d.fileId, undefined, { raw: true })).arrayBuffer());
    assert.equal(sha(bytes), sha(img));
    const sum = o => o.records.reduce((s, r) => s + (+r.cost || 0), 0);
    assert.equal(sum(after), sum(before)); assert.equal(sum(after), 325);
    const chk = await b.api('GET', '/api/check');
    assert.ok(JSON.stringify(chk).length > 2); assert.doesNotMatch(JSON.stringify(chk), /"ok":false|missing file/i);
  });

  test('every screen and both deep links open on the restored copy, at phone and desktop width', async () => {
    for (const w of [320, 390, 1280]) {
      const page = await (await br.newContext({ viewport: { width: w, height: 800 } })).newPage();
      page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
      const routes = ['home', 'myhome', 'records', 'more', 'maintenance', 'docs', 'belongings', 'projects', 'appliances', 'warranties', 'labels', 'contacts', 'info', 'report', 'report/costs', 'report/binder', 'expenses', 'settings', 'search', 'season',
        'location/' + ids.room.id, 'equipment/' + ids.ap.id, 'task/' + ids.t.id, 'project/' + ids.pr.id, 'contact/' + ids.con.id, 'document/' + ids.doc.id, 'belonging/' + ids.bel.id];
      for (const r of routes) {
        await page.goto('about:blank'); await page.goto(b.base + '/#/' + r);
        await page.waitForFunction(() => document.getElementById('app').innerText.trim().length > 0); await page.waitForTimeout(150);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, true, r + ' sideways scroll at ' + w);
      }
      await page.goto(b.base + '/#/document/' + ids.doc.id); await page.waitForSelector('.sheet[role=dialog]');
      assert.match(await page.innerText('.sheet'), /Dishwasher manual/);
      await page.close();
    }
    assert.deepEqual(errs, []);
  });

  test('the restored server keeps working: a new task, and marking it done logs history', async () => {
    const t = await b.api('POST', '/api/tasks', { title: 'New after restore', intervalDays: '30', nextDue: today(-1) });
    const d = await b.api('POST', '/api/tasks/' + t.id + '/done', { date: today(), cost: 5 });
    assert.equal(d.task.nextDue.length, 10); assert.equal(d.record.taskId, t.id);
    const all = await b.api('GET', '/api/all');
    assert.equal(all.records.length, 4, 'done + skipped + paint + the new done');
  });
});
