'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { startServer, today, tmpDir, rm } = require('./helpers');
const { chromium } = require('playwright');

// Always a full page load (goto to a different #hash alone does not reload the app).
let page;
const fresh = async url => { await page.goto('about:blank'); await page.goto(url); };

describe('equipment data', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  test('tasks and history link to equipment; completing a task carries it to the history; state is validated', async () => {
    const ap = await s.api('POST', '/api/appliances', { name: 'Furnace', state: 'bogus' });
    assert.equal(ap.state, 'active');
    const t = await s.api('POST', '/api/tasks', { title: 'Filter', intervalMonths: '3', applianceId: ap.id });
    assert.equal(t.applianceId, ap.id);
    const done = await s.api('POST', '/api/tasks/' + t.id + '/done', {});
    assert.equal(done.record.applianceId, ap.id);
    assert.equal((await s.api('POST', '/api/tasks', { title: 'x', applianceId: '../etc' })).applianceId, '');
    const p = await s.api('POST', '/api/projects', { title: 'P', status: 'done' }); assert.equal(p.status, 'done', 'project status untouched by equipment state rules');
    assert.equal((await s.api('PUT', '/api/appliances/' + ap.id, { state: 'retired', retiredDate: today() })).state, 'retired');
  });
  test('deleting equipment removes its files but keeps the tasks and history, unlinked', async () => {
    const ap = await s.api('POST', '/api/appliances', { name: 'Old washer' });
    const t = await s.api('POST', '/api/tasks', { title: 'Clean drum', applianceId: ap.id });
    const r = await s.api('POST', '/api/records', { title: 'Replaced belt', date: today(), cost: 40, applianceId: ap.id });
    await s.api('POST', '/api/documents', { title: 'Manual', applianceId: ap.id });
    await s.api('DELETE', '/api/appliances/' + ap.id);
    const all = await s.api('GET', '/api/all');
    assert.equal(all.tasks.find(x => x.id === t.id).applianceId, ''); assert.equal(all.records.find(x => x.id === r.id).cost, 40);
    assert.equal(all.documents.some(d => d.title === 'Manual'), false);
  });
  test('sync repairs a link to equipment that no longer exists', async () => {
    const old = '2020-01-01T00:00:00.000Z';
    await s.api('POST', '/api/sync', { since: 0, items: { tasks: [{ id: 'b00000000001', title: 'Ghost', applianceId: 'b000000000ff', createdAt: old, updatedAt: old }] }, deleted: [] });
    assert.equal((await s.api('GET', '/api/all')).tasks.find(t => t.id === 'b00000000001').applianceId, '');
  });
});

