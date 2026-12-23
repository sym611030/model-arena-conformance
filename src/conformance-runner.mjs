import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createProvider } from './provider.mjs';
import { loadBenchmarkManifest } from './manifests.mjs';

const SIDES = Object.freeze(['official', 'vendor']);
const SECRET_KEY = /(?:api[-_]?key|authorization|password|secret|token|credential|private)/i;

function now(clock) {
  const value = clock?.();
  return value instanceof Date ? value.toISOString() : new Date(value || Date.now()).toISOString();
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  }
  return value;
}

function digest(value) {
  return crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(stable(value))).digest('hex');
}

function withoutHash(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const copy = { ...value };
  delete copy.hash;
  delete copy.protocolHash;
  return copy;
}

/** Compute the locked protocol identity without making a declared hash part of itself. */
export function protocolHash(protocol = {}) {
  const canonicalKeys = [
    'benchmarkId', 'benchmarkVersion', 'datasetSha256', 'taskSplit', 'promptTemplate',
    'systemPrompt', 'responseFormat', 'fewShot', 'sampling', 'seed', 'outputLimit', 'reasoningControls',
    'tools', 'sandbox', 'judge', 'graderVersion', 'retryPolicy', 'timeoutPolicy', 'regionPolicy'
  ];
  // EvaluationProtocol records use this canonical field set. Keeping the
  // fallback makes the helper useful for lightweight injected protocols too.
  if (canonicalKeys.some(key => Object.prototype.hasOwnProperty.call(protocol || {}, key))) {
    return digest(Object.fromEntries(canonicalKeys.map(key => [key, protocol?.[key]])));
  }
  return digest(withoutHash(protocol));
}
export const computeProtocolHash = protocolHash;

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !SECRET_KEY.test(key))
    .map(([key, item]) => [key, redact(item)]));
}

function serializable(value) {
  if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'undefined') return undefined;
  if (Array.isArray(value)) return value.map(serializable).filter(item => item !== undefined);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializable(item)]).filter(([, item]) => item !== undefined));
}

function modelFor(side, sideSpec, spec, protocol) {
  return sideSpec?.model || sideSpec?.modelId || spec?.[`${side}Model`] || spec?.model || spec?.modelId || protocol?.model;
}

function sideSpecFor(spec, side) {
  const direct = spec?.[side];
  const alternate = spec?.[`${side}Provider`];
  const endpoints = spec?.endpoints?.[side];
  const value = direct ?? alternate ?? endpoints;
  if (value && typeof value.complete === 'function') return { provider: value };
  return value && typeof value === 'object' ? value : {};
}

function sideMetadata(side, sideSpec, model) {
  const config = sideSpec?.provider && typeof sideSpec.provider === 'object' && typeof sideSpec.provider.complete !== 'function'
    ? sideSpec.provider : sideSpec;
  return redact({
    side,
    providerId: config?.providerId || config?.id || config?.provider,
    endpoint: config?.baseUrl || config?.endpoint,
    requestedModel: model,
    returnedModel: config?.returnedModel,
    region: config?.region,
    apiVersion: config?.apiVersion,
    deploymentVersion: config?.deploymentVersion,
    metadata: config?.metadata
  });
}

function completionContent(completion) {
  if (typeof completion === 'string') return completion;
  if (!completion || typeof completion !== 'object') return '';
  return completion.content ?? completion.choices?.[0]?.message?.content ?? completion.choices?.[0]?.text ?? '';
}

function hasUsage(completion) {
  return completion && completion.usage !== undefined && completion.usage !== null;
}

function errorRecord(error, fallback = 'PROVIDER_ERROR') {
  return { code: error?.code || fallback, message: error?.message || String(error || fallback), status: error?.status, retryable: error?.retryable };
}

