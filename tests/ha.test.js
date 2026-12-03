'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, today } = require('./helpers');
const { fakeHA } = require('./fakeha');

describe('Home Assistant integration (API)', () => {
  let s, ha;
  before(async () => { ha = await fakeHA(); s = await startServer(); });
  after(async () => { await s.stop(); await ha.stop(); });

  test('works without Home Assistant: nothing configured, endpoints explain instead of crashing', async () => {
    const all = await s.api('GET', '/api/all');
    assert.ok(!all.settings.ha || all.settings.ha.configured === false);
    await assert.rejects(() => s.api('GET', '/api/ha/entities'), e => e.status === 400 && /not set up/.test(e.body.error));
  });
  test('connection test: good token, wrong token, wrong address, not saved by testing', async () => {
    const ok = await s.api('POST', '/api/ha/test', { url: ha.url, token: ha.token });
    assert.deepEqual([ok.version, ok.name], ['2026.11.0', 'Home']);
    await assert.rejects(() => s.api('POST', '/api/ha/test', { url: ha.url, token: 'nope' }), e => e.status === 401 && /rejected the access token/.test(e.body.error) && !JSON.stringify(e.body).includes('nope'));
    await assert.rejects(() => s.api('POST', '/api/ha/test', { url: 'http://127.0.0.1:9', token: 'x' }), e => /Could not reach Home Assistant/.test(e.body.error));
    await assert.rejects(() => s.api('POST', '/api/ha/test', { url: 'ftp://x', token: 'x' }), e => e.status === 400);
    assert.ok(!(await s.api('GET', '/api/all')).settings.ha, 'testing does not save anything');
  });
  test('the token is stored but never returned, never logged, kept when the form leaves it blank', async () => {
    await s.api('PUT', '/api/settings', { ha: { url: ha.url + '/', token: ha.token, notify: 'mobile_app_pixel' } });
    const st = (await s.api('GET', '/api/all')).settings.ha;
    assert.deepEqual(st, { url: ha.url, notify: 'mobile_app_pixel', tokenSet: true, configured: true });
    await s.api('PUT', '/api/settings', { ha: { url: ha.url, token: '', notify: 'mobile_app_pixel' } });
    assert.equal((await s.api('POST', '/api/ha/test', {})).version, '2026.11.0', 'blank token keeps the saved one');
    const everything = JSON.stringify(await s.api('GET', '/api/all')) + s.log() + (fs.existsSync(path.join(s.dataDir, 'audit.log')) ? fs.readFileSync(path.join(s.dataDir, 'audit.log'), 'utf8') : '');
    assert.ok(!everything.includes(ha.token), 'token never appears in responses, logs or the audit trail');
  });
  test('entities are discovered in compact form; states for linked ids; unknown ids come back unavailable', async () => {
    const mark = ha.seen.length;
    const { entities } = await s.api('GET', '/api/ha/entities');
    assert.equal(entities.length, 4);
    assert.deepEqual(entities.find(e => e.id === 'sensor.garage_temperature'), { id: 'sensor.garage_temperature', name: 'Garage temperature', state: '58.4', unit: '°F', deviceClass: 'temperature', domain: 'sensor' });
    const { states } = await s.api('GET', '/api/ha/states?ids=switch.sump_pump,sensor.gone,not-an-id');
    assert.deepEqual(states.map(x => [x.id, x.state]), [['switch.sump_pump', 'on'], ['sensor.gone', 'unavailable']]);
    assert.ok(ha.seen.slice(mark).filter(r => r.url === '/api/states').length <= 1, 'cached so a page does not hammer Home Assistant');
    assert.ok(ha.seen.slice(mark).every(r => r.auth === 'Bearer ' + ha.token));
  });
  test('entity links are cleaned and live on places and appliances; deleting nothing changes history', async () => {
    const a = await s.api('POST', '/api/appliances', { name: 'Sump pump', haEntities: ['switch.sump_pump', 'switch.sump_pump', 'BAD ID', 'sensor.garage_temperature', 5] });
    assert.deepEqual(a.haEntities, ['switch.sump_pump', 'sensor.garage_temperature']);
    const l = await s.api('POST', '/api/locations', { name: 'Garage', kind: 'room', haEntities: 'nope' });
    assert.deepEqual(l.haEntities, []);
    const r = await s.api('POST', '/api/records', { title: 'Before', date: today(), cost: 5 });
    await s.api('PUT', '/api/appliances/' + a.id, { haEntities: [] });
    assert.deepEqual((await s.api('GET', '/api/all')).records.find(x => x.id === r.id).title, 'Before');
  });
  test('Home Assistant works as a reminder channel and the test message arrives with the token', async () => {
    const before = ha.seen.length;
    const r = await s.api('POST', '/api/reminders/test', {});
    assert.equal(r.sent, 1); assert.equal(r.failed, 0);
    const call = ha.seen.slice(before).find(x => x.url === '/api/services/notify/mobile_app_pixel');
    assert.ok(call, 'notify service called'); assert.equal(call.auth, 'Bearer ' + ha.token);
    assert.deepEqual(Object.keys(JSON.parse(call.body)).sort(), ['message', 'title']);
  });
  test('a wrong token after the fact is reported plainly and does not break the app', async () => {
    await s.api('PUT', '/api/settings', { ha: { url: ha.url, token: 'expired', notify: '' } });
    await assert.rejects(() => s.api('GET', '/api/ha/entities'), e => e.status === 401);
    assert.equal((await s.api('GET', '/api/health')).ok, true);
    await s.api('PUT', '/api/settings', { ha: { url: '', clearToken: true } });
    assert.equal((await s.api('GET', '/api/all')).settings.ha.configured, false);
  });
});

