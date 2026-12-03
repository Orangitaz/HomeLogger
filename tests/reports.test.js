'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');

describe('check endpoint', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  test('clean data passes and reports record counts', async () => {
    await s.api('POST', '/api/records', { title: 'X', cost: 5, date: today() });
    const r = await s.api('GET', '/api/check');
    assert.equal(r.ok, true); assert.deepEqual(r.issues, []); assert.equal(r.counts.records, 1);
  });
});

describe('reports screens', () => {
  let s, br, page, errs = []; const fresh = async u => { await page.goto('about:blank'); await page.goto(u); };
  before(async () => {
    s = await startServer(); br = await chromium.launch(); page = await br.newPage({ viewport: { width: 1200, height: 900 } });
    page.on('pageerror', e => errs.push(e.message));
    await s.api('POST', '/api/records', { title: 'Gutter clean', cost: 120, date: today(), type: 'maintenance' });
    await s.api('POST', '/api/records', { title: 'New sink', cost: 80, date: today(), type: 'upgrade' });
    await s.api('POST', '/api/appliances', { name: 'Furnace' });
    await s.api('POST', '/api/contacts', { name: 'Joe', trade: 'Plumber' });
  });
  after(async () => { await br.close(); await s.stop(); });
  test('hub lists reports and each one opens without errors', async () => {
    await fresh(s.base + '/#/report');
    const n = await page.locator('[data-rpk]').count(); assert.ok(n >= 7);
    for (let i = 0; i < n; i++) {
      await fresh(s.base + '/#/report');
      await page.locator('[data-rpk]').nth(i).click();
      await page.waitForSelector('.rep, #printRep', { timeout: 5000 });
    }
    assert.deepEqual(errs, []);
  });
  test('cost report total matches the records', async () => {
    await fresh(s.base + '/#/report');
    await page.click('[data-rpk=costs]');
    await page.waitForSelector('#rpTotal');
    assert.match(await page.textContent('#rpTotal'), /200/);
  });
  test('register and directory show their data; back returns to the hub', async () => {
    await fresh(s.base + '/#/report'); await page.click('[data-rpk=register]');
    assert.match(await page.textContent('#app'), /Furnace/);
    await page.click('#rpBack'); assert.ok(await page.locator('[data-rpk]').count() >= 7);
    await page.click('[data-rpk=directory]'); assert.match(await page.textContent('#app'), /Joe/);
  });
  test('CSV download works', async () => {
    await fresh(s.base + '/#/report'); await page.click('[data-rpk=costs]');
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#rpCsv')]);
    assert.match(d.suggestedFilename(), /\.csv$/);
  });
  test('settings shows security and runs the data check', async () => {
    await fresh(s.base + '/#/settings');
    await page.waitForSelector('#secBody');
    await page.waitForFunction(() => /Password/.test(document.getElementById('secBody').textContent));
    await page.click('#secCheck');
    await page.waitForFunction(() => /Everything lines up/.test(document.getElementById('secCheckOut').textContent));
    assert.deepEqual(errs, []);
  });
});