function requestFor(task, model, protocol, spec, signal) {
  const sampling = protocol?.sampling || {};
  const request = {
    messages: task.messages,
    model,
    temperature: task.temperature ?? sampling.temperature ?? spec?.temperature,
    top_p: task.top_p ?? sampling.top_p ?? spec?.top_p,
    max_tokens: task.max_tokens ?? sampling.max_tokens ?? spec?.max_tokens,
    seed: task.seed ?? sampling.seed ?? spec?.seed,
    response_format: task.response_format ?? protocol?.responseFormat ?? spec?.response_format,
    stop: task.stop ?? sampling.stop ?? spec?.stop,
    signal
  };
  return Object.fromEntries(Object.entries(request).filter(([, value]) => value !== undefined));
}

function providerConfig(side, sideSpec, model) {
  const nested = sideSpec?.provider && typeof sideSpec.provider === 'object' && typeof sideSpec.provider.complete !== 'function'
    ? sideSpec.provider : sideSpec;
  return { ...(nested || {}), side, role: side, model };
}

/**
 * Coordinates two endpoint executions over one immutable manifest and protocol.
 * Each side is persisted as a normal task/result record, with side and pair
 * provenance in metadata so existing stores remain usable.
 */
export class ConformanceRunner {
  constructor({ store, providerFactory = createProvider, grader, clock = () => new Date() } = {}) {
    if (!store) throw new TypeError('store is required');
    this.store = store;
    this.providerFactory = providerFactory;
    this.grader = grader;
    this.clock = clock;
    this.active = new Map();
  }

  async start(spec = {}) {
    const manifest = await loadBenchmarkManifest(spec.manifest || spec.suite || spec.manifestSource);
    const protocol = await loadProtocol(spec.protocol || spec.protocolSource || {});
    const check = this.checkProtocol(spec, protocol);
    if (spec.idempotencyKey && typeof this.store.findRunByIdempotency === 'function') {
      const existing = await this.store.findRunByIdempotency(spec.idempotencyKey);
      if (existing) return existing;
    }
    const id = spec.id || crypto.randomUUID();
    const models = SIDES.map(side => modelFor(side, sideSpecFor(spec, side), spec, protocol));
    const modelSnapshotId = spec.modelSnapshotId || spec.canonicalModelId || models.find(Boolean) || `${manifest.id}-conformance`;
    const metadata = {
      ...(clone(spec.metadata) || {}),
      kind: 'conformance-paired',
      protocolHash: check.protocolHash,
      protocolMatch: check.match,
      protocolCheck: check,
      manifestHash: manifest.hash,
      sides: Object.fromEntries(SIDES.map(side => [side, sideMetadata(side, sideSpecFor(spec, side), modelFor(side, sideSpecFor(spec, side), spec, protocol))])),
      protocolSnapshot: redact(protocol),
      resumeSpec: resumableSpec(spec)
    };
    const run = {
      id,
      status: 'pending',
      suite: manifest.id,
      suiteId: manifest.id,
      suiteVersion: manifest.version,
      taskSnapshot: manifest.hash,
      promptTemplate: protocol.promptTemplate || spec.promptTemplate || 'benchmark-task',
      modelSnapshotId,
      graderVersion: protocol.graderVersion || spec.graderVersion || 'v1',
      manifestHash: manifest.hash,
      protocolHash: check.protocolHash,
      protocolMatch: check.match,
      seed: Number.isInteger(spec.seed) ? spec.seed : Number.isInteger(protocol?.sampling?.seed) ? protocol.sampling.seed : 0,
      createdAt: now(this.clock),
      startedAt: undefined,
      completedAt: undefined,
      idempotencyKey: spec.idempotencyKey,
      metadata,
      results: []
    };
    const persisted = await this.callStore('createRun', run);
    if (persisted?.id && persisted.id !== run.id) return persisted;
    if (!check.match) {
      run.status = 'failed';
      run.failure = { code: 'PROTOCOL_MISMATCH', message: 'Official and vendor protocol hashes do not match', details: check };
      run.failureState = 'protocol_mismatch';
      run.metadata = { ...run.metadata, failureState: 'protocol_mismatch' };
      run.finishedAt = now(this.clock);
      run.completedAt = run.finishedAt;
      await this.callStore('updateRun', run);
      return run;
    }
    const controller = new AbortController();
    const promise = this.execute(run, manifest, protocol, spec, controller, { resume: false })
      .catch(async error => {
        run.status = controller.signal.aborted ? 'cancelled' : 'failed';
        run.failure = errorRecord(error, 'RUN_FAILED');
        run.failureState = controller.signal.aborted ? 'cancelled' : 'runner_failed';
        run.metadata = { ...run.metadata, failureState: run.failureState };
        run.finishedAt = now(this.clock);
        run.completedAt = run.finishedAt;
        await this.callStore('updateRun', run);
        return run;
      })
      .finally(() => this.active.delete(run.id));
    this.active.set(run.id, { controller, promise, run, manifest, protocol, spec });
    return run;
  }

