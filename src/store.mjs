import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import {
  createModelSnapshot, createResultRecord, createRun, createTaskRecord, createVote,
  validateModelSnapshot, validateResultRecord, validateRun, validateTaskRecord, validateVote
} from './domain.mjs';
import {
  createCanonicalModel, createProviderDeployment, createOfficialBaseline, createEvaluationProtocol,
  createEvaluationPlan, createPairedRun, createComparisonReport,
  validateCanonicalModel, validateProviderDeployment, validateOfficialBaseline, validateEvaluationProtocol,
  validateEvaluationPlan, validatePairedRun, validateComparisonReport
} from './conformance-domain.mjs';
import { updateEloRatings, aggregateEfficiency, bootstrapConfidenceInterval } from './scoring.mjs';

const EMPTY = {
  schemaVersion: 1, modelSnapshots: [], runs: [], tasks: [], results: [], votes: [],
  canonicalModels: [], providerDeployments: [], officialBaselines: [], evaluationProtocols: [], providers: [],
  evaluationPlans: [], pairedRuns: [], comparisonReports: []
};
const clone = (value) => structuredClone(value);

/** A small JSON persistence layer. It has the same collection semantics needed by the
 * service and can be replaced by SQLite without changing callers. Writes are atomic. */
export class ArenaStore {
  constructor(options = {}) {
    const filePath = typeof options === 'string' ? options : (options.filePath ?? options.path ?? './arena-store.json');
    this.filePath = resolve(filePath);
    this.state = clone(EMPTY);
    this.loaded = false;
  }

  async init() {
    if (this.loaded) return this;
    try {
      const text = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(text);
      this.state = { ...clone(EMPTY), ...parsed };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await mkdir(dirname(this.filePath), { recursive: true });
      await this._flush();
    }
    this.loaded = true;
    return this;
  }

