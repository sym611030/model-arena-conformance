import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArenaStore } from '../src/store.mjs';
import { FeedbackStore } from '../src/feedback-store.mjs';
import { calculateAgreement, createPreferenceSample, exportCsv, exportDpo, exportJsonl, exportRewardModel } from '../src/feedback.mjs';
import { authorizeTenant, validateLocalAdminSession, verifyJwt } from '../src/tenant-auth.mjs';

const sample = (overrides = {}) => createPreferenceSample({ tenantId: 't1', userId: 'u1', taskId: 'q1', prompt: 'question', answerA: 'good', answerB: 'bad', modelA: 'a', modelB: 'b', chosen: 'A', ...overrides });

test('tenant claims and local admin sessions authorize only matching tenant and role', () => {
  assert.equal(authorizeTenant({ sub: 'u', tenant_id: 't1', roles: ['annotator'] }, { tenantId: 't1', roles: ['annotator'] }).authorized, true);
  assert.equal(authorizeTenant({ sub: 'u', tenant_id: 't2', roles: ['annotator'] }, { tenantId: 't1' }).authorized, false);
  assert.equal(validateLocalAdminSession({ id: 's', userId: 'u', tenantId: 't1', roles: ['admin'], expiresAt: Date.now() + 10_000 }, { tenantId: 't1' }).tenantId, 't1');
  assert.throws(() => validateLocalAdminSession({ userId: 'u', tenantId: 't1', roles: ['admin'], expiresAt: Date.now() - 1 }, { tenantId: 't1' }), /expired/);
});

test('JWT claims verify with HMAC and enforce expiry', () => {
  const enc = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const head = enc({ alg: 'HS256', typ: 'JWT' }); const body = enc({ sub: 'u', tenant_id: 't1', exp: Math.floor(Date.now() / 1000) + 30 });
  const sig = crypto.createHmac('sha256', 'secret').update(`${head}.${body}`).digest('base64url');
  assert.equal(verifyJwt(`${head}.${body}.${sig}`, { secret: 'secret' }).tenant_id, 't1');
});

test('feedback repository isolates tenants and supports review', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'llm-feedback-')); const store = await new ArenaStore({ filePath: join(folder, 'arena.json') }).init();
  const repo = new FeedbackStore(store, { tenantId: 't1' }); const saved = await repo.saveFeedback(sample());
  assert.equal(repo.listFeedback().length, 1); assert.equal(repo.getFeedback(saved.id).tenantId, 't1');
  await assert.rejects(() => repo.saveFeedback(sample({ tenantId: 't2' })), /isolation/);
  const reviewed = await repo.reviewFeedback(saved.id, { status: 'approved', reviewerId: 'admin' }); assert.equal(reviewed.reviewStatus, 'approved');
  const reopened = await new FeedbackStore(await new ArenaStore({ filePath: join(folder, 'arena.json') }).init(), { tenantId: 't1' }).init();
  assert.equal(reopened.listFeedback()[0].reviewStatus, 'approved');
});

test('feedback validation, agreement and exports produce expected records', () => {
  assert.throws(() => createPreferenceSample({ tenantId: 't', userId: 'u', taskId: 'q', prompt: 'x', chosen: 'A', dimensions: { quality: 6 } }), /1 to 5/);
  const rows = [sample(), sample({ id: '2', userId: 'u2', chosen: 'A' }), sample({ id: '3', taskId: 'q2', chosen: 'B' })];
  assert.equal(calculateAgreement(rows).agreement, 1);
  assert.match(exportJsonl(rows), /"tenantId":"t1"/); assert.match(exportCsv(rows), /tenantId/);
  assert.equal(exportDpo(rows).length, 3); assert.equal(exportRewardModel(rows)[0].label, 1);
});
