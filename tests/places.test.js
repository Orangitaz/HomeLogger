'use strict';
// Browser tests for My Home (places) and the Dashboard.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');

// Always a full page load (goto to a different #hash alone does not reload the app).
let page;
const fresh = async url => { await page.goto('about:blank'); await page.goto(url); };

describe('My Home and Dashboard', () => {
  let s, browser, errors;
  before(async () => {
    s = await startServer();
    browser = await chromium.launch();
    page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('dialog', d => d.accept());
    await page.goto(s.base + '/#/home'); await page.waitForSelector('#side');
  });
  after(async () => { await browser.close(); await s.stop(); });

  test('an empty install shows a welcome with real next steps, no invented numbers', async () => {
    const t = await page.locator('#app').innerText();
    assert.match(t, /Welcome to HomeLogger/); assert.match(t, /All caught up/);
    assert.doesNotMatch(t, /\$\d/);
  });

  test('set up my home creates a building with floors; rooms can be added in bulk', async () => {
    await page.click('#side button[data-v=myhome]');
    await page.click('text=Set up my home'); await page.fill('[name=b]', 'Cabin'); await page.click('#ok');
    await page.waitForSelector('.hero >> text=Cabin');
    const all = await s.api('GET', '/api/all');
    assert.deepEqual(all.locations.map(l => l.kind).sort(), ['building', 'floor', 'floor', 'outdoor']);
    await page.click('[data-x=quickrooms]'); await page.click('#qr [data-n=Kitchen]'); await page.fill('[name=more]', 'Sunroom, Loft'); await page.click('.sheet #ok');
    await page.waitForSelector('text=Sunroom');
    assert.equal((await s.api('GET', '/api/all')).locations.filter(l => l.kind === 'room').length, 3);
  });

  test('a room has a profile, a breadcrumb path, and linked items show up (also from floors above)', async () => {
    const all = await s.api('GET', '/api/all'); const kit = all.locations.find(l => l.name === 'Kitchen'), cabin = all.locations.find(l => l.name === 'Cabin');
    await s.api('PUT', '/api/locations/' + kit.id, { details: { flooring: 'Oak', size: '12x14' }, notes: 'Sunny' });
    const ap = await s.api('POST', '/api/appliances', { name: 'Range Hood', locationIds: [kit.id] });
    await s.api('POST', '/api/tasks', { title: 'Degrease hood filter', intervalMonths: '3', nextDue: today(-2), locationIds: [kit.id] });
    await fresh(s.base + '/#/location/' + kit.id); await page.waitForSelector('.hero');
    const t = await page.locator('#app').innerText();
    assert.match(t, /Oak/); assert.match(t, /12x14/); assert.match(t, /Range Hood/); assert.match(t, /Degrease hood filter/);
    assert.match((await page.locator('#crumbs').innerText()).replace(/\s+/g, ' '), /Dashboard › My Home › Cabin › Kitchen/);
    await fresh(s.base + '/#/location/' + cabin.id); await page.waitForSelector('.hero');
    assert.match(await page.locator('#app').innerText(), /Range Hood/, 'building shows what is in its rooms');
  });

  test('link an existing item from the place, change places from the item, move everything', async () => {
    const all = await s.api('GET', '/api/all'); const loft = all.locations.find(l => l.name === 'Loft'), kit = all.locations.find(l => l.name === 'Kitchen');
    const tv = await s.api('POST', '/api/belongings', { name: 'Old TV', room: 'Loft' });
    await fresh(s.base + '/#/location/' + loft.id); await page.waitForSelector('#linkHere');
    await page.click('#linkHere'); await page.click('#lt [data-c=belongings]'); await page.check('.sheet input[type=checkbox]'); await page.click('.sheet #ok');
    await page.waitForSelector('text=Old TV');
    assert.deepEqual((await s.api('GET', '/api/all')).belongings.find(b => b.id === tv.id).locationIds, [loft.id]);
    await page.click('[data-bel]'); await page.click('[data-locedit]');
    await page.check('.sheet input[value="' + kit.id + '"]'); await page.click('.sheet #ok'); await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
    assert.deepEqual((await s.api('GET', '/api/all')).belongings.find(b => b.id === tv.id).locationIds.sort(), [kit.id, loft.id].sort());
    await page.click('#editLoc'); await page.click('#moveAll'); await page.selectOption('.sheet select[name=to]', kit.id); await page.click('.sheet #ok'); await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
    assert.deepEqual((await s.api('GET', '/api/all')).belongings.find(b => b.id === tv.id).locationIds, [kit.id]);
  });

  test('deleting a place keeps its contents; the page reloads cleanly', async () => {
    const all = await s.api('GET', '/api/all'); const kit = all.locations.find(l => l.name === 'Kitchen'), cabin = all.locations.find(l => l.name === 'Cabin');
    await s.api('PUT', '/api/locations/' + kit.id, { parentId: cabin.id });
    await fresh(s.base + '/#/location/' + kit.id); await page.waitForSelector('#editLoc');
    await page.click('#editLoc'); await page.click('#delLoc'); await page.waitForSelector('.hero >> text=Cabin');
    const after = await s.api('GET', '/api/all');
    assert.ok(!after.locations.some(l => l.id === kit.id)); assert.equal(after.appliances.find(a => a.name === 'Range Hood').locationIds[0], cabin.id);
    assert.equal(after.tasks.find(t => /hood/.test(t.title)).locationIds[0], cabin.id);
  });

  test('dashboard shows real data only, then can be customised and the choice is remembered', async () => {
    await s.api('POST', '/api/records', { title: 'Fixed gutter', date: today(-1), cost: 120, type: 'repair' });
    await s.api('POST', '/api/projects', { title: 'New deck', status: 'active', budget: 1000 });
    await fresh(s.base + '/#/home'); await page.waitForSelector('.dash');
    let t = await page.locator('.dash').innerText();
    assert.match(t, /\$120/); assert.match(t, /New deck/); assert.match(t, /Fixed gutter/); assert.match(t, /at a glance/i);
    await page.click('#dashCustomize');
    await page.uncheck('.sheet input[data-id=spending]'); await page.click('.sheet [data-mv="1:-1"]'); await page.click('.sheet #ok'); await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
    await page.reload(); await page.waitForSelector('.dash');
    t = await page.locator('.dash').innerText();
    assert.doesNotMatch(t, /spending/i); assert.ok(t.indexOf('Needs attention') > t.indexOf('Coming up') || !/Coming up/.test(t));
    const saved = (await s.api('GET', '/api/all')).settings.dashboard; assert.ok(saved.hidden.includes('spending'));
    assert.deepEqual(errors, []);
  });

  test('dashboard Add button offers places, equipment and more', async () => {
    await page.click('#hdrAdd'); const t = await page.locator('.sheet').innerText();
    for (const w of ['Place', 'Appliance or system', 'Inventory', 'Project', 'Document']) assert.match(t, new RegExp(w));
    assert.doesNotMatch(t, /System \/ area/); await page.click('.sheet [data-k=appl]'); await page.waitForSelector('.sheet [name=name]');
    assert.deepEqual(errors, []);
  });

  test('phone width: places tree and dashboard fit the screen', async () => {
    await page.setViewportSize({ width: 360, height: 800 });
    for (const h of ['#/home', '#/myhome']) { await fresh(s.base + '/' + h); await page.waitForSelector('#app *'); assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, h); }
  });
});
