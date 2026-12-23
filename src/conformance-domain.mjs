import { createHash, randomUUID } from 'node:crypto';

export const CONFORMANCE_SCHEMA_VERSION = 1;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = (value) => value === undefined ? undefined : structuredClone(value);
const requiredString = (value, name) => {
  if (typeof value !== 'string' || value.trim() === '') throw new TypeError(`${name} must be a non-empty string`);
  return value;
};
const optionalString = (value, name) => {
  if (value !== undefined && value !== null) requiredString(value, name);
};
const timestamp = (value, name) => {
  const result = value ?? new Date().toISOString();
  if (typeof result !== 'string' || Number.isNaN(Date.parse(result))) throw new TypeError(`${name} must be an ISO timestamp`);
  return result;
};
const optionalTimestamp = (value, name) => { if (value !== undefined && value !== null) timestamp(value, name); };
const object = (value, name) => { if (!isObject(value)) throw new TypeError(`${name} must be an object`); };
const objectOrArray = (value, name) => { if (!isObject(value) && !Array.isArray(value)) throw new TypeError(`${name} must be an object or array`); };
const stringArray = (value, name, min = 0) => {
  if (!Array.isArray(value) || value.length < min || value.some((item) => typeof item !== 'string' || item.trim() === '')) throw new TypeError(`${name} must be an array of non-empty strings`);
};
const finiteNumber = (value, name) => { if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${name} must be a finite number`); };
const sortedValue = (value) => Array.isArray(value) ? value.map(sortedValue) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortedValue(value[key])])) : value;

function protocolDigest(protocol) {
  const fields = {
    benchmarkId: protocol.benchmarkId, benchmarkVersion: protocol.benchmarkVersion, datasetSha256: protocol.datasetSha256,
    taskSplit: protocol.taskSplit, promptTemplate: protocol.promptTemplate, systemPrompt: protocol.systemPrompt, responseFormat: protocol.responseFormat,
    fewShot: protocol.fewShot, sampling: protocol.sampling, seed: protocol.seed, outputLimit: protocol.outputLimit,
    reasoningControls: protocol.reasoningControls, tools: protocol.tools, sandbox: protocol.sandbox, judge: protocol.judge,
    graderVersion: protocol.graderVersion, retryPolicy: protocol.retryPolicy, timeoutPolicy: protocol.timeoutPolicy,
    regionPolicy: protocol.regionPolicy
  };
  return createHash('sha256').update(JSON.stringify(sortedValue(fields))).digest('hex');
}

export function validateCanonicalModel(input) {
  if (!isObject(input)) throw new TypeError('canonical model must be an object');
  requiredString(input.id, 'canonical model id'); requiredString(input.family, 'canonical model family');
  requiredString(input.officialModelId, 'canonical model officialModelId'); requiredString(input.officialVersion, 'canonical model officialVersion');
  optionalTimestamp(input.releaseDate, 'canonical model releaseDate');
  if (input.capabilities !== undefined) objectOrArray(input.capabilities, 'canonical model capabilities');
  optionalString(input.sourceUrl, 'canonical model sourceUrl'); if (input.metadata !== undefined) object(input.metadata, 'canonical model metadata');
  return true;
}
export function createCanonicalModel(input = {}) {
  const value = { schemaVersion: CONFORMANCE_SCHEMA_VERSION, id: input.id ?? randomUUID(), family: input.family, officialModelId: input.officialModelId, officialVersion: input.officialVersion, releaseDate: input.releaseDate, capabilities: clone(input.capabilities ?? {}), sourceUrl: input.sourceUrl, metadata: clone(input.metadata ?? {}) };
  validateCanonicalModel(value); return value;
}

export function validateProviderDeployment(input) {
  if (!isObject(input)) throw new TypeError('provider deployment must be an object');
  requiredString(input.id, 'provider deployment id'); optionalString(input.tenantId, 'provider deployment tenantId'); requiredString(input.providerId, 'provider deployment providerId');
  requiredString(input.canonicalModelId, 'provider deployment canonicalModelId'); requiredString(input.requestedModel, 'provider deployment requestedModel'); optionalString(input.returnedModel, 'provider deployment returnedModel');
  requiredString(input.endpoint, 'provider deployment endpoint'); requiredString(input.region, 'provider deployment region'); requiredString(input.apiVersion, 'provider deployment apiVersion'); optionalString(input.deploymentVersion, 'provider deployment deploymentVersion');
  if (input.capabilities !== undefined) objectOrArray(input.capabilities, 'provider deployment capabilities'); if (input.preflightResult !== undefined) object(input.preflightResult, 'provider deployment preflightResult');
  optionalString(input.responseFingerprint, 'provider deployment responseFingerprint'); timestamp(input.capturedAt, 'provider deployment capturedAt'); if (input.metadata !== undefined) object(input.metadata, 'provider deployment metadata');
  return true;
}
export function createProviderDeployment(input = {}) {
  const value = { schemaVersion: CONFORMANCE_SCHEMA_VERSION, id: input.id ?? randomUUID(), tenantId: input.tenantId, providerId: input.providerId, canonicalModelId: input.canonicalModelId, requestedModel: input.requestedModel, returnedModel: input.returnedModel, endpoint: input.endpoint, region: input.region, apiVersion: input.apiVersion, deploymentVersion: input.deploymentVersion, capabilities: clone(input.capabilities ?? {}), preflightResult: clone(input.preflightResult), responseFingerprint: input.responseFingerprint, capturedAt: timestamp(input.capturedAt, 'provider deployment capturedAt'), metadata: clone(input.metadata ?? {}) };
  validateProviderDeployment(value); return value;
}

export const BASELINE_KINDS = ['online_endpoint', 'published_claim', 'local_reproduction'];
export const EVIDENCE_LEVELS = ['measured', 'verified', 'attributed', 'self_reported', 'unknown'];
export function validateOfficialBaseline(input) {
  if (!isObject(input)) throw new TypeError('official baseline must be an object');
  requiredString(input.id, 'official baseline id'); requiredString(input.canonicalModelId, 'official baseline canonicalModelId');
  if (!BASELINE_KINDS.includes(input.kind)) throw new TypeError(`official baseline kind must be one of ${BASELINE_KINDS.join(', ')}`);
  optionalString(input.sourceUrl, 'official baseline sourceUrl'); optionalString(input.sourceCommit, 'official baseline sourceCommit'); requiredString(input.benchmarkId, 'official baseline benchmarkId');
  requiredString(input.benchmarkVersion, 'official baseline benchmarkVersion'); requiredString(input.datasetSha256, 'official baseline datasetSha256'); requiredString(input.protocolId, 'official baseline protocolId');
  finiteNumber(input.score, 'official baseline score'); requiredString(input.metric, 'official baseline metric'); if (input.conditions !== undefined) objectOrArray(input.conditions, 'official baseline conditions');
  if (input.evidenceLevel !== undefined) requiredString(input.evidenceLevel, 'official baseline evidenceLevel'); timestamp(input.capturedAt, 'official baseline capturedAt'); if (input.metadata !== undefined) object(input.metadata, 'official baseline metadata');
  return true;
}
export function createOfficialBaseline(input = {}) {
  const value = { schemaVersion: CONFORMANCE_SCHEMA_VERSION, id: input.id ?? randomUUID(), canonicalModelId: input.canonicalModelId, kind: input.kind, sourceUrl: input.sourceUrl, sourceCommit: input.sourceCommit, benchmarkId: input.benchmarkId, benchmarkVersion: input.benchmarkVersion, datasetSha256: input.datasetSha256, protocolId: input.protocolId, score: input.score, metric: input.metric, conditions: clone(input.conditions ?? {}), evidenceLevel: input.evidenceLevel ?? 'unknown', capturedAt: timestamp(input.capturedAt, 'official baseline capturedAt'), metadata: clone(input.metadata ?? {}) };
  validateOfficialBaseline(value); return value;
}

export function validateEvaluationProtocol(input) {
  if (!isObject(input)) throw new TypeError('evaluation protocol must be an object');
  requiredString(input.id, 'evaluation protocol id'); requiredString(input.benchmarkId, 'evaluation protocol benchmarkId'); requiredString(input.benchmarkVersion, 'evaluation protocol benchmarkVersion');
  requiredString(input.datasetSha256, 'evaluation protocol datasetSha256'); requiredString(input.taskSplit, 'evaluation protocol taskSplit'); requiredString(input.promptTemplate, 'evaluation protocol promptTemplate'); optionalString(input.systemPrompt, 'evaluation protocol systemPrompt');
  if (input.fewShot !== undefined) objectOrArray(input.fewShot, 'evaluation protocol fewShot'); if (input.sampling !== undefined) object(input.sampling, 'evaluation protocol sampling'); if (input.tools !== undefined) objectOrArray(input.tools, 'evaluation protocol tools');
  if (input.sandbox !== undefined) object(input.sandbox, 'evaluation protocol sandbox'); if (input.judge !== undefined) object(input.judge, 'evaluation protocol judge'); requiredString(input.graderVersion, 'evaluation protocol graderVersion');
  if (input.retryPolicy !== undefined) object(input.retryPolicy, 'evaluation protocol retryPolicy'); if (input.timeoutPolicy !== undefined) object(input.timeoutPolicy, 'evaluation protocol timeoutPolicy'); if (input.regionPolicy !== undefined) objectOrArray(input.regionPolicy, 'evaluation protocol regionPolicy');
  requiredString(input.protocolHash, 'evaluation protocol protocolHash'); return true;
}
export function createEvaluationProtocol(input = {}) {
  const value = { schemaVersion: CONFORMANCE_SCHEMA_VERSION, id: input.id ?? randomUUID(), benchmarkId: input.benchmarkId, benchmarkVersion: input.benchmarkVersion, datasetSha256: input.datasetSha256, taskSplit: input.taskSplit, promptTemplate: input.promptTemplate, systemPrompt: input.systemPrompt, fewShot: clone(input.fewShot ?? []), sampling: clone(input.sampling ?? {}), seed: input.seed, outputLimit: input.outputLimit, reasoningControls: clone(input.reasoningControls), tools: clone(input.tools ?? []), sandbox: clone(input.sandbox ?? {}), judge: clone(input.judge ?? {}), graderVersion: input.graderVersion, retryPolicy: clone(input.retryPolicy ?? {}), timeoutPolicy: clone(input.timeoutPolicy ?? {}), regionPolicy: clone(input.regionPolicy ?? {}), protocolHash: input.protocolHash, metadata: clone(input.metadata ?? {}) };
  if (!value.protocolHash) value.protocolHash = protocolDigest(value); validateEvaluationProtocol(value); return value;
}

export function validateEvaluationPlan(input) {
  if (!isObject(input)) throw new TypeError('evaluation plan must be an object');
  requiredString(input.id, 'evaluation plan id'); requiredString(input.canonicalModelId, 'evaluation plan canonicalModelId'); requiredString(input.officialBaselineId, 'evaluation plan officialBaselineId'); stringArray(input.deploymentIds, 'evaluation plan deploymentIds', 1); requiredString(input.protocolId, 'evaluation plan protocolId');
  if (input.thresholds !== undefined) object(input.thresholds, 'evaluation plan thresholds'); if (input.costEstimate !== undefined && !isObject(input.costEstimate) && !Number.isFinite(input.costEstimate)) throw new TypeError('evaluation plan costEstimate must be a number or object');
  requiredString(input.createdBy, 'evaluation plan createdBy'); timestamp(input.createdAt, 'evaluation plan createdAt'); if (input.metadata !== undefined) object(input.metadata, 'evaluation plan metadata'); return true;
}
export function createEvaluationPlan(input = {}) {
  const value = { schemaVersion: CONFORMANCE_SCHEMA_VERSION, id: input.id ?? randomUUID(), canonicalModelId: input.canonicalModelId, officialBaselineId: input.officialBaselineId, deploymentIds: [...(input.deploymentIds ?? [])], protocolId: input.protocolId, thresholds: clone(input.thresholds ?? {}), costEstimate: clone(input.costEstimate), createdBy: input.createdBy, createdAt: timestamp(input.createdAt, 'evaluation plan createdAt'), metadata: clone(input.metadata ?? {}) };
  validateEvaluationPlan(value); return value;
}

export const PAIRED_RUN_STATUSES = ['pending', 'running', 'completed', 'failed', 'cancelled'];
export function validatePairedRun(input) {
  if (!isObject(input)) throw new TypeError('paired run must be an object');
  requiredString(input.id, 'paired run id'); requiredString(input.evaluationPlanId, 'paired run evaluationPlanId'); requiredString(input.officialRunId, 'paired run officialRunId'); stringArray(input.vendorRunIds, 'paired run vendorRunIds', 1); requiredString(input.protocolHash, 'paired run protocolHash');
  if (!PAIRED_RUN_STATUSES.includes(input.status)) throw new TypeError('invalid paired run status'); optionalTimestamp(input.startedAt, 'paired run startedAt'); optionalTimestamp(input.completedAt, 'paired run completedAt'); if (input.metadata !== undefined) object(input.metadata, 'paired run metadata'); return true;
}
export function createPairedRun(input = {}) {
  const value = { schemaVersion: CONFORMANCE_SCHEMA_VERSION, id: input.id ?? randomUUID(), evaluationPlanId: input.evaluationPlanId, officialRunId: input.officialRunId, vendorRunIds: [...(input.vendorRunIds ?? [])], protocolHash: input.protocolHash, status: input.status ?? 'pending', startedAt: input.startedAt, completedAt: input.completedAt, metadata: clone(input.metadata ?? {}) };
  validatePairedRun(value); return value;
}

// These are the release-gate states used by the conformance protocol. A report
// is insufficient evidence until the gate has enough valid paired results.
export const RELEASE_STATUSES = ['passed', 'warning', 'failed', 'incomparable', 'insufficient_evidence'];
export function validateComparisonReport(input) {
  if (!isObject(input)) throw new TypeError('comparison report must be an object');
  requiredString(input.id, 'comparison report id'); requiredString(input.pairedRunId, 'comparison report pairedRunId'); finiteNumber(input.officialScore, 'comparison report officialScore'); finiteNumber(input.vendorScore, 'comparison report vendorScore'); finiteNumber(input.absoluteDelta, 'comparison report absoluteDelta'); finiteNumber(input.relativeDelta, 'comparison report relativeDelta');
  if (input.pairedConfidenceInterval !== undefined) object(input.pairedConfidenceInterval, 'comparison report pairedConfidenceInterval'); if (input.significance !== undefined) object(input.significance, 'comparison report significance'); if (typeof input.protocolMatch !== 'boolean') throw new TypeError('comparison report protocolMatch must be boolean');
  if (input.sliceResults !== undefined) objectOrArray(input.sliceResults, 'comparison report sliceResults'); if (input.errorTaxonomy !== undefined) objectOrArray(input.errorTaxonomy, 'comparison report errorTaxonomy'); if (!RELEASE_STATUSES.includes(input.releaseStatus)) throw new TypeError('invalid comparison report releaseStatus'); if (input.provenance !== undefined) object(input.provenance, 'comparison report provenance'); return true;
}
export function createComparisonReport(input = {}) {
  const absoluteDelta = input.absoluteDelta ?? (Number.isFinite(input.vendorScore) && Number.isFinite(input.officialScore) ? input.vendorScore - input.officialScore : undefined);
  const relativeDelta = input.relativeDelta ?? (Number.isFinite(absoluteDelta) && Number.isFinite(input.officialScore) && input.officialScore !== 0 ? absoluteDelta / input.officialScore : 0);
  const value = { schemaVersion: CONFORMANCE_SCHEMA_VERSION, id: input.id ?? randomUUID(), pairedRunId: input.pairedRunId, officialScore: input.officialScore, vendorScore: input.vendorScore, absoluteDelta, relativeDelta, pairedConfidenceInterval: clone(input.pairedConfidenceInterval ?? {}), significance: clone(input.significance ?? {}), protocolMatch: input.protocolMatch ?? false, sliceResults: clone(input.sliceResults ?? []), errorTaxonomy: clone(input.errorTaxonomy ?? {}), releaseStatus: input.releaseStatus ?? 'insufficient_evidence', provenance: clone(input.provenance ?? {}), metadata: clone(input.metadata ?? {}) };
  validateComparisonReport(value); return value;
}

export const validateCanonicalModelRecord = validateCanonicalModel;
export const validateProviderDeploymentRecord = validateProviderDeployment;
export const validateOfficialBaselineRecord = validateOfficialBaseline;
export const validateEvaluationProtocolRecord = validateEvaluationProtocol;
export const validateEvaluationPlanRecord = validateEvaluationPlan;
export const validatePairedRunRecord = validatePairedRun;
export const validateComparisonReportRecord = validateComparisonReport;