  async _flush() {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, JSON.stringify(this.state, null, 2), 'utf8');
    await rename(temp, this.filePath);
  }

  async save() { await this._flush(); return this; }

  _insert(collection, value, validator) {
    validator(value);
    const list = this.state[collection];
    const index = list.findIndex((item) => item.id === value.id);
    if (index >= 0) list[index] = clone(value); else list.push(clone(value));
    return clone(value);
  }

  async saveModelSnapshot(input) {
    const value = createModelSnapshot(input);
    const out = this._insert('modelSnapshots', value, validateModelSnapshot);
    await this._flush();
    return out;
  }
  async createModelSnapshot(input) { return this.saveModelSnapshot(input); }
  getModelSnapshot(id) { const found = this.state.modelSnapshots.find((item) => item.id === id); return found && clone(found); }
  listModelSnapshots() { return clone(this.state.modelSnapshots); }
  catalog() { return this.listModelSnapshots(); }
  listModels() { return this.listModelSnapshots(); }
  getModel(id) { return this.getModelSnapshot(id); }
  leaderboards() {
    const qualityMap = new Map();
    for (const result of this.state.results) {
      const model = result.modelSnapshotId || result.metadata?.model || result.model;
      const score = Number(result.grade?.score ?? result.grade);
      if (model && Number.isFinite(score)) { const row = qualityMap.get(model) || { model, total: 0, count: 0, values: [] }; row.total += score; row.count += 1; row.values.push(score); qualityMap.set(model, row); }
    }
    const quality = [...qualityMap.values()].map(row => {
      const ci = bootstrapConfidenceInterval(row.values || [row.total / row.count], (sample) => sample.reduce((sum, value) => sum + value, 0) / sample.length, { iterations: 200, seed: 7 });
      const snapshot = this.getModelSnapshot(row.model); const label = snapshot ? `${snapshot.provider}/${snapshot.model}` : row.model;
      return { model: row.model, label, score: row.total / row.count, samples: row.count, evaluations: row.count, ci: { lower: ci.lower, upper: ci.upper } };
    }).sort((a, b) => b.score - a.score);
    const matches = this.state.votes.map(vote => ({ a: vote.metadata?.modelA, b: vote.metadata?.modelB, winner: vote.winner })).filter(match => match.a && match.b);
    const ratings = updateEloRatings({}, matches);
    const arena = Object.entries(ratings).map(([model, rating]) => ({ model, rating })).sort((a, b) => b.rating - a.rating);
    const efficiencyRecords = this.state.results.filter(result => result.status === 'completed').map(result => ({ model: result.modelSnapshotId || result.metadata?.model || result.model, usage: result.usage ? { promptTokens: result.usage.promptTokens ?? result.usage.prompt_tokens, completionTokens: result.usage.completionTokens ?? result.usage.completion_tokens, totalTokens: result.usage.totalTokens ?? result.usage.total_tokens } : result.usage, promptTokens: result.usage?.promptTokens ?? result.usage?.prompt_tokens, completionTokens: result.usage?.completionTokens ?? result.usage?.completion_tokens, totalTokens: result.usage?.totalTokens ?? result.usage?.total_tokens, latencyMs: result.latencyMs, status: result.status }));
    const byModel = new Map(); for (const record of efficiencyRecords) { const key = record.model || 'unknown'; const rows = byModel.get(key) || []; rows.push(record); byModel.set(key, rows); }
    const efficiency = [...byModel].map(([model, records]) => ({ model, ...aggregateEfficiency(records) }));
    return { quality, arena, efficiency };
  }

  async saveRun(input) {
    const value = input?.schemaVersion ? input : createRun(input);
    if (value.idempotencyKey) {
      const existing = this.findRunByIdempotency(value.idempotencyKey);
      if (existing) return existing;
    }
    const out = this._insert('runs', value, validateRun);
    await this._flush();
    return out;
  }
  async createRun(input) { return this.saveRun(input); }
  getRun(id) { const found = this.state.runs.find((item) => item.id === id); return found && clone(found); }
  findRunByIdempotency(key) { const found = this.state.runs.find(item => item.idempotencyKey === key); return found && clone(found); }
  listRuns(filter = {}) {
    return clone(this.state.runs.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value)));
  }
  async updateRun(id, patch) {
    const old = this.getRun(id);
    if (!old) throw new Error(`run not found: ${id}`);
    const value = { ...old, ...clone(patch), id };
    validateRun(value);
    const out = this._insert('runs', value, validateRun);
    await this._flush();
    return out;
  }

  async saveTask(input) {
    const value = input?.schemaVersion ? input : createTaskRecord(input);
    const out = this._insert('tasks', value, validateTaskRecord);
    await this._flush();
    return out;
  }
  async createTask(input) { return this.saveTask(input); }
  getTask(id) { const found = this.state.tasks.find((item) => item.id === id); return found && clone(found); }
  listTasks(filter = {}) { return clone(this.state.tasks.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listTasksByRun(runId) { return this.listTasks({ runId }); }
  async updateTask(id, patch) {
    const old = this.getTask(id);
    if (!old) throw new Error(`task not found: ${id}`);
    const value = { ...old, ...clone(patch), id };
    validateTaskRecord(value);
    const out = this._insert('tasks', value, validateTaskRecord);
    await this._flush();
    return out;
  }

  async saveResult(input) {
    const value = input?.schemaVersion ? input : createResultRecord(input);
    const out = this._insert('results', value, validateResultRecord);
    await this._flush();
    return out;
  }
  async createResult(input) { return this.saveResult(input); }
  getResult(id) { const found = this.state.results.find((item) => item.id === id); return found && clone(found); }
  listResults(filter = {}) { return clone(this.state.results.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listResultsByRun(runId) { return this.listResults({ runId }); }

  async saveVote(input) {
    const value = input?.schemaVersion ? input : createVote(input);
    const out = this._insert('votes', value, validateVote);
    await this._flush();
    return out;
  }
  async createVote(input) { return this.saveVote(input); }
  async recordVote(input) { return this.saveVote(input); }
  listVotes(filter = {}) { return clone(this.state.votes.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }

  async saveCanonicalModel(input) {
    const value = input?.schemaVersion ? input : createCanonicalModel(input);
    const out = this._insert('canonicalModels', value, validateCanonicalModel); await this._flush(); return out;
  }
  async createCanonicalModel(input) { return this.saveCanonicalModel(input); }
  async saveCanonical(input) { return this.saveCanonicalModel(input); }
  getCanonicalModel(id) { const found = this.state.canonicalModels.find((item) => item.id === id); return found && clone(found); }
  listCanonicalModels(filter = {}) { return clone(this.state.canonicalModels.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listCanonical() { return this.listCanonicalModels(); }

  async saveProviderDeployment(input) {
    const value = input?.schemaVersion ? input : createProviderDeployment(input);
    const out = this._insert('providerDeployments', value, validateProviderDeployment); await this._flush(); return out;
  }
  async createProviderDeployment(input) { return this.saveProviderDeployment(input); }
  async saveDeployment(input) { return this.saveProviderDeployment(input); }
  getProviderDeployment(id) { const found = this.state.providerDeployments.find((item) => item.id === id); return found && clone(found); }
  listProviderDeployments(filter = {}) { return clone(this.state.providerDeployments.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listDeployments(filter = {}) { return this.listProviderDeployments(filter); }

  async saveOfficialBaseline(input) {
    const value = input?.schemaVersion ? input : createOfficialBaseline(input);
    const out = this._insert('officialBaselines', value, validateOfficialBaseline); await this._flush(); return out;
  }
  async createOfficialBaseline(input) { return this.saveOfficialBaseline(input); }
  async saveBaseline(input) { return this.saveOfficialBaseline(input); }
  getOfficialBaseline(id) { const found = this.state.officialBaselines.find((item) => item.id === id); return found && clone(found); }
  listOfficialBaselines(filter = {}) { return clone(this.state.officialBaselines.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listBaselines(filter = {}) { return this.listOfficialBaselines(filter); }

  async saveEvaluationProtocol(input) {
    const value = input?.schemaVersion ? input : createEvaluationProtocol(input);
    const out = this._insert('evaluationProtocols', value, validateEvaluationProtocol); await this._flush(); return out;
  }
  async createEvaluationProtocol(input) { return this.saveEvaluationProtocol(input); }
  async saveProtocol(input) { return this.saveEvaluationProtocol(input); }
  getEvaluationProtocol(id) { const found = this.state.evaluationProtocols.find((item) => item.id === id); return found && clone(found); }
  listEvaluationProtocols(filter = {}) { return clone(this.state.evaluationProtocols.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listProtocols(filter = {}) { return this.listEvaluationProtocols(filter); }

  async saveEvaluationPlan(input) {
    const value = input?.schemaVersion ? input : createEvaluationPlan(input);
    const out = this._insert('evaluationPlans', value, validateEvaluationPlan); await this._flush(); return out;
  }
  async createEvaluationPlan(input) { return this.saveEvaluationPlan(input); }
  async savePlan(input) { return this.saveEvaluationPlan(input); }
  getEvaluationPlan(id) { const found = this.state.evaluationPlans.find((item) => item.id === id); return found && clone(found); }
  listEvaluationPlans(filter = {}) { return clone(this.state.evaluationPlans.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listPlans(filter = {}) { return this.listEvaluationPlans(filter); }

  async savePairedRun(input) {
    const value = input?.schemaVersion ? input : createPairedRun(input);
    const out = this._insert('pairedRuns', value, validatePairedRun); await this._flush(); return out;
  }
  async createPairedRun(input) { return this.savePairedRun(input); }
  async savePairedEvaluation(input) { return this.savePairedRun(input); }
  getPairedRun(id) { const found = this.state.pairedRuns.find((item) => item.id === id); return found && clone(found); }
  listPairedRuns(filter = {}) { return clone(this.state.pairedRuns.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }

  async saveComparisonReport(input) {
    const value = input?.schemaVersion ? input : createComparisonReport(input);
    const out = this._insert('comparisonReports', value, validateComparisonReport); await this._flush(); return out;
  }
  async createComparisonReport(input) { return this.saveComparisonReport(input); }
  async saveReport(input) { return this.saveComparisonReport(input); }
  getComparisonReport(id) { const found = this.state.comparisonReports.find((item) => item.id === id); return found && clone(found); }
  listComparisonReports(filter = {}) { return clone(this.state.comparisonReports.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listReports(filter = {}) { return this.listComparisonReports(filter); }

  exportState() { return clone(this.state); }
  async saveProviderConfig(input) {
    if (!input?.id || !input?.tenantId || !input?.baseUrl) throw new TypeError('provider config requires id, tenantId and baseUrl');
    const value = clone(input);
    const list = this.state.providers || (this.state.providers = []);
    const index = list.findIndex(item => item.tenantId === value.tenantId && item.id === value.id);
    if (index >= 0) list[index] = value; else list.push(value);
    await this._flush();
    return clone(value);
  }
  listProviderConfigs(filter = {}) { return clone((this.state.providers || []).filter(item => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  async removeProviderConfig(tenantId, id) {
    const list = this.state.providers || [];
    const before = list.length;
    this.state.providers = list.filter(item => !(item.tenantId === tenantId && item.id === id));
    if (this.state.providers.length !== before) await this._flush();
    return this.state.providers.length !== before;
  }
}

import { createRequire } from 'node:module';

const nodeRequire = createRequire(import.meta.url);
let DatabaseSync;
try { ({ DatabaseSync } = nodeRequire('node:sqlite')); } catch { DatabaseSync = undefined; }

/** SQLite persistence using a schema-versioned state row. The JSON payload keeps
 * the ArenaStore collection API stable while each write is committed atomically. */
export class SqliteArenaStore extends ArenaStore {
  constructor(options = {}) {
    const filePath = typeof options === 'string' ? options : (options.filePath ?? options.path ?? './arena-store.sqlite');
    super({ filePath });
    this.db = null;
  }

  async init() {
    if (this.loaded) return this;
    if (!DatabaseSync) throw new Error('SQLite is unavailable in this Node.js runtime');
    await mkdir(dirname(this.filePath), { recursive: true });
    this.db = new DatabaseSync(this.filePath);
    this.db.exec('CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK (id = 1), schema_version INTEGER NOT NULL, payload TEXT NOT NULL)');
    const row = this.db.prepare('SELECT schema_version, payload FROM state WHERE id = 1').get();
    if (row) {
      const parsed = JSON.parse(row.payload);
      this.state = { ...clone(EMPTY), ...parsed, schemaVersion: Number(row.schema_version) };
    } else {
      this.state = clone(EMPTY);
      await this._flush();
    }
    this.loaded = true;
    return this;
  }

  async _flush() {
    if (!this.db) throw new Error('SQLite store is not initialized');
    const payload = JSON.stringify(this.state);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare(`INSERT INTO state (id, schema_version, payload) VALUES (1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET schema_version = excluded.schema_version, payload = excluded.payload`).run(this.state.schemaVersion, payload);
      this.db.exec('COMMIT');
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }
}

export function sqliteAvailable() { return Boolean(DatabaseSync); }

const asOptions = (options) => typeof options === 'string' ? { filePath: options } : (options || {});
export async function openStore(options = {}) {
  const opts = asOptions(options);
  const requestedPath = opts.filePath ?? opts.path;
  const forceJson = opts.backend === 'json' || opts.json === true || String(process.env.ARENA_STORE_JSON || '').toLowerCase() === 'true' || (opts.backend !== 'sqlite' && requestedPath && extname(String(requestedPath)).toLowerCase() === '.json');
  if (!forceJson && (opts.backend === 'postgres' || opts.connectionString || process.env.ARENA_DATABASE_URL || process.env.DATABASE_URL)) {
    const { PostgresArenaStore } = await import('./postgres-store.mjs');
    return new PostgresArenaStore(opts).init();
  }
  const Store = !forceJson && DatabaseSync ? SqliteArenaStore : ArenaStore;
  return new Store(opts).init();
}
export default ArenaStore;
