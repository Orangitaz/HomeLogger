'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os');
const { startServer } = require('./helpers');
const { chromium } = require('playwright');

describe('areas became places (schema 4)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hl-areas-'));
  let s, br, page, errs = [];
  before(async () => {
    const fid = 'a'.repeat(32); fs.mkdirSync(path.join(d, 'files'), { recursive: true }); fs.writeFileSync(path.join(d, 'files', fid), 'img');
    const old = { schemaVersion: 3, locations: [{ id: 'llllllllllll', name: 'Garage', kind: 'room', parentId: '', details: {}, notes: '', order: 0, createdAt: 'x', updatedAt: 'x' }],
      areas: [
        { id: 'aaaaaaaaaaaa', name: 'Roof', icon: '🏠', notes: 'Asphalt', details: { brand: 'GAF', serial: 'R1' }, coverId: fid, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
        { id: 'bbbbbbbbbbbb', name: 'garage', icon: '🚗', createdAt: 'x', updatedAt: 'x' }],
      tasks: [{ id: 'tttttttttttt', areaId: 'aaaaaaaaaaaa', title: 'Clear gutters', locationIds: [] }, { id: 'uuuuuuuuuuuu', areaId: 'bbbbbbbbbbbb', title: 'Oil door', locationIds: [] }],
      records: [{ id: 'rrrrrrrrrrrr', areaId: 'aaaaaaaaaaaa', title: 'Patch', date: '2025-02-01', cost: 50, locationIds: [] }],
      documents: [], facts: [], projects: [], appliances: [], belongings: [], checks: [], contacts: [] };
    fs.writeFileSync(path.join(d, 'db.json'), JSON.stringify(old));
    s = await startServer({ dataDir: d });
    br = await chromium.launch(); page = await br.newPage({ viewport: { width: 1200, height: 900 } });
    page.on('pageerror', e => errs.push(e.message));
  });
  after(async () => { await br.close(); await s.stop(); fs.rmSync(d, { recursive: true, force: true }); });

  test('each area is a place; an area with the same name reuses the existing place; nothing is lost', async () => {
    const all = await s.api('GET', '/api/all');
    assert.equal(all.schemaVersion, 4);
    const roof = all.locations.find(l => l.id === 'aaaaaaaaaaaa');
    assert.equal(roof.name, 'Roof'); assert.match(roof.notes, /Asphalt/); assert.match(roof.notes, /Serial number: R1/);
    assert.equal(all.locations.length, 2, 'Garage place reused, not duplicated');
    assert.deepEqual(all.tasks.find(t => t.id === 'uuuuuuuuuuuu').locationIds, ['llllllllllll']);
    assert.deepEqual(all.records[0].locationIds, ['aaaaaaaaaaaa']);
    assert.equal(all.areas.length, 2, 'old areas are kept as an archive');
    const cover = all.documents.find(x => x.fileId === 'a'.repeat(32)); assert.deepEqual(cover.locationIds, ['aaaaaaaaaaaa']);
    assert.equal(fs.readdirSync(path.join(d, 'backups')).filter(n => n.startsWith('pre-migration-v3-to-v4')).length, 1);
    assert.equal((await s.api('GET', '/api/check')).ok, true);
  });
  test('the old data shows up under the place; no area screens remain', async () => {
    await page.goto(s.base + '/#/location/aaaaaaaaaaaa'); await page.waitForSelector('text=Clear gutters');
    assert.match(await page.textContent('#app'), /Patch/);
    await page.goto('about:blank'); await page.goto(s.base + '/#/area/aaaaaaaaaaaa'); await page.waitForSelector('#nav, #side');
    assert.equal(await page.locator('#editArea').count(), 0);
    await page.goto('about:blank'); await page.goto(s.base + '/#/home'); await page.waitForSelector('#app *');
    assert.doesNotMatch(await page.textContent('#app'), /Systems & areas/);
    assert.deepEqual(errs, []);
  });
  test('suggested tasks file under the appliance, not a new area', async () => {
    const ap = await s.api('POST', '/api/appliances', { name: 'Water heater' });
    await page.goto('about:blank'); await page.goto(s.base + '/#/equipment/' + ap.id); await page.waitForSelector('.hero');
    assert.deepEqual(errs, []);
    assert.equal((await s.api('GET', '/api/all')).areas.length, 2);
  });
});
