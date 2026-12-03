'use strict';
// Talking to Home Assistant. Read-only except for one thing: calling the notify service you choose.
// The token only ever goes to the address saved in Settings, over the paths below, and never appears in messages, logs or API responses.

const MAX_BYTES = 8 * 1024 * 1024;
const ENTITY = /^[a-z_]+\.[a-z0-9_]+$/;
const SERVICE = /^[a-z0-9_]+$/;

class HAError extends Error { constructor(msg, code) { super(msg); this.code = code || 502; } }

function baseUrl(raw) {
  try { const u = new URL(String(raw || '').trim()); if (!/^https?:$/.test(u.protocol)) return ''; u.hash = ''; u.search = ''; return u.toString().replace(/\/+$/, ''); } catch { return ''; }
}

async function request(cfg, method, path, body, fetchImpl) {
  const base = baseUrl(cfg && cfg.url);
  if (!base || !cfg.token) throw new HAError('Home Assistant is not set up yet.', 400);
  const host = new URL(base).host;
  let r;
  try {
    r = await (fetchImpl || fetch)(base + path, { method, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: Object.assign({ Authorization: 'Bearer ' + cfg.token }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new HAError('Could not reach Home Assistant at ' + host + (e && e.name === 'TimeoutError' ? ' (timed out).' : '. Check the address and that this server can reach it.'));
  }
  if (r.status === 401 || r.status === 403) throw new HAError('Home Assistant rejected the access token. Create a new long-lived token in your HA profile.', 401);
  if (r.status === 404) throw new HAError('Home Assistant answered, but not at that address or service (404).', 404);
  if (!r.ok) throw new HAError('Home Assistant returned an error (' + r.status + ').');
  const text = await r.text();
  if (text.length > MAX_BYTES) throw new HAError('Home Assistant sent more data than expected.');
  try { return text ? JSON.parse(text) : {}; } catch { throw new HAError('That address did not answer like Home Assistant.'); }
}

async function check(cfg, f) {
  const c = await request(cfg, 'GET', '/api/config', null, f);
  if (!c || typeof c !== 'object' || !c.version) throw new HAError('That address did not answer like Home Assistant.');
  return { version: String(c.version), name: String(c.location_name || ''), timeZone: String(c.time_zone || '') };
}

const compact = s => ({
  id: s.entity_id, name: (s.attributes && s.attributes.friendly_name) || s.entity_id, state: String(s.state),
  unit: (s.attributes && s.attributes.unit_of_measurement) || '', deviceClass: (s.attributes && s.attributes.device_class) || '', domain: String(s.entity_id).split('.')[0],
});
async function states(cfg, f) {
  const all = await request(cfg, 'GET', '/api/states', null, f);
  if (!Array.isArray(all)) throw new HAError('That address did not answer like Home Assistant.');
  return all.filter(s => s && ENTITY.test(String(s.entity_id))).map(compact);
}
async function notify(cfg, service, title, message, f) {
  if (!SERVICE.test(String(service || ''))) throw new HAError('Notify service name is not valid (example: mobile_app_pixel).', 400);
  await request(cfg, 'POST', '/api/services/notify/' + service, { title, message }, f);
}

module.exports = { HAError, ENTITY, SERVICE, baseUrl, check, states, notify };
