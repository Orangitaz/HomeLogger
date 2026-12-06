'use strict';
// "Today" must be the date on the person's own clock. In the US evening it is already tomorrow in UTC.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');
const { chromium } = require('playwright');

describe('today follows the device time zone', () => {
  let s, br, page;
  before(async () => {
    s = await startServer(); br = await chromium.launch();
    page = await (await br.newContext({ timezoneId: 'America/Los_Angeles', viewport: { width: 390, height: 800 } })).newPage();
    await page.clock.setFixedTime(new Date('2026-12-06T02:30:00Z'));   // 6:30 pm on Dec 5 in Los Angeles
  });
  after(async () => { await br.close(); await s.stop(); });

  test('6:30 pm Pacific on Dec 5 is Dec 5, not Dec 6', async () => {
    await page.goto(s.base + '/#/home'); await page.waitForSelector('#nav');
    assert.equal(await page.evaluate(() => today()), '2026-12-05');
    const t = await s.api('POST', '/api/tasks', { title: 'Due Dec 6', intervalMonths: '1', nextDue: '2026-12-06' });
    await page.goto('about:blank'); await page.goto(s.base + '/#/task/' + t.id); await page.waitForSelector('#tkDone');
    assert.match(await page.innerText('#app'), /In 1d/);
    await page.click('#tkDone'); await page.waitForSelector('[name=date]');
    assert.equal(await page.inputValue('[name=date]'), '2026-12-05');
  });
});