  async run(spec = {}) {
    const started = await this.start(spec);
    const active = this.active.get(started.id);
    if (active) await active.promise;
    return (await this.get(started.id)) || started;
  }

  async resume(id, spec = {}) {
    const existing = await this.get(id);
    if (!existing) return null;
    if (this.active.has(id)) return this.active.get(id).promise;
    const source = { ...(existing.metadata?.resumeSpec || {}), ...spec, id };
    const manifest = await loadBenchmarkManifest(source.manifest || source.suite || source.manifestSource || existing.suiteId);
    const protocol = await loadProtocol(source.protocol || source.protocolSource || existing.metadata?.protocolSnapshot || {});
    const check = this.checkProtocol(source, protocol, existing.protocolHash || existing.metadata?.protocolHash);
    const run = { ...existing, status: 'pending', metadata: { ...(existing.metadata || {}), resumedAt: now(this.clock), protocolCheck: check }, results: existing.results || [] };
    if (!check.match) {
      run.status = 'failed'; run.failure = { code: 'PROTOCOL_MISMATCH', message: 'Protocol hash changed while resuming', details: check }; run.failureState = 'protocol_mismatch';
      await this.callStore('updateRun', run); return run;
    }
    const controller = new AbortController();
    const promise = this.execute(run, manifest, protocol, source, controller, { resume: true })
      .catch(async error => { run.status = 'failed'; run.failure = errorRecord(error, 'RUN_FAILED'); run.failureState = 'runner_failed'; await this.callStore('updateRun', run); return run; })
      .finally(() => this.active.delete(id));
    this.active.set(id, { controller, promise, run, manifest, protocol, spec: source });
    await promise;
    return (await this.get(id)) || run;
  }

  checkProtocol(spec, protocol, expectedHash) {
    const computed = protocolHash(protocol);
    const declared = protocol?.protocolHash || protocol?.hash;
    const supplied = expectedHash || spec?.protocolHash;
    const sideHashes = SIDES.map(side => {
      const sideValue = sideSpecFor(spec, side);
      return sideValue?.protocolHash || sideValue?.protocol?.protocolHash || sideValue?.protocol?.hash;
    }).filter(Boolean);
    const values = [declared, supplied, ...sideHashes].filter(Boolean);
    const mismatches = values.filter(value => value !== computed);
    return { protocolHash: computed, declaredHash: declared, suppliedHash: supplied, sideHashes, match: mismatches.length === 0, mismatches };
  }

