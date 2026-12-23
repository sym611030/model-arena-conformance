import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRunner } from './runner.mjs';
import { openStore } from './store.mjs';
import { verifyJwt, tenantIdFromClaims, rolesFromClaims } from './tenant-auth.mjs';
import { calculateAgreement, exportFeedback } from './feedback.mjs';
import { createProviderRegistry } from './provider-registry.mjs';
import { createBenchmarkRegistry } from './benchmark-registry.mjs';
import { createConformanceRunner } from './conformance-runner.mjs';
import { summarizePairedComparison } from './conformance-stats.mjs';
import { loadRuntimeConfig } from './runtime-config.mjs';

const json = (res, status, body, headers = {}) => { const data = JSON.stringify(body); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data), ...headers }); res.end(data); };
const readBody = (req, maxBytes = 5 * 1024 * 1024) => new Promise((resolve, reject) => {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) {
    req.resume();
    return reject(Object.assign(new Error('request body too large'), { status: 413, code: 'payload_too_large' }));
  }
  const chunks = []; let size = 0; let settled = false;
  const fail = error => { if (settled) return; settled = true; reject(error); req.resume(); };
  req.on('data', chunk => {
    size += Buffer.byteLength(chunk);
    if (size > maxBytes) fail(Object.assign(new Error('request body too large'), { status: 413, code: 'payload_too_large' }));
    else chunks.push(chunk);
  });
  req.on('end', () => {
    if (settled) return;
    settled = true;
    const data = Buffer.concat(chunks).toString('utf8');
    try { resolve(data ? JSON.parse(data) : {}); } catch { reject(Object.assign(new Error('invalid JSON'), { status: 400, code: 'invalid_json' })); }
  });
  req.on('error', fail);
});

