'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');

function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
}
const tmpDir = prefix => fs.mkdtempSync(path.join(os.tmpdir(), 'hl-' + (prefix || 't') + '-'));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Start a real server on a free port with its own data folder.
async function startServer({ password = '', dataDir, env = {} } = {}) {
  const dir = dataDir || tmpDir('data');
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { DATA_DIR: dir, PORT: String(port), HOMELOGGER_PASSWORD: password }, env), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  let exited = null; child.on('exit', c => { exited = c; });
  const base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 100; i++) {
    if (exited !== null) throw new Error('server exited early (' + exited + '): ' + out);
    try { const r = await fetch(base + '/api/health'); if (r.ok) break; } catch {}
    await sleep(50);
  }
  const auth = password ? { Authorization: 'Basic ' + Buffer.from('user:' + password).toString('base64') } : {};
  // api(method, path, body?) -> parsed JSON (throws on non-2xx unless raw)
  async function api(method, p, body, opts = {}) {
    const headers = Object.assign({}, auth, opts.headers || {});
    let payload = body;
    if (body !== undefined && !(body instanceof Uint8Array) && typeof body !== 'string') { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    const r = await fetch(base + p, { method, headers, body: payload });
    if (opts.raw) return r;
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    if (!r.ok) { const e = new Error(method + ' ' + p + ' -> ' + r.status + ' ' + text.slice(0, 200)); e.status = r.status; e.body = json; throw e; }
    return json;
  }
  return {
    port, base, dataDir: dir, api, auth, password,
    log: () => out,
    exited: () => exited,
    async stop() { if (exited === null) { child.kill('SIGTERM'); for (let i = 0; i < 60 && exited === null; i++) await sleep(50); if (exited === null) child.kill('SIGKILL'); } },
    async upload(buf) { return (await api('POST', '/api/files', buf)).fileId; },
  };
}

// Run the server only long enough to see whether it starts; returns { code, output }.
function runServerOnce(dataDir, env = {}) {
  return new Promise(async resolve => {
    const port = await freePort();
    const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { DATA_DIR: dataDir, PORT: String(port) }, env), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
    const t = setTimeout(() => { child.kill('SIGTERM'); }, 2500);
    child.on('exit', code => { clearTimeout(t); resolve({ code, output: out }); });
  });
}

const png = (n = 1) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(40 * n)]);
const rm = d => fs.rmSync(d, { recursive: true, force: true });
const today = (offset = 0) => { const d = new Date(Date.now() + offset * 864e5), p = v => String(v).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };

// Wait until fn() returns something truthy (polling), instead of sleeping a fixed time. Throws the last error on timeout.
async function until(fn, ms = 10000) {
  const end = Date.now() + ms; let last;
  for (;;) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } if (Date.now() > end) throw new Error('until() timed out' + (last instanceof Error ? ': ' + last.message : '')); await sleep(50); }
}
// After saving a new appliance the app opens its profile and may then open a follow-up sheet (suggested tasks).
// Wait for the profile, let that sheet appear if it is going to, then dismiss every sheet.
async function dismissSheets(page) {
  await page.waitForURL(/#\/equipment\//, { timeout: 10000 }).catch(() => {});
  await page.waitForSelector('.sheet-bg', { timeout: 1500 }).catch(() => {});
  await page.evaluate(() => document.querySelectorAll('.sheet-bg').forEach(e => e.remove()));
}
module.exports = { until, dismissSheets, ROOT, startServer, runServerOnce, freePort, tmpDir, sha, sleep, png, rm, today };
