/**
 * Safe integration boundary for HumanEval and MBPP code graders.
 *
 * This module never evaluates or spawns submitted code. Production callers
 * must inject a sandboxRunner that performs execution in an isolated service.
 * Without one, grading is an explicit unavailable result (dry-run mode).
 */

export const DEFAULT_TIMEOUT_MS = 5_000;
export const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024;

function positiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function finiteScore(value, fallback = undefined) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizedStatus(value, passed) {
  const status = String(value ?? '').toLowerCase();
  if (status === 'unavailable' || status === 'disabled') return 'unavailable';
  if (status === 'timeout' || status === 'timed_out' || status === 'timed-out') return 'timeout';
  if (status === 'passed' || status === 'pass' || status === 'success' || status === 'ok') return 'passed';
  if (status === 'failed' || status === 'fail' || status === 'error') return 'failed';
  return passed ? 'passed' : 'failed';
}

function truncateOutput(value, maxBytes) {
  if (value === undefined || value === null) return { value: undefined, truncated: false };
  const text = typeof value === 'string' ? value : String(value);
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes <= maxBytes) return { value: text, truncated: false };

  // Slice by code point so a truncation never returns an invalid surrogate.
  let end = text.length;
  while (end > 0 && Buffer.byteLength(text.slice(0, end), 'utf8') > maxBytes) end -= 1;
  return { value: text.slice(0, end), truncated: true };
}

function normalizeTest(test, index, maxOutputBytes) {
  if (typeof test === 'boolean') return { name: `test-${index + 1}`, passed: test };
  if (!test || typeof test !== 'object') return { name: `test-${index + 1}`, passed: false, message: 'invalid test result' };
  const stdout = truncateOutput(test.stdout ?? test.output, maxOutputBytes);
  const stderr = truncateOutput(test.stderr ?? test.errorOutput, maxOutputBytes);
  const status = String(test.status ?? '').toLowerCase();
  const passed = Boolean(test.passed ?? (status === 'passed' || status === 'success'));
  return {
    ...test,
    name: test.name ?? test.id ?? `test-${index + 1}`,
    passed,
    ...(stdout.value === undefined ? {} : { stdout: stdout.value }),
    ...(stderr.value === undefined ? {} : { stderr: stderr.value }),
    ...(stdout.truncated || stderr.truncated ? { outputTruncated: true } : {})
  };
}

/** Normalize adapter output to the result shape consumed by the run scorer. */
export function normalizeSandboxResult(outcome, options = {}) {
  const maxOutputBytes = positiveInteger(options.maxOutputBytes ?? options.outputLimitBytes, DEFAULT_MAX_OUTPUT_BYTES);
  if (typeof outcome === 'boolean') {
    return {
      passed: outcome,
      score: outcome ? 1 : 0,
      maxScore: 1,
      type: 'code',
      available: true,
      status: outcome ? 'passed' : 'failed',
      details: { sandbox: true }
    };
  }

  if (!outcome || typeof outcome !== 'object') {
    return {
      passed: false,
      score: 0,
      maxScore: 1,
      type: 'code',
      available: true,
      status: 'failed',
      details: { reason: 'sandbox runner returned no result' }
    };
  }

  const statusValue = String(outcome.status ?? '').toLowerCase();
  const unavailable = outcome.available === false || statusValue === 'unavailable';
  const available = !unavailable;
  const testsInput = outcome.tests ?? outcome.testResults;
  const tests = Array.isArray(testsInput)
    ? testsInput.map((test, index) => normalizeTest(test, index, maxOutputBytes))
    : undefined;
  const maxScore = Math.max(0, finiteScore(outcome.maxScore, 1));
  const passed = unavailable
    ? false
    : Boolean(outcome.passed ?? (tests?.length ? tests.every(test => test.passed) : Number(outcome.score) > 0));
  const score = unavailable
    ? 0
    : Math.max(0, Math.min(maxScore, finiteScore(outcome.score, passed ? maxScore : 0)));
  const stdout = truncateOutput(outcome.stdout ?? outcome.output, maxOutputBytes);
  const stderr = truncateOutput(outcome.stderr, maxOutputBytes);
  const details = {
    sandbox: true,
    ...(outcome.details && typeof outcome.details === 'object' ? outcome.details : {}),
    ...(unavailable && !outcome.details?.reason ? { reason: outcome.reason || 'sandbox is unavailable' } : {}),
    ...(stdout.truncated || stderr.truncated ? { outputTruncated: true } : {})
  };
  return {
    ...outcome,
    passed,
    score,
    maxScore,
    type: outcome.type || 'code',
    available,
    status: unavailable ? 'unavailable' : normalizedStatus(outcome.status, passed),
    details,
    ...(tests ? { tests } : {}),
    ...(stdout.value === undefined ? {} : { stdout: stdout.value }),
    ...(stderr.value === undefined ? {} : { stderr: stderr.value })
  };
}

