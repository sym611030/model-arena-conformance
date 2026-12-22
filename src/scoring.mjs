import { createHash } from 'node:crypto';

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/** Objective graders are deliberately deterministic and side-effect free. */
export function gradeObjective(answer, rubric = {}) {
  const type = rubric.type ?? rubric.kind ?? 'exact';
  let passed = false;
  let score = 0;
  let explicitScore = false;
  let expected = rubric.expected ?? rubric.answer;
  if (type === 'exact') passed = String(answer ?? '').trim() === String(expected ?? '').trim();
  else if (type === 'contains') {
    const terms = Array.isArray(expected) ? expected : [expected];
    passed = terms.every((term) => String(answer ?? '').toLowerCase().includes(String(term).toLowerCase()));
  } else if (type === 'regex') passed = new RegExp(String(rubric.pattern ?? expected), rubric.flags ?? 'i').test(String(answer ?? ''));
  else if (type === 'numeric') {
    const actual = Number(answer); const target = Number(expected); const tolerance = Number(rubric.tolerance ?? 0);
    passed = Number.isFinite(actual) && Number.isFinite(target) && Math.abs(actual - target) <= tolerance;
  } else if (type === 'json') {
    try { passed = deepMatch(typeof answer === 'string' ? JSON.parse(answer) : answer, expected); } catch { passed = false; }
  } else if (type === 'custom' && typeof rubric.grader === 'function') {
    const result = rubric.grader(answer, rubric); passed = Boolean(result?.passed ?? result); score = finite(result?.score) ? result.score : 0; explicitScore = finite(result?.score);
  } else throw new TypeError(`unsupported objective rubric type: ${type}`);
  if (!explicitScore) score = passed ? 1 : 0;
  return { passed, score, maxScore: rubric.maxScore ?? 1, type, expected, details: rubric.details };
}

function deepMatch(actual, expected) {
  if (expected === undefined) return true;
  if (expected === null || typeof expected !== 'object') return actual === expected;
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length && expected.every((value, index) => deepMatch(actual[index], value));
  return actual !== null && typeof actual === 'object' && Object.entries(expected).every(([key, value]) => deepMatch(actual[key], value));
}

export const gradeObjectiveTask = gradeObjective;

