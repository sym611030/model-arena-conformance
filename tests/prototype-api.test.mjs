import test from 'node:test';
import assert from 'node:assert/strict';
import { createConformanceApi, readApiConfig } from '../prototype/api.js';

test('prototype API config strips temporary credentials from the address bar', () => {
  let replaced;
  const location = {
    href: 'https://console.test/prototype/?api_base=https%3A%2F%2Farena.test&admin_token=secret&tenant_id=t1',
    search: '?api_base=https%3A%2F%2Farena.test&admin_token=secret&tenant_id=t1',
    history: { replaceState(_state, _title, value) { replaced = value; } }
  };
  const config = readApiConfig(location);
  assert.equal(config.base, 'https://arena.test');
  assert.equal(config.token, 'secret');
  assert.equal(config.tenant, 't1');
  assert.equal(replaced, '/prototype/');
});

test('prototype API sends bearer and tenant headers while keeping token out of URLs', async () => {
  let request;
  const api = createConformanceApi({
    base: 'https://arena.test', token: 'sensitive-token', tenant: 'tenant-a',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200, json: async () => ({ id: 'run-1', status: 'pending' }) };
    }
  });
  const result = await api.start({ manifest: { id: 'smoke' } });
  assert.equal(result.id, 'run-1');
  assert.match(request.url, /tenant_id=tenant-a/);
  assert.doesNotMatch(request.url, /sensitive-token/);
  assert.equal(request.options.headers.get('Authorization'), 'Bearer sensitive-token');
  assert.equal(request.options.headers.get('X-Tenant-Id'), 'tenant-a');
});

test('prototype API lists configured benchmarks', async () => {
  const api = createConformanceApi({
    base: 'https://arena.test', token: 'token', tenant: 'tenant-a',
    fetchImpl: async url => ({ ok: true, status: 200, json: async () => ({ benchmarks: [{ id: 'benchmark-smoke', version: '1.0.0' }] }) })
  });
  const result = await api.listBenchmarks();
  assert.equal(result.benchmarks[0].id, 'benchmark-smoke');
});

test('prototype API defaults to the current origin for an http page', () => {
  const config = readApiConfig({ protocol: 'http:', origin: 'http://127.0.0.1:4174', href: 'http://127.0.0.1:4174/index.html', search: '' });
  assert.equal(config.enabled, false);
  assert.equal(config.base, 'http://127.0.0.1:4174');
  assert.equal(config.tenant, 'default');
  assert.equal(config.sameOrigin, true);
});
