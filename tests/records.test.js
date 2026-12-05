'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');

describe('Phase 4: Records hub, deep links, attach, report routes', () => {
  let s, br, page, errs = [];
  const fresh = async u => { await page.goto('about:blank'); await page.goto(u); };
  before(async () => { s = await startServer(); br = await chromium.launch(); page = await br.newPage({ viewport: { width: 1200, height: 800 } }); page.on('pageerror', e => errs.push(e.message)); });
  after(async () => { await br.close(); await s.stop(); });

  test('hub shows Needs attention and opens the filtered list', async () => {
    await s.api('POST', '/api/documents', { title: 'Loose paper' });
    await s.api('POST', '/api/documents', { title: 'Old policy', expires: today(-5), locationIds: [] });
    await fresh(s.base + '/#/records'); await page.waitForSelector('[data-gov]');
    assert.match(await page.innerText('#app'), /needs attention/i);
    await page.click('[data-gov*=unlinked]'); await page.waitForSelector('#docList');
    const t = await page.innerText('#docList'); assert.match(t, /Loose paper/);
  });

  test('document deep link: row click, direct load, close, unknown id', async () => {
    const loc = await s.api('POST', '/api/locations', { name: 'Garage', kind: 'room' });
    const ap = await s.api('POST', '/api/appliances', { name: 'Opener' });
    const d = await s.api('POST', '/api/documents', { title: 'Opener manual', category: 'Manual', applianceId: ap.id, locationIds: [loc.id] });
    await fresh(s.base + '/#/docs'); await page.waitForSelector('#docList');
    await page.click('#docList [data-doc="' + d.id + '"]');
    await page.waitForSelector('.sheet-bg'); assert.match(page.url(), new RegExp('#/document/' + d.id));
    assert.match(await page.innerText('.sheet'), /Opener manual/);
    await page.mouse.click(5, 5); await page.waitForURL(/#\/docs$/); assert.equal(await page.locator('.sheet-bg').count(), 0);
    await fresh(s.base + '/#/document/' + d.id); await page.waitForSelector('.sheet-bg');
    assert.match(await page.innerText('.sheet'), /Opener manual/);
    await page.click('.sheet [data-appl="' + ap.id + '"]'); await page.waitForURL(new RegExp('#/equipment/' + ap.id));
    assert.equal(await page.locator('.sheet-bg').count(), 0);
    await fresh(s.base + '/#/document/aaaaaaaaaaaa'); await page.waitForSelector('#docList');
    assert.equal(await page.locator('.sheet-bg').count(), 0); assert.match(page.url(), /#\/docs$/);
  });

  test('inventory deep link', async () => {
    const b = await s.api('POST', '/api/belongings', { name: 'Big TV' });
    await fresh(s.base + '/#/belongings'); await page.waitForSelector('[data-bel="' + b.id + '"]');
    await page.click('[data-bel="' + b.id + '"]'); await page.waitForSelector('.sheet-bg');
    assert.match(page.url(), new RegExp('#/belonging/' + b.id)); assert.match(await page.innerText('.sheet'), /Big TV/);
    await fresh(s.base + '/#/belonging/' + b.id); await page.waitForSelector('.sheet-bg');
  });

  test('attach a photo or file from a place page', async () => {
    const l = await s.api('POST', '/api/locations', { name: 'Attic', kind: 'room' });
    await fresh(s.base + '/#/location/' + l.id); await page.waitForSelector('#locAttach'); await page.click('#locAttach');
    await page.setInputFiles('.sheet [name=file]', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
    await page.click('.sheet #ok'); await page.waitForFunction(() => /Added/.test(document.body.innerText));
    const all = await s.api('GET', '/api/all');
    assert.ok(all.documents.some(d => (d.locationIds || []).includes(l.id) && d.fileName === 'a.png'));
  });

  test('report sub-routes have their own address', async () => {
    await fresh(s.base + '/#/report'); await page.waitForSelector('[data-rpk=costs]');
    await page.click('[data-rpk=costs]'); await page.waitForURL(/#\/report\/costs$/);
    await fresh(s.base + '/#/report/costs'); await page.waitForSelector('#rpBack');
    await fresh(s.base + '/#/report/binder'); await page.waitForSelector('#repPh');
    await fresh(s.base + '/#/report/nonsense'); await page.waitForSelector('#app');
    assert.doesNotMatch(page.url(), /nonsense|report\//);
    assert.deepEqual(errs, []);
  });
});
