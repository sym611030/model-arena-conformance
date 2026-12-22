import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteArenaStore, sqliteAvailable } from '../src/store.mjs';

test('SQLite store persists model, run, result and vote across reopen', async (t) => {
  if (!sqliteAvailable()) {
    t.skip('node:sqlite is unavailable');
    return;
  }
  const folder = await mkdtemp(join(tmpdir(), 'llm-arena-sqlite-'));
  const path = join(folder, 'arena.sqlite');
  const first = await new SqliteArenaStore({ filePath: path }).init();
  const model = await first.saveModelSnapshot({ provider: 'local', model: 'demo', revision: 'sqlite-1' });
  const run = await first.createRun({ suiteId: 'smoke', suiteVersion: '1', taskSnapshot: 'tasks-v1', promptTemplate: 'default', seed: 3, modelSnapshotId: model.id, graderVersion: 'v1' });
  const result = await first.saveResult({ runId: run.id, taskId: 'task-1', modelSnapshotId: model.id, status: 'completed', answer: 'ok' });
  const vote = await first.saveVote({ taskId: 'task-1', winner: 'A', metadata: { modelA: model.id, modelB: 'other' } });
  assert.equal(result.runId, run.id);
  assert.equal(vote.winner, 'A');

  const second = await new SqliteArenaStore(path).init();
  assert.deepEqual(second.getModel(model.id), model);
  assert.equal(second.getRun(run.id).id, run.id);
  assert.equal(second.getRun(run.id).modelSnapshotId, model.id);
  assert.equal(second.getResult(result.id).id, result.id);
  assert.equal(second.getResult(result.id).status, 'completed');
  assert.deepEqual(second.listVotes().map(({ id, taskId, winner, metadata }) => ({ id, taskId, winner, metadata })), [{ id: vote.id, taskId: vote.taskId, winner: vote.winner, metadata: vote.metadata }]);
  assert.equal(second.exportState().schemaVersion, 1);
});
