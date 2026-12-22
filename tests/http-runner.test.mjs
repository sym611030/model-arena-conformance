import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenAICompatibleProvider } from '../src/provider.mjs';
import { validateManifest } from '../src/manifests.mjs';

test('provider sends OpenAI compatible request', async () => {
  let seen;
  const p = new OpenAICompatibleProvider({ baseUrl: 'https://example.test/', apiKey: 'secret', model: 'm', fetchImpl: async (url, opts) => { seen = { url, opts }; return new Response(JSON.stringify({ id: 'x', choices: [{ message: { content: 'ok' } }], usage: { total_tokens: 1 } }), { status: 200 }); } });
  const out = await p.complete({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(out.content, 'ok'); assert.equal(seen.url, 'https://example.test/chat/completions'); assert.equal(seen.opts.headers.authorization, 'Bearer secret');
});
test('manifest validates and hashes tasks', () => { const m = validateManifest({ id: 'smoke', version: '1', tasks: [{ prompt: 'hi' }] }); assert.equal(m.tasks[0].id, 'task-1'); assert.equal(m.hash.length, 64); });
