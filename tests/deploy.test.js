'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { ROOT } = require('./helpers');

test('Dockerfile copies every local module that server.js needs', () => {
  const docker = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
  const copied = [...docker.matchAll(/^COPY\s+(.+)$/gm)].flatMap(m => m[1].trim().split(/\s+/).slice(0, -1));
  const seen = new Set(); const walk = f => {
    if (seen.has(f)) return; seen.add(f);
    for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      let rel = path.normalize(path.join(path.dirname(f), m[1])); if (!fs.existsSync(path.join(ROOT, rel)) && fs.existsSync(path.join(ROOT, rel + '.js'))) rel += '.js';
      walk(rel);
    }
  };
  walk('server.js');
  for (const f of seen) assert.ok(copied.some(c => f === c.replace(/\/$/, '') || f.startsWith(c.replace(/\/?$/, '/'))), f + ' is required but not copied by the Dockerfile');
  assert.match(docker, /HEALTHCHECK/);
});
test('VERSION file looks like a version', () => assert.match(fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim(), /^\d+\.\d+\.\d+$/));
