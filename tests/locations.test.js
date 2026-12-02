'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today } = require('./helpers');

describe('locations', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  const L = (name, kind, parentId) => s.api('POST', '/api/locations', { name, kind, parentId });

  test('building > floor > room tree; kind and parent are validated', async () => {
    const h = await L('Main house', 'building'), f = await L('Upstairs', 'floor', h.id), r = await L('Bedroom', 'room', f.id);
    assert.equal(r.parentId, f.id);
    assert.equal((await L('Odd', 'spaceship')).kind, 'room');
    await assert.rejects(() => L('  ', 'room'), e => e.status === 400);
    await assert.rejects(() => L('Orphan', 'room', 'abcdef123456'), e => e.status === 400);
    await assert.rejects(() => s.api('PUT', '/api/locations/' + h.id, { parentId: r.id }), e => e.status === 400, 'no loops');
    await assert.rejects(() => s.api('PUT', '/api/locations/' + h.id, { parentId: h.id }), e => e.status === 400);
    const moved = await s.api('PUT', '/api/locations/' + r.id, { parentId: h.id }); assert.equal(moved.parentId, h.id);
  });

  test('items link to several places; unknown or junk ids are dropped; task completion keeps the places on the history entry', async () => {
    const a = await L('Garage', 'room'), b = await L('Basement', 'room');
    const x = await s.api('POST', '/api/appliances', { name: 'Freezer', locationIds: [a.id, b.id, a.id, 'nope', 5, 'abcdef123456'] });
    assert.deepEqual(x.locationIds.sort(), [a.id, b.id].sort());
    await s.api('PUT', '/api/appliances/' + x.id, { locationIds: [b.id] });
    assert.deepEqual((await s.api('GET', '/api/all')).appliances.find(i => i.id === x.id).locationIds, [b.id]);
    const t = await s.api('POST', '/api/tasks', { title: 'Defrost', intervalMonths: '6', locationIds: [a.id, b.id] });
    const done = await s.api('POST', '/api/tasks/' + t.id + '/done', { date: today() });
    assert.deepEqual(done.record.locationIds.sort(), [a.id, b.id].sort());
  });

  test('deleting a place moves its rooms and everything linked to it up to the parent; no history is lost', async () => {
    const house = await L('House 2', 'building'), floor = await L('Ground', 'floor', house.id), room = await L('Den', 'room', floor.id);
    const rec = await s.api('POST', '/api/records', { title: 'Painted', date: today(), cost: 80, locationIds: [floor.id] });
    const ap = await s.api('POST', '/api/appliances', { name: 'TV', locationIds: [floor.id, room.id] });
    await s.api('DELETE', '/api/locations/' + floor.id);
    const all = await s.api('GET', '/api/all');
    assert.equal(all.locations.find(l => l.id === room.id).parentId, house.id);
    assert.deepEqual(all.records.find(r => r.id === rec.id).locationIds, [house.id]);
    assert.deepEqual(all.appliances.find(i => i.id === ap.id).locationIds.sort(), [house.id, room.id].sort());
    assert.equal(all.records.find(r => r.id === rec.id).cost, 80);
    await s.api('DELETE', '/api/locations/' + house.id);
    const after = await s.api('GET', '/api/all');
    assert.equal(after.locations.find(l => l.id === room.id).parentId, '');
    assert.deepEqual(after.records.find(r => r.id === rec.id).locationIds, []);
    assert.ok(after.records.some(r => r.id === rec.id), 'record still exists');
  });

  test('sync carries places and links, and repairs loops and dangling links from two devices', async () => {
    const old = '2020-01-01T00:00:00.000Z';
    await s.api('POST', '/api/sync', { since: 0, items: { locations: [
      { id: 'a00000000001', name: 'A', kind: 'room', parentId: 'a00000000002', createdAt: old, updatedAt: old },
      { id: 'a00000000002', name: 'B', kind: 'room', parentId: 'a00000000001', createdAt: old, updatedAt: old }],
      appliances: [{ id: 'a00000000003', name: 'Dangling', locationIds: ['a00000000001', 'a000000000ff'], createdAt: old, updatedAt: old }] }, deleted: [] });
    const all = await s.api('GET', '/api/all');
    const A = all.locations.find(l => l.id === 'a00000000001'), B = all.locations.find(l => l.id === 'a00000000002');
    assert.ok(!(A.parentId === B.id && B.parentId === A.id), 'loop repaired');
    assert.deepEqual(all.appliances.find(i => i.id === 'a00000000003').locationIds, ['a00000000001']);
  });

  test('dashboard layout setting is validated and saved', async () => {
    const r = await s.api('PUT', '/api/settings', { dashboard: { order: ['attention', 'x y', 5, 'season'], hidden: ['spending', '<script>'] }, webhook: 'http://h' });
    assert.deepEqual(r.dashboard, { order: ['attention', 'season'], hidden: ['spending'] });
    assert.equal((await s.api('GET', '/api/all')).settings.dashboard.order[0], 'attention');
  });
});