function token(secret, payload, ttl = 300) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttl })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verify(value, secret) {
  try { const [body, sig] = String(value || '').split('.'); const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url'); if (!body || !sig || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null; const parsed = JSON.parse(Buffer.from(body, 'base64url')); return parsed.exp * 1000 > Date.now() ? parsed : null; } catch { return null; }
}

export function createServer({ store, runner, config = {}, fetchImpl } = {}) {
  const adminToken = config.adminToken || process.env.ARENA_ADMIN_TOKEN;
  const corsOrigins = String(config.corsOrigin || process.env.ARENA_CORS_ORIGIN || '').split(',').map(value => value.trim()).filter(Boolean);
  const corsOriginAllowed = origin => Boolean(origin) && (corsOrigins.includes('*') || corsOrigins.includes(origin));
  const embedSecret = config.embedSecret || process.env.ARENA_EMBED_SECRET || crypto.randomBytes(32).toString('hex');
  const serviceRunner = runner || (store ? createRunner({ store, providerFactory: config.providerFactory, grader: config.grader }) : null);
  const conformanceRunner = config.conformanceRunner || (store ? createConformanceRunner({ store, providerFactory: config.providerFactory, grader: config.grader }) : null);
  const providerRegistry = config.providerRegistry || createProviderRegistry({ providers: (config.providers || []).filter(provider => provider?.baseUrl), fetchImpl });
  const benchmarkRegistry = config.benchmarkRegistry || createBenchmarkRegistry({ cacheDir: config.datasetCacheDir, fetchImpl, baseDir: config.baseDir || process.cwd() });
  const activeMatchups = new Map();
  // Administrative records are kept behind a small adapter so deployments can
  // inject a durable store without changing the HTTP contract.
  const adminState = { feedbackPreferences: [], feedbackReviews: [], publications: [] };
  let storeReady;
  let providersReady;
  const ensureStore = async () => { if (!store?.init) return; storeReady ||= store.init(); await storeReady; };
  const ensureProviders = async () => {
    if (!store?.listProviderConfigs) return;
    providersReady ||= (async () => {
      for (const provider of await store.listProviderConfigs()) {
        if (provider?.baseUrl && provider?.id && provider?.tenantId) providerRegistry.register(provider);
      }
    })();
    await providersReady;
  };
  const maxBodyBytes = Number(config.maxBodyBytes || process.env.ARENA_MAX_BODY_BYTES || 5 * 1024 * 1024);
  const adminContext = req => {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return null;
    const supplied = auth.slice(7);
    if (adminToken) {
      const actual = Buffer.from(supplied); const expected = Buffer.from(adminToken);
      if (actual.length === expected.length && crypto.timingSafeEqual(actual, expected)) {
        return { tenantId: req.headers['x-tenant-id'] || req.headers['x-tenant'] || null, role: 'admin' };
      }
    }
    const payload = verify(supplied, embedSecret);
    if (payload && (payload.role === 'admin' || payload.admin === true || scopes(payload).includes('admin'))) {
      return { ...payload, tenantId: payload.tenantId || payload.tenant_id || req.headers['x-tenant-id'] || req.headers['x-tenant'] || null, role: 'admin' };
    }
    const jwtSecret = config.adminJwtSecret || process.env.ARENA_ADMIN_JWT_SECRET;
    if (jwtSecret) {
      try {
        const claims = verifyJwt(supplied, { secret: jwtSecret });
        const roles = rolesFromClaims(claims);
        if (roles.includes('*') || roles.includes('admin') || roles.includes('tenant_admin')) return { ...claims, tenantId: tenantIdFromClaims(claims) || req.headers['x-tenant-id'] || req.headers['x-tenant'] || null, role: 'admin' };
      } catch {}
    }
    return null;
  };
  const requireAdmin = req => Boolean(adminContext(req));
  const requestTenant = (req, body = {}) => {
    const context = adminContext(req);
    return String(body.tenantId || body.tenant_id || req.headers['x-tenant-id'] || req.headers['x-tenant'] || context?.tenantId || config.defaultTenantId || 'default');
  };
  const tenantMatches = (value, tenantId) => !value || String(value.tenantId || value.tenant_id || value.metadata?.tenantId || value.metadata?.tenant_id || config.defaultTenantId || 'default') === tenantId;
  const listCollection = async (name, fallback = []) => {
    if (typeof store?.[name] === 'function') return (await store[name]()) || [];
    const state = store?.exportState?.();
    const persisted = state?.[name] || (name === 'feedbackReviews' ? state?.feedbackSamples : []) || [];
    const local = adminState[name] || [];
    if (!persisted.length) return local.length ? local : fallback;
    return [...persisted, ...local.filter(item => !persisted.some(existing => existing.id === item.id))];
  };
  const saveAdminRecord = async (collection, value, methods = []) => {
    for (const method of methods) if (typeof store?.[method] === 'function') return store[method](value);
    const list = adminState[collection] || (adminState[collection] = []);
    const index = list.findIndex(item => item.id === value.id);
    if (index >= 0) list[index] = structuredClone(value); else list.push(structuredClone(value));
    return structuredClone(value);
  };
  const authPayload = req => {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return null;
    return verify(auth.slice(7), embedSecret);
  };
  const scopes = payload => {
    const value = payload?.scope;
    if (Array.isArray(value)) return value.flatMap(item => String(item).split(/[\s,]+/)).filter(Boolean);
    return String(value || '').split(/[\s,]+/).filter(Boolean);
  };
  const originMatches = (req, payload) => {
    if (!payload?.origin) return true;
    const supplied = req.headers.origin || (() => { try { return req.headers.referer ? new URL(req.headers.referer).origin : ''; } catch { return ''; } })();
    try { return supplied === new URL(payload.origin).origin; } catch { return false; }
  };
  const hasEmbedScope = (req, required) => { const payload = authPayload(req); return !!payload && originMatches(req, payload) && (scopes(payload).includes('*') || scopes(payload).includes(required)); };
  const canRead = req => requireAdmin(req) || hasEmbedScope(req, 'read');
  const canVote = req => requireAdmin(req) || hasEmbedScope(req, 'vote') || hasEmbedScope(req, 'write');
  const publicDir = path.resolve(config.publicDir || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public'));
  const assets = new Map([['/','index.html'], ['/index.html','index.html'], ['/arena.js','arena.js'], ['/arena.css','arena.css'], ['/conformance-preview.html','conformance-preview.html'], ['/admin','admin.html'], ['/admin.html','admin.html'], ['/admin.js','admin.js'], ['/admin.css','admin.css']]);
  const serveAsset = async (pathname, res) => {
    const relative = assets.get(pathname);
    if (!relative) return false;
    const file = path.resolve(publicDir, relative);
    const relativePath = path.relative(publicDir, file);
    if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) return false;
    try {
      const data = await fs.readFile(file);
      const type = relative.endsWith('.html') ? 'text/html; charset=utf-8' : relative.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8';
      res.writeHead(200, { 'content-type': type, 'content-length': data.length, 'cache-control': 'no-cache' }); res.end(data); return true;
    } catch (error) { if (error.code !== 'ENOENT') throw error; return false; }
  };

  const matchupFromStore = async () => {
    const direct = await (store?.nextMatchup?.() ?? store?.getMatchup?.() ?? store?.getArenaMatchup?.() ?? store?.matchup?.());
    if (direct) return direct;
    const state = store?.exportState?.();
    const results = (state?.results || []).filter(item => item.status === 'completed' && item.answer !== undefined && item.answer !== null && item.modelSnapshotId);
    const byTask = new Map();
    for (const result of results) {
      const list = byTask.get(result.taskId) || [];
      if (!list.some(item => item.modelSnapshotId === result.modelSnapshotId)) list.push(result);
      byTask.set(result.taskId, list);
    }
    const pair = [...byTask.entries()].find(([, list]) => list.length >= 2);
    if (!pair) return null;
    const [taskId, list] = pair;
    return { taskId, a: list[0], b: list[1] };
  };
  const makeMatchup = async () => {
    const source = await matchupFromStore();
    if (!source) return { matchup_id: null, answer_a: null, answer_b: null };
    const a = source.a || source.answer_a || source.answerA || {};
    const b = source.b || source.answer_b || source.answerB || {};
    const taskId = source.taskId || source.task_id || a.taskId || a.task_id;
    const modelA = source.modelA || source.model_a || a.modelSnapshotId || a.model_id || a.model;
    const modelB = source.modelB || source.model_b || b.modelSnapshotId || b.model_id || b.model;
    const answer = value => typeof value === 'string' ? value : value?.answer ?? value?.text ?? value?.content ?? '';
    const id = crypto.randomUUID();
    activeMatchups.set(id, { taskId, modelA, modelB });
    return { matchup_id: id, answer_a: answer(a), answer_b: answer(b) };
  };

  return http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('content-security-policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self' https:");
    const requestEmbed = authPayload(req);
    if ((requestEmbed?.origin && originMatches(req, requestEmbed)) || corsOriginAllowed(req.headers.origin)) {
      res.setHeader('access-control-allow-origin', req.headers.origin || requestEmbed?.origin);
      res.setHeader('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      // Browsers omit Authorization on a CORS preflight. The actual request
      // still performs token and origin checks, so preflight can be answered
      // without weakening the protected route.
      const requestOrigin = req.headers.origin;
      if (!requestOrigin) return json(res, 403, { error: 'origin_not_allowed' });
      if ((!requestEmbed || !originMatches(req, requestEmbed)) && !corsOriginAllowed(requestOrigin)) return json(res, 403, { error: 'origin_not_allowed' });
      res.setHeader('access-control-allow-origin', requestOrigin);
      res.setHeader('vary', 'Origin');
      res.writeHead(204, { 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'Authorization, Content-Type, Idempotency-Key, X-Tenant-Id, X-Tenant', 'access-control-max-age': '300' });
      return res.end();
    }
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    try {
      await ensureStore();
      await ensureProviders();
      if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, service: 'llm-arena' });
      if (req.method === 'GET' && await serveAsset(url.pathname, res)) return;
      if (req.method === 'GET' && url.pathname === '/api/catalog') {
        const catalog = await (store?.catalog?.() ?? store?.listModels?.() ?? []); return json(res, 200, { models: catalog });
      }
      // Tenant-scoped administration API. Every route uses the configured
      // admin token (or a signed admin claim) and never returns provider keys.
      if (url.pathname.startsWith('/api/admin/')) {
        const admin = adminContext(req);
        if (!admin) return json(res, 401, { error: 'unauthorized' });
        if (!['GET', 'POST', 'OPTIONS'].includes(req.method)) return json(res, 405, { error: 'method_not_allowed' });
        const body = req.method === 'POST' ? await readBody(req, maxBodyBytes) : {};
        const tenantId = requestTenant(req, body);
        if (admin.tenantId && admin.tenantId !== tenantId) return json(res, 403, { error: 'tenant_forbidden' });

        if (req.method === 'GET' && url.pathname === '/api/admin/providers') {
          const legacy = (Array.isArray(config.providers) ? config.providers : [])
            .filter(item => !item?.baseUrl && tenantMatches(item, tenantId))
            .map(item => ({ id: item.id || item.provider || item.name, name: item.name || item.id || item.provider, model: item.model, models: item.models || (item.model ? [item.model] : []), tenantId }));
          const providers = [...providerRegistry.list(tenantId), ...legacy];
          return json(res, 200, { tenantId, providers });
        }
        if (req.method === 'POST' && url.pathname === '/api/admin/providers') {
          const provider = providerRegistry.register({ ...body, tenantId, tenant: undefined });
          await store?.saveProviderConfig?.(provider);
          return json(res, 201, { tenantId, provider });
        }
        const providerPreflight = url.pathname.match(/^\/api\/admin\/providers\/([^/]+)\/preflight$/);
        if (providerPreflight && req.method === 'POST') {
          const result = await providerRegistry.preflight(tenantId, decodeURIComponent(providerPreflight[1]), { model: body.model, checkChat: body.checkChat !== false });
          return json(res, 200, result);
        }
        if (req.method === 'GET' && url.pathname === '/api/admin/models') {
          const catalog = await (store?.catalog?.() ?? store?.listModels?.() ?? []);
          const configured = providerRegistry.list(tenantId).flatMap(item => (item.models || (item.model ? [item.model] : [])).map(model => ({ provider: item.id, model })));
          return json(res, 200, { tenantId, models: [...catalog, ...configured] });
        }
        if (req.method === 'GET' && url.pathname === '/api/admin/benchmarks') return json(res, 200, { tenantId, benchmarks: benchmarkRegistry.list() });
        const benchmarkMatch = url.pathname.match(/^\/api\/admin\/benchmarks\/([^/]+)\/(cache|snapshot)$/);
        if (benchmarkMatch && req.method === 'POST') {
          const id = decodeURIComponent(benchmarkMatch[1]);
          if (benchmarkMatch[2] === 'cache') return json(res, 201, { tenantId, dataset: await benchmarkRegistry.cacheDataset(id, body) });
          return json(res, 200, { tenantId, snapshot: await benchmarkRegistry.createTaskSnapshot(id, body) });
        }
        const conformanceMatch = url.pathname.match(/^\/api\/admin\/conformance(?:\/([^/]+))?$/);
        if (conformanceMatch) {
          const id = conformanceMatch[1] && decodeURIComponent(conformanceMatch[1]);
          if (!id && req.method === 'POST') {
            if (!conformanceRunner) return json(res, 503, { error: 'conformance_runner_unavailable' });
            const resolveSide = async side => {
              const sideValue = body[side] || body[side + 'Provider'] || body.endpoints?.[side];
              const providerId = body[side + 'ProviderId'] || sideValue?.providerId;
              if (providerId) return providerRegistry.runtime(tenantId, providerId);
              return sideValue;
            };
            const official = await resolveSide('official');
            const vendor = await resolveSide('vendor');
            if (!official || !vendor) return json(res, 400, { error: 'official_and_vendor_endpoints_required' });
            const spec = {
              ...body,
              official,
              vendor,
              metadata: { ...(body.metadata || {}), tenantId, kind: 'conformance' },
              idempotencyKey: req.headers['idempotency-key'] || body.idempotencyKey
            };
            delete spec.officialProviderId;
            delete spec.vendorProviderId;
            const run = await conformanceRunner.start(spec);
            return json(res, 202, { ...run, tenantId });
          }
          if (id && req.method === 'GET') {
            const run = await conformanceRunner?.get?.(id) || store?.getRun?.(id);
            if (!run || !tenantMatches(run, tenantId)) return json(res, 404, { error: 'conformance_not_found' });
            const comparison = summarizePairedComparison(run.results || [], {
              protocolMatch: run.protocolMatch,
              thresholds: run.metadata?.thresholds || {}
            });
            return json(res, 200, { ...run, tenantId, comparison });
          }
          return json(res, 405, { error: 'method_not_allowed' });
        }
        const evaluationMatch = url.pathname.match(/^\/api\/admin\/evaluations(?:\/([^/]+)(?:\/(pause|resume|cancel|retry-failed|status))?)?$/);
        if (evaluationMatch) {
          const id = evaluationMatch[1] && decodeURIComponent(evaluationMatch[1]);
          const action = evaluationMatch[2];
          if (!id && req.method === 'GET') {
            const runs = await listCollection('runs');
            return json(res, 200, { tenantId, evaluations: runs.filter(run => tenantMatches(run, tenantId)) });
          }
          if (!id && req.method === 'POST') {
            if (!serviceRunner) return json(res, 503, { error: 'runner_unavailable' });
            const provider = body.providerId ? await providerRegistry.runtime(tenantId, body.providerId) : undefined;
            const spec = { ...body, ...(provider ? { provider } : {}), metadata: { ...(body.metadata || {}), tenantId } };
            delete spec.apiKey;
            delete spec.secretRef;
            const run = await serviceRunner.start({ ...spec, idempotencyKey: req.headers['idempotency-key'] || body.idempotencyKey });
            return json(res, 202, { ...run, tenantId });
          }
          const run = await serviceRunner?.get?.(id) || store?.getRun?.(id);
          if (!run || !tenantMatches(run, tenantId)) return json(res, 404, { error: 'evaluation_not_found' });
          if (req.method === 'GET' || action === 'status') return json(res, 200, { ...run, tenantId });
          if (action === 'cancel') return json(res, 200, await serviceRunner.cancel(id));
          if (action === 'pause' || action === 'resume') {
            const method = action === 'pause' ? 'pause' : 'resume';
            if (typeof serviceRunner?.[method] === 'function') return json(res, 200, await serviceRunner[method](id));
            const updated = { ...run, metadata: { ...(run.metadata || {}), tenantId, paused: action === 'pause' } };
            const result = await (store?.updateRun ? store.updateRun(id, updated) : updated);
            return json(res, 200, result);
          }
          if (action === 'retry-failed') {
            if (!serviceRunner) return json(res, 503, { error: 'runner_unavailable' });
            const retrySpec = { ...(run.metadata?.spec || {}), ...body, model: body.model || run.model, manifest: body.manifest || run.suiteId || run.suite, tenantId, metadata: { ...(run.metadata || {}), tenantId, retryOf: id } };
            delete retrySpec.id;
            return json(res, 202, await serviceRunner.start(retrySpec));
          }
        }
        const feedbackMatch = url.pathname.match(/^\/api\/admin\/feedback\/(preferences|reviews|agreement|export)$/);
        if (feedbackMatch) {
          const kind = feedbackMatch[1];
          if (kind === 'preferences' && req.method === 'POST') return json(res, 201, await saveAdminRecord('feedbackPreferences', { ...body, id: body.id || crypto.randomUUID(), tenantId, createdAt: new Date().toISOString() }, ['saveFeedbackPreference', 'createFeedbackPreference']));
          if (kind === 'reviews' && req.method === 'POST') return json(res, 201, await saveAdminRecord('feedbackReviews', { ...body, id: body.id || crypto.randomUUID(), tenantId, createdAt: new Date().toISOString() }, ['saveFeedbackReview', 'createFeedbackReview']));
          const reviews = (await listCollection('feedbackReviews')).filter(item => tenantMatches(item, tenantId));
          if (kind === 'agreement' && req.method === 'GET') {
            const metric = reviews.some(item => item.taskId && item.chosen) ? calculateAgreement(reviews, { tenantId }) : (() => { const total = reviews.length; const agreed = reviews.filter(item => item.agree === true || item.agreement === true || item.label === item.reference).length; return { samples: total, agreements: agreed, agreement: total ? agreed / total : null }; })();
            return json(res, 200, { tenantId, total: metric.samples, agreed: metric.agreements, rate: metric.agreement, ...metric });
          }
          if (kind === 'export' && req.method === 'GET') {
            const format = url.searchParams.get('format');
            if (format && reviews.some(item => item.taskId && item.chosen)) return json(res, 200, { tenantId, format, data: exportFeedback(reviews, format, { tenantId }) });
            return json(res, 200, { tenantId, preferences: (await listCollection('feedbackPreferences')).filter(item => tenantMatches(item, tenantId)), reviews });
          }
        }
        const publicationMatch = url.pathname.match(/^\/api\/admin\/publications\/([^/]+)(?:\/(retract))?$/);
        if (req.method === 'GET' && url.pathname === '/api/admin/publications') {
          return json(res, 200, { tenantId, publications: (await listCollection('publications')).filter(item => tenantMatches(item, tenantId)) });
        }
        if (req.method === 'POST' && url.pathname === '/api/admin/publications') {
          const id = String(body.id || body.evaluationId || crypto.randomUUID());
          const record = { ...body, id, tenantId, status: body.status === 'retracted' ? 'retracted' : 'published', updatedAt: new Date().toISOString() };
          return json(res, 201, await saveAdminRecord('publications', record, ['savePublication', 'publishEvaluation']));
        }
        if (publicationMatch) {
          const id = decodeURIComponent(publicationMatch[1]); const retract = publicationMatch[2] === 'retract';
          const current = (await listCollection('publications')).find(item => item.id === id && tenantMatches(item, tenantId));
          if (req.method === 'GET') return current ? json(res, 200, current) : json(res, 404, { error: 'publication_not_found' });
          const record = { ...(current || {}), ...body, id, tenantId, status: retract ? 'retracted' : (body.status || 'published'), updatedAt: new Date().toISOString() };
          return json(res, 200, await saveAdminRecord('publications', record, ['savePublication', 'publishEvaluation']));
        }
        return json(res, 404, { error: 'not_found' });
      }
      if (req.method === 'GET' && url.pathname === '/api/leaderboards') {
        const data = await (store?.leaderboards?.() ?? { quality: [], arena: [], efficiency: [] }); return json(res, 200, data);
      }
      if (req.method === 'GET' && url.pathname === '/api/arena/matchup') {
        if (req.headers.authorization && !canRead(req)) return json(res, 401, { error: 'unauthorized' });
        return json(res, 200, await makeMatchup());
      }
      const modelMatch = url.pathname.match(/^\/api\/models\/([^/]+)$/);
      if (req.method === 'GET' && modelMatch) { const data = await store?.getModel?.(decodeURIComponent(modelMatch[1])); return data ? json(res, 200, data) : json(res, 404, { error: 'model_not_found' }); }
      if (req.method === 'POST' && url.pathname === '/api/embed-token') {
        if (!requireAdmin(req)) return json(res, 401, { error: 'unauthorized' });
        const body = await readBody(req, maxBodyBytes);
        const ttl = Math.max(1, Math.min(Number(body.ttl) || 300, 3600));
        const scope = Array.isArray(body.scope) ? body.scope : (body.scope ? String(body.scope) : ['read', 'vote']);
        return json(res, 200, { token: token(embedSecret, { scope, origin: body.origin }, ttl), expiresIn: ttl });
      }
      if (req.method === 'POST' && url.pathname === '/api/runs') {
        if (!requireAdmin(req)) return json(res, 401, { error: 'unauthorized' });
        if (!serviceRunner) return json(res, 503, { error: 'runner_unavailable' });
        const body = await readBody(req, maxBodyBytes); const key = req.headers['idempotency-key']; const run = await serviceRunner.start({ ...body, idempotencyKey: key || body.idempotencyKey, fetchImpl }); return json(res, 202, run);
      }
      const runMatch = url.pathname.match(/^\/api\/runs\/([^/]+)(?:\/(cancel))?$/);
      if (runMatch) {
        if (runMatch[2] && !requireAdmin(req)) return json(res, 401, { error: 'unauthorized' });
        if (!runMatch[2] && !canRead(req)) return json(res, 401, { error: 'unauthorized' });
        const id = decodeURIComponent(runMatch[1]);
        if (runMatch[2] && req.method === 'POST') return json(res, 200, await serviceRunner.cancel(id));
        if (req.method === 'GET') { const run = await serviceRunner.get(id); return run ? json(res, 200, run) : json(res, 404, { error: 'run_not_found' }); }
      }
      if (req.method === 'POST' && url.pathname === '/api/votes') {
        if (!canVote(req)) return json(res, 401, { error: 'unauthorized' });
        const body = await readBody(req, maxBodyBytes);
        const matchup = activeMatchups.get(String(body.matchup_id || body.matchupId));
        if (!matchup) return json(res, 400, { error: 'invalid_matchup' });
        const winner = String(body.winner || '').toLowerCase();
        if (!['a', 'b', 'tie'].includes(winner)) return json(res, 400, { error: 'invalid_winner' });
        await store?.recordVote?.({ id: crypto.randomUUID(), taskId: matchup.taskId, winner: winner === 'a' ? 'A' : winner === 'b' ? 'B' : 'tie', metadata: { modelA: matchup.modelA, modelB: matchup.modelB } });
        activeMatchups.delete(String(body.matchup_id || body.matchupId));
        return json(res, 201, { accepted: true });
      }
      return json(res, 404, { error: 'not_found' });
    } catch (error) { return json(res, error.status || 500, { error: error.code || 'internal_error', message: error.message }); }
  });
}

export function startServer(options = {}) { const server = createServer(options); const port = options.port || Number(process.env.PORT) || 3000; return new Promise(resolve => server.listen(port, () => resolve({ server, port }))); }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const defaultStorePath = String(process.env.ARENA_STORE_JSON || '').toLowerCase() === 'true' ? './arena-store.json' : './arena-store.sqlite';
  loadRuntimeConfig().then(config => {
    const filePath = process.env.ARENA_STORE_PATH || process.env.ARENA_STORE_FILE || config.storePath || defaultStorePath;
    return openStore({ filePath }).then(store => startServer({ store, config, port: config.port }));
  }).then(({ port }) => console.log(`LLM Arena listening on ${port}`)).catch(error => { console.error(error.message); process.exitCode = 1; });
}

