import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pairTaskDeltas,
  pairedBootstrapConfidenceInterval,
  relativeDelta,
  evidenceCompleteness,
  summarizePairedComparison,
  evaluateReleaseGate
} from '../src/conformance-stats.mjs';

const pairs = [
  { taskId: 't1', official: { score: 0.8, status: 'completed' }, vendor: { grade: { score: 0.9 }, status: 'completed' } },
  { taskId: 't2', official: { grade: { score: 0.6 }, status: 'completed' }, vendor: { score: 0.5, status: 'completed' } },
  { taskId: 't3', official: { score: 0.7, status: 'completed' }, vendor: { status: 'failed' } }
];

test('paired task deltas preserve task identity and failed evidence', () => {
  const deltas = pairTaskDeltas(pairs);
  assert.ok(Math.abs(deltas[0].absoluteDelta - 0.1) < 1e-12);
  assert.ok(Math.abs(deltas[1].absoluteDelta + 0.1) < 1e-12);
  assert.ok(Math.abs(deltas[0].relativeDelta - 0.125) < 1e-12);
  assert.equal(deltas[2].valid, false);
  assert.equal(deltas[2].failed, true);
  assert.equal(deltas[2].taskId, 't3');
});

test('paired bootstrap confidence intervals are deterministic', () => {
  const one = pairedBootstrapConfidenceInterval([0.1, -0.1], { iterations: 100, seed: 'paired-fixture' });
  const two = pairedBootstrapConfidenceInterval([0.1, -0.1], { iterations: 100, seed: 'paired-fixture' });
  assert.deepEqual(one, two);
  assert.equal(one.estimate, 0);
  assert.equal(one.samples, 2);
});

test('comparison summary calculates paired means, relative delta and evidence completeness', () => {
  const summary = summarizePairedComparison(pairs, {
    bootstrap: { iterations: 100, seed: 'summary-fixture' },
    thresholds: { minValidPairs: 2, minEvidenceCompleteness: 0.6 }
  });
  assert.equal(summary.officialScore, 0.7);
  assert.equal(summary.vendorScore, 0.7);
  assert.equal(summary.absoluteDelta, 0);
  assert.equal(summary.relativeDelta, 0);
  assert.equal(summary.validPairs, 2);
  assert.equal(summary.failedPairs, 1);
  assert.equal(summary.evidenceCompleteness.completePairs, 2);
  assert.equal(summary.evidenceCompleteness.totalPairs, 3);
});

test('release gate distinguishes protocol, evidence, warning, failure and pass states', () => {
  const base = { validPairs: 3, evidenceCompleteness: { ratio: 1 }, absoluteDelta: 0 };
  assert.equal(evaluateReleaseGate({ ...base, protocolMatch: false }).releaseStatus, 'incomparable');
  assert.equal(evaluateReleaseGate({ ...base, validPairs: 1 }, { minValidPairs: 2 }).releaseStatus, 'insufficient_evidence');
  assert.equal(evaluateReleaseGate({ ...base, absoluteDelta: -0.05 }, { maxNegativeDelta: 0.1 }).releaseStatus, 'warning');
  assert.equal(evaluateReleaseGate({ ...base, absoluteDelta: -0.2 }, { maxNegativeDelta: 0.1 }).releaseStatus, 'failed');
  assert.equal(evaluateReleaseGate(base).releaseStatus, 'passed');
});

test('relative delta returns null for a zero or missing baseline', () => {
  assert.equal(relativeDelta(0, 1), null);
  assert.equal(relativeDelta(null, 1), null);
});

test('evidence completeness accepts already-normalized deltas', () => {
  const result = evidenceCompleteness([{ evidenceComplete: true }, { evidenceComplete: false }]);
  assert.equal(result.ratio, 0.5);
  assert.equal(result.incompletePairs, 1);
});
