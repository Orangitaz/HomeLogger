'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');

describe('project budgets', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  test('budget lines are cleaned and saved', async () => {
    const p = await s.api('POST', '/api/projects', { title: 'Deck', budgetLines: [{ type: 'supplies', amount: '1200.456' }, { type: 'BAD TYPE', amount: 5 }, { type: 'repair', amount: -3 }, { type: 'service', amount: 0 }, 'x'] });
    assert.deepEqual(p.budgetLines, [{ type: 'supplies', amount: 1200.46 }]);
    const q = await s.api('PUT', '/api/projects/' + p.id, { budgetLines: 'nope' });
    assert.deepEqual(q.budgetLines, []);
  });
  test('new record types and costs are accepted', async () => {
    const r = await s.api('POST', '/api/records', { title: 'Lumber', type: 'supplies', cost: 80, date: today() });
    assert.equal(r.type, 'supplies'); assert.equal(r.cost, 80);
  });
});

describe('expenses and budget screens', () => {
  let s, br, page; const fresh = async u => { await page.goto('about:blank'); await page.goto(u); };
  before(async () => { s = await startServer(); br = await chromium.launch(); page = await br.newPage({ viewport: { width: 1200, height: 800 } }); });
  after(async () => { await br.close(); await s.stop(); });
  test('project page shows budget vs actual by type and warns when over', async () => {
    const p = await s.api('POST', '/api/projects', { title: 'Kitchen', status: 'active', budgetLines: [{ type: 'supplies', amount: 100 }, { type: 'service', amount: 300 }] });
    await s.api('POST', '/api/records', { title: 'Cabinets', type: 'supplies', cost: 150, date: today(), projectId: p.id });
    await s.api('POST', '/api/records', { title: 'Electrician', type: 'service', cost: 100, date: today(), projectId: p.id });
    await fresh(s.base + '/#/project/' + p.id);
    await page.waitForSelector('#budgetLeft');
    const t = await page.innerText('#app');
    assert.match(t, /150\.00 left of \$400\.00|\$150\.00 left of/);
    assert.match(t, /Supplies/); assert.match(t, /\$-?50\.00|-\$50\.00/);
  });
  test('Expenses totals, groups, filters by type and exports CSV', async () => {
    const p = await s.api('POST', '/api/projects', { title: 'Fence' });
    await s.api('POST', '/api/records', { title: 'Posts', type: 'supplies', cost: 200, date: today(), vendor: 'Lumber Co', projectId: p.id });
    await s.api('POST', '/api/records', { title: 'Gutter fix', type: 'repair', cost: 50, date: today(), vendor: 'Joe' });
    await s.api('POST', '/api/records', { title: 'Free advice', type: 'other', date: today() });
    await fresh(s.base + '/#/expenses');
    await page.waitForSelector('#expTotal');
    const total = async () => (await page.innerText('#expTotal')).replace(/[^0-9.]/g, '');
    const all = (await s.api('GET', '/api/all')).records.filter(r => r.cost).reduce((a, r) => a + r.cost, 0);
    assert.equal(+(await total()), all);
    assert.doesNotMatch(await page.innerText('#app'), /Free advice/, 'entries without a cost are not expenses');
    await page.click('[data-etype=repair]');
    assert.equal(+(await total()), 50);
    await page.click('[data-etype=all]'); await page.click('[data-eby=vendor]');
    assert.match(await page.innerText('#expBreak'), /Lumber Co/);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#expCsv')]);
    const csv = require('fs').readFileSync(await dl.path(), 'utf8');
    assert.match(csv, /^Date,Type,What,Vendor,Cost/); assert.match(csv, /Posts.*200\.00/);
  });
  test('Add expense creates an entry that appears in the list', async () => {
    await fresh(s.base + '/#/expenses'); await page.waitForSelector('#expAdd');
    await page.click('#expAdd');
    await page.fill('[name=title]', 'Light bulbs'); await page.fill('[name=cost]', '12.5'); await page.click('#ok');
    await page.waitForFunction(() => /Light bulbs/.test(document.querySelector('#app').innerText));
    const r = (await s.api('GET', '/api/all')).records.find(x => x.title === 'Light bulbs');
    assert.equal(r.cost, 12.5); assert.equal(r.type, 'supplies');
  });
  test('Expenses is reachable from the Records hub', async () => {
    await fresh(s.base + '/#/records'); await page.waitForSelector('[data-go=expenses]');
    await page.click('[data-go=expenses]'); await page.waitForSelector('#app *'); assert.match(page.url(), /#\/expenses$/);
  });
});
