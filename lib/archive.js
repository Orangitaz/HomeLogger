'use strict';
// Full backups: one .tar.gz holding db.json, every uploaded file, and a manifest with SHA-256 hashes.
// Plain tar + gzip, so any tool can open it (tar -xzf backup.tar.gz). No dependencies.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');

const FORMAT = 'homelogger-backup';
const FORMAT_VERSION = 2;
const FILE_ID = /^[a-f0-9]{8,64}$/;
const MAX_DB_BYTES = 1024 * 1024 * 1024;

const isFileId = s => FILE_ID.test(s || '');

function tarHeader(name, size, mtimeMs) {
  if (Buffer.byteLength(name) > 100) throw new Error('name too long: ' + name);
  if (size > 8589934591) throw new Error('file too large for tar: ' + name);
  const b = Buffer.alloc(512);
  b.write(name, 0, 100, 'utf8');
  b.write('0000644\0', 100); b.write('0000000\0', 108); b.write('0000000\0', 116);
  b.write(size.toString(8).padStart(11, '0') + '\0', 124);
  b.write(Math.floor(mtimeMs / 1000).toString(8).padStart(11, '0') + '\0', 136);
  b.write('        ', 148);
  b.write('0', 156);
  b.write('ustar\0', 257); b.write('00', 263);
  let sum = 0; for (let i = 0; i < 512; i++) sum += b[i];
  b.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return b;
}

function headerChecksumOk(h) {
  const stored = parseInt(h.toString('ascii', 148, 156).replace(/\0.*$/s, '').trim() || '-1', 8);
  let sum = 0; for (let i = 0; i < 512; i++) sum += (i >= 148 && i < 156) ? 32 : h[i];
  return stored === sum;
}

// Streaming tar reader. onEntry({name,size}) returns null to skip the data, or {write(buf), end()}.
async function readTar(stream, onEntry) {
  let hdr = Buffer.alloc(0), state = 'header', entry = null, remaining = 0, pad = 0, zeros = 0;
  for await (let chunk of stream) {
    while (chunk.length) {
      if (state === 'header') {
        const take = chunk.subarray(0, 512 - hdr.length);
        hdr = Buffer.concat([hdr, take]); chunk = chunk.subarray(take.length);
        if (hdr.length < 512) continue;
        if (hdr.every(x => x === 0)) { hdr = Buffer.alloc(0); if (++zeros >= 2) state = 'end'; continue; }
        zeros = 0;
        if (!headerChecksumOk(hdr)) throw new Error('archive is damaged (bad tar header)');
        const name = hdr.toString('utf8', 0, 100).replace(/\0.*$/s, '');
        const size = parseInt(hdr.toString('ascii', 124, 135).trim() || '0', 8);
        const type = String.fromCharCode(hdr[156] || 48);
        hdr = Buffer.alloc(0);
        if (type !== '0') throw new Error('archive contains an unsupported entry: ' + name);
        entry = await onEntry({ name, size });
        remaining = size; pad = (512 - (size % 512)) % 512;
        if (remaining) state = 'data';
        else { if (entry) await entry.end(); entry = null; state = pad ? 'pad' : 'header'; }
      } else if (state === 'data') {
        const take = chunk.subarray(0, remaining); chunk = chunk.subarray(take.length); remaining -= take.length;
        if (entry) await entry.write(take);
        if (!remaining) { if (entry) await entry.end(); entry = null; state = pad ? 'pad' : 'header'; }
      } else if (state === 'pad') {
        const n = Math.min(pad, chunk.length); chunk = chunk.subarray(n); pad -= n; if (!pad) state = 'header';
      } else chunk = chunk.subarray(chunk.length);
    }
  }
  if (state !== 'end') throw new Error('archive is incomplete');
}

function listFileIds(filesDir) {
  try { return fs.readdirSync(filesDir).filter(n => isFileId(n) && fs.statSync(path.join(filesDir, n)).isFile()); } catch { return []; }
}
function referencedFileIds(db) {
  const s = new Set();
  for (const d of (db && db.documents) || []) if (d && isFileId(d.fileId)) s.add(d.fileId);
  for (const a of (db && db.areas) || []) if (a && isFileId(a.coverId)) s.add(a.coverId);
  return s;
}
function countsOf(db) {
  const c = {};
  for (const [k, v] of Object.entries(db || {})) if (Array.isArray(v) && k !== 'deleted') c[k] = v.length;
  return c;
}

