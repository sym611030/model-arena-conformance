import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { BenchmarkRegistry } from '../src/benchmark-registry.mjs';
import { ProviderRegistry, normalizeModels } from '../src/provider-registry.mjs';

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), headers: { get: () => null } };
}

test('provider registry scopes tenants and preflights models plus minimal chat without exposing secrets', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('/models') ? response({ data: [{ id: 'chat-model', object: 'model' }, 'second-model'] }) : response({ id: 'chatcmpl-1', choices: [{ message: { role: 'assistant', content: 'OK' } }] });
  };
  const registry = new ProviderRegistry({ fetchImpl, secretResolver: ref => ref === 'secret://one' ? 'super-secret-key' : undefined });
  registry.register({ tenantId: 'tenant-a', id: 'provider-a', baseUrl: 'https://provider.test/', model: 'chat-model', secretRef: 'secret://one', apiKey: 'raw-key' });
  registry.register({ tenantId: 'tenant-b', id: 'provider-b', baseUrl: 'https://other.test', model: 'chat-model' });
  assert.equal(registry.list('tenant-a').length, 1);
  assert.equal(registry.list('tenant-a')[0].apiKey, undefined);
  const result = await registry.preflight('tenant-a', 'provider-a');
  assert.equal(result.ok, true);
  assert.equal(result.modelAvailable, true);
  assert.equal(result.chat.ok, true);
  assert.equal(JSON.stringify(result).includes('super-secret'), false);
  assert.match(calls[1].options.headers.authorization, /^Bearer super-secret-key$/);
  assert.deepEqual(normalizeModels({ data: [{ id: 'chat-model' }, { id: 'chat-model' }, { name: 'named' }] }).map(item => item.id), ['chat-model', 'named']);
});

test('benchmark registry verifies cached dataset hashes and creates deterministic task snapshots', async () => {
  const cacheDir = await fs.mkdtemp(path.join('F:/CodexArtifacts/work/llm-arena', '.registry-cache-'));
  try {
    const registry = new BenchmarkRegistry({ cacheDir, baseDir: process.cwd(), fetchImpl: async () => response({}) });
    const content = `${JSON.stringify({ id: 'q1', question: 'What is 2+2?' })}\n`;
    const expected = crypto.createHash('sha256').update(content).digest('hex');
    const cached = await registry.cacheDataset('gsm8k', { content, sha256: expected });
    assert.equal(cached.sha256, expected);
    assert.equal((await fs.readFile(cached.path, 'utf8')), content);
    await assert.rejects(() => registry.cacheDataset('gsm8k', { content, sha256: '0'.repeat(64) }), /SHA-256 mismatch/);
    const snapshot = await registry.createTaskSnapshot('benchmark-smoke');
    assert.equal(snapshot.suiteId, 'benchmark-smoke');
    assert.equal(snapshot.taskCount, 3);
    assert.equal(snapshot.hash, (await registry.createTaskSnapshot('benchmark-smoke')).hash);
    assert.ok(registry.list().some(item => item.id === 'livebench'));
  } finally {
    await fs.rm(cacheDir, { recursive: true, force: true });
  }
});
