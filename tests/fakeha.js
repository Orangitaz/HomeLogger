'use strict';
// A tiny stand-in for Home Assistant, for tests. Records every request it receives.
const http = require('http');
async function fakeHA(token = 'LLAT-secret-123') {
  const seen = [];
  const states = [
    { entity_id: 'sensor.garage_temperature', state: '58.4', attributes: { friendly_name: 'Garage temperature', unit_of_measurement: '°F', device_class: 'temperature' } },
    { entity_id: 'binary_sensor.garage_door', state: 'off', attributes: { friendly_name: 'Garage door', device_class: 'garage_door' } },
    { entity_id: 'switch.sump_pump', state: 'on', attributes: { friendly_name: 'Sump pump' } },
    { entity_id: 'light.kitchen', state: 'on', attributes: {} },
  ];
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', c => body += c);
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      const send = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.headers.authorization !== 'Bearer ' + token) return send(401, { message: 'Unauthorized' });
      if (req.url === '/api/config') return send(200, { version: '2026.11.0', location_name: 'Home', time_zone: 'America/Los_Angeles' });
      if (req.url === '/api/states') return send(200, states);
      if (req.url.startsWith('/api/services/notify/')) return send(200, []);
      send(404, {});
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { url: 'http://127.0.0.1:' + srv.address().port, token, seen, states, stop: () => new Promise(r => srv.close(r)) };
}
module.exports = { fakeHA };
