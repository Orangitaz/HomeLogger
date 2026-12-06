'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');
const { chromium } = require('playwright');

describe('place icon picker (emoji)', () => {
  let s, br, page, errs = [];
  before(async () => { s = await startServer(); br = await chromium.launch(); page = await (await br.newContext({ viewport: { width: 390, height: 800 } })).newPage(); page.on('pageerror', e => errs.push(e.message)); });
  after(async () => { await br.close(); await s.stop(); });

  test('choose an emoji, type your own, go back to the default; old values still display', async () => {
    const old = await s.api('POST', '/api/locations', { name: 'Old emoji room', kind: 'room', icon: '🛏️' });
    const l = await s.api('POST', '/api/locations', { name: 'Guest room', kind: 'room' });
    await page.goto(s.base + '/#/location/' + l.id); await page.waitForSelector('#editLoc'); await page.click('#editLoc');
    await page.click('.sheet [data-ic="🛏️"]'); await page.click('.sheet #ok');
    await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
    await page.waitForFunction(() => /🛏️/.test(document.querySelector('.hero .bigic').textContent));
    assert.equal((await s.api('GET', '/api/all')).locations.find(x => x.id === l.id).icon, '🛏️');
    await page.click('#editLoc'); await page.waitForSelector('.sheet [data-ic]'); assert.equal(await page.locator('.sheet [data-ic="🛏️"].on').count(), 1);
    await page.fill('#icEmoji', '🔥'); await page.click('.sheet #ok');
    await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
    await page.waitForFunction(() => /🔥/.test(document.querySelector('.hero .bigic').textContent));
    assert.equal((await s.api('GET', '/api/all')).locations.find(x => x.id === l.id).icon, '🔥');
    await page.click('#editLoc'); await page.click('.sheet [data-ic=""]'); await page.click('.sheet #ok');
    await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
    await page.waitForFunction(() => document.querySelector('.hero .bigic').textContent.trim().length > 0 && !/🔥|🛏️/.test(document.querySelector('.hero .bigic').textContent));
    assert.equal((await s.api('GET', '/api/all')).locations.find(x => x.id === l.id).icon, '');
    await page.goto('about:blank'); await page.goto(s.base + '/#/myhome'); await page.waitForSelector('[data-loc="' + old.id + '"]');
    assert.match(await page.innerText('[data-loc="' + old.id + '"]'), /🛏️/);
    await page.goto('about:blank'); await page.goto(s.base + '/#/search'); // search text form must not print markup
    assert.deepEqual(errs, []);
  });

  test('a line icon chosen in 3.0 still draws; the picker offers colorful emoji', async () => {
    const l = await s.api('POST', '/api/locations', { name: 'Yard', kind: 'yard', icon: 'ic:tree' });
    await page.goto('about:blank'); await page.goto(s.base + '/#/myhome'); await page.waitForSelector('[data-loc="' + l.id + '"] .thumb svg');
    await page.screenshot({ path: '/tmp/icons-myhome.png' });
    await page.click('[data-loc="' + l.id + '"]'); await page.waitForSelector('#editLoc'); await page.click('#editLoc'); await page.waitForSelector('.icpick');
    await page.screenshot({ path: '/tmp/icons-picker.png' });
    assert.equal(await page.locator('.icpick .ic1').count(), 30); assert.equal(await page.locator('.icpick svg').count(), 0);
  });
});
