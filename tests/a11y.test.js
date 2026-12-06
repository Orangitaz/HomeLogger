'use strict';
// Phase 5: accessibility. Every screen is checked for named fields, keyboard-reachable rows and chips, and unique ids; sheets behave as dialogs.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');

describe('accessibility', () => {
  let s, br, page, errs = [], routes = [];
  before(async () => {
    s = await startServer();
    const room = await s.api('POST', '/api/locations', { name: 'Kitchen', kind: 'room' });
    const ap = await s.api('POST', '/api/appliances', { name: 'Dishwasher', category: 'kitchen', locationIds: [room.id], warrantyEnd: today() });
    const t = await s.api('POST', '/api/tasks', { title: 'Clean filter', intervalMonths: '1', nextDue: today(), applianceId: ap.id });
    const pr = await s.api('POST', '/api/projects', { title: 'Remodel', budget: 1000 });
    await s.api('POST', '/api/documents', { title: 'Manual', applianceId: ap.id });
    await s.api('POST', '/api/belongings', { name: 'TV', value: 500 });
    await s.api('POST', '/api/facts', { title: 'Water shutoff', category: 'Shutoffs', value: 'Basement' });
    routes = ['home', 'myhome', 'records', 'more', 'maintenance', 'docs', 'belongings', 'projects', 'appliances', 'contacts', 'info', 'report', 'report/costs', 'expenses', 'settings', 'search', 'location/' + room.id, 'equipment/' + ap.id, 'task/' + t.id, 'project/' + pr.id];
    br = await chromium.launch(); page = await (await br.newContext({ viewport: { width: 390, height: 800 } })).newPage();
    page.on('pageerror', e => errs.push(e.message));
  });
  after(async () => { await br.close(); await s.stop(); });

  test('every screen: named fields, keyboard-reachable rows and chips, unique ids', async () => {
    const bad = [];
    for (const r of routes) {
      await page.goto('about:blank'); await page.goto(s.base + '/#/' + r);
      await page.waitForFunction(() => document.getElementById('app').innerText.trim().length > 0); await page.waitForTimeout(350);
      const o = await page.evaluate(() => {
        const out = { unnamed: [], mouseOnly: [], dups: [] }, vis = e => e.offsetParent !== null;
        for (const c of document.querySelectorAll('#app input,#app select,#app textarea')) {
          if (!vis(c) || c.type === 'hidden' || c.type === 'file' && c.closest('label')) continue;
          if (!(c.labels && c.labels.length) && !c.getAttribute('aria-label') && !c.closest('label')) out.unnamed.push(c.tagName + '#' + c.id + '[' + c.name + ']');
        }
        for (const e of document.querySelectorAll('#app .row,#app .chip')) {
          if (!vis(e) || e.querySelector('input,select,textarea,button,a[href]') || e.matches('label')) continue;
          if ([...e.attributes].some(a => a.name.startsWith('data-')) && !(e.tabIndex >= 0)) out.mouseOnly.push(e.className + ' ' + [...e.attributes].map(a => a.name).filter(n => n.startsWith('data-')).join());
        }
        const seen = {}; for (const e of document.querySelectorAll('[id]')) { if (seen[e.id]) out.dups.push(e.id); seen[e.id] = 1; }
        return out;
      });
      for (const k of ['unnamed', 'mouseOnly', 'dups']) if (o[k].length) bad.push(r + ' ' + k + ': ' + o[k].slice(0, 4).join(' | '));
    }
    assert.deepEqual(bad, []); assert.deepEqual(errs, []);
  });

  test('sheets are dialogs: labelled fields, Escape closes, focus returns, Tab stays inside', async () => {
    await page.goto('about:blank'); await page.goto(s.base + '/#/maintenance'); await page.waitForSelector('#mFilter');
    await page.focus('[data-mf=all]');
    await page.evaluate(() => taskForm('', null)); await page.waitForSelector('.sheet[role=dialog]');
    assert.equal(await page.getAttribute('.sheet', 'aria-modal'), 'true');
    const name = await page.evaluate(() => document.getElementById(document.querySelector('.sheet').getAttribute('aria-labelledby')).textContent);
    assert.match(name, /task/i);
    await page.waitForTimeout(100);
    const unl = await page.evaluate(() => [...document.querySelectorAll('.sheet input:not([type=hidden]),.sheet select,.sheet textarea')].filter(c => c.offsetParent && !(c.labels && c.labels.length) && !c.getAttribute('aria-label')).map(c => c.name));
    assert.deepEqual(unl, []);
    for (let i = 0; i < 25; i++) await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => !!document.activeElement.closest('.sheet')), true, 'Tab stays inside the sheet');
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-mf')), 'all', 'focus returns to where it was');
  });

  test('keyboard: a filter chip works with Enter and Space; skip link and landmarks exist', async () => {
    await page.goto('about:blank'); await page.goto(s.base + '/#/maintenance'); await page.waitForSelector('#mFilter');
    await page.focus('[data-mf=overdue]'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-mf=overdue]').classList.contains('on'));
    await page.focus('[data-mf=all]'); await page.keyboard.press(' ');
    await page.waitForFunction(() => document.querySelector('[data-mf=all]').classList.contains('on'));
    assert.equal(await page.locator('a.skip[href="#app"]').count(), 1);
    await page.focus('a.skip'); await page.keyboard.press('Enter');
    assert.match(page.url(), /#\/maintenance$/, 'skip link leaves the address alone'); assert.equal(await page.evaluate(() => document.activeElement.id), 'app');
    for (const sel of ['main#app', 'nav#nav[aria-label]', 'header']) assert.equal(await page.locator(sel).count(), 1, sel);
    assert.deepEqual(errs, []);
  });

  test('unsaved typing is not thrown away silently (Escape and tapping outside ask first; Cancel and untouched sheets do not)', async () => {
    await page.goto('about:blank'); await page.goto(s.base + '/#/maintenance'); await page.waitForSelector('#mFilter');
    let asked = 0, accept = false; page.on('dialog', d => { asked++; accept ? d.accept() : d.dismiss(); });
    await page.evaluate(() => taskForm('', null)); await page.waitForSelector('.sheet [name=title]');
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    assert.equal([asked, await page.locator('.sheet-bg').count()].join(), '0,0', 'untouched sheet closes without asking');
    await page.evaluate(() => taskForm('', null)); await page.waitForSelector('.sheet [name=title]');
    await page.fill('.sheet [name=title]', 'Half typed');
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    assert.equal([asked, await page.locator('.sheet-bg').count()].join(), '1,1', 'asks, and stays open when you say no');
    await page.mouse.click(5, 5); await page.waitForTimeout(150);
    assert.equal([asked, await page.locator('.sheet-bg').count()].join(), '2,1', 'tapping outside asks too');
    assert.equal(await page.inputValue('.sheet [name=title]'), 'Half typed');
    accept = true; await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
    await page.evaluate(() => taskForm('', null)); await page.waitForSelector('.sheet [name=title]');
    await page.fill('.sheet [name=title]', 'x'); const before = asked; await page.click('.sheet #cancel');
    await page.waitForFunction(() => !document.querySelector('.sheet-bg')); assert.equal(asked, before, 'Cancel never asks');
    assert.deepEqual(errs, []);
  });
});
