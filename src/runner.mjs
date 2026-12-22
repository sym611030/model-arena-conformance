import crypto from 'node:crypto';
import { createProvider } from './provider.mjs';
import { loadBenchmarkManifest } from './manifests.mjs';
import { createBenchmarkGrader, isSupportedBenchmarkSuite } from './grader-registry.mjs';

export class BenchmarkRunner {
  constructor({ store, providerFactory = createProvider, grader, clock = () => new Date() } = {}) {
    if (!store) throw new TypeError('store is required');
    this.store = store;
    this.providerFactory = providerFactory;
    this.grader = grader;
    this.clock = clock;
    this.active = new Map();
  }

  async start(spec) {
    const manifest = await loadBenchmarkManifest(spec.manifest || spec.suite || spec.manifestSource);
    const model = spec.model || spec.modelId;
    if (!model) throw new Error('model is required');
    const idempotencyKey = spec.idempotencyKey;
    if (idempotencyKey && this.store.findRunByIdempotency) {
      const existing = await this.store.findRunByIdempotency(idempotencyKey);
      if (existing) return existing;
    }
    const runId = spec.id || crypto.randomUUID();
    const run = { id: runId, status: 'pending', model, suite: manifest.id, suiteId: manifest.id, suiteVersion: manifest.version, taskSnapshot: manifest.hash || JSON.stringify(manifest.tasks), promptTemplate: spec.promptTemplate || 'benchmark-task', modelSnapshotId: spec.modelSnapshotId || model, graderVersion: spec.graderVersion || 'v1', manifestHash: manifest.hash, seed: Number.isInteger(spec.seed) ? spec.seed : 0, createdAt: this.clock().toISOString(), startedAt: undefined, completedAt: undefined, idempotencyKey, metadata: structuredClone(spec.metadata || {}), results: [] };
    const persisted = await this.callStore('createRun', run);
    if (persisted?.id && persisted.id !== run.id) return persisted;
    const controller = new AbortController();
    this.active.set(runId, controller);
    this.execute(run, manifest, spec, controller).catch(async error => {
      run.status = controller.signal.aborted ? 'cancelled' : 'failed';
      run.error = { code: error.code || 'RUN_FAILED', message: error.message };
      run.finishedAt = this.clock().toISOString();
      await this.callStore('updateRun', run);
    }).finally(() => this.active.delete(runId));
    return run;
  }

  async execute(run, manifest, spec, controller) {
    run.status = 'running'; run.startedAt = this.clock().toISOString(); await this.callStore('updateRun', run);
    const provider = await this.providerFactory(spec.provider || spec.providerConfig || { baseUrl: spec.baseUrl, apiKey: spec.apiKey, model: spec.model }, { fetchImpl: spec.fetchImpl });
    // An explicitly injected grader remains authoritative for existing callers.
    // Built-in graders fill the gap for known objective suites when none was
    // supplied, while unknown suites continue to run without grading.
    const grader = this.grader || (isSupportedBenchmarkSuite(manifest.id) ? createBenchmarkGrader(manifest.id, spec.graderOptions || {}) : null);
    for (const task of manifest.tasks) {
      if (controller.signal.aborted) break;
      const startedAt = this.clock();
      let result;
      try {
        const completion = await provider.complete({ messages: task.messages, model: spec.model || spec.modelId, temperature: task.temperature ?? spec.temperature, max_tokens: task.max_tokens ?? spec.max_tokens, seed: spec.seed, signal: controller.signal });
        result = completion.usage ? { taskId: task.id, status: 'completed', output: completion.content, usage: completion.usage, latencyMs: this.clock() - startedAt, providerId: completion.id, modelSnapshotId: run.modelSnapshotId, metadata: { model: modelName(spec) } } : { taskId: task.id, status: 'failed', output: completion.content, usage: null, latencyMs: this.clock() - startedAt, providerId: completion.id, modelSnapshotId: run.modelSnapshotId, metadata: { model: modelName(spec) }, error: { code: 'MISSING_USAGE', message: 'Provider response did not include usage' } };
        if (grader) result.grade = await grader({ task, completion, run });
      } catch (error) {
        result = { taskId: task.id, status: 'failed', error: { code: error.code || 'PROVIDER_ERROR', message: error.message }, latencyMs: this.clock() - startedAt, modelSnapshotId: run.modelSnapshotId, metadata: { model: modelName(spec) } };
      }
      run.results.push(result);
      await this.callStore('saveTask', { id: crypto.randomUUID(), runId: run.id, taskId: task.id, prompt: task.prompt || task.messages?.[0]?.content || '', status: result.status, output: result.output, usage: result.usage, grade: result.grade, error: result.error, createdAt: this.clock().toISOString(), completedAt: this.clock().toISOString() });
      await this.callStore('saveResult', run.id, result);
      await this.callStore('updateRun', run);
    }
    if (controller.signal.aborted) run.status = 'cancelled';
    else if (run.results.some(r => r.status === 'failed')) run.status = 'failed';
    else run.status = 'completed';
    run.finishedAt = this.clock().toISOString(); run.completedAt = run.finishedAt;
    await this.callStore('updateRun', run);
  }

  async cancel(id) {
    const controller = this.active.get(id);
    const run = await this.get(id);
    if (!run) return null;
    if (controller) controller.abort();
    if (run.status === 'pending' || run.status === 'running') { run.status = 'cancelled'; run.finishedAt = this.clock().toISOString(); await this.callStore('updateRun', run); }
    return run;
  }

  async get(id) { return this.store.getRun ? this.store.getRun(id) : this.store.runs?.get(id); }
  async callStore(method, ...args) {
    if (typeof this.store[method] !== 'function') return undefined;
    if (method === 'updateRun' && this.store[method].length >= 2) return this.store[method](args[0].id, args[0]);
    if (method === 'saveResult' && args.length >= 2) {
      const result = args[1];
      return this.store[method]({ id: crypto.randomUUID(), runId: args[0], taskId: result.taskId, modelSnapshotId: result.modelSnapshotId, status: result.status, answer: result.output, usage: result.usage, latencyMs: result.latencyMs, grade: result.grade, error: result.error, metadata: result.metadata, createdAt: this.clock().toISOString(), completedAt: this.clock().toISOString() });
    }
    return this.store[method](...args);
  }
}

function modelName(spec) { return spec.model || spec.modelId || spec.provider?.model || 'unknown'; }

export function createRunner(options) { return new BenchmarkRunner(options); }

