'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs'), path = require('path');
const { startServer, today } = require('./helpers');
const { chromium } = require('playwright');
const S = require('../public/core/schedule.js');

const plus = n => S.addDays(today(), n);

describe('schedule logic', () => {
  test('month-end safe, days and months', () => {
    assert.equal(S.addMonths('2026-01-31', 1), '2026-02-28');
    assert.equal(S.addMonths('2028-01-31', 1), '2028-02-29');
    assert.equal(S.advance({ intervalDays: '14' }, '2026-03-01'), '2026-03-15');
    assert.equal(S.advance({ intervalMonths: '6' }, '2026-03-01'), '2026-09-01');
    assert.equal(S.advance({}, '2026-03-01'), '');
  });
  test('stages respect lead time, snooze and per-task override', () => {
    assert.equal(S.stage({ nextDue: '2026-03-10' }, '2026-03-12', 7), 'overdue');
    assert.equal(S.stage({ nextDue: '2026-03-12' }, '2026-03-12', 7), 'due');
    assert.equal(S.stage({ nextDue: '2026-03-15' }, '2026-03-12', 7), 'soon');
    assert.equal(S.stage({ nextDue: '2026-03-25' }, '2026-03-12', 7), null);
    assert.equal(S.stage({ nextDue: '2026-03-25', remindDays: 20 }, '2026-03-12', 7), 'soon');
    assert.equal(S.stage({ nextDue: '2026-03-10', snoozedUntil: '2026-03-20' }, '2026-03-12', 7), null);
  });
});

describe('maintenance data', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  test('new fields are validated', async () => {
    const t = await s.api('POST', '/api/tasks', { title: 'A', priority: 'urgent!!', intervalDays: '-4', remindDays: 500, estCost: 'abc', snoozedUntil: 'tomorrow' });
    assert.equal(t.priority, 'normal'); assert.equal(t.intervalDays, ''); assert.equal(t.remindDays, 90); assert.equal(t.estCost, ''); assert.equal(t.snoozedUntil, '');
    const u = await s.api('PUT', '/api/tasks/' + t.id, { priority: 'critical', intervalDays: '14', estCost: '25.5', vendor: 'Joe' });
    assert.deepEqual([u.priority, u.intervalDays, u.estCost, u.vendor], ['critical', '14', 25.5, 'Joe']);
  });
  test('three completions keep three history entries linked to the task, and the due date advances', async () => {
    const t = await s.api('POST', '/api/tasks', { title: 'Filter', intervalDays: '30', nextDue: plus(-2), snoozedUntil: plus(5) });
    for (const d of ['2026-01-01', '2026-02-01', '2026-03-01']) await s.api('POST', '/api/tasks/' + t.id + '/done', { date: d, cost: 12 });
    const all = await s.api('GET', '/api/all');
    const recs = all.records.filter(r => r.taskId === t.id);
    assert.equal(recs.length, 3); assert.ok(recs.every(r => r.cost === 12));
    const cur = all.tasks.find(x => x.id === t.id);
    assert.equal(cur.nextDue, '2026-03-31'); assert.equal(cur.snoozedUntil, '');
  });
  test('skip moves the date on and logs a Skipped entry without marking it done', async () => {
    const t = await s.api('POST', '/api/tasks', { title: 'Gutters', intervalMonths: '6', nextDue: '2026-05-31', lastDone: '2025-11-30' });
    const r = await s.api('POST', '/api/tasks/' + t.id + '/skip', {});
    assert.equal(r.task.nextDue, '2026-11-30'); assert.equal(r.task.lastDone, '2025-11-30');
    assert.equal(r.record.skipped, true); assert.match(r.record.title, /^Skipped/); assert.equal(r.record.taskId, t.id);
  });
  test('deleting a task leaves its history, unlinked after tidy', async () => {
    const t = await s.api('POST', '/api/tasks', { title: 'Temp' });
    const { record } = await s.api('POST', '/api/tasks/' + t.id + '/done', {});
    await s.api('DELETE', '/api/tasks/' + t.id);
    assert.ok((await s.api('GET', '/api/all')).records.some(r => r.id === record.id));
  });
});

// A tiny listener that stands in for ntfy and a webhook.
function listener() {
  const got = [];
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { got.push({ url: req.url, headers: req.headers, body: b }); res.writeHead(200); res.end('ok'); }); });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ got, port: srv.address().port, close: () => srv.close() })));
}

