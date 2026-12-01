'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { quarantineOrphans, purgeOld } = require('../lib/housekeeping');
const { tmpDir, rm } = require('./helpers');

test('orphan files are quarantined after the grace period, never deleted; referenced and recent ones stay', () => {
  const d = tmpDir('hk'), files = path.join(d, 'files'), q = path.join(d, 'q'); fs.mkdirSync(files);
  const mk = (id, ageMs) => { const p = path.join(files, id); fs.writeFileSync(p, 'x'); const t = new Date(Date.now() - ageMs); fs.utimesSync(p, t, t); };
  mk('aaaaaaaaaaaaaaaa', 9e9); mk('bbbbbbbbbbbbbbbb', 9e9); mk('cccccccccccccccc', 1000);
  const n = quarantineOrphans({ referenced: new Set(['aaaaaaaaaaaaaaaa']), filesDir: files, quarantineDir: q, graceMs: 864e5 });
  assert.equal(n, 1);
  assert.ok(fs.existsSync(path.join(files, 'aaaaaaaaaaaaaaaa'))); assert.ok(fs.existsSync(path.join(files, 'cccccccccccccccc')));
  assert.ok(fs.existsSync(path.join(q, 'bbbbbbbbbbbbbbbb'))); assert.equal(fs.existsSync(path.join(files, 'bbbbbbbbbbbbbbbb')), false);
  rm(d);
});
test('purgeOld removes only old entries matching the filter', () => {
  const d = tmpDir('pg'); const mk = (n, days) => { const p = path.join(d, n); fs.writeFileSync(p, 'x'); const t = new Date(Date.now() - days * 864e5); fs.utimesSync(p, t, t); };
  mk('upload-old', 5); mk('upload-new', 0); mk('keep-old', 50);
  assert.equal(purgeOld(d, 1, n => n.startsWith('upload-')), 1);
  assert.deepEqual(fs.readdirSync(d).sort(), ['keep-old', 'upload-new']); rm(d);
});
