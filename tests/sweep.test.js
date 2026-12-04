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
    routes = ['home', 'myhome', 'records', 'more', 'location/' + room.id, 'equipment/' + ap.id, 'appliances', 'maintenance', 'task/' + t.id, 'projects', 'project/' + pr.id, 'belongings', 'docs', 'expenses', 'contacts', 'contact/' + con.id, 'report', 'info', 'season', 'warranties', 'labels', 'settings', 'search'];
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

describe('every screen in phone (local) mode', () => {
  let s, br, page, errs = [];
  before(async () => {
    s = await startServer(); br = await chromium.launch();
    page = await (await br.newContext({ viewport: { width: 390, height: 800 } })).newPage();
    await page.addInitScript(() => { window.AndroidBridge = { printPage() {}, scanBarcode() {}, ocrImage() {} }; });
    page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text()); });
    await page.goto(s.base + '/#/home'); await page.waitForSelector('#nav');
  });
  after(async () => { await br.close(); await s.stop(); });
  test('screens open with data and no errors', async () => {
    const ids = await page.evaluate(async () => {
      const A = (m, u, b) => api(m, u, b);
      const room = await A('POST', '/api/locations', { name: 'Kitchen', kind: 'room' });
      const ap = await A('POST', '/api/appliances', { name: 'Dishwasher', locationIds: [room.id], category: 'kitchen' });
      const con = await A('POST', '/api/contacts', { name: 'Joe', trade: 'Plumber' });
      const t = await A('POST', '/api/tasks', { title: 'Clean filter', intervalMonths: '1', nextDue: new Date().toISOString().slice(0, 10), applianceId: ap.id, contactId: con.id });
      await A('POST', '/api/tasks/' + t.id + '/done', { cost: 25 });
      const pr = await A('POST', '/api/projects', { title: 'Remodel', budget: 1000 });
      await A('POST', '/api/belongings', { name: 'TV', value: 500 });
      await A('POST', '/api/facts', { title: 'Water shutoff', category: 'Shutoffs', value: 'Basement' });
      await load();
      return { room: room.id, ap: ap.id, con: con.id, t: t.id, pr: pr.id };
    });
    const routes = ['home', 'myhome', 'records', 'more', 'location/' + ids.room, 'equipment/' + ids.ap, 'appliances', 'maintenance', 'task/' + ids.t, 'projects', 'project/' + ids.pr, 'belongings', 'docs', 'expenses', 'contacts', 'contact/' + ids.con, 'report', 'info', 'season', 'warranties', 'labels', 'settings', 'search'];
    for (const r of routes) {
      await page.goto('about:blank'); await page.goto(s.base + '/#/' + r);
      await page.waitForFunction(() => document.getElementById('app') && document.getElementById('app').innerText.trim().length > 0);
      await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, true, r);
    }
    for (const k of ['costs', 'register', 'insurance', 'projects', 'directory', 'maintenance']) {
      await page.goto('about:blank'); await page.goto(s.base + '/#/report'); await page.waitForSelector('[data-rpk=' + k + ']'); await page.click('[data-rpk=' + k + ']');
      await page.waitForSelector('#rpBack');
    }
    assert.deepEqual(errs, []);
  });
});

describe('documents: possible duplicates; home info categories', () => {
  let s, br, page; before(async () => { s = await startServer(); br = await chromium.launch(); page = await br.newPage(); });
  after(async () => { await br.close(); await s.stop(); });
  test('same file name and size shows under Possible duplicates; new fact categories are kept', async () => {
    for (const t of ['A', 'B']) await s.api('POST', '/api/documents', { title: 'Deed ' + t, fileName: 'deed.pdf', size: 1234, category: 'Other' });
    await s.api('POST', '/api/documents', { title: 'Other', fileName: 'x.pdf', size: 9, category: 'Other' });
    const f = await s.api('POST', '/api/facts', { title: 'Kitchen breaker', category: 'Electrical panel', value: '#12' });
    assert.equal(f.category, 'Electrical panel');
    await page.goto(s.base + '/#/docs'); await page.waitForSelector('[data-df=duplicates]');
    assert.match(await page.textContent('[data-df=duplicates]'), /\(2\)/);
    await page.click('[data-df=duplicates]'); await page.waitForFunction(() => /2 of 3/.test(document.getElementById('docCount').textContent));
    await page.goto('about:blank'); await page.goto(s.base + '/#/info'); await page.waitForSelector('text=Kitchen breaker');
  });
});
