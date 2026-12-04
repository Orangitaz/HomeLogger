'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');

describe('My Home and Appliances & Systems (redesign phase 2)', () => {
  let s, br, page, ids = {}, errs = []; const fresh = async u => { await page.goto('about:blank'); await page.goto(u); };
  before(async () => {
    s = await startServer();
    const house = await s.api('POST', '/api/locations', { name: 'House', kind: 'building' });
    const kit = await s.api('POST', '/api/locations', { name: 'Kitchen', kind: 'room', parentId: house.id });
    const bath = await s.api('POST', '/api/locations', { name: 'Bath', kind: 'room', parentId: house.id });
    const con = await s.api('POST', '/api/contacts', { name: 'Joe', trade: 'Plumber' });
    const a1 = await s.api('POST', '/api/appliances', { name: 'Dishwasher', brand: 'Bosch', locationIds: [kit.id], contactId: con.id, serial: 'SER1' });
    const a2 = await s.api('POST', '/api/appliances', { name: 'Water heater', locationIds: [bath.id, kit.id] });
    const a3 = await s.api('POST', '/api/appliances', { name: 'Old fridge', locationIds: [], state: 'retired' });
    await s.api('POST', '/api/tasks', { title: 'Overdue job', applianceId: a1.id, locationIds: [kit.id], nextDue: '2020-01-01', intervalMonths: '6' });
    await s.api('POST', '/api/records', { title: 'Repair', cost: 90, date: today(), applianceId: a1.id, locationIds: [kit.id] });
    ids = { house: house.id, kit: kit.id, bath: bath.id, a1: a1.id, a2: a2.id, con: con.id };
    br = await chromium.launch(); page = await (await br.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
    page.on('pageerror', e => errs.push(e.message));
  });
  after(async () => { await br.close(); await s.stop(); });

  test('equipment tabs: only Expenses is conditional; overview links to the place and contractor', async () => {
    await fresh(s.base + '/#/equipment/' + ids.a1); await page.waitForSelector('[data-eqtab=overview]');
    const tabs = (await page.locator('[data-eqtab]').allInnerTexts()).map(t => t.split(' ·')[0]);
    assert.deepEqual(tabs, ['Overview', 'Maintenance', 'History', 'Documents', 'Expenses', 'Details']);
    assert.match(await page.textContent('#app'), /Overdue job/); assert.match(await page.textContent('#app'), /days overdue/);
    await page.click('.chip[data-contact]'); await page.waitForSelector('text=Plumber'); assert.match(page.url(), /#\/contact\//);
    await page.goBack(); await page.waitForSelector('[data-eqtab=overview]');
    await page.click('.chip[data-loc]'); await page.waitForSelector('#editLoc'); assert.match(page.url(), new RegExp('#/location/' + ids.kit));
    await fresh(s.base + '/#/equipment/' + ids.a2); await page.waitForSelector('[data-eqtab=overview]');
    assert.equal((await page.locator('[data-eqtab]').allInnerTexts()).some(t => /Expenses/.test(t)), false, 'no costs, no Expenses tab');
    await page.click('[data-eqtab=docs]'); assert.match(await page.textContent('#app'), /No photos or manuals/);
    assert.deepEqual(errs, []);
  });
  test('expenses tab lists the costs of this item', async () => {
    await fresh(s.base + '/#/equipment/' + ids.a1); await page.click('[data-eqtab=exp]');
    assert.match(await page.textContent('#app'), /Repair/); assert.match(await page.textContent('#app'), /\$90\.00/);
  });
  test('a place shows a summary and appliances first; multi-place items appear in each place once', async () => {
    await fresh(s.base + '/#/location/' + ids.kit); await page.waitForSelector('#editLoc');
    const t = await page.textContent('#app');
    assert.match(t, /1 overdue/); assert.match(t, /2 appliances & systems/); assert.match(t, /\$90\.00 spent/);
    assert.ok(t.indexOf('Appliances & systems') < t.indexOf('Maintenance ·'), 'appliances listed before maintenance');
    assert.equal((t.match(/Water heater/g) || []).length, 1);
    await fresh(s.base + '/#/location/' + ids.bath); await page.waitForSelector('#editLoc'); assert.match(await page.textContent('#app'), /Water heater/);
    await fresh(s.base + '/#/location/' + ids.kit); await page.waitForSelector('#editLoc'); await page.click('#hdrAdd');
    assert.match(await page.locator('.sheet').innerText(), /Adding to\s+📍 Kitchen/);
  });
  test('My Home: branches collapse and remember it; Appliances & Systems card is there', async () => {
    await fresh(s.base + '/#/myhome'); await page.waitForSelector('[data-ltog]');
    assert.match(await page.textContent('#app'), /Kitchen/); assert.match(await page.textContent('#app'), /Appliances & Systems · 2/);
    await page.click('[data-ltog]'); assert.doesNotMatch(await page.textContent('#app'), /Kitchen/);
    await page.reload(); await page.waitForSelector('[data-ltog]'); assert.doesNotMatch(await page.textContent('#app'), /Kitchen/, 'remembered');
    await page.click('[data-ltog]'); await page.waitForSelector('text=Kitchen');
    await page.click('[data-go=appliances]'); await page.waitForSelector('[data-appl]');
  });
  test('appliance list filters by text, place (including places inside) and status', async () => {
    await fresh(s.base + '/#/appliances'); await page.waitForSelector('#applQ');
    const names = async () => (await page.locator('[data-appl] .t').allInnerTexts()).sort();
    assert.deepEqual(await names(), ['Dishwasher', 'Old fridge', 'Water heater']);
    await page.fill('#applQ', 'bosch'); assert.deepEqual(await names(), ['Dishwasher']);
    await page.fill('#applQ', ''); await page.selectOption('#applPlace', ids.house); assert.deepEqual(await names(), ['Dishwasher', 'Water heater']);
    await page.selectOption('#applPlace', ids.bath); assert.deepEqual(await names(), ['Water heater']);
    await page.selectOption('#applPlace', ''); await page.selectOption('#applState', 'retired'); assert.deepEqual(await names(), ['Old fridge']);
    await page.selectOption('#applState', 'active'); await page.fill('#applQ', 'zzz'); await page.waitForSelector('text=No appliances or systems match');
    assert.deepEqual(errs, []);
  });
});