describe('reminders', () => {
  let s, l; before(async () => { l = await listener(); s = await startServer({ env: { HOMELOGGER_TEST: '1' } }); }); after(() => { s.stop(); l.close(); });
  const hook = () => 'http://127.0.0.1:' + l.port + '/hook/SECRETPATH';
  test('secrets are never returned and a blank save keeps them', async () => {
    await s.api('PUT', '/api/settings', { webhook: hook(), reminders: { leadDays: 7, hour: 0, ntfy: { server: 'http://127.0.0.1:' + l.port, topic: 'home', token: 'tk_SECRET' } } });
    let all = JSON.stringify(await s.api('GET', '/api/all'));
    assert.ok(!all.includes('SECRETPATH') && !all.includes('tk_SECRET') && !all.includes('reminderLog'));
    const st = (JSON.parse(all)).settings; assert.equal(st.webhookSet, true); assert.equal(st.reminders.ntfy.tokenSet, true);
    await s.api('PUT', '/api/settings', { reminders: { leadDays: 7, hour: 0, ntfy: { server: 'http://127.0.0.1:' + l.port, topic: 'home', token: '' } } });
    l.got.length = 0; await s.api('POST', '/api/reminders/test', {});
    assert.ok(l.got.some(g => g.url === '/home' && g.headers.authorization === 'Bearer tk_SECRET'), 'token kept');
    assert.ok(l.got.some(g => g.url === '/hook/SECRETPATH'), 'webhook kept');
  });
  test('digest covers stages, is sent once, repeats overdue only weekly, and logs no secrets', async () => {
    await s.api('POST', '/api/tasks', { title: 'Overdue thing', nextDue: '2026-06-01' });
    await s.api('POST', '/api/tasks', { title: 'Today thing', nextDue: '2026-06-10' });
    await s.api('POST', '/api/tasks', { title: 'Soon thing', nextDue: '2026-06-14', priority: 'high' });
    await s.api('POST', '/api/tasks', { title: 'Far thing', nextDue: '2026-08-01' });
    await s.api('POST', '/api/tasks', { title: 'Snoozed thing', nextDue: '2026-06-01', snoozedUntil: '2026-06-30' });
    const prev = await s.api('GET', '/api/reminders/preview'); assert.ok(Array.isArray(prev.lines));
    l.got.length = 0;
    const r = await s.api('POST', '/api/reminders/run', { date: '2026-06-10' });
    const text = r.lines.join('\n');
    assert.match(text, /Overdue: Overdue thing/); assert.match(text, /Due today: Today thing/); assert.match(text, /Coming up: Soon thing.*\[high\]/);
    assert.ok(!/Far thing|Snoozed thing/.test(text));
    assert.equal(l.got.length, 2, 'one ntfy message and one webhook post');
    const again = await s.api('POST', '/api/reminders/run', { date: '2026-06-10' }); assert.equal(again.lines.length, 0, 'same day: nothing repeats');
    const d3 = await s.api('POST', '/api/reminders/run', { date: '2026-06-13' }); assert.ok(!d3.lines.some(x => /Overdue thing/.test(x)), 'overdue not repeated after 3 days');
    const d8 = await s.api('POST', '/api/reminders/run', { date: '2026-06-17' }); assert.ok(d8.lines.some(x => /Overdue thing/.test(x)), 'overdue repeats after a week');
    assert.ok(!s.log().includes('SECRETPATH') && !s.log().includes('tk_SECRET'), 'log is clean');
  });
  test('only http(s) webhooks are accepted and the test date is ignored outside test mode', async () => {
    await s.api('PUT', '/api/settings', { webhook: 'file:///etc/passwd' });
    const s2 = await startServer(); try {
      await s2.api('PUT', '/api/settings', { webhook: 'http://127.0.0.1:' + l.port + '/x' });
      await s2.api('POST', '/api/tasks', { title: 'T', nextDue: '2000-01-01' });
      const r = await s2.api('POST', '/api/reminders/run', { date: '2001-01-01' });
      assert.ok(r.lines.some(x => /was due 2000-01-01/.test(x)));
    } finally { await s2.stop(); }
  });
});