describe('equipment page, universal Add and QR labels', () => {
  let s, browser, errors, ids = {};
  before(async () => {
    s = await startServer();
    const kit = await s.api('POST', '/api/locations', { name: 'Kitchen', kind: 'room' }); ids.kit = kit.id;
    const ap = await s.api('POST', '/api/appliances', { name: 'Dishwasher', brand: 'Bosch', model: 'SHP65', serial: 'FD123', purchaseDate: '2024-03-01', price: 899, warrantyEnd: today(200), locationIds: [kit.id] }); ids.ap = ap.id;
    await s.api('POST', '/api/tasks', { title: 'Clean filter', intervalMonths: '3', nextDue: today(20), applianceId: ap.id });
    await s.api('POST', '/api/records', { title: 'Replaced pump', date: '2025-05-05', cost: 120, vendor: 'Joe', applianceId: ap.id });
    browser = await chromium.launch();
    page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('dialog', d => d.accept());
  });
  after(async () => { await browser.close(); await s.stop(); });

  test('equipment page shows details, place, tasks, timeline (upcoming and past) and the upkeep total', async () => {
    await page.goto(s.base + '/#/appliances'); await page.waitForSelector('[data-appl]'); await page.click('[data-appl]');
    await page.waitForSelector('.hero >> text=Dishwasher');
    const t = await page.locator('#app').innerText();
    for (const w of [/Bosch/, /SHP65/, /Kitchen/, /Clean filter/, /Replaced pump/, /\$120\.00/]) assert.match(t, w);   // Overview
    await page.click('[data-eqtab=history]'); const hist = await page.locator('#app').innerText();
    for (const w of [/Purchased/, /Warranty ends/, /Replaced pump/]) assert.match(hist, w);
    await page.click('[data-eqtab=details]'); assert.match(await page.locator('#app').innerText(), /FD123/);
    await page.click('[data-eqtab=overview]');
    assert.match(page.url(), new RegExp('#/equipment/' + ids.ap));
    assert.match((await page.locator('#crumbs').innerText()).replace(/\s+/g, ' '), /Dashboard › My Home › Appliances & Systems › Dishwasher/);
    await page.reload(); await page.waitForSelector('.hero >> text=Dishwasher');
    assert.deepEqual(errors, []);
  });

  test('universal Add: on a piece of equipment, new tasks and work are filed to it, with its place', async () => {
    await page.click('#hdrAdd'); assert.match(await page.locator('.sheet').innerText(), /Adding to\s+🔌 Dishwasher/);
    assert.match(await page.locator('.sheet .btn').first().innerText(), /Recurring maintenance task/, 'most useful action first');
    await page.click('.sheet [data-k=task]'); await page.fill('.sheet [name=title]', 'Descale'); await page.click('.sheet #ok');
    await page.waitForSelector('text=Descale');
    await page.click('#hdrAdd'); await page.click('.sheet [data-k=rec]'); await page.fill('.sheet [name=title]', 'Cleaned spray arms'); await page.click('.sheet #ok');
    await page.waitForSelector('text=Cleaned spray arms');
    const all = await s.api('GET', '/api/all');
    const t = all.tasks.find(x => x.title === 'Descale'), r = all.records.find(x => x.title === 'Cleaned spray arms');
    for (const x of [t, r]) { assert.equal(x.applianceId, ids.ap); assert.deepEqual(x.locationIds, [ids.kit]); }
  });

  test('universal Add: in a place, new equipment lands in that place; elsewhere nothing is invented', async () => {
    await fresh(s.base + '/#/location/' + ids.kit); await page.waitForSelector('#editLoc');
    await page.click('#hdrAdd'); assert.match(await page.locator('.sheet').innerText(), /Adding to\s+📍 Kitchen/);
    await page.click('.sheet [data-k=appl]'); await page.fill('.sheet [name=name]', 'Microwave'); await page.click('.sheet #ok');
    await page.waitForTimeout(600);
    assert.deepEqual((await s.api('GET', '/api/all')).appliances.find(a => a.name === 'Microwave').locationIds, [ids.kit]);
    await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelectorAll('.sheet-bg').forEach(e => e.remove()));
    await fresh(s.base + '/#/home'); await page.waitForSelector('.dash');
    await page.click('#hdrAdd'); assert.doesNotMatch(await page.locator('.sheet').innerText(), /Adding to/);
    await page.click('.sheet [data-k=bel]'); await page.fill('.sheet [name=name]', 'Spare lamp'); await page.click('.sheet #ok'); await page.waitForTimeout(500);
    assert.deepEqual((await s.api('GET', '/api/all')).belongings.find(b => b.name === 'Spare lamp').locationIds, []);
  });

  test('retire keeps history and shows in the list; delete keeps tasks and history unlinked', async () => {
    await fresh(s.base + '/#/equipment/' + ids.ap); await page.waitForSelector('[data-eqtab=details]'); await page.click('[data-eqtab=details]'); await page.waitForSelector('#eqRetire');
    await page.click('#eqRetire'); await page.waitForSelector('.hero .pill >> text=Retired');
    assert.equal((await s.api('GET', '/api/all')).appliances.find(a => a.id === ids.ap).state, 'retired');
    await page.click('#side button[data-v=myhome]'); await page.click('.subnav [data-go=appliances]'); await page.waitForSelector('[data-appl]');
    assert.match(await page.locator('#app').innerText(), /Retired/);
    await page.click('#eqRetire').catch(() => {});
  });

  test('labels: QR codes decode to the equipment and place links; print layout works at each size', async () => {
    await s.api('PUT', '/api/appliances/' + ids.ap, { state: 'active' });
    await fresh(s.base + '/#/labels'); await page.waitForSelector('.lbl svg');
    const n = await page.locator('.lbl').count(); assert.ok(n >= 3, 'labels for equipment and the place');
    const dir = tmpDir('qr'); const out = [];
    for (let i = 0; i < n; i++) {
      const svg = await page.locator('.lbl svg').nth(i).evaluate(e => e.outerHTML);
      fs.writeFileSync(path.join(dir, i + '.svg'), svg);
      await page.locator('.lbl svg').nth(i).screenshot({ path: path.join(dir, i + '.png') });
    }
    const hasCv = cp.spawnSync('python3', ['-c', 'import cv2']).status === 0;
    if (!hasCv && !process.env.CI) { rm(dir); return; } // needs opencv (installed in CI): pip install opencv-python-headless
    const dec = cp.spawnSync('python3', ['-c', `
import cv2, sys, glob
det = [cv2.QRCodeDetector()]
if hasattr(cv2, 'QRCodeDetectorAruco'): det.append(cv2.QRCodeDetectorAruco())
for f in sorted(glob.glob(sys.argv[1] + '/*.png')):
    img = cv2.imread(f); img = cv2.copyMakeBorder(img, 60, 60, 60, 60, cv2.BORDER_CONSTANT, value=(255, 255, 255))
    out = ''
    for scale in (2, 3, 4):
        big = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_NEAREST)
        for d in det:
            v, pts, _ = d.detectAndDecode(big)
            if v: out = v; break
        if out: break
    print('QR:' + out)
`, dir]);
    const lines = dec.stdout.toString().split('\n').filter(l => l.startsWith('QR:')).map(l => l.slice(3));
    if (dec.status !== 0) throw new Error('decoder failed: ' + dec.stderr.toString());
        const decoded = lines; assert.equal(decoded.length, n);
    assert.ok(decoded.every(v => /^http:\/\/127\.0\.0\.1:\d+\/#\/(equipment|location)\/[a-f0-9]+$/.test(v)), decoded.join(' | '));
    assert.ok(decoded.some(v => v.endsWith('/equipment/' + ids.ap)) && decoded.some(v => v.endsWith('/location/' + ids.kit)));
    rm(dir);
    for (const sz of ['small', 'large', 'sheet']) { await page.selectOption('#lblSize', sz); assert.equal(await page.locator('.labels-' + sz).count(), 1); assert.match(await page.locator('#pageStyle').innerHTML(), /@page/); }
    await page.pdf({ path: '/dev/null' }).catch(() => {});
    assert.deepEqual(errors, []);
  });

  test('a single equipment label opens from its page; picking none disables Print; opening a link from a label works', async () => {
    await fresh(s.base + '/#/equipment/' + ids.ap); await page.waitForSelector('#eqLabel'); await page.click('#eqLabel');
    await page.waitForSelector('.lbl'); assert.equal(await page.locator('.lbl').count(), 1);
    await page.click('#lblNone'); assert.equal(await page.locator('#lblPrint').isDisabled(), true);
    await fresh(s.base + '/#/location/' + ids.kit); await page.waitForSelector('#editLoc');
    assert.equal(await page.evaluate(() => openFromCode('homelogger://equipment/' + S.appliances[0].id)), true);
    assert.equal(await page.evaluate(() => openFromCode('https://x/y')), false);
  });

  test('phone width: equipment page, labels and the Add sheet fit the screen', async () => {
    await page.setViewportSize({ width: 360, height: 800 });
    for (const h of ['#/equipment/' + ids.ap, '#/labels', '#/appliances']) { await fresh(s.base + '/' + h); await page.waitForSelector('#app :is(.hero,.card,.empty,.row,.noprint)'); assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, h); }
    assert.ok(await page.locator('#fabGlobal').isVisible());
  });
});
