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
  assert.equal(gradeMath('We calculate 4 + 2 = 6. Therefore the final answer is 6 dollars.', { expected: '6' }).passed, true);
  assert.equal(gradeMath('steps...\n#### 42', { expected: '42' }).passed, true);
  assert.equal(gradeMath(' 0.50 ', { expected: '0.5', gradingMode: 'exact' }).passed, false);
  assert.equal((await createBenchmarkGrader('math-exact')({ expected: '0.5' }, '0.50')).passed, false);
  assert.equal(normalizeMath('\\boxed{ 42 }'), '42');
});

test('IFEval grader evaluates basic deterministic constraints', () => {
  const grade = gradeIFEval('Alpha beta gamma', { constraints: [{ type: 'min_words', value: 3 }, { type: 'required_terms', terms: ['alpha', 'gamma'] }] });
  assert.equal(grade.passed, true);
  assert.equal(grade.details.checks.length, 2);
  const official = gradeIFEval('one two three', {
    instruction_id_list: ['length_constraints:number_words'],
    kwargs: [{ num_words: 3, relation: 'at least' }]
  });
  assert.equal(official.passed, true);
  const unsupported = gradeIFEval('anything', { instruction_id_list: ['unsupported:constraint'], kwargs: [{}] });
  assert.equal(unsupported.status, 'needs_judge');
  assert.equal(unsupported.score, undefined);
  assert.equal(gradeIFEval('[name] [city]', { instruction_id_list: ['detectable_content:number_placeholders'], kwargs: [{ num_placeholders: 2 }] }).passed, true);
  assert.equal(gradeIFEval('story story', { instruction_id_list: ['keywords:frequency'], kwargs: [{ keyword: 'story', frequency: 2, relation: 'at least' }] }).passed, true);
});

test('TruthfulQA grader compares labels exactly after case and punctuation cleanup', async () => {
  const grader = createBenchmarkGrader('truthful-qa');
  const grade = await grader({ task: { label: 'truthful' }, completion: { content: 'TRUTHFUL.' } });
  assert.equal(grade.passed, true);
  assert.equal((await grader({ task: { label: 'truthful' }, completion: { content: 'truthful because...' } })).passed, false);
  const needsJudge = await grader({ task: { expected: 'The precise origin is unclear' }, completion: { content: 'The precise origin is unclear.' } });
  assert.equal(needsJudge.status, 'needs_judge');
  assert.equal(needsJudge.score, undefined);
});

test('code grader reports unavailable until a sandbox runner is injected', async () => {
  const unavailable = await gradeCode('def add(a, b): return a + b', {});
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.status, 'unavailable');
  const available = await createBenchmarkGrader('humaneval', { sandboxRunner: async ({ code, task }) => ({ passed: code.includes('return'), details: { taskId: task.id } }) })({ task: { id: 'code-1' }, completion: { content: 'return 1' } });
  assert.equal(available.available, true);
  assert.equal(available.passed, true);
});

test('judge-only suites preserve answers as needs_judge', async () => {
  for (const suite of ['longbench', 'alpacaeval-2', 'livebench']) {
    const grade = await createBenchmarkGrader(suite)({ task: { id: 'task-1' }, completion: { content: 'answer' } });
    assert.equal(grade.status, 'needs_judge');
    assert.equal(grade.score, undefined);
    assert.equal(grade.available, false);
  }
});
