import { randomUUID } from 'node:crypto';

const VERSION = 1;
const clone = value => value === undefined ? undefined : structuredClone(value);
const required = (value, name) => { if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} must be a non-empty string`); return value; };
const choiceValues = ['A', 'B', 'tie', 'both_bad'];
const statuses = ['pending', 'approved', 'rejected'];

export function validatePreferenceSample(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('feedback sample must be an object');
  for (const key of ['id', 'tenantId', 'userId', 'taskId', 'prompt']) required(input[key], `feedback ${key}`);
  if (!choiceValues.includes(input.chosen)) throw new TypeError('feedback chosen must be A, B, tie or both_bad');
  if (input.dimensions !== undefined) {
    if (!input.dimensions || typeof input.dimensions !== 'object' || Array.isArray(input.dimensions)) throw new TypeError('feedback dimensions must be an object');
    for (const [key, value] of Object.entries(input.dimensions)) if (!Number.isInteger(value) || value < 1 || value > 5) throw new TypeError(`feedback dimension ${key} must be an integer from 1 to 5`);
  }
  if (input.reasons !== undefined && (!Array.isArray(input.reasons) || input.reasons.some(reason => typeof reason !== 'string' || !reason.trim()))) throw new TypeError('feedback reasons must be an array of strings');
  if (!statuses.includes(input.reviewStatus)) throw new TypeError('invalid feedback review status');
  return true;
}

export function createPreferenceSample(input = {}) {
  const value = {
    schemaVersion: VERSION, id: input.id || randomUUID(), tenantId: input.tenantId,
    userId: input.userId, taskId: input.taskId, prompt: input.prompt,
    answerA: clone(input.answerA ?? input.a), answerB: clone(input.answerB ?? input.b),
    modelA: input.modelA, modelB: input.modelB, chosen: input.chosen,
    dimensions: clone(input.dimensions), reasons: clone(input.reasons || []),
    reviewStatus: input.reviewStatus || 'pending', reviewerId: input.reviewerId,
    reviewedAt: input.reviewedAt, createdAt: input.createdAt || new Date().toISOString(), metadata: clone(input.metadata || {})
  };
  validatePreferenceSample(value);
  return value;
}

export function reviewPreferenceSample(sample, { status, reviewerId, reviewedAt = new Date().toISOString(), note } = {}) {
  if (!statuses.includes(status) || status === 'pending') throw new TypeError('review status must be approved or rejected');
  const value = { ...clone(sample), reviewStatus: status, reviewerId, reviewedAt, reviewNote: note };
  validatePreferenceSample(value);
  return value;
}

export const reviewFeedback = reviewPreferenceSample;

export function calculateAgreement(samples = [], options = {}) {
  const rows = samples.filter(sample => sample && (!options.tenantId || sample.tenantId === options.tenantId));
  const grouped = new Map();
  for (const sample of rows) { const list = grouped.get(sample.taskId) || []; list.push(sample); grouped.set(sample.taskId, list); }
  let comparable = 0; let agreements = 0;
  for (const list of grouped.values()) for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) { comparable += 1; if (list[i].chosen === list[j].chosen) agreements += 1; }
  return { tasks: grouped.size, samples: rows.length, comparablePairs: comparable, agreements, agreement: comparable ? agreements / comparable : null };
}

const accepted = (sample, options) => (!options.tenantId || sample.tenantId === options.tenantId) && (!options.reviewStatus || sample.reviewStatus === options.reviewStatus) && (!options.includeRejected && sample.reviewStatus === 'rejected' ? false : true);
const rowsFor = (samples, options = {}) => samples.filter(sample => accepted(sample, options));
const jsonValue = value => value === undefined ? '' : value;

export function exportJsonl(samples, options = {}) { return rowsFor(samples, options).map(row => JSON.stringify(row)).join('\n') + (rowsFor(samples, options).length ? '\n' : ''); }

export function exportCsv(samples, options = {}) {
  const rows = rowsFor(samples, options); const columns = ['id', 'tenantId', 'userId', 'taskId', 'prompt', 'modelA', 'modelB', 'chosen', 'reviewStatus', 'reasons', 'dimensions'];
  const quote = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  return [columns.join(','), ...rows.map(row => columns.map(column => quote(['reasons', 'dimensions'].includes(column) ? JSON.stringify(jsonValue(row[column])) : row[column])).join(','))].join('\n') + '\n';
}

export function exportDpo(samples, options = {}) {
  return rowsFor(samples, options).filter(row => ['A', 'B'].includes(row.chosen)).map(row => ({ prompt: row.prompt, chosen: row.chosen === 'A' ? row.answerA : row.answerB, rejected: row.chosen === 'A' ? row.answerB : row.answerA, chosen_model: row.chosen === 'A' ? row.modelA : row.modelB, rejected_model: row.chosen === 'A' ? row.modelB : row.modelA, metadata: { id: row.id, tenantId: row.tenantId, taskId: row.taskId } }));
}

export function exportRewardModel(samples, options = {}) {
  return rowsFor(samples, options).map(row => ({ id: row.id, tenantId: row.tenantId, taskId: row.taskId, prompt: row.prompt, answerA: row.answerA, answerB: row.answerB, label: row.chosen === 'A' ? 1 : row.chosen === 'B' ? 2 : 0, dimensions: clone(row.dimensions), reasons: clone(row.reasons || []) }));
}

export const validateFeedback = validatePreferenceSample;
export const createFeedback = createPreferenceSample;
export const validatePreference = validatePreferenceSample;
export const createPreference = createPreferenceSample;
export const exportDpoJsonl = (samples, options = {}) => exportDpo(samples, options).map(row => JSON.stringify(row)).join('\n') + (exportDpo(samples, options).length ? '\n' : '');
export const exportRewardModelJsonl = (samples, options = {}) => exportRewardModel(samples, options).map(row => JSON.stringify(row)).join('\n') + (exportRewardModel(samples, options).length ? '\n' : '');

export function exportFeedback(samples, format = 'jsonl', options = {}) {
  if (format === 'jsonl') return exportJsonl(samples, options);
  if (format === 'csv') return exportCsv(samples, options);
  if (format === 'dpo') return exportDpo(samples, options);
  if (format === 'reward-model' || format === 'reward') return exportRewardModel(samples, options);
  throw new Error(`unsupported feedback export format: ${format}`);
}
