'use strict';
// Tidying that never deletes user data straight away: files nothing refers to are moved to a quarantine folder first.
const fs = require('fs');
const path = require('path');
const { listFileIds } = require('./archive');

// Move files that no record refers to (and that are older than graceMs) into quarantineDir. Returns how many moved.
function quarantineOrphans({ referenced, filesDir, quarantineDir, graceMs, now }) {
  fs.mkdirSync(quarantineDir, { recursive: true });
  const cutoff = (now || Date.now()) - graceMs;
  let moved = 0;
  for (const fid of listFileIds(filesDir)) {
    if (referenced.has(fid)) continue;
    const fp = path.join(filesDir, fid);
    try { if (fs.statSync(fp).mtimeMs > cutoff) continue; fs.renameSync(fp, path.join(quarantineDir, fid)); moved++; } catch {}
  }
  return moved;
}

// Remove entries in dir older than `days` whose name passes pred.
function purgeOld(dir, days, pred, now) {
  let n = 0;
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (pred && !pred(name)) continue;
    const fp = path.join(dir, name);
    try { if ((now || Date.now()) - fs.statSync(fp).mtimeMs > days * 864e5) { fs.rmSync(fp, { recursive: true, force: true }); n++; } } catch {}
  }
  return n;
}

module.exports = { quarantineOrphans, purgeOld };
