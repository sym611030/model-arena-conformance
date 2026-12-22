import { randomUUID } from 'node:crypto';

export const DOMAIN_SCHEMA_VERSION = 1;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function requiredString(value, name) {
  if (typeof value !== 'string' || value.trim() === '') throw new TypeError(`${name} must be a non-empty string`);
  return value;
}

function timestamp(value, name) {
  const result = value ?? new Date().toISOString();
  if (typeof result !== 'string' || Number.isNaN(Date.parse(result))) throw new TypeError(`${name} must be an ISO timestamp`);
  return result;
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

export function validateModelSnapshot(input) {
  if (!isObject(input)) throw new TypeError('model snapshot must be an object');
  requiredString(input.id, 'model snapshot id');
  requiredString(input.provider, 'model snapshot provider');
  requiredString(input.model, 'model snapshot model');
  requiredString(input.revision, 'model snapshot revision');
  timestamp(input.capturedAt, 'model snapshot capturedAt');
  if (input.parameters !== undefined && !isObject(input.parameters)) throw new TypeError('model snapshot parameters must be an object');
  return true;
}

export function createModelSnapshot(input = {}) {
  const snapshot = {
    schemaVersion: DOMAIN_SCHEMA_VERSION,
    id: input.id ?? randomUUID(),
    provider: input.provider,
    model: input.model,
    revision: input.revision ?? input.model,
    capturedAt: timestamp(input.capturedAt, 'model snapshot capturedAt'),
    parameters: clone(input.parameters ?? {}),
    metadata: clone(input.metadata ?? {})
  };
  validateModelSnapshot(snapshot);
  return snapshot;
}

export function validateRun(input) {
  if (!isObject(input)) throw new TypeError('run must be an object');
  requiredString(input.id, 'run id');
  requiredString(input.suiteId, 'run suiteId');
  requiredString(input.suiteVersion, 'run suiteVersion');
  requiredString(input.taskSnapshot, 'run taskSnapshot');
  requiredString(input.promptTemplate, 'run promptTemplate');
  if (!Number.isInteger(input.seed)) throw new TypeError('run seed must be an integer');
  requiredString(input.modelSnapshotId, 'run modelSnapshotId');
  requiredString(input.graderVersion, 'run graderVersion');
  if (!['pending', 'running', 'completed', 'failed', 'cancelled'].includes(input.status)) throw new TypeError('invalid run status');
  timestamp(input.createdAt, 'run createdAt');
  return true;
}

export function createRun(input = {}) {
  const run = {
    schemaVersion: DOMAIN_SCHEMA_VERSION,
    id: input.id ?? randomUUID(),
    suiteId: input.suiteId,
    suiteVersion: input.suiteVersion,
    taskSnapshot: input.taskSnapshot,
    promptTemplate: input.promptTemplate,
    seed: input.seed ?? 0,
    modelSnapshotId: input.modelSnapshotId,
    graderVersion: input.graderVersion,
    status: input.status ?? 'pending',
    createdAt: timestamp(input.createdAt, 'run createdAt'),
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    idempotencyKey: input.idempotencyKey,
    metadata: clone(input.metadata ?? {})
  };
  validateRun(run);
  return run;
}

export function validateTaskRecord(input) {
  if (!isObject(input)) throw new TypeError('task record must be an object');
  requiredString(input.id, 'task id');
  requiredString(input.runId, 'task runId');
  requiredString(input.taskId, 'task taskId');
  if (!['pending', 'running', 'completed', 'failed', 'skipped'].includes(input.status)) throw new TypeError('invalid task status');
  if (input.prompt !== undefined && typeof input.prompt !== 'string') throw new TypeError('task prompt must be a string');
  return true;
}

export function createTaskRecord(input = {}) {
  const task = {
    schemaVersion: DOMAIN_SCHEMA_VERSION,
    id: input.id ?? randomUUID(),
    runId: input.runId,
    taskId: input.taskId,
    snapshot: clone(input.snapshot ?? {}),
    prompt: input.prompt ?? '',
    status: input.status ?? 'pending',
    output: input.output,
    usage: clone(input.usage),
    grade: clone(input.grade),
    error: input.error,
    createdAt: timestamp(input.createdAt, 'task createdAt'),
    completedAt: input.completedAt,
    metadata: clone(input.metadata ?? {})
  };
  validateTaskRecord(task);
  return task;
}

export function validateResultRecord(input) {
  if (!isObject(input)) throw new TypeError('result record must be an object');
  requiredString(input.id, 'result id');
  requiredString(input.runId, 'result runId');
  requiredString(input.taskId, 'result taskId');
  if (!['pending', 'completed', 'failed'].includes(input.status)) throw new TypeError('invalid result status');
  return true;
}

export function createResultRecord(input = {}) {
  const result = {
    schemaVersion: DOMAIN_SCHEMA_VERSION,
    id: input.id ?? randomUUID(),
    runId: input.runId,
    taskId: input.taskId,
    modelSnapshotId: input.modelSnapshotId,
    status: input.status ?? 'pending',
    answer: input.answer,
    usage: clone(input.usage),
    latencyMs: input.latencyMs,
    grade: clone(input.grade),
    error: input.error,
    createdAt: timestamp(input.createdAt, 'result createdAt'),
    completedAt: input.completedAt,
    metadata: clone(input.metadata ?? {})
  };
  validateResultRecord(result);
  return result;
}

export function validateVote(input) {
  if (!isObject(input)) throw new TypeError('vote must be an object');
  requiredString(input.id, 'vote id');
  requiredString(input.taskId, 'vote taskId');
  if (!['A', 'B', 'tie'].includes(input.winner)) throw new TypeError('vote winner must be A, B or tie');
  if (input.voterId !== undefined) requiredString(input.voterId, 'vote voterId');
  return true;
}

export function createVote(input = {}) {
  const vote = {
    schemaVersion: DOMAIN_SCHEMA_VERSION,
    id: input.id ?? randomUUID(),
    taskId: input.taskId,
    winner: input.winner,
    voterId: input.voterId,
    createdAt: timestamp(input.createdAt, 'vote createdAt'),
    metadata: clone(input.metadata ?? {})
  };
  validateVote(vote);
  return vote;
}

export const validateTask = validateTaskRecord;
export const createTask = createTaskRecord;
export const validateResult = validateResultRecord;
export const createResult = createResultRecord;
