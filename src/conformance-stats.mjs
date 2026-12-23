import { bootstrapConfidenceInterval } from './scoring.mjs';

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const failedStatuses = new Set(['failed', 'error', 'timeout', 'cancelled', 'canceled', 'invalid', 'pending', 'running']);

function numberOrNull(value) {
  if (finite(value)) return value;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return finite(parsed) ? parsed : null;
}

function recordScore(record) {
  if (!record || typeof record !== 'object') return null;
  const candidates = [
    record.score,
    record.grade?.score,
    record.result?.score,
    record.evaluation?.score,
    record.judge?.score
  ];
  for (const candidate of candidates) {
    const value = numberOrNull(candidate);
    if (value !== null) return value;
  }
  return null;
}

function recordStatus(record) {
  if (!record || typeof record !== 'object') return null;
  return typeof record.status === 'string' ? record.status.toLowerCase() : null;
}

function recordTaskId(record) {
  if (!record || typeof record !== 'object') return undefined;
  return record.taskId ?? record.task_id ?? record.id;
}

function recordEvidenceComplete(record) {
  if (!record || typeof record !== 'object') return false;
  if (record.evidenceComplete !== undefined) return Boolean(record.evidenceComplete);
  if (record.evidence_complete !== undefined) return Boolean(record.evidence_complete);
  const status = recordStatus(record);
  return recordScore(record) !== null && (!status || !failedStatuses.has(status));
}

function pairRecords(pair) {
  if (!pair || typeof pair !== 'object') return { official: null, vendor: null };
  return {
    official: pair.official ?? pair.baseline ?? pair.reference ?? pair.a ?? null,
    vendor: pair.vendor ?? pair.candidate ?? pair.b ?? null
  };
}

/** Return one score delta for each official/vendor task pair.
 * A pair remains in the output when one side is missing so evidence accounting
 * can distinguish an incomplete run from a smaller, silently filtered sample.
 */
export function pairTaskDeltas(pairs = []) {
  const source = Array.isArray(pairs) ? pairs : (Array.isArray(pairs?.pairs) ? pairs.pairs : []);
  return source.map((pair, index) => {
    const { official, vendor } = pairRecords(pair);
    const officialScore = numberOrNull(pair?.officialScore ?? recordScore(official));
    const vendorScore = numberOrNull(pair?.vendorScore ?? recordScore(vendor));
    const absoluteDelta = officialScore !== null && vendorScore !== null ? vendorScore - officialScore : null;
    const baseline = officialScore;
    const relative = absoluteDelta !== null && baseline !== null && baseline !== 0 ? absoluteDelta / baseline : null;
    const officialStatus = recordStatus(official);
    const vendorStatus = recordStatus(vendor);
    const valid = absoluteDelta !== null
      && (!officialStatus || !failedStatuses.has(officialStatus))
      && (!vendorStatus || !failedStatuses.has(vendorStatus));
    const inferredEvidence = official || vendor
      ? recordEvidenceComplete(official) && recordEvidenceComplete(vendor)
      : officialScore !== null && vendorScore !== null;
    const evidenceComplete = Boolean(pair?.evidenceComplete ?? pair?.evidence_complete ?? inferredEvidence);
    return {
      taskId: pair?.taskId ?? pair?.task_id ?? recordTaskId(official) ?? recordTaskId(vendor) ?? String(index + 1),
      officialScore,
      vendorScore,
      absoluteDelta,
      relativeDelta: relative,
      officialStatus,
      vendorStatus,
      valid,
      failed: !valid,
      evidenceComplete,
      official,
      vendor
    };
  });
}

export const pairedTaskDeltas = pairTaskDeltas;

/** Relative score change from an official/baseline score to a vendor score. */
export function relativeDelta(officialScore, vendorScore) {
  const official = numberOrNull(officialScore);
  const vendor = numberOrNull(vendorScore);
  if (official === null || vendor === null || official === 0) return null;
  return (vendor - official) / official;
}

/** Bootstrap CI of the mean task-level difference, preserving pairing. */
export function pairedBootstrapConfidenceInterval(differences = [], options = {}) {
  const values = (Array.isArray(differences) ? differences : [])
    .map((value) => numberOrNull(value?.absoluteDelta ?? value?.delta ?? value))
    .filter((value) => value !== null);
  return bootstrapConfidenceInterval(
    values,
    (sample) => sample.reduce((sum, value) => sum + value, 0) / sample.length,
    options
  );
}

export const bootstrapPairedConfidenceInterval = pairedBootstrapConfidenceInterval;
export const bootstrapPairedCI = pairedBootstrapConfidenceInterval;

/** Measure how many supplied pairs contain complete score evidence. */
export function evidenceCompleteness(pairs = []) {
  const deltas = Array.isArray(pairs) && pairs.every((pair) => Object.prototype.hasOwnProperty.call(pair ?? {}, 'evidenceComplete'))
    ? pairs
    : pairTaskDeltas(pairs);
  const totalPairs = deltas.length;
  const completePairs = deltas.filter((pair) => pair.evidenceComplete).length;
  const ratio = totalPairs ? completePairs / totalPairs : 0;
  return {
    complete: totalPairs > 0 && completePairs === totalPairs,
    completePairs,
    incompletePairs: totalPairs - completePairs,
    totalPairs,
    ratio,
    percent: ratio * 100
  };
}

export const calculateEvidenceCompleteness = evidenceCompleteness;

function resolveProtocolMatch(summary, context = {}) {
  if (context.protocolMatch !== undefined) return Boolean(context.protocolMatch);
  if (summary.protocolMatch !== undefined) return Boolean(summary.protocolMatch);
  const officialHash = context.officialProtocolHash ?? summary.officialProtocolHash;
  const vendorHash = context.vendorProtocolHash ?? summary.vendorProtocolHash;
  if (officialHash !== undefined && vendorHash !== undefined) return officialHash === vendorHash;
  return true;
}

