import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRunner } from './runner.mjs';
import { openStore } from './store.mjs';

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
  const embedSecret = config.embedSecret || process.env.ARENA_EMBED_SECRET || crypto.randomBytes(32).toString('hex');
  const serviceRunner = runner || (store ? createRunner({ store, providerFactory: config.providerFactory, grader: config.grader }) : null);
  const activeMatchups = new Map();
  let storeReady;
  const ensureStore = async () => { if (!store?.init) return; storeReady ||= store.init(); await storeReady; };
  const maxBodyBytes = Number(config.maxBodyBytes || process.env.ARENA_MAX_BODY_BYTES || 5 * 1024 * 1024);
  const requireAdmin = req => { const auth = req.headers.authorization || ''; if (!adminToken || !auth.startsWith('Bearer ')) return false; const actual = Buffer.from(auth.slice(7)); const expected = Buffer.from(adminToken); return actual.length === expected.length && crypto.timingSafeEqual(actual, expected); };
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
  const assets = new Map([['/','index.html'], ['/index.html','index.html'], ['/arena.js','arena.js'], ['/arena.css','arena.css']]);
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
    if (requestEmbed?.origin && originMatches(req, requestEmbed)) {
      res.setHeader('access-control-allow-origin', req.headers.origin || requestEmbed.origin);
      res.setHeader('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      // Browsers omit Authorization on a CORS preflight. The actual request
      // still performs token and origin checks, so preflight can be answered
      // without weakening the protected route.
      const requestOrigin = req.headers.origin;
      if (!requestOrigin) return json(res, 403, { error: 'origin_not_allowed' });
      if (requestEmbed && !originMatches(req, requestEmbed)) return json(res, 403, { error: 'origin_not_allowed' });
      res.setHeader('access-control-allow-origin', requestOrigin);
      res.setHeader('vary', 'Origin');
      res.writeHead(204, { 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'Authorization, Content-Type, Idempotency-Key', 'access-control-max-age': '300' });
      return res.end();
    }
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    try {
      await ensureStore();
      if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, service: 'llm-arena' });
      if (req.method === 'GET' && await serveAsset(url.pathname, res)) return;
      if (req.method === 'GET' && url.pathname === '/api/catalog') {
        const catalog = await (store?.catalog?.() ?? store?.listModels?.() ?? []); return json(res, 200, { models: catalog });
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
  const filePath = process.env.ARENA_STORE_PATH || process.env.ARENA_STORE_FILE || defaultStorePath;
  openStore({ filePath }).then(store => startServer({ store })).then(({ port }) => console.log(`LLM Arena listening on ${port}`));
}

