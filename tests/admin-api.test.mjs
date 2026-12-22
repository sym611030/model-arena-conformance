import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.mjs';

function harness() {
  const runs = new Map();
  const store = {
    async init() {},
    catalog: async () => [{ id: 'm1', provider: 'acme', model: 'chat', tenantId: 't1' }],
    exportState: () => ({ runs: [...runs.values()], feedbackReviews: [] }),
    getRun: id => runs.get(id),
    updateRun: async (id, patch) => { const run = { ...runs.get(id), ...patch }; runs.set(id, run); return run; }
  };
  const runner = {
    async start(spec) { const run = { id: spec.id || `run-${runs.size + 1}`, status: 'pending', model: spec.model || 'chat', metadata: spec.metadata || {} }; runs.set(run.id, run); return run; },
    async get(id) { return runs.get(id); },
    async cancel(id) { const run = await this.get(id); if (run) run.status = 'cancelled'; return run; }
  };
  const server = createServer({ store, runner, config: { adminToken: 'admin-token', providers: [{ id: 'acme', model: 'chat', tenantId: 't1' }] } });
  return { server, runs };
}

test('admin API scopes discovery and evaluation lifecycle by tenant', async () => {
  const { server, runs } = harness(); await new Promise(resolve => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`; const headers = { authorization: 'Bearer admin-token', 'x-tenant-id': 't1' };
  let response = await fetch(`${base}/api/admin/providers`, { headers }); assert.equal(response.status, 200); assert.equal((await response.json()).providers[0].id, 'acme');
  response = await fetch(`${base}/api/admin/evaluations`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'chat', manifest: { id: 'smoke', version: '1', tasks: [{ prompt: 'hi' }] } }) });
  assert.equal(response.status, 202); const created = await response.json(); assert.equal(runs.get(created.id).metadata.tenantId, 't1');
  response = await fetch(`${base}/api/admin/evaluations/${created.id}/pause`, { method: 'POST', headers, body: '{}' }); assert.equal(response.status, 200); assert.equal((await response.json()).metadata.paused, true);
  response = await fetch(`${base}/api/admin/evaluations/${created.id}`, { headers }); assert.equal(response.status, 200);
  response = await fetch(`${base}/api/admin/evaluations`, { headers: { authorization: 'Bearer admin-token', 'x-tenant-id': 'other' } }); assert.equal(response.status, 200); assert.equal((await response.json()).evaluations.length, 0);
  await new Promise(resolve => server.close(resolve));
});

test('feedback and publication admin endpoints persist tenant records', async () => {
  const { server } = harness(); await new Promise(resolve => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`; const headers = { authorization: 'Bearer admin-token', 'x-tenant-id': 't1', 'content-type': 'application/json' };
  let response = await fetch(`${base}/api/admin/feedback/reviews`, { method: 'POST', headers, body: JSON.stringify({ agree: true }) }); assert.equal(response.status, 201);
  response = await fetch(`${base}/api/admin/feedback/agreement`, { headers }); assert.equal((await response.json()).rate, 1);
  response = await fetch(`${base}/api/admin/publications/eval-1`, { method: 'POST', headers, body: JSON.stringify({ title: '公开评测' }) }); assert.equal(response.status, 200); assert.equal((await response.json()).status, 'published');
  response = await fetch(`${base}/api/admin/publications/eval-1/retract`, { method: 'POST', headers, body: '{}' }); assert.equal((await response.json()).status, 'retracted');
  await new Promise(resolve => server.close(resolve));
});