function ratioFrom(summary) {
  const value = summary?.evidenceCompleteness;
  if (typeof value === 'number') return value;
  if (value && finite(value.ratio)) return value.ratio;
  if (finite(summary?.evidenceCompletenessRatio)) return summary.evidenceCompletenessRatio;
  return 0;
}

/** Apply evidence, quality, and service thresholds to a paired comparison. */
export function evaluateReleaseGate(summary = {}, thresholds = {}, context = {}) {
  const minValidPairs = Number(thresholds.minValidPairs ?? thresholds.minimumValidPairs ?? 1);
  const minEvidenceCompleteness = Number(thresholds.minEvidenceCompleteness ?? thresholds.evidenceCompletenessThreshold ?? 1);
  const maxNegativeDelta = Number(thresholds.maxNegativeDelta ?? thresholds.maxToleratedNegativeDelta ?? 0);
  const maxErrorRateIncrease = thresholds.maxErrorRateIncrease === undefined ? Infinity : Number(thresholds.maxErrorRateIncrease);
  const protocolMatch = resolveProtocolMatch(summary, context);
  const validPairs = Number(summary.validPairs ?? 0);
  const evidenceRatio = ratioFrom(summary);
  const absoluteDelta = numberOrNull(summary.absoluteDelta);
  const errorRateDelta = numberOrNull(summary.errorRateDelta);
  let releaseStatus;
  let reason;
  if (!protocolMatch) {
    releaseStatus = 'incomparable';
    reason = 'protocol mismatch';
  } else if (!Number.isFinite(validPairs) || validPairs < minValidPairs || evidenceRatio < minEvidenceCompleteness || validPairs < 1) {
    releaseStatus = 'insufficient_evidence';
    reason = validPairs < minValidPairs || validPairs < 1 ? 'too few valid pairs' : 'evidence completeness below threshold';
  } else if ((absoluteDelta !== null && absoluteDelta < -Math.abs(maxNegativeDelta))
    || (errorRateDelta !== null && errorRateDelta > maxErrorRateIncrease)) {
    releaseStatus = 'failed';
    reason = absoluteDelta !== null && absoluteDelta < -Math.abs(maxNegativeDelta)
      ? 'negative quality delta exceeds tolerance'
      : 'error-rate increase exceeds tolerance';
  } else if ((absoluteDelta !== null && absoluteDelta < 0) || evidenceRatio < 1
    || (errorRateDelta !== null && errorRateDelta > 0)) {
    releaseStatus = 'warning';
    reason = absoluteDelta !== null && absoluteDelta < 0 ? 'negative delta within tolerance' : 'review service or incomplete evidence';
  } else {
    releaseStatus = 'passed';
    reason = 'all release thresholds satisfied';
  }
  return {
    releaseStatus,
    state: releaseStatus,
    reason,
    protocolMatch,
    checks: { minValidPairs, minEvidenceCompleteness, maxNegativeDelta, maxErrorRateIncrease, validPairs, evidenceCompleteness: evidenceRatio }
  };
}

export const releaseGate = evaluateReleaseGate;
export const releaseGateState = (summary, thresholds, context) => evaluateReleaseGate(summary, thresholds, context).releaseStatus;

/** Summarize paired task deltas and calculate the release state. */
export function summarizePairedComparison(pairs = [], options = {}) {
  const deltas = pairTaskDeltas(pairs);
  const valid = deltas.filter((pair) => pair.valid);
  const differences = valid.map((pair) => pair.absoluteDelta);
  const officialValues = valid.map((pair) => pair.officialScore);
  const vendorValues = valid.map((pair) => pair.vendorScore);
  const mean = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const officialScore = mean(officialValues);
  const vendorScore = mean(vendorValues);
  const absolute = officialScore !== null && vendorScore !== null ? vendorScore - officialScore : null;
  const relative = relativeDelta(officialScore, vendorScore);
  const completeness = evidenceCompleteness(deltas);
  const protocolMatch = options.protocolMatch !== undefined ? Boolean(options.protocolMatch)
    : (options.officialProtocolHash !== undefined && options.vendorProtocolHash !== undefined
      ? options.officialProtocolHash === options.vendorProtocolHash : true);
  const summary = {
    officialScore,
    vendorScore,
    absoluteDelta: absolute,
    relativeDelta: relative,
    pairedConfidenceInterval: pairedBootstrapConfidenceInterval(differences, options.bootstrap ?? options),
    validPairs: valid.length,
    failedPairs: deltas.length - valid.length,
    totalPairs: deltas.length,
    taskDeltas: deltas,
    evidenceCompleteness: completeness,
    evidenceCompletenessRatio: completeness.ratio,
    protocolMatch,
    errorRateDelta: numberOrNull(options.errorRateDelta),
    latencyDelta: numberOrNull(options.latencyDelta),
    tokenDelta: numberOrNull(options.tokenDelta),
    costDelta: numberOrNull(options.costDelta),
    qualityTest: 'paired-bootstrap'
  };
  const gate = evaluateReleaseGate(summary, options.thresholds ?? {}, { protocolMatch });
  return { ...summary, releaseStatus: gate.releaseStatus, releaseState: gate.releaseStatus, reason: gate.reason, gate };
}

export default {
  pairTaskDeltas,
  pairedTaskDeltas,
  relativeDelta,
  pairedBootstrapConfidenceInterval,
  bootstrapPairedConfidenceInterval,
  evidenceCompleteness,
  calculateEvidenceCompleteness,
  evaluateReleaseGate,
  releaseGate,
  releaseGateState,
  summarizePairedComparison
};
