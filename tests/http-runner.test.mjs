import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenAICompatibleProvider } from '../src/provider.mjs';
import { validateManifest } from '../src/manifests.mjs';
import { createServer } from '../src/server.mjs';
import { ArenaStore } from '../src/store.mjs';
import { createRunner } from '../src/runner.mjs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('provider sends OpenAI compatible request', async () => {
  let seen;
  const p = new OpenAICompatibleProvider({ baseUrl: 'https://example.test/', apiKey: 'secret', model: 'm', fetchImpl: async (url, opts) => { seen = { url, opts }; return new Response(JSON.stringify({ id: 'x', choices: [{ message: { content: 'ok' } }], usage: { total_tokens: 1 } }), { status: 200 }); } });
  const out = await p.complete({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(out.content, 'ok'); assert.equal(seen.url, 'https://example.test/chat/completions'); assert.equal(seen.opts.headers.authorization, 'Bearer secret');
});
test('manifest validates and hashes tasks', () => { const m = validateManifest({ id: 'smoke', version: '1', tasks: [{ prompt: 'hi' }] }); assert.equal(m.tasks[0].id, 'task-1'); assert.equal(m.hash.length, 64); });

test('server serves health, catalog, leaderboard and index routes', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arena-'));
  const store = await new ArenaStore({ filePath: path.join(dir, 'store.json') }).init();
  const server = createServer({ store }); await new Promise(resolve => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${base}/health`)).status, 200);
  assert.equal((await fetch(`${base}/api/catalog`)).status, 200);
  assert.equal((await fetch(`${base}/api/leaderboards`)).status, 200);
  assert.equal((await fetch(`${base}/index.html`)).status, 200);
  const preview = await fetch(`${base}/conformance-preview.html`);
  assert.equal(preview.status, 200);
  assert.match(await preview.text(), /href="\.\.\/prototype\/index\.html"/);
  await new Promise(resolve => server.close(resolve));
});

test('runner persists versioned run with ArenaStore', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arena-'));
  const store = await new ArenaStore({ filePath: path.join(dir, 'store.json') }).init();
  const runner = createRunner({ store, providerFactory: () => ({ complete: async () => ({ content: 'ok', usage: { total_tokens: 1 }, id: 'x' }) }) });
  const run = await runner.start({ manifest: { id: 'smoke', version: '1', tasks: [{ id: 't1', prompt: 'hi' }] }, model: 'm' });
  assert.equal(run.suiteId, 'smoke'); assert.equal(store.getRun(run.id).suiteId, 'smoke');
});

test('concurrent idempotent starts return one run', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arena-'));
  const store = await new ArenaStore({ filePath: path.join(dir, 'store.json') }).init();
  const runner = createRunner({ store, providerFactory: () => ({ complete: async () => ({ content: 'ok', usage: { total_tokens: 1 }, id: 'x' }) }) });
  const spec = { manifest: { id: 'smoke', version: '1', tasks: [{ id: 't1', prompt: 'hi' }] }, model: 'm', idempotencyKey: 'same' };
  const [a, b] = await Promise.all([runner.start(spec), runner.start(spec)]);
  assert.equal(a.id, b.id);
});

