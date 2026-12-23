import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createCanonicalModel, createProviderDeployment, createOfficialBaseline, createEvaluationProtocol,
  createEvaluationPlan, createPairedRun, createComparisonReport,
  validateProviderDeployment, validateEvaluationPlan
} from '../src/conformance-domain.mjs';
import { ArenaStore } from '../src/store.mjs';

const protocolInput = {
  id: 'protocol-1', benchmarkId: 'bench', benchmarkVersion: '2026-01', datasetSha256: 'abc123',
  taskSplit: 'test', promptTemplate: 'Answer: {{prompt}}', graderVersion: 'grader-1',
  sampling: { temperature: 0, topP: 1 }, retryPolicy: { maxAttempts: 1 }, timeoutPolicy: { ms: 1000 }, regionPolicy: { region: 'us' }
};

test('conformance factories produce versioned records and deterministic protocol hashes', () => {
  const model = createCanonicalModel({ id: 'cm-1', family: 'demo', officialModelId: 'demo-chat', officialVersion: '2026.1' });
  const deployment = createProviderDeployment({ id: 'dep-1', tenantId: 'tenant-1', providerId: 'provider', canonicalModelId: model.id, requestedModel: 'demo-chat', returnedModel: 'demo-chat-v1', endpoint: 'https://example.test/v1', region: 'us-east', apiVersion: '2026-01', capturedAt: '2026-01-01T00:00:00Z' });
  const baseline = createOfficialBaseline({ id: 'base-1', canonicalModelId: model.id, kind: 'online_endpoint', benchmarkId: 'bench', benchmarkVersion: '2026-01', datasetSha256: 'abc123', protocolId: 'protocol-1', score: 0.8, metric: 'accuracy', capturedAt: '2026-01-01T00:00:00Z' });
  const protocol = createEvaluationProtocol(protocolInput);
  const equivalentProtocol = createEvaluationProtocol({ ...protocolInput, sampling: { topP: 1, temperature: 0 } });
  assert.equal(model.schemaVersion, 1);
  assert.equal(deployment.canonicalModelId, model.id);
  assert.equal(baseline.evidenceLevel, 'unknown');
  assert.equal(protocol.protocolHash, equivalentProtocol.protocolHash);

  const plan = createEvaluationPlan({ id: 'plan-1', canonicalModelId: model.id, officialBaselineId: baseline.id, deploymentIds: [deployment.id], protocolId: protocol.id, createdBy: 'owner' });
  const paired = createPairedRun({ id: 'pair-1', evaluationPlanId: plan.id, officialRunId: 'official-run', vendorRunIds: ['vendor-run'], protocolHash: protocol.protocolHash });
  const report = createComparisonReport({ id: 'report-1', pairedRunId: paired.id, officialScore: 0.8, vendorScore: 0.7, protocolMatch: true, releaseStatus: 'warning' });
  assert.ok(Math.abs(report.absoluteDelta + 0.1) < 1e-12);
  assert.ok(Math.abs(report.relativeDelta + 0.125) < 1e-12);
  for (const releaseStatus of ['passed', 'warning', 'failed', 'incomparable', 'insufficient_evidence']) {
    assert.equal(createComparisonReport({ pairedRunId: paired.id, officialScore: 1, vendorScore: 1, protocolMatch: releaseStatus !== 'incomparable', releaseStatus }).releaseStatus, releaseStatus);
  }
});

test('conformance validation rejects malformed records and store persists collections', async () => {
  const model = createCanonicalModel({ id: 'cm-1', family: 'demo', officialModelId: 'demo-chat', officialVersion: '2026.1' });
  assert.throws(() => validateProviderDeployment({ ...createProviderDeployment({ providerId: 'p', canonicalModelId: model.id, requestedModel: 'm', endpoint: 'e', region: 'r', apiVersion: 'v' }), region: '' }), /region/);
  assert.throws(() => validateEvaluationPlan({ id: 'p', canonicalModelId: model.id, officialBaselineId: 'b', deploymentIds: [], protocolId: 'x', createdBy: 'owner', createdAt: new Date().toISOString() }), /deploymentIds/);

  const folder = await mkdtemp(join(tmpdir(), 'llm-conformance-'));
  const store = await new ArenaStore({ filePath: join(folder, 'arena.json') }).init();
  await store.saveCanonicalModel(model);
  await store.saveEvaluationProtocol(createEvaluationProtocol(protocolInput));
  assert.equal(store.getCanonicalModel(model.id).officialModelId, 'demo-chat');
  assert.equal(store.listEvaluationProtocols().length, 1);
  const reopened = await new ArenaStore(join(folder, 'arena.json')).init();
  assert.equal(reopened.listCanonicalModels().length, 1);
  assert.equal(reopened.listEvaluationProtocols()[0].protocolHash.length, 64);
});
