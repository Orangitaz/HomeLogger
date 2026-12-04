'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');
const { chromium } = require('playwright');

// Always a full page load (goto to a different #hash alone does not reload the app).
let page;
const fresh = async url => { await page.goto('about:blank'); await page.goto(url); };

describe('equipment types', () => {
  let s, browser, errors;
  before(async () => {
    s = await startServer();
    browser = await chromium.launch();
    page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    page.on('dialog', d => d.accept());
  });
  after(async () => { await browser.close(); await s.stop(); });

  test('server accepts only the ten known types', async () => {
    for (const k of ['kitchen', 'laundry', 'hvac', 'water', 'electrical', 'structure', 'outdoor', 'safety', 'garage', 'other']) assert.equal((await s.api('POST', '/api/appliances', { name: k, category: k })).category, k);
    assert.equal((await s.api('POST', '/api/appliances', { name: 'x', category: 'bogus' })).category, '');
    assert.ok(!(await s.api('POST', '/api/appliances', { name: 'y' })).category);
  });

  test('the form offers the types and their examples; saving without a type guesses it from the name', async () => {
    await page.goto(s.base + '/#/appliances'); await page.waitForSelector('#side');
    await page.click('#hdrAdd'); await page.click('.sheet [data-k=appl]'); await page.waitForSelector('.sheet [name=category]');
    const opts = await page.locator('.sheet [name=category] option').allInnerTexts();
    for (const t of ['Kitchen', 'Laundry', 'Heating & Cooling', 'Water & Plumbing', 'Electrical & Network', 'Structure & Exterior', 'Outdoor', 'Safety', 'Garage & Doors', 'Other']) assert.ok(opts.some(o => o.includes(t)), t);
    await page.selectOption('.sheet [name=category]', 'structure');
    const chips = await page.locator('.sheet #aq .chip').allInnerTexts(); assert.ok(['Roof', 'Siding', 'Windows', 'Gutters'].every(c => chips.includes(c)));
    await page.click('.sheet #aq .chip >> text=Roof'); await page.click('.sheet #ok'); await page.waitForTimeout(500);
    await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelectorAll('.sheet-bg').forEach(e => e.remove()));
    const roof = (await s.api('GET', '/api/all')).appliances.find(a => a.name === 'Roof'); assert.equal(roof.category, 'structure');
    await page.click('#hdrAdd'); await page.click('.sheet [data-k=appl]'); await page.fill('.sheet [name=name]', 'Garage door opener'); await page.click('.sheet #ok'); await page.waitForTimeout(500);
    assert.equal((await s.api('GET', '/api/all')).appliances.find(a => a.name === 'Garage door opener').category, 'garage');
  });

  test('the list is grouped by type, can be filtered, and old items without a type are placed by name', async () => {
    await s.api('POST', '/api/appliances', { name: 'Kitchen refrigerator' }); await s.api('POST', '/api/appliances', { name: 'Mystery gadget' });
    await fresh(s.base + '/#/appliances'); await page.waitForSelector('[data-cat]');
    const t = (await page.locator('#app').innerText()).toLowerCase();
    for (const h of ['structure & exterior', 'garage & doors', 'kitchen', 'other']) assert.ok(t.includes(h), h);
    await page.click('[data-cat=kitchen]'); const f = await page.locator('#app').innerText();
    assert.match(f, /Kitchen refrigerator/); assert.doesNotMatch(f, /Mystery gadget/); assert.doesNotMatch(f, /Roof/);
    await page.click('[data-cat=""]'); assert.match(await page.locator('#app').innerText(), /Mystery gadget/);
  });

  test('equipment page shows its type; new structure items get suggested tasks', async () => {
    const roof = (await s.api('GET', '/api/all')).appliances.find(a => a.name === 'Roof');
    await fresh(s.base + '/#/equipment/' + roof.id); await page.waitForSelector('.hero');
    assert.match(await page.locator('.hero').innerText(), /Structure & Exterior/);
    await page.click('[data-eqtab=maint]'); await page.click('#eqSuggest'); assert.match(await page.locator('.sheet').innerText(), /Inspect roof and flashing/);
    assert.deepEqual(errors, []);
  });
});
