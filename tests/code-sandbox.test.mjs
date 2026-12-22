import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAX_OUTPUT_BYTES,
  DEFAULT_TIMEOUT_MS,
  createCodeSandboxGrader,
  gradeCodeSandbox,
  normalizeSandboxResult
} from '../src/code-sandbox.mjs';

test('code sandbox defaults to a non-executing unavailable dry-run', async () => {
  const result = await gradeCodeSandbox('process.exit(1)', { id: 'humaneval-1' });
  assert.equal(result.available, false);
  assert.equal(result.status, 'unavailable');
  assert.equal(result.passed, false);
});

test('injected runner receives limits and normalized test results', async () => {
  let request;
  const result = await gradeCodeSandbox('def add(a, b): return a + b', { id: 'mbpp-1' }, {
    timeoutMs: 123,
    maxOutputBytes: 5,
    sandboxRunner: async (value) => {
      request = value;
      return { tests: [{ name: 'example', passed: true, stdout: '0123456789' }], stdout: 'abcdefgh' };
    }
  });
  assert.equal(request.timeoutMs, 123);
  assert.equal(request.maxOutputBytes, 5);
  assert.equal(result.available, true);
  assert.equal(result.status, 'passed');
  assert.equal(result.passed, true);
  assert.equal(result.tests[0].stdout, '01234');
  assert.equal(result.outputTruncated, undefined);
  assert.equal(result.details.outputTruncated, true);
});

test('runner timeout is a real failure and aborts its signal', async () => {
  let aborted = false;
  const result = await gradeCodeSandbox('slow()', {
    id: 'humaneval-timeout'
  }, {
    timeoutMs: 10,
    sandboxRunner: ({ signal }) => new Promise((resolve) => {
      signal.addEventListener('abort', () => { aborted = true; });
      setTimeout(() => resolve({ passed: true }), 100);
    })
  });
  assert.equal(aborted, true);
  assert.equal(result.available, true);
  assert.equal(result.status, 'timeout');
  assert.equal(result.passed, false);
});

test('unavailable adapter output stays distinct from execution failure', async () => {
  const unavailable = await gradeCodeSandbox('code', {}, { sandboxRunner: async () => ({ available: false, status: 'unavailable', reason: 'worker offline' }) });
  const failed = await gradeCodeSandbox('code', {}, { sandboxRunner: async () => { throw new Error('assertion failed'); } });
  assert.deepEqual([unavailable.available, unavailable.status], [false, 'unavailable']);
  assert.deepEqual([failed.available, failed.status], [true, 'failed']);
});

test('normalizer handles boolean results and exposes stable defaults', () => {
  assert.equal(normalizeSandboxResult(true).score, 1);
  assert.equal(normalizeSandboxResult(false).status, 'failed');
  assert.equal(DEFAULT_TIMEOUT_MS > 0, true);
  assert.equal(DEFAULT_MAX_OUTPUT_BYTES > 0, true);
  const grader = createCodeSandboxGrader({ sandboxRunner: async ({ code }) => code.includes('return') });
  return grader({ task: { id: 'x' }, completion: { content: 'return 1' } }).then(result => assert.equal(result.passed, true));
});
