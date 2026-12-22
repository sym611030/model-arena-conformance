import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  createModelSnapshot, createResultRecord, createRun, createTaskRecord, createVote,
  validateModelSnapshot, validateResultRecord, validateRun, validateTaskRecord, validateVote
} from './domain.mjs';
import { updateEloRatings, aggregateEfficiency } from './scoring.mjs';

const EMPTY = { schemaVersion: 1, modelSnapshots: [], runs: [], tasks: [], results: [], votes: [] };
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
      await this.#flush();
    }
    this.loaded = true;
    return this;
  }

  async #flush() {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, JSON.stringify(this.state, null, 2), 'utf8');
    await rename(temp, this.filePath);
  }

  async save() { await this.#flush(); return this; }

  #insert(collection, value, validator) {
    validator(value);
    const list = this.state[collection];
    const index = list.findIndex((item) => item.id === value.id);
    if (index >= 0) list[index] = clone(value); else list.push(clone(value));
    return clone(value);
  }

  async saveModelSnapshot(input) {
    const value = createModelSnapshot(input);
    const out = this.#insert('modelSnapshots', value, validateModelSnapshot);
    await this.#flush();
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
      if (model && Number.isFinite(score)) { const row = qualityMap.get(model) || { model, total: 0, count: 0 }; row.total += score; row.count += 1; qualityMap.set(model, row); }
    }
    const quality = [...qualityMap.values()].map(row => ({ model: row.model, score: row.total / row.count, samples: row.count })).sort((a, b) => b.score - a.score);
    const matches = this.state.votes.map(vote => ({ a: vote.metadata?.modelA, b: vote.metadata?.modelB, winner: vote.winner })).filter(match => match.a && match.b);
    const ratings = updateEloRatings({}, matches);
    const arena = Object.entries(ratings).map(([model, rating]) => ({ model, rating })).sort((a, b) => b.rating - a.rating);
    const efficiencyRecords = this.state.results.filter(result => result.status === 'completed').map(result => ({ model: result.modelSnapshotId || result.metadata?.model || result.model, usage: result.usage, latencyMs: result.latencyMs, status: result.status }));
    const byModel = new Map(); for (const record of efficiencyRecords) { const key = record.model || 'unknown'; const rows = byModel.get(key) || []; rows.push(record); byModel.set(key, rows); }
    const efficiency = [...byModel].map(([model, records]) => ({ model, ...aggregateEfficiency(records) }));
    return { quality, arena, efficiency };
  }

  async saveRun(input) {
    const value = input?.schemaVersion ? input : createRun(input);
    const out = this.#insert('runs', value, validateRun);
    await this.#flush();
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
    const out = this.#insert('runs', value, validateRun);
    await this.#flush();
    return out;
  }

  async saveTask(input) {
    const value = input?.schemaVersion ? input : createTaskRecord(input);
    const out = this.#insert('tasks', value, validateTaskRecord);
    await this.#flush();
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
    const out = this.#insert('tasks', value, validateTaskRecord);
    await this.#flush();
    return out;
  }

  async saveResult(input) {
    const value = input?.schemaVersion ? input : createResultRecord(input);
    const out = this.#insert('results', value, validateResultRecord);
    await this.#flush();
    return out;
  }
  async createResult(input) { return this.saveResult(input); }
  getResult(id) { const found = this.state.results.find((item) => item.id === id); return found && clone(found); }
  listResults(filter = {}) { return clone(this.state.results.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listResultsByRun(runId) { return this.listResults({ runId }); }

  async saveVote(input) {
    const value = input?.schemaVersion ? input : createVote(input);
    const out = this.#insert('votes', value, validateVote);
    await this.#flush();
    return out;
  }
  async createVote(input) { return this.saveVote(input); }
  async recordVote(input) { return this.saveVote(input); }
  listVotes(filter = {}) { return clone(this.state.votes.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value))); }

  exportState() { return clone(this.state); }
}

export async function openStore(options = {}) { return new ArenaStore(options).init(); }
export default ArenaStore;
