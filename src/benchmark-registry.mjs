import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { manifestHash, validateManifest } from './manifests.mjs';

export const DEFAULT_DATASET_CACHE = 'F:\\CodexArtifacts\\work\\llm-arena\\datasets';

const LICENSES = {
  apache20: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
  mit: { name: 'MIT', url: 'https://opensource.org/license/mit' },
  ccby: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  ccbynd: { name: 'CC BY-ND 4.0', url: 'https://creativecommons.org/licenses/by-nd/4.0/' },
  mixed: { name: 'Mixed or source-specific terms', url: undefined }
};

const BUILTIN_ENTRIES = [
  { id: 'benchmark-smoke', name: 'Benchmark Smoke', version: '1.0.0', license: LICENSES.mit, source: 'fixtures/benchmark-smoke.json', adapter: 'manifest', bundled: true },
  { id: 'ifeval', name: 'IFEval', version: '1.0', license: LICENSES.apache20, source: 'https://github.com/google-research/google-research/tree/master/instruction_following_eval', adapter: 'ifeval', bundled: false },
  { id: 'mmlu', name: 'MMLU', version: '1.0', license: LICENSES.mixed, source: 'https://github.com/hendrycks/test', adapter: 'multiple-choice', bundled: false },
  { id: 'cmmlu', name: 'CMMLU', version: '1.0', license: LICENSES.mit, source: 'https://github.com/haonan-li/CMMLU', adapter: 'multiple-choice', bundled: false },
  { id: 'c-eval', aliases: ['ceval', 'c_eval'], name: 'C-Eval', version: '1.0', license: LICENSES.mit, source: 'https://github.com/SJTU-LIT/ceval', adapter: 'multiple-choice', bundled: false },
  { id: 'gsm8k', name: 'GSM8K', version: '1.0', license: LICENSES.mit, source: 'https://github.com/openai/grade-school-math', adapter: 'math', bundled: false },
  { id: 'math', name: 'MATH', version: '1.0', license: LICENSES.mit, source: 'https://github.com/hendrycks/math', adapter: 'math', bundled: false },
  { id: 'humaneval', aliases: ['human-eval'], name: 'HumanEval', version: '1.0', license: LICENSES.mit, source: 'https://github.com/openai/human-eval', adapter: 'code', bundled: false },
  { id: 'mbpp', name: 'MBPP', version: '1.0', license: LICENSES.mit, source: 'https://github.com/google-research/google-research/tree/master/mbpp', adapter: 'code', bundled: false },
  { id: 'truthfulqa', aliases: ['truthful-qa'], name: 'TruthfulQA', version: '1.0', license: LICENSES.mit, source: 'https://github.com/sylinrl/TruthfulQA', adapter: 'truthfulness', bundled: false },
  { id: 'longbench', name: 'LongBench', version: '1.0', license: LICENSES.mit, source: 'https://github.com/THUDM/LongBench', adapter: 'long-context', bundled: false },
  { id: 'mt-bench', aliases: ['mtbench'], name: 'MT-Bench', version: '1.0', license: LICENSES.mit, source: 'https://github.com/lm-sys/FastChat/tree/main/fastchat/llm_judge', adapter: 'multi-turn-judge', bundled: false },
  { id: 'alpacaeval-2', aliases: ['alpacaeval', 'alpaca-eval-2.0'], name: 'AlpacaEval 2.0', version: '2.0', license: LICENSES.ccby, source: 'https://github.com/tatsu-lab/alpaca_eval', adapter: 'pairwise-judge', bundled: false },
  { id: 'livebench', name: 'LiveBench', version: '1.0', license: LICENSES.apache20, source: 'https://github.com/LiveBench/LiveBench', adapter: 'live', bundled: false }
];

export const BENCHMARK_MANIFESTS = Object.freeze(BUILTIN_ENTRIES.map(entry => Object.freeze({ ...entry })));

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  return value;
}

function hashBytes(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }
function safePart(value) { return String(value).replace(/[^a-zA-Z0-9._-]+/g, '_'); }
function canonicalId(id) {
  const value = String(id).toLowerCase();
  return BUILTIN_ENTRIES.find(item => item.id === value || item.aliases?.includes(value))?.id || value;
}

function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object' || !entry.id) throw new TypeError('benchmark entry id is required');
  if (!entry.version) throw new TypeError(`benchmark ${entry.id} version is required`);
  return { ...entry, id: canonicalId(entry.id), license: entry.license || LICENSES.mixed, bundled: Boolean(entry.bundled) };
}

async function sourceBytes(source, fetchImpl, { literal = false } = {}) {
  if (source instanceof Uint8Array || Buffer.isBuffer(source)) return Buffer.from(source);
  if (literal) return Buffer.from(typeof source === 'string' ? source : JSON.stringify(source));
  if (typeof source === 'string' && /^https?:\/\//i.test(source)) {
    const response = await fetchImpl(source);
    if (!response.ok) throw new Error(`dataset download failed with HTTP ${response.status}`);
    const body = typeof response.arrayBuffer === 'function' ? await response.arrayBuffer() : await response.text();
    return Buffer.from(body);
  }
  if (typeof source === 'string') return fs.readFile(source);
  if (source !== undefined) return Buffer.from(typeof source === 'string' ? source : JSON.stringify(source));
  throw new TypeError('dataset source or content is required');
}

