'use strict';
// Browser smoke tests: the page loads without console or CSP errors and the core flows work.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');
const { chromium } = require('playwright');

describe('UI (server mode)', () => {
  let s, browser, page, errors;
  before(async () => {
    s = await startServer({ password: 'pw' });
    browser = await chromium.launch();
    const ctx = await browser.newContext({ httpCredentials: { username: 'u', password: 'pw' }, viewport: { width: 390, height: 800 } });
    page = await ctx.newPage(); errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(s.base + '/');
  });
  after(async () => { await browser.close(); await s.stop(); });

  test('loads with the Home view and no errors', async () => {
    await page.waitForSelector('#nav');
    assert.match(await page.locator('body').innerText(), /Home/);
    assert.deepEqual(errors, []);
  });

  test('add an area through the form and see it listed; it is saved on the server', async () => {
    await page.click('#addArea, #fabArea, #fabMenu').catch(() => {});
    if (!(await page.locator('[name=name]').count())) { await page.click('#fabMenu'); await page.click('#fabArea'); }
    await page.fill('[name=name]', 'Test Kitchen'); await page.click('#ok');
    await page.waitForSelector('text=Test Kitchen');
    assert.ok((await s.api('GET', '/api/all')).areas.some(a => a.name === 'Test Kitchen'));
    assert.deepEqual(errors, []);
  });

  test('settings opens and offers the full backup download', async () => {
    await page.click('#nav button[data-v=settings]');
    await page.waitForSelector('a[href="/api/backup/full"]');
    assert.deepEqual(errors, []);
  });

  test('search finds the area', async () => {
    await page.click('#nav button[data-v=search]');
    await page.fill('input[type=search], input#q, input[placeholder*=earch]', 'Kitchen');
    await page.waitForSelector('text=Test Kitchen');
    assert.deepEqual(errors, []);
  });

  test('works at desktop width without horizontal overflow', async () => {
    for (const w of [390, 820, 1280]) {
      await page.setViewportSize({ width: w, height: 800 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 1, 'horizontal overflow at ' + w + ': ' + over);
    }
  });
});
