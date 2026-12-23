import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ArenaStore } from '../src/store.mjs';
import { ConformanceRunner, protocolHash } from '../src/conformance-runner.mjs';

const manifest = {
  id: 'paired-smoke', version: '1', tasks: [
    { id: 't1', prompt: 'one' },
    { id: 't2', messages: [{ role: 'user', content: 'two' }] }
  ]
};
const protocol = { benchmarkId: 'paired-smoke', benchmarkVersion: '1', promptTemplate: 'locked', sampling: { temperature: 0, seed: 4 }, graderVersion: 'g1' };

async function store() {
  return new ArenaStore({ filePath: join(await mkdtemp(join(tmpdir(), 'conformance-runner-')), 'arena.json') }).init();
}

test('conformance runner executes paired sides with one protocol and persists evidence', async () => {
  const arena = await store();
  const calls = [];
  const runner = new ConformanceRunner({
    store: arena,
    providerFactory: config => ({
      complete: async request => {
        calls.push({ side: config.side, request });
        return { id: `${config.side}-request`, model: `${config.side}-returned`, content: config.side === 'official' ? 'A' : 'B', usage: { totalTokens: 2 }, finish_reason: 'stop', raw: { provider: config.side } };
      }
    }),
    grader: async ({ side, completion }) => ({ passed: side === 'official', score: side === 'official' ? 1 : 0, answer: completion.content })
  });
  const run = await runner.run({ manifest, protocol, official: { model: 'official-model' }, vendor: { model: 'vendor-model' } });
  assert.equal(run.status, 'completed');
  assert.equal(run.protocolHash, protocolHash(protocol));
  assert.equal(run.protocolMatch, true);
  assert.equal(run.results.length, 2);
  assert.deepEqual(calls.map(call => call.side), ['official', 'vendor', 'official', 'vendor']);
  assert.deepEqual(calls[0].request.messages, calls[1].request.messages);
  assert.equal(calls[0].request.seed, 4);
  const records = arena.listResultsByRun(run.id);
  assert.equal(records.length, 4);
  assert.deepEqual(records.map(record => record.metadata.side).sort(), ['official', 'official', 'vendor', 'vendor']);
  assert.ok(records.every(record => record.metadata.pairedRunId === run.id));
  assert.ok(records.every(record => /^[a-f0-9]{64}$/.test(record.metadata.requestHash)));
  assert.equal(arena.listTasksByRun(run.id).length, 4);
});

test('protocol mismatch is persisted as an explicit failure without endpoint calls', async () => {
  const arena = await store();
  let calls = 0;
  const runner = new ConformanceRunner({ store: arena, providerFactory: () => { calls += 1; return { complete: async () => ({ content: 'x', usage: { totalTokens: 1 } }) }; } });
  const run = await runner.run({ manifest, protocol: { ...protocol, protocolHash: 'bad-hash' }, official: { model: 'o' }, vendor: { model: 'v' } });
  assert.equal(run.status, 'failed');
  assert.equal(run.failure.code, 'PROTOCOL_MISMATCH');
  assert.equal(run.failureState, 'protocol_mismatch');
  assert.equal(run.metadata.protocolCheck.match, false);
  assert.equal(calls, 0);
  assert.equal(arena.getRun(run.id).metadata.failureState, 'protocol_mismatch');
});

test('protocol identity includes response-format controls', () => {
  assert.notEqual(protocolHash({ ...protocol, responseFormat: { type: 'json_object' } }), protocolHash({ ...protocol, responseFormat: { type: 'text' } }));
});

test('failed side can resume while completed side evidence is retained', async () => {
  const arena = await store();
  let vendorCalls = 0;
  const runner = new ConformanceRunner({
    store: arena,
    providerFactory: config => ({ complete: async () => {
      if (config.side === 'vendor' && vendorCalls++ === 0) throw Object.assign(new Error('temporary outage'), { code: 'HTTP_503' });
      return { id: config.side, content: 'ok', usage: { totalTokens: 1 } };
    } })
  });
  const first = await runner.run({ manifest, protocol, official: { model: 'o' }, vendor: { model: 'v' } });
  assert.equal(first.status, 'failed');
  assert.equal(first.results[0].official.status, 'completed');
  assert.equal(first.results[0].vendor.status, 'failed');
  const beforeResume = arena.listResultsByRun(first.id).length;
  const second = await runner.resume(first.id, { manifest, protocol, official: { model: 'o' }, vendor: { model: 'v' } });
  assert.equal(second.status, 'completed');
  assert.equal(second.results[0].official.status, 'completed');
  assert.equal(second.results[0].vendor.status, 'completed');
  assert.equal(arena.listResultsByRun(first.id).length, beforeResume + 1);
  assert.equal(vendorCalls, 3);
});