  async execute(run, manifest, protocol, spec, controller, { resume = false } = {}) {
    run.status = 'running'; run.startedAt = run.startedAt || now(this.clock);
    await this.callStore('updateRun', run);
    const providers = {};
    const providerErrors = {};
    for (const side of SIDES) {
      try { providers[side] = await this.createProvider(side, spec, protocol, manifest, run, controller.signal); }
      catch (error) { providerErrors[side] = errorRecord(error, 'PROVIDER_INIT_FAILED'); }
    }
    const grader = this.grader || spec.grader;
    for (const task of manifest.tasks) {
      if (controller.signal.aborted) break;
      const previous = pairFromRun(run, task.id) || pairFromStore(this.store, run.id, task.id);
      const sideResults = {};
      const reusedSides = new Set();
      await Promise.all(SIDES.map(async side => {
        if (resume && previous?.[side]?.status === 'completed') {
          sideResults[side] = previous[side];
          reusedSides.add(side);
          return;
        }
        sideResults[side] = await this.executeSide({ side, task, provider: providers[side], providerError: providerErrors[side], model: modelFor(side, sideSpecFor(spec, side), spec, protocol), protocol, spec, run, manifest, grader, signal: controller.signal });
      }));
      const pairStatus = SIDES.every(side => sideResults[side]?.status === 'completed') ? 'completed' : 'failed';
      const pair = { taskId: task.id, status: pairStatus, protocolHash: run.protocolHash, official: sideResults.official, vendor: sideResults.vendor, createdAt: now(this.clock) };
      const index = run.results.findIndex(item => item.taskId === task.id);
      if (index >= 0) run.results[index] = pair; else run.results.push(pair);
      for (const side of SIDES) if (!reusedSides.has(side)) await this.persistSide(run, task, sideResults[side]);
      await this.callStore('updateRun', run);
    }
    if (controller.signal.aborted) {
      run.status = 'cancelled'; run.failureState = 'cancelled'; run.metadata = { ...(run.metadata || {}), failureState: 'cancelled' };
    } else if (run.results.some(pair => pair.status === 'failed')) {
      run.status = 'failed';
      run.failureState = run.results.some(pair => pair.official?.status === 'failed' && pair.vendor?.status === 'failed') ? 'both_sides_failed' : 'partial_failure';
      run.metadata = { ...(run.metadata || {}), failureState: run.failureState };
    } else run.status = 'completed';
    run.finishedAt = now(this.clock); run.completedAt = run.finishedAt;
    await this.callStore('updateRun', run);
    return run;
  }

  async createProvider(side, spec, protocol, manifest, run, signal) {
    const sideSpec = sideSpecFor(spec, side);
    const injected = sideSpec?.provider && typeof sideSpec.provider.complete === 'function' ? sideSpec.provider : (sideSpec?.complete ? sideSpec : undefined);
    if (injected) return injected;
    const model = modelFor(side, sideSpec, spec, protocol);
    return this.providerFactory(providerConfig(side, sideSpec, model), { side, role: side, protocol, manifest, run, signal, fetchImpl: spec.fetchImpl });
  }

  async executeSide({ side, task, provider, providerError, model, protocol, spec, run, manifest, grader, signal }) {
    const started = Date.now();
    const request = requestFor(task, model, protocol, spec, signal);
    const base = { taskId: task.id, side, status: 'failed', modelSnapshotId: run.modelSnapshotId, protocolHash: run.protocolHash, manifestHash: manifest.hash, requestedModel: model, requestHash: digest({ ...request, signal: undefined }), metadata: { side, pairedRunId: run.id } };
    if (providerError) return { ...base, error: providerError, errorType: providerError.code, latencyMs: 0 };
    try {
      const completion = await provider.complete(request);
      const output = completionContent(completion);
      const returnedModel = completion?.model || completion?.raw?.model;
      const responseHash = digest(completion ?? output);
      const result = { ...base, status: hasUsage(completion) ? 'completed' : 'failed', output, usage: completion?.usage ?? null, latencyMs: Date.now() - started, providerId: completion?.id, returnedModel, finishReason: completion?.finish_reason ?? completion?.finishReason, responseHash, rawMetadata: redact(completion?.raw || {}), metadata: { side, pairedRunId: run.id, providerModel: completion?.model } };
      if (!hasUsage(completion)) result.error = { code: 'MISSING_USAGE', message: 'Provider response did not include usage' };
      if (grader) {
        try { result.grade = await grader({ task, completion, run, side, protocol }); }
        catch (error) { result.status = 'failed'; result.error = errorRecord(error, 'GRADER_ERROR'); result.errorType = 'GRADER_ERROR'; }
      }
      if (result.error) result.errorType = result.error.code;
      return result;
    } catch (error) {
      const detail = errorRecord(error);
      return { ...base, status: 'failed', error: detail, errorType: detail.code, latencyMs: Date.now() - started };
    }
  }

