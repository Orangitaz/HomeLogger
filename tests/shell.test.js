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
    await page.click('#nav button[data-v=more]');
    const labels = await page.locator('.more-grid button').allInnerTexts();
    for (const t of ['Dashboard', 'My Home', 'Appliances & Systems', 'Projects', 'Inventory', 'Documents', 'Reports', 'Settings']) assert.ok(labels.some(l => l.includes(t)), t);
    await page.click('.more-grid button[data-v=appliances]');
    await page.waitForSelector('text=Zanussi Dishwasher');
    assert.match(page.url(), /#\/appliances$/);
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