function adapterFrom(options) {
  const candidate = options.sandboxRunner || options.runner || options.sandbox;
  if (typeof candidate === 'function') return candidate;
  if (candidate && typeof candidate.run === 'function') return candidate.run.bind(candidate);
  return undefined;
}

function unavailableResult(answer, reason = 'sandbox runner is required') {
  return {
    passed: false,
    score: 0,
    maxScore: 1,
    type: 'code',
    expected: undefined,
    actual: answer,
    available: false,
    status: 'unavailable',
    details: { reason }
  };
}

/**
 * Grade code through an injected adapter. The adapter contract is
 * `({ task, code, answer, timeoutMs, maxOutputBytes, signal }) => result`.
 * It may return a boolean or an object containing passed, score, tests,
 * stdout, stderr, status, and details. No adapter means a dry-run.
 */
export async function gradeCodeSandbox(answer, task = {}, options = {}) {
  const runner = adapterFrom(options);
  if (!runner) return unavailableResult(answer, options.unavailableReason);
  const timeoutMs = positiveInteger(options.timeoutMs, DEFAULT_TIMEOUT_MS);
  const maxOutputBytes = positiveInteger(options.maxOutputBytes ?? options.outputLimitBytes, DEFAULT_MAX_OUTPUT_BYTES);
  const controller = new AbortController();
  let timer;
  try {
    const request = {
      task,
      code: String(answer ?? ''),
      answer: String(answer ?? ''),
      timeoutMs,
      maxOutputBytes,
      signal: controller.signal
    };
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        const error = new Error(`sandbox timed out after ${timeoutMs}ms`);
        error.code = 'SANDBOX_TIMEOUT';
        reject(error);
      }, timeoutMs);
    });
    const outcome = await Promise.race([Promise.resolve().then(() => runner(request)), timeout]);
    return normalizeSandboxResult(outcome, { maxOutputBytes });
  } catch (error) {
    if (error?.code === 'SANDBOX_UNAVAILABLE' || error?.status === 'unavailable') return unavailableResult(answer, error.message);
    const timedOut = error?.code === 'SANDBOX_TIMEOUT';
    return {
      passed: false,
      score: 0,
      maxScore: 1,
      type: 'code',
      expected: undefined,
      actual: answer,
      available: true,
      status: timedOut ? 'timeout' : 'failed',
      details: { sandbox: true, reason: error?.message || String(error) }
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const gradeCode = gradeCodeSandbox;
export const createCodeSandboxGrader = (options = {}) => (input, completion) => {
  const rawAnswer = completion === undefined ? input?.answer ?? input?.completion ?? input : completion;
  const answer = typeof rawAnswer === 'string'
    ? rawAnswer
    : rawAnswer?.content ?? rawAnswer?.choices?.[0]?.message?.content ?? rawAnswer?.choices?.[0]?.text ?? String(rawAnswer ?? '');
  const task = completion === undefined ? input?.task ?? {} : input ?? {};
  return gradeCodeSandbox(answer, task, options);
};

export default gradeCodeSandbox;
