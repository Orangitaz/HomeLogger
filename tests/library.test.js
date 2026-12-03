'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');

describe('inventory and document data', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  test('item category and condition are validated', async () => {
    const b = await s.api('POST', '/api/belongings', { name: 'TV', itemType: 'Electronics', condition: 'good' });
    assert.deepEqual([b.itemType, b.condition], ['Electronics', 'good']);
    const c = await s.api('PUT', '/api/belongings/' + b.id, { itemType: 'Spaceships', condition: 'shiny' });
    assert.deepEqual([c.itemType, c.condition], ['', '']);
  });
});

describe('inventory and library screens', () => {
  let s, br, page; const fresh = async u => { await page.goto('about:blank'); await page.goto(u); };
  before(async () => { s = await startServer(); br = await chromium.launch(); page = await br.newPage({ viewport: { width: 1200, height: 900 } }); });
  after(async () => { await br.close(); await s.stop(); });
  test('inventory shows readiness, groups by category, filters and exports the new columns', async () => {
    await s.api('POST', '/api/belongings', { name: 'Laptop', room: 'Office', itemType: 'Electronics', condition: 'good', value: 900, qty: 1 });
    await s.api('POST', '/api/belongings', { name: 'Sofa', room: 'Living room', itemType: 'Furniture', qty: 1 });
    await fresh(s.base + '/#/belongings'); await page.waitForSelector('#belCover');
    assert.match(await page.innerText('#belCover'), /0 of 2 items have a photo.*1 of 2 have a value/);
    await page.click('[data-bg=type]');
    const t = await page.innerText('#app'); assert.match(t, /Electronics/i); assert.match(t, /Furniture/i);
    await page.click('[data-bf=noval]');
    assert.doesNotMatch(await page.innerText('#app'), /Laptop/); assert.match(await page.innerText('#app'), /Sofa/);
    await page.click('[data-bf=all]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#expBel')]);
    const csv = require('fs').readFileSync(await dl.path(), 'utf8');
    assert.match(csv, /^Room,Item,Category,Condition,Quantity/); assert.match(csv, /Laptop,Electronics,good,1,900/);
  });
  test('document library searches, filters expiring and not-filed items, and says where a document is filed', async () => {
    const tv = await s.api('POST', '/api/appliances', { name: 'Furnace' });
    const mk = (o) => s.api('POST', '/api/documents', Object.assign({ fileId: 'ab12', fileName: 'x.pdf', mime: 'application/pdf', size: 10 }, o));
    await mk({ title: 'Furnace manual', category: 'Manual', applianceId: tv.id });
    await mk({ title: 'Home insurance', category: 'Insurance', expires: require('../public/core/schedule.js').addDays(today(), 20) });
    await mk({ title: 'Loose receipt', category: 'Receipt' });
    await fresh(s.base + '/#/docs'); await page.waitForSelector('#dq');
    assert.match(await page.innerText('#docList'), /Furnace manual.*Furnace/s, 'shows what it is filed to');
    await page.click('[data-df=expiring]');
    assert.match(await page.innerText('#docList'), /Home insurance/); assert.doesNotMatch(await page.innerText('#docList'), /Loose receipt/);
    await page.click('[data-df=unlinked]');
    const list = await page.innerText('#docList'); assert.match(list, /Loose receipt/); assert.doesNotMatch(list, /Furnace manual/);
    await page.click('[data-df=all]'); await page.fill('#dq', 'manual');
    assert.match(await page.innerText('#docCount'), /1 of 3/);
    assert.equal(await page.inputValue('#dq'), 'manual');
  });
});

describe('phone reminders (bridge contract)', () => {
  let s, br, page;
  before(async () => {
    s = await startServer(); br = await chromium.launch(); page = await (await br.newContext({ viewport: { width: 390, height: 800 } })).newPage();
    await page.addInitScript(() => { window.__sent = []; window.AndroidBridge = { printPage() {}, setReminders(j) { window.__sent.push(JSON.parse(j)); }, notifyState() { return 'ok'; }, askNotifyPermission() {}, testNotification() { window.__test = 1; } }; });
    await page.goto(s.base + '/#/settings'); await page.waitForSelector('#notifyCard');
  });
  after(async () => { await br.close(); await s.stop(); });
  test('settings card turns reminders on and hands the phone dates, with snoozed tasks marked', async () => {
    await page.evaluate(async () => {
      await api('POST', '/api/tasks', { title: 'Filter', nextDue: '2030-01-10', snoozedUntil: '2030-01-05', remindDays: 3 });
      await api('POST', '/api/documents', { title: 'Policy', expires: '2030-06-01' });
      await api('POST', '/api/appliances', { name: 'Oven', warrantyEnd: '2030-07-01' });
      await load();
    });
    await page.check('#ntOn'); await page.selectOption('#ntHour', '7'); await page.fill('#ntLead', '10'); await page.dispatchEvent('#ntLead', 'change');
    const last = await page.evaluate(() => window.__sent[window.__sent.length - 1]);
    assert.equal(last.on, true); assert.equal(last.hour, 7); assert.equal(last.lead, 10);
    const by = k => last.items.find(i => i.k === k);
    assert.deepEqual([by('t').t, by('t').d, by('t').q, by('t').l], ['Filter', '2030-01-10', '2030-01-05', 3]);
    assert.equal(by('d').d, '2030-06-01'); assert.equal(by('w').t, 'Oven');
    await page.click('#ntTest'); assert.equal(await page.evaluate(() => window.__test), 1);
  });
  test('turning it off tells the phone to stop', async () => {
    await page.waitForSelector('#ntOn'); await page.uncheck('#ntOn');
    assert.equal(await page.evaluate(() => window.__sent[window.__sent.length - 1].on), false);
  });
});

describe('categories survive (regression: appliance type cleaning must not touch other collections)', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  test('documents and Home info keep their own categories; appliances still validate theirs', async () => {
    const d = await s.api('POST', '/api/documents', { title: 'Policy', category: 'Insurance', fileId: 'ab12', fileName: 'a.pdf', mime: 'application/pdf', size: 1 });
    assert.equal(d.category, 'Insurance');
    assert.equal((await s.api('PUT', '/api/documents/' + d.id, { category: 'Receipt' })).category, 'Receipt');
    const f = await s.api('POST', '/api/facts', { title: 'Water main', category: 'Shutoffs' });
    assert.equal(f.category, 'Shutoffs');
    const a = await s.api('POST', '/api/appliances', { name: 'Furnace', category: 'hvac' });
    assert.equal(a.category, 'hvac');
    assert.equal((await s.api('PUT', '/api/appliances/' + a.id, { category: 'Shutoffs' })).category, '');
  });
});
