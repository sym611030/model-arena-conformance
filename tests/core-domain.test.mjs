import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createModelSnapshot, createResultRecord, createRun, createTaskRecord, createVote,
  validateRun, validateTaskRecord
} from '../src/domain.mjs';
import { ArenaStore } from '../src/store.mjs';
import {
  aggregateEfficiency, bootstrapConfidenceInterval, bradleyTerry, eloExpected,
  gradeObjective, updateElo, validateJudgeJson
} from '../src/scoring.mjs';

test('domain factories create versioned model, run, task, result and vote records', () => {
  const model = createModelSnapshot({ provider: 'local', model: 'demo', revision: 'sha-1' });
  const run = createRun({ suiteId: 'smoke', suiteVersion: '1', taskSnapshot: 'tasks-v1', promptTemplate: 'default', seed: 7, modelSnapshotId: model.id, graderVersion: 'grader-1' });
  const task = createTaskRecord({ runId: run.id, taskId: 'math-1', snapshot: { expected: 4 } });
  const result = createResultRecord({ runId: run.id, taskId: task.taskId, modelSnapshotId: model.id, status: 'completed', answer: '4' });
  const vote = createVote({ taskId: task.taskId, winner: 'A' });
  assert.equal(model.schemaVersion, 1);
  assert.equal(run.status, 'pending');
  assert.equal(task.status, 'pending');
  assert.equal(result.status, 'completed');
  assert.equal(vote.winner, 'A');
  assert.throws(() => validateRun({ ...run, seed: 1.1 }), /seed/);
  assert.throws(() => validateTaskRecord({ ...task, status: 'wat' }), /status/);
});

test('JSON store persists and updates records atomically', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'llm-arena-'));
  const path = join(folder, 'arena.json');
  const first = await new ArenaStore({ filePath: path }).init();
  const model = await first.saveModelSnapshot({ provider: 'p', model: 'm', revision: 'r' });
  const run = await first.createRun({ suiteId: 's', suiteVersion: '1', taskSnapshot: 't', promptTemplate: 'p', seed: 1, modelSnapshotId: model.id, graderVersion: 'g' });
  await first.updateRun(run.id, { status: 'running' });
  await first.saveTask({ runId: run.id, taskId: 't1' });
  await first.saveResult({ runId: run.id, taskId: 't1', status: 'failed', error: 'timeout' });
  const second = await new ArenaStore(path).init();
  assert.equal(second.getRun(run.id).status, 'running');
  assert.equal(second.listTasksByRun(run.id).length, 1);
  assert.equal(second.listResultsByRun(run.id)[0].error, 'timeout');
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')).runs.length, 1);
});

test('objective grading supports exact, contains, regex, numeric and JSON', () => {
  assert.equal(gradeObjective('Paris', { type: 'exact', expected: 'Paris' }).passed, true);
  assert.equal(gradeObjective('The capital is Paris', { type: 'contains', expected: ['capital', 'paris'] }).score, 1);
  assert.equal(gradeObjective('ABC-42', { type: 'regex', pattern: '^abc', flags: 'i' }).passed, true);
  assert.equal(gradeObjective('3.14', { type: 'numeric', expected: 3.1, tolerance: 0.05 }).passed, true);
  assert.equal(gradeObjective('{"answer": 4, "extra": true}', { type: 'json', expected: { answer: 4 } }).passed, true);
});

test('judge JSON validation rejects malformed, missing and out-of-range responses', () => {
  assert.equal(validateJudgeJson('{"score":0.8,"rationale":"clear"}').valid, true);
  assert.equal(validateJudgeJson('{"score":2,"rationale":"bad"}').valid, false);
  assert.equal(validateJudgeJson('{"score":0.8}').valid, false);
  assert.equal(validateJudgeJson('{"score":0.8,"rationale":"ok","secret":1}').valid, false);
});

test('Elo and Bradley-Terry move the winner ahead', () => {
  assert.equal(eloExpected(1500, 1500), 0.5);
  const elo = updateElo(1500, 1500, 'A');
  assert.ok(elo.ratingA > 1500 && elo.ratingB < 1500);
  const bt = bradleyTerry([{ a: 'a', b: 'b', outcome: 'A' }, { a: 'a', b: 'b', outcome: 'A' }, { a: 'b', b: 'a', outcome: 'B' }]);
  assert.ok(bt.a > bt.b);
});

test('bootstrap interval is deterministic with a seed and efficiency excludes failures', () => {
  const one = bootstrapConfidenceInterval([1, 2, 3, 4], undefined, { iterations: 100, seed: 'x' });
  const two = bootstrapConfidenceInterval([1, 2, 3, 4], undefined, { iterations: 100, seed: 'x' });
  assert.deepEqual(one, two);
  const metrics = aggregateEfficiency([
    { status: 'completed', latencyMs: 100, usage: { promptTokens: 10, completionTokens: 20 }, score: 1 },
    { status: 'failed', latencyMs: 1000, usage: { totalTokens: 1000 }, score: 0 },
    { status: 'completed', latencyMs: 300, usage: { promptTokens: 20, completionTokens: 30 }, score: 0.5 }
  ]);
  assert.equal(metrics.count, 2);
  assert.equal(metrics.totalTokens, 80);
  assert.equal(metrics.promptTokens, 30);
  assert.equal(metrics.completionTokens, 50);
});
