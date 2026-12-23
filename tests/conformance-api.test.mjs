import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.mjs';

test('admin conformance API starts paired runs and returns a comparison summary', async t => {
  const calls = [];
  const run = {
    id: 'pair-1',
    status: 'completed',
    protocolMatch: true,
    metadata: { tenantId: 't1' },
    results: [
      { taskId: 'q1', status: 'completed', official: { status: 'completed', grade: { score: 1 } }, vendor: { status: 'completed', grade: { score: 0.8 } } }
    ]
  };
  const conformanceRunner = {
    async start(spec) { calls.push(spec); return run; },
    async get(id) { return id === run.id ? run : null; }
  };
  const server = createServer({ config: { adminToken: 'admin-token', conformanceRunner } });
  t.after(() => server.close());
  await new Promise(resolve => server.listen(0, resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const headers = { authorization: 'Bearer admin-token', 'x-tenant-id': 't1', 'content-type': 'application/json' };
  let response = await fetch(base + '/api/admin/conformance', {
    method: 'POST',
    headers,
    body: JSON.stringify({ manifest: { id: 'smoke', version: '1', tasks: [{ id: 'q1', prompt: 'hi' }] }, protocol: { benchmarkId: 'smoke' }, official: { model: 'official' }, vendor: { model: 'vendor' } })
  });
  assert.equal(response.status, 202);
  assert.equal(calls[0].metadata.tenantId, 't1');
  response = await fetch(base + '/api/admin/conformance/pair-1', { headers });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.comparison.vendorScore, 0.8);
  assert.ok(Math.abs(payload.comparison.absoluteDelta + 0.2) < 1e-12);
  assert.equal(payload.comparison.releaseStatus, 'failed');
});
