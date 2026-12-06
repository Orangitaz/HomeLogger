'use strict';
// App shell: navigation at phone/tablet/desktop widths, links, Back, breadcrumbs, global search, themes.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');
const { chromium } = require('playwright');

// Always a full page load (goto to a different #hash alone does not reload the app).
let page;
const fresh = async url => { await page.goto('about:blank'); await page.goto(url); };

describe('app shell', () => {
  let s, browser, ctx, errors, ids = {};
  before(async () => {
    s = await startServer();
    const a = await s.api('POST', '/api/locations', { name: 'Kitchen', icon: '🍳', kind: 'room' }); ids.area = a.id;
    await s.api('POST', '/api/tasks', { locationIds: [a.id], title: 'Clean dishwasher filter', intervalMonths: '1' });
    const ap = await s.api('POST', '/api/appliances', { name: 'Zanussi Dishwasher', brand: 'Zanussi', model: 'ZD9' }); ids.appl = ap.id;
    await s.api('POST', '/api/projects', { title: 'Kitchen remodel', status: 'active' });
    browser = await chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
    page = await ctx.newPage(); errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(s.base + '/'); await page.waitForSelector('#nav');
  });
  after(async () => { await browser.close(); await s.stop(); });
  const vis = sel => page.locator(sel).first().isVisible();

  test('phone: bottom bar shows, sidebar and top search are hidden; Menu lists every section', async () => {
    assert.ok(await vis('#nav')); assert.equal(await vis('#side'), false); assert.equal(await vis('.gs'), false);
    const labels = (await page.locator('#nav button').allInnerTexts()).map(t => t.split('\n').pop());
    assert.deepEqual(labels.map(l => l.trim()), ['Dashboard', 'My Home', 'Maintenance', 'Records', 'More']);
    // every former top-level screen is still reachable from the five destinations
    await page.click('#nav button[data-v=myhome]'); await page.click('.subnav [data-go=appliances]');
    await page.waitForSelector('text=Zanussi Dishwasher'); assert.match(page.url(), /#\/appliances$/);
    await page.click('#nav button[data-v=records]'); await page.waitForSelector('.row[data-go]');
    const hub = await page.locator('#app').innerText();
    for (const t of ['Documents', 'Inventory', 'Projects', 'Expenses', 'Contacts', 'Home information', 'Reports']) assert.match(hub, new RegExp(t), t);
    await page.click('#nav button[data-v=more]'); await page.click('.row[data-go=settings] >> nth=0'); await page.waitForSelector('a[href="/api/backup/full"]');
  });

  test('tablet and desktop: sidebar replaces the bottom bar; wide screens show labels and the search box', async () => {
    await page.setViewportSize({ width: 820, height: 800 });
    assert.equal(await vis('#nav'), false); assert.ok(await vis('#side')); assert.ok(await vis('.gs'));
    assert.ok((await page.locator('#side').boundingBox()).width < 100);
    await page.setViewportSize({ width: 1280, height: 800 });
    assert.ok((await page.locator('#side').boundingBox()).width > 200);
    assert.ok(await vis('#side em'));
  });

  test('navigation updates the address; Back and Forward work; reload and links reopen the same screen', async () => {
    await page.click('#side button[data-v=myhome]'); await page.waitForSelector('text=Kitchen');
    await page.click('[data-loc]'); await page.waitForSelector('text=dishwasher filter');
    assert.match(page.url(), new RegExp('#/location/' + ids.area));
    await page.goBack(); await page.waitForSelector('[data-loc]');
    assert.match(page.url(), /#\/myhome$/);
    await page.goForward(); await page.waitForSelector('text=dishwasher filter');
    await page.reload(); await page.waitForSelector('text=dishwasher filter');
    assert.equal(await page.title(), 'Kitchen · HomeLogger');
    await fresh(s.base + '/#/projects'); await page.waitForSelector('text=Kitchen remodel');
  });

  test('breadcrumbs show the path and each step links back', async () => {
    await fresh(s.base + '/#/location/' + ids.area); await page.waitForSelector('#crumbs a');
    assert.equal((await page.locator('#crumbs').innerText()).replace(/\s+/g, ' '), 'Dashboard › My Home › Kitchen');
    await page.click('#crumbs a[data-crumb=myhome]'); await page.waitForSelector('.quick');
    assert.match(page.url(), /#\/myhome$/);
  });

  test('bad or unknown addresses fall back to the dashboard instead of breaking', async () => {
    for (const h of ['#/nope', '#/area', '#/area/zzzz', '#/area/ffffffffffff', '#/location/ffffffffffff', '#/project/ffffffffffff', '#garbage', '#/__proto__']) {
      await fresh(s.base + '/' + h); await page.waitForSelector('#nav, #side');
      assert.ok(await page.locator('#app').innerText(), h);
    }
    assert.deepEqual(errors, []);
  });

  test('global search finds equipment, tasks and areas, opens the item, and / focuses it', async () => {
    await fresh(s.base + '/#/home'); await page.waitForSelector('#gs');
    await page.keyboard.press('/'); assert.equal(await page.evaluate(() => document.activeElement.id), 'gs');
    await page.keyboard.type('zanussi'); await page.waitForSelector('#gsr .it');
    assert.match(await page.locator('#gsr').innerText(), /Zanussi Dishwasher/);
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
    await page.waitForSelector('.hero'); assert.match(await page.locator('.hero').innerText(), /Zanussi/);
    await page.keyboard.press('Escape');
    await page.fill('#gs', 'dishwasher filter'); await page.waitForSelector('#gsr .it');
    assert.match(await page.locator('#gsr').innerText(), /task/i);
    await page.fill('#gs', 'qqqq'); assert.match(await page.locator('#gsr').innerText(), /No matches/);
    assert.deepEqual(errors, []);
  });

  test('light, dark and device themes apply; text colours stay readable (WCAG AA 4.5:1)', async () => {
    for (const t of ['light', 'dark']) {
      await page.evaluate(t => { localStorage.setItem('hl-theme', t); applyTheme(); }, t);
      const r = await page.evaluate(() => {
        const cs = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
        return Object.fromEntries(['--bg', '--card', '--card2', '--tx', '--mut', '--acc-t', '--link', '--warn-t', '--bad-t', '--acc', '--on-acc'].map(k => [k, cs(k)]));
      });
      const lum = h => { if (h.length === 4) h = '#' + [...h.slice(1)].map(c => c + c).join(''); const n = parseInt(h.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
      for (const bg of ['--bg', '--card', '--card2']) for (const fg of ['--tx', '--mut', '--acc-t', '--link', '--warn-t', '--bad-t']) assert.ok(ratio(r[fg], r[bg]) >= 4.5, `${t}: ${fg} on ${bg} = ${ratio(r[fg], r[bg]).toFixed(2)}`);
      assert.ok(ratio(r['--on-acc'], r['--acc']) >= 4.5, t + ' button text');
    }
    await page.evaluate(() => { localStorage.setItem('hl-theme', 'system'); applyTheme(); });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'system');
  });

  test('no horizontal overflow on any section at phone, tablet and desktop widths', async () => {
    for (const w of [360, 820, 1280]) {
      await page.setViewportSize({ width: w, height: 800 });
      for (const v of ['home', 'myhome', 'appliances', 'projects', 'belongings', 'docs', 'report', 'settings', 'info', 'season']) {
        await fresh(s.base + '/#/' + v); await page.waitForSelector('#app *');
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(over <= 1, `${v} @${w}: overflow ${over}`);
      }
    }
    assert.deepEqual(errors, []);
  });
});

describe('five destinations: routes, highlighting, search, Add', () => {
  let s, br, page, errs = []; const fresh = async u => { await page.goto('about:blank'); await page.goto(u); };
  before(async () => {
    s = await startServer();
    const room = await s.api('POST', '/api/locations', { name: 'Study', kind: 'room' });
    const ap = await s.api('POST', '/api/appliances', { name: 'Heat pump', locationIds: [room.id] });
    s.ids = { room: room.id, ap: ap.id };
    br = await chromium.launch(); page = await (await br.newContext({ viewport: { width: 390, height: 800 } })).newPage();
    page.on('pageerror', e => errs.push(e.message));
  });
  after(async () => { await br.close(); await s.stop(); });
  test('every old route still opens and lights the right destination', async () => {
    const map = { home: 'home', myhome: 'myhome', appliances: 'myhome', warranties: 'myhome', labels: 'myhome', maintenance: 'maintenance', projects: 'records', belongings: 'records', docs: 'records', expenses: 'records', contacts: 'records', info: 'records', report: 'records', records: 'records', more: 'more', settings: 'more', season: 'home', search: 'home' };
    map['location/' + s.ids.room] = 'myhome'; map['equipment/' + s.ids.ap] = 'myhome';
    for (const [r, dest] of Object.entries(map)) {
      await fresh(s.base + '/#/' + r); await page.waitForSelector('#nav button');
      await page.waitForFunction(() => document.getElementById('app').innerText.trim().length > 0);
      assert.equal(await page.getAttribute('#nav button[aria-current=page]', 'data-v'), dest, r);
    }
    assert.deepEqual(errs, []);
  });
  test('phone search button opens the search box and finds things; Escape closes', async () => {
    await fresh(s.base + '/#/home'); await page.waitForSelector('#hdrSearch');
    assert.equal(await page.isVisible('#gs'), false);
    await page.click('#hdrSearch'); assert.equal(await page.isVisible('#gs'), true);
    await page.fill('#gs', 'heat pump'); await page.waitForSelector('#gsr .it');
    await page.click('#gsr .it'); await page.waitForSelector('.hero >> text=Heat pump');
    assert.match(page.url(), /#\/equipment\//);
    assert.equal(await page.isVisible('#gs'), false);
  });
  test('only one Add control is visible at each size', async () => {
    await fresh(s.base + '/#/home'); await page.waitForSelector('#nav button');
    const vis = async () => [await page.isVisible('#hdrAdd'), await page.isVisible('#fabGlobal')].filter(Boolean).length;
    assert.equal(await vis(), 1);
    await page.setViewportSize({ width: 820, height: 800 }); assert.equal(await vis(), 1);
    await page.setViewportSize({ width: 1280, height: 800 }); assert.equal(await vis(), 1);
  });
  test('More shortcuts open Settings at the right card; Records rows open each module', async () => {
    await fresh(s.base + '/#/more'); await page.waitForSelector('.row[data-focus]');
    await page.click('.row[data-focus=security]'); await page.waitForSelector('#secCard'); await page.waitForURL(/#\/settings$/);
    // each More shortcut shows only its own section, and they differ from each other
    assert.equal(await page.locator('a[href="/api/backup/full"]').count(), 0, 'security page has no backup card');
    await page.click('[data-go=settings]'); await page.waitForSelector('a[href="/api/backup/full"]'); assert.ok(await page.locator('#secCard').count() > 0, 'Show all settings shows everything');
    await fresh(s.base + '/#/more'); await page.click('.row[data-focus=backup]'); await page.waitForSelector('a[href="/api/backup/full"]');
    assert.equal(await page.locator('#secCard').count(), 0); assert.equal(await page.locator('#haSet').count(), 0); assert.ok(await page.locator('#theme').count() > 0);
    await fresh(s.base + '/#/more'); await page.click('.row[data-focus=ha]'); await page.waitForSelector('#haSet'); assert.equal(await page.locator('#secCard').count(), 0);
    await fresh(s.base + '/#/more'); await page.click('.row[data-focus=reminders]'); await page.waitForSelector('#remCard'); assert.equal(await page.locator('#haSet').count(), 0);
    await fresh(s.base + '/#/records');
    for (const v of ['docs', 'belongings', 'projects', 'expenses', 'contacts', 'info', 'report']) { await page.click('.row[data-go=' + v + ']'); assert.match(page.url(), new RegExp('#/' + v + '$')); await page.goBack(); await page.waitForSelector('.row[data-go=docs]'); }
    assert.deepEqual(errs, []);
  });
});
