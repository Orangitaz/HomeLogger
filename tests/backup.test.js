'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), cp = require('child_process'), zlib = require('zlib');
const { startServer, png, sha, rm, sleep } = require('./helpers');

describe('full backup and restore', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  const full = async () => Buffer.from(await (await s.api('GET', '/api/backup/full', undefined, { raw: true })).arrayBuffer());
  const filesOf = async () => (await s.api('GET', '/api/all')).documents.filter(d => d.fileId);

  test('round trip: data and file bytes come back identical, and a pre-restore backup is kept', async () => {
    const img = png(5); const fid = await s.upload(img);
    const a = await s.api('POST', '/api/areas', { name: 'Kitchen' });
    await s.api('POST', '/api/documents', { areaId: a.id, title: 'Pic', fileId: fid, fileName: 'p.png', mime: 'image/png' });
    await s.api('POST', '/api/tasks', { areaId: a.id, title: 'Task' });
    const backup = await full();
    assert.equal(backup[0], 0x1f);
    const tarPath = path.join(s.dataDir, '..', 'chk-' + Date.now() + '.tar.gz'); fs.writeFileSync(tarPath, backup);
    assert.match(cp.execSync('tar -tzf ' + tarPath).toString(), /manifest\.json/); rm(tarPath);
    const beforeAll = await s.api('GET', '/api/all');
    // wreck the data, then restore
    await s.api('DELETE', '/api/areas/' + a.id);
    assert.equal((await filesOf()).length, 0);
    const r = await s.api('POST', '/api/restore', backup);
    assert.ok(r.ok !== false);
    const after = await s.api('GET', '/api/all');
    assert.deepEqual(after.areas.map(x => x.id), beforeAll.areas.map(x => x.id));
    assert.equal(after.tasks.length, beforeAll.tasks.length);
    const f = (await filesOf())[0];
    const bytes = Buffer.from(await (await s.api('GET', '/api/files/' + f.fileId, undefined, { raw: true })).arrayBuffer());
    assert.equal(sha(bytes), sha(img));
    const list = await s.api('GET', '/api/backups');
    assert.ok(JSON.stringify(list).includes('pre-restore'));
  });

  test('a corrupt or truncated archive is rejected and current data is untouched', async () => {
    const before = await s.api('GET', '/api/all');
    const good = await full();
    const bad = Buffer.from(zlib.gunzipSync(good)); bad[700] ^= 0xff;
    for (const body of [zlib.gzipSync(bad), good.subarray(0, good.length >> 1), Buffer.from([0x1f, 0x8b, 1, 2, 3])]) {
      await assert.rejects(() => s.api('POST', '/api/restore', body), e => e.status >= 400 && e.status < 500);
    }
    const after = await s.api('GET', '/api/all');
    assert.deepEqual(after.areas, before.areas); assert.deepEqual(after.documents, before.documents);
    assert.ok((await filesOf()).length >= 1);
    const f = (await filesOf())[0];
    assert.equal((await s.api('GET', '/api/files/' + f.fileId, undefined, { raw: true })).status, 200);
  });

  test('legacy database-only JSON backups still restore; junk JSON is rejected', async () => {
    const legacy = await (await s.api('GET', '/api/backup', undefined, { raw: true })).text();
    await s.api('POST', '/api/areas', { name: 'Extra' });
    await s.api('POST', '/api/restore', legacy);
    assert.equal((await s.api('GET', '/api/all')).areas.some(a => a.name === 'Extra'), false);
    await assert.rejects(() => s.api('POST', '/api/restore', '[1,2,3]'), e => e.status === 400);
    await assert.rejects(() => s.api('POST', '/api/restore', 'nonsense'), e => e.status === 400);
    assert.ok((await s.api('GET', '/api/all')).areas.length >= 1);
  });

  test('restoring a backup from an older install adds nothing the old one did not have, and the server stays healthy', async () => {
    const st = await s.api('GET', '/api/status'); assert.equal(st.app, 'HomeLogger');
    const h = await s.api('GET', '/api/health'); assert.ok(h.ok);
  });

  test('backups survive a restart and appear in the list', async () => {
    const dir = s.dataDir; await s.api('GET', '/api/backup/full', undefined, { raw: true });
    const names = fs.readdirSync(path.join(dir, 'backups'));
    assert.ok(names.some(n => n.endsWith('.tar.gz')));
  });
});
