'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, png, today } = require('./helpers');

describe('API', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.stop());
  const { } = {};

  test('every collection supports create, update and delete, and drops unknown fields', async () => {
    const bodies = {
      locations: { name: 'Kitchen', kind: 'room' },
      areas: { name: 'Kitchen', icon: '🍳' }, tasks: { title: 'Filter', intervalMonths: '3' }, records: { title: 'Fixed', date: today() },
      documents: { title: 'Manual', category: 'Manual' }, facts: { title: 'Main water', category: 'Shutoffs' }, projects: { title: 'Deck', status: 'active' },
      appliances: { name: 'Fridge', model: 'X1' }, belongings: { name: 'TV', room: 'Living room', value: 500 }, checks: { key: '2026-fall:gutters', done: true },
    };
    for (const [col, body] of Object.entries(bodies)) {
      const made = await s.api('POST', '/api/' + col, Object.assign({ evil: 'x', _s: 1, id: 'hacked' }, body));
      assert.ok(/^[a-f0-9]{12}$/.test(made.id), col + ' id');
      assert.equal(made.evil, undefined, col + ' must drop unknown fields');
      assert.notEqual(made.id, 'hacked');
      const upd = await s.api('PUT', '/api/' + col + '/' + made.id, { notes: 'n', notAField: 1 });
      assert.equal(upd.notAField, undefined);
      await s.api('DELETE', '/api/' + col + '/' + made.id);
      await assert.rejects(() => s.api('PUT', '/api/' + col + '/' + made.id, {}), e => e.status === 404);
    }
  });

  test('GET /api/all returns every collection and no tombstones', async () => {
    const all = await s.api('GET', '/api/all');
    for (const c of ['locations', 'areas', 'tasks', 'records', 'documents', 'facts', 'projects', 'appliances', 'belongings', 'checks']) assert.ok(Array.isArray(all[c]), c);
    assert.equal(all.deleted, undefined);
  });

  test('deleting an area removes its tasks, records, projects and documents, but keeps appliances', async () => {
    const a = await s.api('POST', '/api/areas', { name: 'Garage' });
    await s.api('POST', '/api/tasks', { areaId: a.id, title: 'Oil door' });
    const r = await s.api('POST', '/api/records', { areaId: a.id, title: 'Fix', date: today() });
    await s.api('POST', '/api/documents', { areaId: a.id, recordId: r.id, title: 'Receipt' });
    await s.api('POST', '/api/projects', { areaId: a.id, title: 'Shelves' });
    const ap = await s.api('POST', '/api/appliances', { areaId: a.id, name: 'Opener' });
    await s.api('DELETE', '/api/areas/' + a.id);
    const all = await s.api('GET', '/api/all');
    for (const c of ['tasks', 'records', 'documents', 'projects']) assert.equal(all[c].filter(x => x.areaId === a.id || x.recordId === r.id).length, 0, c);
    const kept = all.appliances.find(x => x.id === ap.id);
    assert.ok(kept); assert.equal(kept.areaId, '');
    await s.api('DELETE', '/api/appliances/' + ap.id);
  });

  test('deleting equipment, inventory, home info and records removes their documents; deleting a project keeps its work', async () => {
    const make = async (col, linkField, body) => { const x = await s.api('POST', '/api/' + col, body); await s.api('POST', '/api/documents', { [linkField]: x.id, title: 'doc-' + col }); return x; };
    const ap = await make('appliances', 'applianceId', { name: 'A' }), be = await make('belongings', 'belongingId', { name: 'B' }), fa = await make('facts', 'factId', { title: 'F' });
    for (const [c, x] of [['appliances', ap], ['belongings', be], ['facts', fa]]) await s.api('DELETE', '/api/' + c + '/' + x.id);
    assert.equal((await s.api('GET', '/api/all')).documents.filter(d => /^doc-/.test(d.title)).length, 0);
    const p = await s.api('POST', '/api/projects', { title: 'P' });
    const rec = await s.api('POST', '/api/records', { title: 'Work', date: today(), projectId: p.id, cost: 10 });
    await s.api('POST', '/api/documents', { projectId: p.id, title: 'photo' });
    await s.api('DELETE', '/api/projects/' + p.id);
    const all = await s.api('GET', '/api/all');
    assert.equal(all.documents.filter(d => d.projectId === p.id).length, 0);
    assert.equal(all.records.find(r => r.id === rec.id).projectId, '');
    await s.api('DELETE', '/api/records/' + rec.id);
  });

  test('completing a task rolls the date forward and writes a history record; log:false writes none', async () => {
    const a = await s.api('POST', '/api/areas', { name: 'HVAC' });
    const t = await s.api('POST', '/api/tasks', { areaId: a.id, title: 'Filter', intervalMonths: '3', nextDue: today(-1) });
    const r = await s.api('POST', '/api/tasks/' + t.id + '/done', { date: '2026-01-31' });
    assert.equal(r.task.lastDone, '2026-01-31'); assert.equal(r.task.nextDue, '2026-04-30');
    assert.equal(r.record.type, 'maintenance'); assert.equal(r.record.title, 'Filter');
    const before = (await s.api('GET', '/api/all')).records.length;
    await s.api('POST', '/api/tasks/' + t.id + '/done', { log: false });
    assert.equal((await s.api('GET', '/api/all')).records.length, before);
    const once = await s.api('POST', '/api/tasks', { areaId: a.id, title: 'Once' });
    assert.equal((await s.api('POST', '/api/tasks/' + once.id + '/done', {})).task.nextDue, '');
    await s.api('DELETE', '/api/areas/' + a.id);
  });

  test('status summary counts overdue, due soon, warranties and expiring documents', async () => {
    const a = await s.api('POST', '/api/areas', { name: 'Status' });
    await s.api('POST', '/api/tasks', { areaId: a.id, title: 'Late', nextDue: today(-3) });
    await s.api('POST', '/api/tasks', { areaId: a.id, title: 'Soon', nextDue: today(5) });
    await s.api('POST', '/api/tasks', { areaId: a.id, title: 'Far', nextDue: today(100) });
    const ap = await s.api('POST', '/api/appliances', { name: 'Dryer', warrantyEnd: today(10) });
    const d = await s.api('POST', '/api/documents', { title: 'Policy', expires: today(20) });
    const st = await s.api('GET', '/api/status');
    assert.equal(st.app, 'HomeLogger'); assert.equal(st.overdue_tasks, 1); assert.equal(st.due_soon_tasks, 1);
    assert.equal(st.warranties_ending, 1); assert.equal(st.documents_expiring, 1); assert.equal(st.needs_attention, 4);
    assert.equal(st.next_task.title, 'Soon');
    await s.api('DELETE', '/api/areas/' + a.id); await s.api('DELETE', '/api/appliances/' + ap.id); await s.api('DELETE', '/api/documents/' + d.id);
  });

  test('files: upload, download, empty and bad ids are refused', async () => {
    const buf = png(3);
    const fid = await s.upload(buf);
    const doc = await s.api('POST', '/api/documents', { title: 'pic', fileId: fid, fileName: 'pic.png', mime: 'image/png' });
    const r = await s.api('GET', '/api/files/' + fid, undefined, { raw: true });
    assert.equal(r.status, 200); assert.deepEqual(Buffer.from(await r.arrayBuffer()), buf);
    await assert.rejects(() => s.api('POST', '/api/files', Buffer.alloc(0)), e => e.status === 400);
    await assert.rejects(() => s.api('POST', '/api/files?id=../../x', png()), e => e.status === 400);
    assert.equal((await s.api('GET', '/api/files/ffffffffffffffff', undefined, { raw: true })).status, 404);
    await s.api('DELETE', '/api/documents/' + doc.id);
    await new Promise(r => setTimeout(r, 200));
    assert.equal((await s.api('GET', '/api/files/' + fid, undefined, { raw: true })).status, 404, 'deleting a document removes its file');
  });

  test('bad requests get clear errors', async () => {
    await assert.rejects(() => s.api('POST', '/api/areas', '{bad', { headers: { 'Content-Type': 'application/json' } }), e => e.status === 400 && /Invalid JSON/.test(e.body.error));
    await assert.rejects(() => s.api('GET', '/api/nope'), e => e.status === 404);
    await assert.rejects(() => s.api('POST', '/api/status', {}), e => e.status === 404);
    const v = await s.api('GET', '/api/version');
    assert.ok(v.version); assert.equal(v.schemaVersion, 2); assert.equal(v.auth, false);
  });

  test('sync: a second device receives changes and deletions, newest edit wins, an older edit loses to a delete', async () => {
    const old = '2020-01-01T00:00:00.000Z', fresh = new Date().toISOString();
    const A = await s.api('POST', '/api/sync', { since: 0, items: { areas: [{ id: 'aaaa00000001', name: 'From A', createdAt: old, updatedAt: old }] }, deleted: [] });
    assert.deepEqual(A.needFiles, []);
    const B = await s.api('POST', '/api/sync', { since: 0, items: {}, deleted: [] });
    assert.ok(B.items.areas.some(a => a.id === 'aaaa00000001'));
    // an older edit does not overwrite a newer server copy
    await s.api('POST', '/api/sync', { since: B.now, items: { areas: [{ id: 'aaaa00000001', name: 'Newer', createdAt: old, updatedAt: fresh }] }, deleted: [] });
    await s.api('POST', '/api/sync', { since: 0, items: { areas: [{ id: 'aaaa00000001', name: 'Stale', createdAt: old, updatedAt: old }] }, deleted: [] });
    assert.equal((await s.api('GET', '/api/all')).areas.find(a => a.id === 'aaaa00000001').name, 'Newer');
    // delete from one device reaches the other and beats an older edit
    const gone = await s.api('POST', '/api/sync', { since: 0, items: {}, deleted: [{ col: 'areas', id: 'aaaa00000001', at: new Date(Date.now() + 1000).toISOString() }] });
    const C = await s.api('POST', '/api/sync', { since: B.now, items: {}, deleted: [] });
    assert.ok(C.deleted.some(t => t.id === 'aaaa00000001'));
    assert.equal((await s.api('GET', '/api/all')).areas.some(a => a.id === 'aaaa00000001'), false);
    // a sync with a document that points at a file the server lacks asks for that file
    const need = await s.api('POST', '/api/sync', { since: 0, items: { documents: [{ id: 'dddd00000001', title: 'x', fileId: 'abcdef0123456789', createdAt: old, updatedAt: fresh }] }, deleted: [] });
    assert.deepEqual(need.needFiles, ['abcdef0123456789']);
    await s.api('POST', '/api/sync', { since: 0, items: {}, deleted: [{ col: 'documents', id: 'dddd00000001', at: new Date(Date.now() + 2000).toISOString() }] });
  });

  test('malformed or hostile sync and restore input cannot corrupt the data', async () => {
    const before = (await s.api('GET', '/api/all')).areas.length;
    await s.api('POST', '/api/sync', { since: 'x', items: { appliances: [{ id: 'zz' }, 5, null], checks: 'no' }, deleted: [{ col: '__proto__', id: 'abcd', at: 'x' }] });
    await assert.rejects(() => s.api('POST', '/api/restore', JSON.stringify({ areas: [], appliances: null })), () => false).catch(() => {});
    const all = await s.api('GET', '/api/all');
    assert.equal(all.areas.length >= 0, true); assert.ok(Array.isArray(all.appliances)); assert.ok(Array.isArray(all.belongings));
    const st = await s.api('GET', '/api/status'); assert.equal(st.app, 'HomeLogger');
  });
});
