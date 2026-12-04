'use strict';
// Final sweep: every screen at phone, tablet and desktop width with realistic data: no errors, no sideways scrolling, controls have names.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');

describe('every screen, three widths', () => {
  let s, br, page, errs = [], routes = [];
  before(async () => {
    s = await startServer();
    const house = await s.api('POST', '/api/locations', { name: 'House', kind: 'building' });
    const room = await s.api('POST', '/api/locations', { name: 'Kitchen', kind: 'room', parentId: house.id });
    const ap = await s.api('POST', '/api/appliances', { name: 'Dishwasher', brand: 'Bosch', category: 'kitchen', locationIds: [room.id], warrantyEnd: today() });
    const con = await s.api('POST', '/api/contacts', { name: 'Joe Plumbing', trade: 'Plumber', phone: '555-1' });
    const t = await s.api('POST', '/api/tasks', { title: 'Clean filter', intervalMonths: '1', nextDue: today(), applianceId: ap.id, locationIds: [room.id], contactId: con.id });
    await s.api('POST', '/api/tasks/' + t.id + '/done', { cost: 25 });
    const pr = await s.api('POST', '/api/projects', { title: 'Remodel with a rather long project title to test wrapping on narrow screens', status: 'active', budget: 5000, locationIds: [room.id] });
    await s.api('POST', '/api/records', { title: 'Paint', cost: 300, date: today(), projectId: pr.id, type: 'upgrade' });
    const bel = await s.api('POST', '/api/belongings', { name: 'TV', value: 800, locationIds: [room.id] });
    await s.api('POST', '/api/facts', { title: 'Water shutoff', category: 'Shutoffs', value: 'Basement' });
    routes = ['home', 'myhome', 'location/' + room.id, 'equipment/' + ap.id, 'appliances', 'maintenance', 'task/' + t.id, 'projects', 'project/' + pr.id, 'belongings', 'docs', 'expenses', 'contacts', 'contact/' + con.id, 'report', 'info', 'season', 'warranties', 'labels', 'settings', 'search'];
    br = await chromium.launch(); page = await br.newPage();
    page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  });
  after(async () => { await br.close(); await s.stop(); });
  for (const w of [360, 820, 1280]) test('width ' + w, async () => {
    await page.setViewportSize({ width: w, height: 800 });
    const bad = [];
    for (const r of routes) {
      await page.goto('about:blank'); await page.goto(s.base + '/#/' + r);
      await page.waitForFunction(() => document.getElementById('app').innerText.trim().length > 0); await page.waitForTimeout(250);
      assert.doesNotMatch(await page.textContent('#app'), /Systems & areas|first area|Add area/, r);
      const o = await page.evaluate(() => {
        const out = { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, unnamed: [] };
        for (const b of document.querySelectorAll('#app button, #app [role=button], #app a, #app input, #app select, #app textarea')) {
          if (b.offsetParent === null || b.type === 'hidden' || b.type === 'file' || b.type === 'checkbox' && b.closest('label')) continue;
          const name = (b.getAttribute('aria-label') || b.textContent || b.getAttribute('placeholder') || b.title || '').trim() || (b.labels && b.labels.length) || (b.id && document.querySelector('label[for="' + b.id + '"]'));
          if (!name && !(b.closest('label'))) out.unnamed.push(b.tagName + '#' + b.id + '.' + b.className);
        }
        return out;
      });
      if (o.over > 1) bad.push(r + ' scrolls sideways by ' + o.over + 'px');
      if (o.unnamed.length) bad.push(r + ' unnamed controls: ' + o.unnamed.slice(0, 4).join(', '));
    }
    assert.deepEqual(bad, []); assert.deepEqual(errs, []);
  });
});
