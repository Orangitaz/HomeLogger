'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');
const { chromium } = require('playwright');

describe('deleting an area', () => {
  let s, br, page, msg;
  before(async () => {
    s = await startServer(); br = await chromium.launch(); page = await br.newPage({ viewport: { width: 390, height: 800 } });
    page.on('dialog', d => { msg = d.message(); d.accept(); });
  });
  after(async () => { await br.close(); await s.stop(); });
  test('Delete is in the Edit screen, warns what goes with it, and is gone from the Info tab', async () => {
    const a = await s.api('POST', '/api/areas', { name: 'Garage' });
    await s.api('POST', '/api/tasks', { areaId: a.id, title: 'Oil door' });
    await page.goto(s.base + '/#/area/' + a.id); await page.waitForSelector('#editArea');
    await page.click('[data-tab=info]');
    assert.equal(await page.locator('#delArea').count(), 0, 'no hidden Delete on the Info tab');
    await page.click('#editArea'); await page.waitForSelector('#delAreaBtn');
    await page.click('#delAreaBtn');
    await page.waitForFunction(() => document.title.startsWith('Dashboard') || !document.querySelector('#delAreaBtn'));
    assert.match(msg, /Garage/); assert.match(msg, /1 task/);
    await page.waitForFunction(async () => (await (await fetch('/api/all')).json()).areas.length === 0);
    assert.equal((await s.api('GET', '/api/all')).tasks.length, 0);
  });
});
