'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, png } = require('./helpers');

describe('security (password set)', () => {
  let s; before(async () => { s = await startServer({ password: 'correct horse' }); }); after(() => s.stop());
  const raw = (p, headers) => fetch(s.base + p, { headers });
  const basic = pw => ({ Authorization: 'Basic ' + Buffer.from('u:' + pw).toString('base64') });

  test('health is open, everything else needs the password', async () => {
    assert.equal((await raw('/api/health')).status, 200);
    assert.equal((await raw('/api/all')).status, 401);
    assert.equal((await raw('/')).status, 401);
    assert.equal((await raw('/api/all', s.auth)).status, 200);
  });

  test('security headers and CSP on pages', async () => {
    const r = await raw('/', s.auth);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.match(r.headers.get('content-security-policy') || '', /default-src/);
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    assert.equal((await raw('/api/all', s.auth)).headers.get('cache-control'), 'no-store');
  });

  test('uploaded files: html is never served inline; ?mime= is ignored; images are inline', async () => {
    const html = Buffer.from('<script>alert(1)</script>');
    const f1 = await s.upload(html);
    await s.api('POST', '/api/documents', { title: 'x', fileId: f1, fileName: 'x.html', mime: 'text/html' });
    const r = await raw('/api/files/' + f1 + '?mime=text/html', s.auth);
    assert.match(r.headers.get('content-disposition') || '', /attachment/);
    assert.equal(r.headers.get('content-type'), 'application/octet-stream');
    const f2 = await s.upload(png());
    await s.api('POST', '/api/documents', { title: 'p', fileId: f2, fileName: 'p.png', mime: 'image/png' });
    const r2 = await raw('/api/files/' + f2, s.auth);
    assert.equal(r2.headers.get('content-type'), 'image/png');
    assert.doesNotMatch(r2.headers.get('content-disposition') || '', /attachment/);
  });

  test('path traversal is refused', async () => {
    for (const p of ['/../server.js', '/%2e%2e/server.js', '/api/files/..%2f..%2fdb.json', '/api/files/../db.json', '/..%2fserver.js']) {
      const r = await raw(p, s.auth); const t = await r.text();
      assert.ok(r.status >= 400 || !/createServer|"areas"/.test(t), p + ' leaked data');
    }
  });

  test('audit log records deletions and never contains the password', async () => {
    const a = await s.api('POST', '/api/areas', { name: 'Audit me' });
    await s.api('DELETE', '/api/areas/' + a.id);
    const log = await s.api('GET', '/api/audit?limit=50');
    const text = JSON.stringify(log);
    assert.match(text, /delete/i);
    assert.doesNotMatch(text, /correct horse/);
    assert.doesNotMatch(s.log(), /correct horse/);
  });

  test('five wrong passwords lock the address, even for the right one', async () => {
    let last;
    for (let i = 0; i < 6; i++) last = await raw('/api/all', basic('wrong' + i));
    assert.equal(last.status, 429);
    assert.equal((await raw('/api/all', s.auth)).status, 429);
  });
});

describe('security (no password)', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  test('works open and warns in the log', async () => {
    assert.equal((await fetch(s.base + '/api/all')).status, 200);
    assert.match(s.log(), /password/i);
  });
});