const { chromium } = require('playwright');
describe('Home Assistant screens', () => {
  let s, ha, br, page; const fresh = async u => { await page.goto('about:blank'); await page.goto(u); };
  before(async () => { ha = await fakeHA(); s = await startServer(); br = await chromium.launch(); page = await br.newPage({ viewport: { width: 1200, height: 900 } }); });
  after(async () => { await br.close(); await s.stop(); await ha.stop(); });
  test('without Home Assistant there is no card on an appliance and Settings explains it is optional', async () => {
    const a = await s.api('POST', '/api/appliances', { name: 'Sump pump' });
    await fresh(s.base + '/#/equipment/' + a.id); await page.waitForSelector('#eqRetire');
    assert.equal(await page.locator('#haCard').count(), 0);
    await fresh(s.base + '/#/settings'); await page.waitForSelector('#haSet');
    assert.match(await page.innerText('#haSet'), /Leave it empty and nothing changes/);
  });
  test('Settings: test the connection, save, and the token field is never refilled', async () => {
    await fresh(s.base + '/#/settings'); await page.waitForSelector('#haUrl');
    await page.fill('#haUrl', ha.url); await page.fill('#haTok', 'wrong');
    await page.click('#haTest'); await page.waitForFunction(() => /rejected the access token/.test(document.getElementById('haOut').textContent));
    await page.fill('#haTok', ha.token); await page.click('#haTest');
    await page.waitForFunction(() => /Connected to Home Assistant 2026\.11\.0/.test(document.getElementById('haOut').textContent));
    await page.fill('#haNotify', 'mobile_app_pixel'); await page.click('#haSave');
    await page.waitForFunction(() => /saved, leave blank to keep/.test(document.getElementById('haSet').innerText));
    assert.equal(await page.inputValue('#haTok'), '');
    assert.ok(!(await page.content()).includes(ha.token), 'token is nowhere in the page');
  });
  test('link an entity to an appliance, see its live value, unlink it', async () => {
    const a = (await s.api('GET', '/api/all')).appliances[0];
    await fresh(s.base + '/#/equipment/' + a.id); await page.waitForSelector('#haCard');
    assert.match(await page.innerText('#haCard'), /Nothing linked/);
    await page.click('#haLink'); await page.waitForSelector('[data-hapick]');
    await page.fill('#haQ', 'pump'); await page.click('[data-hapick="switch.sump_pump"]');
    await page.waitForFunction(() => /Sump pump[\s\S]*On/.test(document.querySelector('#haCard').innerText));
    assert.deepEqual((await s.api('GET', '/api/all')).appliances[0].haEntities, ['switch.sump_pump']);
    await page.click('[data-haun="switch.sump_pump"]');
    await page.waitForFunction(() => /Nothing linked/.test(document.querySelector('#haCard').innerText));
    assert.deepEqual((await s.api('GET', '/api/all')).appliances[0].haEntities, []);
  });
  test('a place can have entities too, and an unreachable Home Assistant shows a plain message, not a broken page', async () => {
    const l = await s.api('POST', '/api/locations', { name: 'Garage', kind: 'room', haEntities: ['sensor.garage_temperature', 'binary_sensor.garage_door'] });
    await fresh(s.base + '/#/location/' + l.id); await page.waitForSelector('#haCard');
    await page.waitForFunction(() => /58\.4 °F/.test(document.querySelector('#haCard').innerText) && /Closed|Off/.test(document.querySelector('#haCard').innerText));
    await ha.stop();
    await new Promise(r => setTimeout(r, 5500)); // the server keeps answers for 5 seconds
    await page.click('#haReload');
    await page.waitForFunction(() => /Could not reach Home Assistant/.test(document.querySelector('#haCard').innerText));
    assert.match(await page.innerText('#app'), /Garage/);
    ha = await fakeHA();
  });
});
