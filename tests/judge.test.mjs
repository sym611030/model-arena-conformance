import test from 'node:test';
import assert from 'node:assert/strict';
import { createJudge, JUDGE_VERSION, validateJudgeResult } from '../src/judge.mjs';

function providerFrom(responses) {
  const calls = [];
  return {
    calls,
    complete: async request => {
      calls.push(request);
      const content = responses.shift();
      return { id: `judge-${calls.length}`, model: 'judge-test', content };
    }
  };
}

test('pointwise judge uses injected provider, fixed temperature and strict JSON', async () => {
  const provider = providerFrom(['{"score":0.75,"rationale":"meets the rubric","confidence":0.9}']);
  const result = await createJudge({ provider, model: 'judge-test' }).pointwise({ prompt: 'Answer 2+2', answer: '4' });
  assert.equal(result.score, 0.75);
  assert.equal(result.judgeModel, 'judge-test');
  assert.equal(result.judgeVersion, JUDGE_VERSION);
  assert.equal(result.needs_review, false);
  assert.equal(provider.calls[0].temperature, 0);
  assert.deepEqual(provider.calls[0].response_format, { type: 'json_object' });
  assert.equal(provider.calls[0].messages.length, 2);
});

test('pairwise judge re-evaluates with swapped positions and maps winner back', async () => {
  const provider = providerFrom([
    '{"winner":"left","rationale":"clearer"}',
    '{"winner":"right","rationale":"same answer after swap"}'
  ]);
  const result = await createJudge({ provider, model: 'judge-test', version: 'judge-2026-01' }).pairwise({ task: 'Explain', left: 'A', right: 'B' });
  assert.equal(result.winner, 'left');
  assert.equal(result.needs_review, false);
  assert.equal(result.judge.version, 'judge-2026-01');
  assert.equal(provider.calls.length, 2);
  const firstPayload = JSON.parse(provider.calls[0].messages[1].content);
  const secondPayload = JSON.parse(provider.calls[1].messages[1].content);
  assert.equal(firstPayload.left, 'A');
  assert.equal(firstPayload.right, 'B');
  assert.equal(secondPayload.left, 'B');
  assert.equal(secondPayload.right, 'A');
});

test('pairwise disagreement is returned for review', async () => {
  const provider = providerFrom(['{"winner":"left","rationale":"first"}', '{"winner":"left","rationale":"reversed"}']);
  const result = await createJudge({ provider }).pairwise({ left: 'A', right: 'B' });
  assert.equal(result.winner, 'tie');
  assert.equal(result.needs_review, true);
});

test('pairwise accepts the arena A/B winner aliases', async () => {
  const provider = providerFrom(['{"winner":"A","rationale":"first"}', '{"winner":"B","rationale":"same after swap"}']);
  const result = await createJudge({ provider }).pairwise({ left: 'A answer', right: 'B answer' });
  assert.equal(result.winner, 'left');
  assert.equal(result.needs_review, false);
});

test('judge rejects markdown, malformed JSON and unknown fields', async () => {
  for (const response of ['```json\n{"score":1,"rationale":"ok"}\n```', '{"score":1}', '{"score":1,"rationale":"ok","extra":true}']) {
    const provider = providerFrom([response]);
    await assert.rejects(() => createJudge({ provider }).pointwise({ answer: 'x' }), /judge response/);
  }
  assert.throws(() => validateJudgeResult({ winner: 'left', rationale: 'ok' }, 'pointwise'), /unknown fields|score/);
});