function parseDataset(text) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : (Array.isArray(parsed.data) ? parsed.data : [parsed]);
  } catch {
    return trimmed.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  }
}

function taskFromRow(row, index, adapter) {
  const id = String(row.id ?? row.task_id ?? row.question_id ?? `${adapter || 'task'}-${index + 1}`);
  if (Array.isArray(row.messages)) return { ...row, id, messages: row.messages };
  const prompt = row.prompt ?? row.question ?? row.instruction ?? row.problem ?? row.query ?? row.input;
  if (typeof prompt !== 'string') throw new TypeError(`dataset row ${index} requires prompt, question, instruction, problem or query`);
  return { ...row, id, prompt, messages: [{ role: 'user', content: prompt }] };
}

export function createTaskSnapshot(manifest, { limit } = {}) {
  const normalizedManifest = manifest?.suite_id && !manifest?.id ? { ...manifest, id: manifest.suite_id } : manifest;
  const validated = validateManifest(normalizedManifest);
  const tasks = Number.isInteger(limit) && limit >= 0 ? validated.tasks.slice(0, limit) : validated.tasks;
  const snapshot = {
    suiteId: validated.id || validated.suite_id,
    suiteVersion: validated.version,
    tasks: tasks.map(task => ({ ...task })),
    taskCount: tasks.length
  };
  snapshot.hash = manifestHash(stable(snapshot));
  snapshot.id = `${snapshot.suiteId}@${snapshot.suiteVersion}:${snapshot.hash.slice(0, 16)}`;
  return snapshot;
}

export class BenchmarkRegistry {
  constructor({ cacheDir = DEFAULT_DATASET_CACHE, fetchImpl = globalThis.fetch, entries = BENCHMARK_MANIFESTS, baseDir = process.cwd() } = {}) {
    this.cacheDir = cacheDir;
    this.fetch = fetchImpl;
    this.baseDir = baseDir;
    this.entries = new Map();
    for (const entry of entries) this.register(entry);
  }

  register(entry) {
    const value = normalizeEntry(entry);
    this.entries.set(value.id, value);
    for (const alias of value.aliases || []) this.entries.set(String(alias).toLowerCase(), value);
    return { ...value };
  }

  get(id) { const value = this.entries.get(String(id).toLowerCase()); return value && { ...value }; }
  list() { return [...new Set(this.entries.values())].map(entry => ({ ...entry })); }

  async cacheDataset(id, { source, content, sha256, fileName, license, metadata = {} } = {}) {
    const entry = this.get(id);
    if (!entry) throw new Error(`unknown benchmark: ${id}`);
    const bytes = await sourceBytes(content ?? source, this.fetch, { literal: content !== undefined });
    const actualSha256 = hashBytes(bytes);
    if (sha256 && actualSha256.toLowerCase() !== String(sha256).toLowerCase()) throw new Error(`dataset SHA-256 mismatch for ${entry.id}`);
    await fs.mkdir(this.cacheDir, { recursive: true });
    const target = path.join(this.cacheDir, fileName || `${safePart(entry.id)}-${safePart(entry.version)}.jsonl`);
    await fs.writeFile(target, bytes);
    const record = { benchmarkId: entry.id, version: entry.version, path: target, bytes: bytes.length, sha256: actualSha256, license: license || entry.license, metadata };
    await fs.writeFile(`${target}.metadata.json`, JSON.stringify(record, null, 2));
    return { ...record };
  }

  async createTaskSnapshot(id, { manifest, datasetPath, datasetFile, limit } = {}) {
    const entry = this.get(id);
    if (!entry) throw new Error(`unknown benchmark: ${id}`);
    let value;
    if (manifest) {
      if (typeof manifest === 'string') {
        const file = path.isAbsolute(manifest) ? manifest : path.resolve(this.baseDir, manifest);
        value = JSON.parse(await fs.readFile(file, 'utf8'));
      } else value = manifest;
    } else if (entry.bundled) {
      value = JSON.parse(await fs.readFile(path.resolve(this.baseDir, 'fixtures/benchmark-smoke.json'), 'utf8'));
    } else {
      const file = datasetPath || datasetFile || path.join(this.cacheDir, `${safePart(entry.id)}-${safePart(entry.version)}.jsonl`);
      const rows = parseDataset(await fs.readFile(file, 'utf8'));
      value = { id: entry.id, version: entry.version, tasks: rows.map((row, index) => taskFromRow(row, index, entry.adapter)) };
    }
    if (value.suite_id && !value.id) value = { ...value, id: value.suite_id };
    const snapshot = createTaskSnapshot(value, { limit });
    return { ...snapshot, license: entry.license, adapter: entry.adapter, dataset: entry.id };
  }
}

export default BenchmarkRegistry;

export const BUILTIN_BENCHMARKS = BENCHMARK_MANIFESTS;
export const createBenchmarkRegistry = options => new BenchmarkRegistry(options);