/** Parse only the JSON object that a judge is allowed to return. */
export function validateJudgeJson(input, options = {}) {
  let value = input;
  if (typeof input === 'string') {
    try { value = JSON.parse(input); } catch (error) { return { valid: false, error: 'invalid JSON', cause: error.message }; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { valid: false, error: 'judge response must be an object' };
  const required = options.required ?? ['score', 'rationale'];
  const allowed = options.allowed ?? [...required, 'label', 'confidence', 'criteria'];
  const missing = required.filter((key) => value[key] === undefined);
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (missing.length || (options.rejectUnknown !== false && unknown.length)) return { valid: false, error: missing.length ? `missing fields: ${missing.join(', ')}` : `unknown fields: ${unknown.join(', ')}`, missing, unknown };
  if (!finite(Number(value.score)) || Number(value.score) < (options.minScore ?? 0) || Number(value.score) > (options.maxScore ?? 1)) return { valid: false, error: 'score must be within bounds' };
  if (typeof value.rationale !== 'string' || value.rationale.trim() === '') return { valid: false, error: 'rationale must be a non-empty string' };
  if (value.confidence !== undefined && (!finite(Number(value.confidence)) || Number(value.confidence) < 0 || Number(value.confidence) > 1)) return { valid: false, error: 'confidence must be between 0 and 1' };
  return { valid: true, value: { ...value, score: Number(value.score), ...(value.confidence === undefined ? {} : { confidence: Number(value.confidence) }) } };
}

export const parseJudgeJson = validateJudgeJson;

export function eloExpected(ratingA, ratingB) { return 1 / (1 + 10 ** ((ratingB - ratingA) / 400)); }

export function updateElo(ratingA, ratingB, outcome, options = {}) {
  const k = options.k ?? 32;
  const expectedA = eloExpected(ratingA, ratingB);
  const actualA = outcome === 'tie' || outcome === 0.5 ? 0.5 : (outcome === 'A' || outcome === 1 ? 1 : 0);
  return { ratingA: ratingA + k * (actualA - expectedA), ratingB: ratingB + k * ((1 - actualA) - (1 - expectedA)), expectedA, expectedB: 1 - expectedA, actualA };
}

export function updateEloRatings(ratings, matches, options = {}) {
  const next = { ...ratings };
  for (const match of matches) {
    const a = next[match.a] ?? options.initial ?? 1500;
    const b = next[match.b] ?? options.initial ?? 1500;
    const updated = updateElo(a, b, match.outcome ?? match.winner, options);
    next[match.a] = updated.ratingA; next[match.b] = updated.ratingB;
  }
  return next;
}

/** Bradley-Terry maximum-likelihood fit using stable iterative MM updates. */
export function bradleyTerry(ratingsOrMatches, maybeMatches, options = {}) {
  const matches = Array.isArray(ratingsOrMatches) ? ratingsOrMatches : maybeMatches;
  const names = [...new Set((matches ?? []).flatMap((m) => [m.a, m.b]))];
  const wins = Object.fromEntries(names.map((name) => [name, 0]));
  const strengths = Object.fromEntries(names.map((name) => [name, 1]));
  for (const match of matches ?? []) {
    if (match.outcome === 'tie' || match.winner === 'tie' || match.outcome === 0.5) { wins[match.a] += 0.5; wins[match.b] += 0.5; }
    else if (match.outcome === 'A' || match.winner === 'A' || match.outcome === 1) wins[match.a] += 1;
    else wins[match.b] += 1;
  }
  const maxIterations = options.maxIterations ?? 1000;
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const next = {};
    for (const i of names) {
      let denominator = 0;
      for (const match of matches ?? []) {
        if (match.a === i) denominator += 1 / (strengths[i] + strengths[match.b]);
        else if (match.b === i) denominator += 1 / (strengths[i] + strengths[match.a]);
      }
      next[i] = denominator ? wins[i] / denominator : strengths[i];
    }
    const scale = names.reduce((sum, name) => sum + Math.log(next[name] || 1), 0) / Math.max(names.length, 1);
    let delta = 0;
    for (const name of names) { next[name] = (next[name] || 1) / Math.exp(scale); delta = Math.max(delta, Math.abs(next[name] - strengths[name])); }
    Object.assign(strengths, next); if (delta < (options.tolerance ?? 1e-8)) break;
  }
  const scale = options.scale ?? 400;
  const out = Object.fromEntries(names.map((name) => [name, 1500 + scale * Math.log2(strengths[name]) ]));
  return options.returnStrengths ? { ratings: out, strengths } : out;
}

export const updateBradleyTerry = bradleyTerry;

function seededRandom(seed) {
  let state = Number.parseInt(createHash('sha256').update(String(seed)).digest('hex').slice(0, 8), 16) || 1;
  return () => { state = (1664525 * state + 1013904223) >>> 0; return state / 2 ** 32; };
}

export function bootstrapConfidenceInterval(values, statistic = (sample) => sample.reduce((sum, x) => sum + x, 0) / sample.length, options = {}) {
  const data = values.filter(finite); const iterations = options.iterations ?? 2000; const alpha = options.alpha ?? 0.05;
  if (!data.length) return { estimate: null, lower: null, upper: null, samples: 0 };
  const random = options.random ?? seededRandom(options.seed ?? 'arena-bootstrap'); const estimates = [];
  for (let i = 0; i < iterations; i += 1) { const sample = Array.from({ length: data.length }, () => data[Math.floor(random() * data.length)]); estimates.push(statistic(sample)); }
  estimates.sort((a, b) => a - b); const quantile = (p) => estimates[Math.min(estimates.length - 1, Math.max(0, Math.floor(p * estimates.length)))];
  return { estimate: statistic(data), lower: quantile(alpha / 2), upper: quantile(1 - alpha / 2), samples: data.length, iterations, alpha };
}

export const bootstrapCI = bootstrapConfidenceInterval;

export function aggregateEfficiency(records, options = {}) {
  const valid = records.filter((record) => record && record.status !== 'failed' && record.status !== 'pending');
  const total = (key) => valid.reduce((sum, record) => sum + (Number(record[key] ?? record.usage?.[key]) || 0), 0);
  const totalTokens = total('totalTokens') || total('tokens') || (total('promptTokens') + total('completionTokens'));
  const latencyMs = total('latencyMs'); const quality = valid.map((record) => Number(record.score ?? record.grade?.score)).filter(finite);
  const qualityMean = quality.length ? quality.reduce((sum, value) => sum + value, 0) / quality.length : null;
  return { count: valid.length, totalTokens, promptTokens: total('promptTokens'), completionTokens: total('completionTokens'), latencyMs, meanLatencyMs: valid.length ? latencyMs / valid.length : null, qualityMean, qualityPer1kTokens: qualityMean !== null && totalTokens ? qualityMean / totalTokens * 1000 : null, tokensPerSecond: latencyMs ? totalTokens / (latencyMs / 1000) : null, ...options.metadata };
}

export const aggregateEfficiencyMetrics = aggregateEfficiency;