  async persistSide(run, task, result) {
    const timestamp = now(this.clock);
    const evidence = {
      id: crypto.randomUUID(), pairedRunId: run.id, runId: run.id, taskId: task.id, side: result.side,
      requestHash: result.requestHash, responseHash: result.responseHash, requestedModel: result.requestedModel,
      returnedModel: result.returnedModel, answer: result.output, grade: result.grade, usage: result.usage,
      latencyMs: result.latencyMs, finishReason: result.finishReason, errorType: result.errorType,
      protocolHash: run.protocolHash, manifestHash: run.manifestHash, rawMetadata: redact(result.rawMetadata || {}),
      metadata: {
        ...(result.metadata || {}), side: result.side, pairedRunId: run.id,
        requestHash: result.requestHash, responseHash: result.responseHash,
        requestedModel: result.requestedModel, returnedModel: result.returnedModel,
        finishReason: result.finishReason, errorType: result.errorType,
        protocolHash: run.protocolHash, manifestHash: run.manifestHash
      }, createdAt: timestamp, completedAt: timestamp
    };
    if (typeof this.store.saveEvidence === 'function') await this.store.saveEvidence(evidence);
    await this.callStore('saveTask', { id: crypto.randomUUID(), runId: run.id, taskId: task.id, prompt: task.prompt || task.messages?.[0]?.content || '', status: result.status, output: result.output, usage: result.usage, grade: result.grade, error: result.error, createdAt: timestamp, completedAt: timestamp, metadata: evidence.metadata });
    await this.callStore('saveResult', { id: crypto.randomUUID(), runId: run.id, taskId: task.id, modelSnapshotId: run.modelSnapshotId, status: result.status, answer: result.output, usage: result.usage, latencyMs: result.latencyMs, grade: result.grade, error: result.error, createdAt: timestamp, completedAt: timestamp, metadata: evidence.metadata, side: result.side, pairedRunId: run.id, protocolHash: run.protocolHash, requestHash: result.requestHash, responseHash: result.responseHash, requestedModel: result.requestedModel, returnedModel: result.returnedModel, finishReason: result.finishReason, errorType: result.errorType, rawMetadata: evidence.rawMetadata });
  }

  async cancel(id) {
    const active = this.active.get(id);
    const run = await this.get(id);
    if (!run) return null;
    if (active) active.controller.abort();
    if (run.status === 'pending' || run.status === 'running') { run.status = 'cancelled'; run.failureState = 'cancelled'; run.finishedAt = now(this.clock); await this.callStore('updateRun', run); }
    return run;
  }

  async get(id) { return this.store.getRun ? this.store.getRun(id) : this.store.runs?.get(id); }

  async callStore(method, ...args) {
    if (typeof this.store[method] !== 'function') return undefined;
    if (method === 'updateRun' && this.store[method].length >= 2) return this.store[method](args[0].id, args[0]);
    return this.store[method](...args);
  }
}

function pairFromRun(run, taskId) {
  return run?.results?.find(item => item.taskId === taskId);
}

function pairFromStore(store, runId, taskId) {
  if (typeof store.listResultsByRun !== 'function') return undefined;
  const rows = store.listResultsByRun(runId).filter(row => row.taskId === taskId);
  if (!rows.length) return undefined;
  const pair = {};
  for (const row of rows) {
    const side = row.metadata?.side || row.side;
    if (SIDES.includes(side)) pair[side] = { ...row, output: row.answer, status: row.status };
  }
  return pair;
}

function resumableSpec(spec) {
  const safe = redact(serializable(spec) || {});
  delete safe.fetchImpl;
  delete safe.officialProvider;
  delete safe.vendorProvider;
  if (safe.official?.complete) delete safe.official.complete;
  if (safe.vendor?.complete) delete safe.vendor.complete;
  return safe;
}

async function loadProtocol(source) {
  if (!source) return {};
  if (typeof source === 'object') return clone(source);
  if (typeof source !== 'string') throw new TypeError('protocol source must be an object or path');
  const file = path.isAbsolute(source) ? source : path.join(process.cwd(), source);
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

export function createConformanceRunner(options) { return new ConformanceRunner(options); }
export default ConformanceRunner;
