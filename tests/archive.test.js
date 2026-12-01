'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), zlib = require('zlib'), cp = require('child_process');
const { createArchive, extractArchive, verifyArchive, isGzipFile } = require('../lib/archive');
const { tmpDir, sha, rm } = require('./helpers');

async function make(opts = {}) {
  const dir = tmpDir('arc'), files = path.join(dir, 'files'); fs.mkdirSync(files);
  const ids = ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb'];
  const data = { [ids[0]]: Buffer.from('hello'), [ids[1]]: require('crypto').randomBytes(3 * 1024 * 1024) };
  for (const id of ids) fs.writeFileSync(path.join(files, id), data[id]);
  const db = { areas: [{ id: 'a' }], documents: [{ id: 'd1', fileId: ids[0] }, { id: 'd2', fileId: ids[1] }, { id: 'd3', fileId: 'cccccccccccccccc' }] };
  const out = path.join(dir, 'x.tar.gz');
  await createArchive({ dbJson: JSON.stringify(db), filesDir: files, out, appVersion: '9.9.9', schemaVersion: 1 });
  return { dir, files, out, ids, data, db };
}
// rebuild a gzip tar with arbitrary entries (to craft hostile archives)
function craft(out, entries) {
  const blocks = [];
  for (const [name, content] of entries) {
    const h = Buffer.alloc(512); h.write(name, 0); h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
    h.write(content.length.toString(8).padStart(11, '0') + '\0', 124); h.write('00000000000\0', 136); h.write('        ', 148); h.write('0', 156); h.write('ustar\0' + '00', 257);
    let sum = 0; for (const b of h) sum += b; h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    blocks.push(h, content, Buffer.alloc((512 - content.length % 512) % 512));
  }
  blocks.push(Buffer.alloc(1024)); fs.writeFileSync(out, zlib.gzipSync(Buffer.concat(blocks)));
}

describe('archive', () => {
  test('round trip keeps every byte; manifest lists counts and missing files; system tar can read it', async () => {
    const a = await make();
    assert.ok(isGzipFile(a.out));
    const m = (await verifyArchive(a.out)).manifest;
    assert.equal(m.counts.documents, 3); assert.deepEqual(m.missingFiles, ['cccccccccccccccc']);
    const dest = path.join(a.dir, 'out'); const ex = await extractArchive(a.out, dest);
    for (const id of a.ids) assert.equal(sha(fs.readFileSync(path.join(dest, 'files', id))), sha(a.data[id]));
    assert.deepEqual(ex.db, a.db);
    const list = cp.execSync('tar -tzf ' + a.out).toString().trim().split('\n');
    assert.equal(list[0], 'db.json'); assert.equal(list[list.length - 1], 'manifest.json');
    rm(a.dir);
  });
  test('a flipped byte, a truncated file and a non-archive are all rejected', async () => {
    const a = await make();
    const raw = zlib.gunzipSync(fs.readFileSync(a.out));
    const flipped = Buffer.from(raw); flipped[600 + 2000] ^= 0xff; // inside some entry's data
    fs.writeFileSync(path.join(a.dir, 'f.tar.gz'), zlib.gzipSync(flipped));
    await assert.rejects(() => verifyArchive(path.join(a.dir, 'f.tar.gz')));
    const gz = fs.readFileSync(a.out); fs.writeFileSync(path.join(a.dir, 't.tar.gz'), gz.subarray(0, gz.length >> 1));
    await assert.rejects(() => verifyArchive(path.join(a.dir, 't.tar.gz')));
    fs.writeFileSync(path.join(a.dir, 'n.tar.gz'), 'not an archive');
    await assert.rejects(() => verifyArchive(path.join(a.dir, 'n.tar.gz')));
    rm(a.dir);
  });
  test('missing manifest, unexpected entries and path traversal names are rejected', async () => {
    const d = tmpDir('craft');
    craft(path.join(d, 'a.tar.gz'), [['db.json', Buffer.from('{}')]]);
    await assert.rejects(() => verifyArchive(path.join(d, 'a.tar.gz')));
    craft(path.join(d, 'b.tar.gz'), [['db.json', Buffer.from('{}')], ['../../evil', Buffer.from('x')]]);
    await assert.rejects(() => verifyArchive(path.join(d, 'b.tar.gz')));
    craft(path.join(d, 'c.tar.gz'), [['db.json', Buffer.from('{}')], ['files/../../evil', Buffer.from('x')]]);
    await assert.rejects(() => extractArchive(path.join(d, 'c.tar.gz'), path.join(d, 'o')));
    assert.equal(fs.existsSync(path.join(d, 'evil')) || fs.existsSync(path.join(path.dirname(d), 'evil')), false);
    rm(d);
  });
});