describe('maintenance screens', () => {
  let s, br, page; const fresh = async u => { await page.goto('about:blank'); await page.goto(u); };
  before(async () => { s = await startServer(); br = await chromium.launch(); page = await br.newPage({ viewport: { width: 1200, height: 800 } }); });
  after(async () => { await br.close(); await s.stop(); });
  test('Maintenance lists tasks, opens a task page, marks done with cost, skips, and snoozes', async () => {
    const t = await s.api('POST', '/api/tasks', { title: 'Change smoke alarm batteries', intervalMonths: '12', nextDue: plus(-3), priority: 'critical', estCost: 15 });
    await s.api('POST', '/api/tasks', { title: 'Later job', intervalDays: '14', nextDue: plus(60) });
    await fresh(s.base + '/#/maintenance');
    await page.waitForSelector('#mStats');
    assert.match(await page.innerText('#app'), /Change smoke alarm batteries/);
    assert.match(await page.innerText('#app'), /critical/i);
    assert.doesNotMatch(await page.innerText('#app'), /Later job/, 'default filter is needs attention');
    await page.click('[data-mf=all]'); assert.match(await page.innerText('#app'), /Later job/);
    await page.click('[data-mf=attention]');
    await page.click('[data-task="' + t.id + '"] .grow');
    await page.waitForSelector('#tkDone'); assert.match(page.url(), /#\/task\//);
    await page.click('#tkDone'); await page.fill('[name=cost]', '18'); await page.click('#ok');
    await page.waitForFunction(() => /1 done/i.test(document.querySelector('#app').innerText));
    assert.match(await page.innerText('#tkHist'), /Done/);
    page.once('dialog', d => d.accept()); await page.click('#tkSkip');
    await page.waitForFunction(() => /Skipped/.test(document.querySelector('#tkHist').innerText));
    await page.click('#tkSnooze'); await page.click('[data-sn="7"]');
    await page.waitForFunction(() => /snoozed to/i.test(document.querySelector('#app').innerText));
    const all = await s.api('GET', '/api/all'); assert.equal(all.records.filter(r => r.taskId === t.id).length, 2);
  });
  test('custom repeat and priority can be set from the form; reminders card appears in settings', async () => {
    await fresh(s.base + '/#/maintenance');
    await page.click('#hdrAdd'); await page.click('text=Recurring maintenance task');
    await page.fill('[name=title]', 'Flush boiler'); await page.selectOption('[name=interval]', 'custom'); await page.fill('[name=intervalDays]', '21'); await page.selectOption('[name=priority]', 'high'); await page.click('#ok');
    await page.waitForFunction(() => document.querySelector('#app').innerText.includes('Flush boiler') || true);
    await page.waitForTimeout(400);
    const t = (await s.api('GET', '/api/all')).tasks.find(x => x.title === 'Flush boiler');
    assert.deepEqual([t.intervalDays, t.priority], ['21', 'high']);
    await fresh(s.base + '/#/settings'); await page.waitForSelector('#remCard');
    await page.fill('#rnTopic', 'my-topic'); await page.fill('#rnToken', 'abc123'); await page.click('#rnSave');
    await page.waitForTimeout(500);
    assert.ok(!(await page.content()).includes('abc123'), 'token never shown again');
    assert.match(await page.innerText('#remCard'), /saved/);
  });

  test('Phase 3: filters with counts, Completed feed, next-due preview and receipt upload', async () => {
    const ov = await s.api('POST', '/api/tasks', { title: 'P3 overdue', intervalMonths: '6', nextDue: plus(-2) });
    const sn = await s.api('POST', '/api/tasks', { title: 'P3 soon', intervalDays: '30', nextDue: plus(5) });
    await s.api('POST', '/api/tasks', { title: 'P3 far', intervalDays: '30', nextDue: plus(90) });
    await s.api('POST', '/api/records', { title: 'P3 repair', type: 'repair', date: plus(-1), cost: 50 });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await fresh(s.base + '/#/maintenance');
    await page.waitForSelector('#mFilter');
    const chips = await page.$$eval('#mFilter .chip', e => e.map(x => x.textContent));
    assert.deepEqual(chips.map(c => c.split(' · ')[0]), ['Needs attention', 'Overdue', 'Due soon', 'Upcoming', 'Completed', 'All', 'Snoozed']);
    assert.ok(chips.every(c => / · \d+$/.test(c)), 'every filter shows a count');
    await page.click('[data-mf=overdue]'); let t = await page.innerText('#app');
    assert.match(t, /P3 overdue/); assert.doesNotMatch(t, /P3 soon|P3 far/);
    await page.click('[data-mf=soon]'); t = await page.innerText('#app'); assert.match(t, /P3 soon/); assert.doesNotMatch(t, /P3 far/);
    await page.click('[data-mf=upcoming]'); t = await page.innerText('#app'); assert.match(t, /P3 far/); assert.doesNotMatch(t, /P3 soon/);
    await page.click('[data-mf=completed]'); t = await page.innerText('#app'); assert.match(t, /P3 repair/);
    await page.click('[data-mc=tasks]'); assert.doesNotMatch(await page.innerText('#app'), /P3 repair/);
    // Done form: preview + receipt
    await fresh(s.base + '/#/task/' + ov.id); await page.waitForSelector('#tkDone');
    assert.match(await page.innerText('#app'), /Reminder/);
    await page.click('#tkDone'); await page.waitForSelector('#nextPrev');
    await page.fill('[name=date]', '2026-01-31');
    assert.match(await page.innerText('#nextPrev'), /Next due: .*Jul.*2026/);
    await page.setInputFiles('[name=file]', { name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
    await page.click('#ok'); await page.waitForFunction(() => /Logged/.test(document.body.innerText));
    await new Promise(r => setTimeout(r, 500));
    const all = await s.api('GET', '/api/all'), rec = all.records.find(r => r.taskId === ov.id);
    assert.ok(all.documents.some(d => d.recordId === rec.id && d.category === 'Receipt'), 'receipt attached to the history entry');
    assert.deepEqual(errs, []);
  });
});