// Write a verified-by-construction archive. dbJson is the exact text to store as db.json.
async function createArchive({ dbJson, filesDir, out, appVersion, schemaVersion }) {
  const db = JSON.parse(dbJson);
  const tmp = out + '.tmp';
  const gz = zlib.createGzip({ level: 6 });
  const ws = fs.createWriteStream(tmp);
  const finished = pipeline(gz, ws);
  finished.catch(() => {});
  const put = buf => new Promise((res, rej) => { gz.write(buf, e => e ? rej(e) : res()); });
  const files = {}, missing = [];
  try {
    const dbBuf = Buffer.from(dbJson, 'utf8');
    await put(tarHeader('db.json', dbBuf.length, Date.now())); await put(dbBuf);
    if (dbBuf.length % 512) await put(Buffer.alloc(512 - (dbBuf.length % 512)));
    for (const fid of listFileIds(filesDir)) {
      const fp = path.join(filesDir, fid);
      let st; try { st = fs.statSync(fp); } catch { continue; }
      const hash = crypto.createHash('sha256');
      await put(tarHeader('files/' + fid, st.size, st.mtimeMs));
      let n = 0;
      try {
        for await (const c of fs.createReadStream(fp)) { hash.update(c); n += c.length; await put(c); }
      } catch (e) { throw new Error('could not read file ' + fid + ': ' + e.message); }
      if (n !== st.size) throw new Error('file changed while backing up: ' + fid);
      if (st.size % 512) await put(Buffer.alloc(512 - (st.size % 512)));
      files[fid] = { size: st.size, sha256: hash.digest('hex') };
    }
    for (const r of referencedFileIds(db)) if (!files[r]) missing.push(r);
    const manifest = {
      format: FORMAT, formatVersion: FORMAT_VERSION, appVersion: appVersion || '', schemaVersion: schemaVersion || 1,
      createdAt: new Date().toISOString(), counts: countsOf(db),
      db: { size: dbBuf.length, sha256: crypto.createHash('sha256').update(dbBuf).digest('hex') },
      files, missingFiles: missing,
    };
    const mBuf = Buffer.from(JSON.stringify(manifest, null, 1), 'utf8');
    await put(tarHeader('manifest.json', mBuf.length, Date.now())); await put(mBuf);
    if (mBuf.length % 512) await put(Buffer.alloc(512 - (mBuf.length % 512)));
    await put(Buffer.alloc(1024));
    gz.end(); await finished;
    fs.renameSync(tmp, out);
    return manifest;
  } catch (e) {
    gz.destroy(); try { ws.destroy(); } catch {} try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}

// Read an archive, check every hash against the manifest, and (if destDir is given) write the files out there.
async function extractArchive(archivePath, destDir) {
  const gunzip = zlib.createGunzip();
  const rs = fs.createReadStream(archivePath);
  rs.on('error', e => gunzip.destroy(e));
  rs.pipe(gunzip);
  let dbBuf = null, manifest = null, dbHash = null;
  const got = {};
  if (destDir) fs.mkdirSync(path.join(destDir, 'files'), { recursive: true });
  const collect = (limit, onDone) => {
    const parts = []; let n = 0;
    return { write: c => { n += c.length; if (n > limit) throw new Error('archive entry too large'); parts.push(c); }, end: () => onDone(Buffer.concat(parts)) };
  };
  await readTar(gunzip, async ({ name, size }) => {
    if (name === 'db.json') return collect(MAX_DB_BYTES, b => { dbBuf = b; dbHash = crypto.createHash('sha256').update(b).digest('hex'); });
    if (name === 'manifest.json') return collect(64 * 1024 * 1024, b => { manifest = JSON.parse(b.toString('utf8')); });
    const m = /^files\/([a-f0-9]{8,64})$/.exec(name);
    if (!m) throw new Error('archive contains an unexpected entry: ' + name);
    const fid = m[1];
    if (got[fid]) throw new Error('archive lists a file twice: ' + fid);
    const hash = crypto.createHash('sha256');
    const ws = destDir ? fs.createWriteStream(path.join(destDir, 'files', fid)) : null;
    if (ws) ws.on('error', () => {});
    return {
      write: c => { hash.update(c); if (!ws) return; return new Promise((res, rej) => ws.write(c, e => e ? rej(e) : res())); },
      end: () => { got[fid] = { size, sha256: hash.digest('hex') }; if (ws) return new Promise((res, rej) => ws.end(e => e ? rej(e) : res())); },
    };
  });
  if (!dbBuf) throw new Error('archive has no db.json');
  if (!manifest) throw new Error('archive has no manifest (it may be incomplete)');
  if (manifest.format !== FORMAT) throw new Error('not a HomeLogger backup');
  if (!(manifest.formatVersion <= FORMAT_VERSION)) throw new Error('backup was made by a newer HomeLogger (format ' + manifest.formatVersion + ')');
  if (!manifest.db || manifest.db.sha256 !== dbHash) throw new Error('db.json does not match its checksum');
  const mf = manifest.files || {};
  for (const fid of Object.keys(mf)) {
    if (!got[fid]) throw new Error('file missing from archive: ' + fid);
    if (got[fid].size !== mf[fid].size || got[fid].sha256 !== mf[fid].sha256) throw new Error('file does not match its checksum: ' + fid);
  }
  for (const fid of Object.keys(got)) if (!mf[fid]) throw new Error('file not listed in manifest: ' + fid);
  const db = JSON.parse(dbBuf.toString('utf8'));
  const c = countsOf(db), mc = manifest.counts || {};
  for (const k of Object.keys(mc)) if (c[k] !== mc[k]) throw new Error('record count mismatch in ' + k);
  return { db, dbJson: dbBuf.toString('utf8'), manifest, fileIds: Object.keys(got) };
}

const verifyArchive = p => extractArchive(p, null);

function isGzipFile(p) {
  try { const fd = fs.openSync(p, 'r'); const b = Buffer.alloc(2); fs.readSync(fd, b, 0, 2, 0); fs.closeSync(fd); return b[0] === 0x1f && b[1] === 0x8b; } catch { return false; }
}

module.exports = { FORMAT, FORMAT_VERSION, createArchive, extractArchive, verifyArchive, isGzipFile, listFileIds, referencedFileIds, countsOf, isFileId };
