import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadRuntimeConfig } from '../src/runtime-config.mjs';
import { createServer } from '../src/server.mjs';
import { ArenaStore } from '../src/store.mjs';

const scratch = path.join('F:', 'CodexArtifacts', 'work', 'llm-arena', '.runtime-config-test');

test('runtime config loads providers with a tenant and environment-backed secret reference', async t => {
  await mkdir(scratch, { recursive: true });
  const configPath = path.join(scratch, 'arena.config.json');
  await writeFile(configPath, JSON.stringify({ port: 3100, defaultTenantId: 'workspace-a', providers: [{ id: 'vendor', baseUrl: 'https://example.invalid/v1', apiKeyEnv: 'TEST_ARENA_KEY', model: 'model-a' }] }));
  const previous = { ARENA_PORT: process.env.ARENA_PORT, ARENA_DEFAULT_TENANT: process.env.ARENA_DEFAULT_TENANT };
  process.env.ARENA_PORT = '3200';
  delete process.env.ARENA_DEFAULT_TENANT;
  t.after(async () => {
    if (previous.ARENA_PORT === undefined) delete process.env.ARENA_PORT; else process.env.ARENA_PORT = previous.ARENA_PORT;
    if (previous.ARENA_DEFAULT_TENANT === undefined) delete process.env.ARENA_DEFAULT_TENANT; else process.env.ARENA_DEFAULT_TENANT = previous.ARENA_DEFAULT_TENANT;
    await rm(scratch, { recursive: true, force: true });
  });
  const config = await loadRuntimeConfig(configPath);
  assert.equal(config.port, 3200);
  assert.equal(config.providers[0].tenantId, 'workspace-a');
  assert.deepEqual(config.providers[0].secretRef, { type: 'env', name: 'TEST_ARENA_KEY' });
});

test('runtime config treats a missing file as an empty configuration', async () => {
  const config = await loadRuntimeConfig(path.join(scratch, 'missing.json'));
  assert.deepEqual(config.providers, []);
  assert.equal(config.defaultTenantId, 'default');
});

test('server uses configured default tenant when the browser omits a tenant header', async t => {
  const server = createServer({ config: { adminToken: 'runtime-test-token', defaultTenantId: 'workspace-a', providers: [{ id: 'vendor', name: 'Vendor', baseUrl: 'https://example.invalid/v1', model: 'model-a', tenantId: 'workspace-a' }] } });
  t.after(() => server.close());
  await new Promise(resolve => server.listen(0, resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/providers`, { headers: { authorization: 'Bearer runtime-test-token' } });
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.tenantId, 'workspace-a');
  assert.equal(payload.providers[0].id, 'vendor');
});

test('registered providers survive a server restart through the store', async t => {
  await mkdir(scratch, { recursive: true });
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const filePath = path.join(scratch, 'providers.json');
  const store = await new ArenaStore({ filePath }).init();
  const config = { adminToken: 'provider-persist-token', defaultTenantId: 'workspace-a' };
  const first = createServer({ store, config });
  await new Promise(resolve => first.listen(0, resolve));
  const base = `http://127.0.0.1:${first.address().port}`;
  const headers = { authorization: 'Bearer provider-persist-token', 'x-tenant-id': 'workspace-a', 'content-type': 'application/json' };
  let response = await fetch(`${base}/api/admin/providers`, { method: 'POST', headers, body: JSON.stringify({ id: 'persisted', name: 'Persisted provider', baseUrl: 'https://example.invalid/v1', model: 'model-a', secretRef: { type: 'env', name: 'PERSISTED_KEY' } }) });
  assert.equal(response.status, 201);
  await new Promise(resolve => first.close(resolve));
  const second = createServer({ store, config });
  await new Promise(resolve => second.listen(0, resolve));
  response = await fetch(`http://127.0.0.1:${second.address().port}/api/admin/providers`, { headers });
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.providers.find(item => item.id === 'persisted').model, 'model-a');
  await new Promise(resolve => second.close(resolve));
});
