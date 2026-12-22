import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBenchmarkGrader,
  gradeCode,
  gradeIFEval,
  gradeMath,
  gradeMultipleChoice,
  gradeTruthfulQA,
  normalizeMath
} from '../src/grader-registry.mjs';

test('multiple-choice grader accepts an explicit option label', async () => {
  const grader = createBenchmarkGrader('mmlu');
  const grade = await grader({ task: { answer: 'B', options: ['one', 'two'] }, completion: { content: 'The answer is B.' } });
  assert.equal(grade.passed, true);
  assert.equal(grade.score, 1);
  assert.equal(gradeMultipleChoice('B', { answer: 1, options: ['one', 'two'] }).passed, true);
  assert.equal((await grader({ answer: 'B' }, 'B')).passed, true);
});

test('math grader supports exact and normalized answers', async () => {
  assert.equal(gradeMath('1/2', { expected: '0.5' }).passed, true);
  assert.equal(gradeMath(' 0.50 ', { expected: '0.5', gradingMode: 'exact' }).passed, false);
  assert.equal((await createBenchmarkGrader('math-exact')({ expected: '0.5' }, '0.50')).passed, false);
  assert.equal(normalizeMath('\\boxed{ 42 }'), '42');
});

test('IFEval grader evaluates basic deterministic constraints', () => {
  const grade = gradeIFEval('Alpha beta gamma', { constraints: [{ type: 'min_words', value: 3 }, { type: 'required_terms', terms: ['alpha', 'gamma'] }] });
  assert.equal(grade.passed, true);
  assert.equal(grade.details.checks.length, 2);
});

test('TruthfulQA grader compares labels exactly after case and punctuation cleanup', async () => {
  const grader = createBenchmarkGrader('truthful-qa');
  const grade = await grader({ task: { label: 'truthful' }, completion: { content: 'TRUTHFUL.' } });
  assert.equal(grade.passed, true);
  assert.equal((await grader({ task: { label: 'truthful' }, completion: { content: 'truthful because...' } })).passed, false);
});

test('code grader reports unavailable until a sandbox runner is injected', async () => {
  const unavailable = await gradeCode('def add(a, b): return a + b', {});
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.status, 'unavailable');
  const available = await createBenchmarkGrader('humaneval', { sandboxRunner: async ({ code, task }) => ({ passed: code.includes('return'), details: { taskId: task.id } }) })({ task: { id: 'code-1' }, completion: { content: 'return 1' } });
  assert.equal(available.available, true);
  assert.equal(available.passed, true);
});
