'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');

describe('contacts data', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  test('create, clean fields, and link to work', async () => {
    const c = await s.api('POST', '/api/contacts', { name: 'Joe', trade: 'Plumber', phone: '555-1', website: 'joes.example.com', favorite: 1, junk: 'x' });
    assert.equal(c.website, 'https://joes.example.com'); assert.equal(c.favorite, true); assert.equal(c.junk, undefined);
    assert.equal((await s.api('PUT', '/api/contacts/' + c.id, { website: 'javascript:alert(1)' })).website, '');
    const t = await s.api('POST', '/api/tasks', { title: 'Flush heater', intervalMonths: 12, nextDue: today(), contactId: c.id });
    const done = await s.api('POST', '/api/tasks/' + t.id + '/done', { cost: 90 });
    assert.equal(done.record.contactId, c.id); assert.equal(done.record.vendor, 'Joe', 'vendor defaults to the contact name');
  });
  test('deleting a contact keeps the history and just unlinks it', async () => {
    const c = await s.api('POST', '/api/contacts', { name: 'Ann' });
    const r = await s.api('POST', '/api/records', { title: 'Fix', contactId: c.id, vendor: 'Ann', cost: 10, date: today() });
    const a = await s.api('POST', '/api/appliances', { name: 'Pump', contactId: c.id });
    await s.api('DELETE', '/api/contacts/' + c.id);
    const all = await s.api('GET', '/api/all');
    assert.equal(all.records.find(x => x.id === r.id).contactId, ''); assert.equal(all.records.find(x => x.id === r.id).vendor, 'Ann');
    assert.equal(all.appliances.find(x => x.id === a.id).contactId, '');
  });
});

describe('contacts screens', () => {
  let s, br, page; const fresh = async u => { await page.goto('about:blank'); await page.goto(u); };
  before(async () => { s = await startServer(); br = await chromium.launch(); page = await br.newPage({ viewport: { width: 1200, height: 900 } }); });
  after(async () => { await br.close(); await s.stop(); });
  test('add a contact, find it, see jobs and spend, edit and delete from the Edit screen', async () => {
    page.on('dialog', d => d.accept());
    await fresh(s.base + '/#/contacts'); await page.waitForSelector('#hdrAdd');
    await page.click('#hdrAdd'); await page.click('.sheet [data-k=contact]'); await page.fill('[name=name]', 'Joe Martinez'); await page.fill('[name=trade]', 'Plumber'); await page.fill('[name=phone]', '555-123-4567'); await page.click('#ok');
    await page.waitForSelector('[data-contact]');
    const c = (await s.api('GET', '/api/all')).contacts[0];
    await s.api('POST', '/api/records', { title: 'Water heater', cost: 400, date: today(), contactId: c.id });
    await s.api('POST', '/api/records', { title: 'Old job', cost: 100, date: today(), vendor: 'joe martinez' });
    await fresh(s.base + '/#/contact/' + c.id); await page.waitForSelector('#conSpent');
    assert.equal(await page.innerText('#conJobs'), '2'); assert.match(await page.innerText('#conSpent'), /500\.00/);
    assert.equal(await page.getAttribute('a[href^="tel:"]', 'href'), 'tel:5551234567');
    await page.click('#conEdit'); await page.click('#del');
    await page.waitForFunction(async () => (await (await fetch('/api/all')).json()).contacts.length === 0);
    assert.equal((await s.api('GET', '/api/all')).records.length, 2);
  });
  test('the contact picker in the work form fills the vendor', async () => {
    const c = await s.api('POST', '/api/contacts', { name: 'Sparky Electric', trade: 'Electrician' });
    await fresh(s.base + '/#/maintenance'); await page.waitForSelector('#hdrAdd');
    await page.click('#hdrAdd'); await page.click('.sheet [data-k=rec]');
    await page.selectOption('[name=contactId]', c.id);
    assert.equal(await page.inputValue('[name=vendor]'), 'Sparky Electric');
    await page.fill('[name=title]', 'Outlet'); await page.click('#ok');
    await page.waitForFunction(async () => (await (await fetch('/api/all')).json()).records.some(r => r.title === 'Outlet'));
    assert.equal((await s.api('GET', '/api/all')).records.find(r => r.title === 'Outlet').contactId, c.id);
  });
  test('Home info shows who to call, hides codes in the list, and the print sheet leaves codes out', async () => {
    await s.api('POST', '/api/contacts', { name: 'Gas company', trade: 'Utility', phone: '800-111' });
    await s.api('POST', '/api/facts', { category: 'Shutoffs', title: 'Water main', value: 'Basement' });
    await s.api('POST', '/api/facts', { category: 'Codes & access', title: 'Garage keypad', value: '4821' });
    await fresh(s.base + '/#/info'); await page.waitForSelector('#infoPrint');
    const main = await page.innerText('#infoMain'); assert.match(main, /Gas company/); assert.doesNotMatch(main, /4821/);
    const sheet = await page.evaluate(() => document.querySelector('.infoprint').textContent);
    assert.match(sheet, /Water main/); assert.match(sheet, /Gas company/); assert.doesNotMatch(sheet, /4821|Garage keypad/);
  });
  test('Contacts is reachable from the Records hub', async () => {
    await fresh(s.base + '/#/records'); await page.waitForSelector('[data-go=contacts]');
    await page.click('[data-go=contacts]'); await page.waitForSelector('#hdrAdd, #fabGlobal'); assert.match(page.url(), /#\/contacts$/);
  });
});
