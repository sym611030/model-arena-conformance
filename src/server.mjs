import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRunner } from './runner.mjs';
import { openStore } from './store.mjs';

const json = (res, status, body, headers = {}) => { const data = JSON.stringify(body); res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers }); res.end(data); };
const readBody = req => new Promise((resolve, reject) => { let data = ''; req.on('data', c => { data += c; if (data.length > 5e6) reject(new Error('request too large')); }); req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(Object.assign(new Error('invalid JSON'), { status: 400 })); } }); req.on('error', reject); });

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
  let storeReady;
  const ensureStore = async () => { if (!store?.init) return; storeReady ||= store.init(); await storeReady; };
  const requireAdmin = req => { const auth = req.headers.authorization || ''; if (!adminToken || !auth.startsWith('Bearer ')) return false; const actual = Buffer.from(auth.slice(7)); const expected = Buffer.from(adminToken); return actual.length === expected.length && crypto.timingSafeEqual(actual, expected); };
  const canRead = req => requireAdmin(req) || verify((req.headers.authorization || '').replace(/^Bearer /, ''), embedSecret);
  const publicDir = path.resolve(config.publicDir || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public'));
  const assets = new Map([['/','index.html'], ['/index.html','index.html'], ['/arena.js','arena.js'], ['/arena.css','arena.css']]);
  const serveAsset = async (pathname, res) => {
    const relative = assets.get(pathname);
    if (!relative) return false;
    const file = path.resolve(publicDir, relative);
    if (file !== publicDir && !file.startsWith(`${publicDir}${path.sep}`)) return false;
    try {
      const data = await fs.readFile(file);
      const type = relative.endsWith('.html') ? 'text/html; charset=utf-8' : relative.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8';
      res.writeHead(200, { 'content-type': type, 'content-length': data.length, 'cache-control': 'no-cache' }); res.end(data); return true;
    } catch (error) { if (error.code !== 'ENOENT') throw error; return false; }
  };

  return http.createServer(async (req, res) => {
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
      const modelMatch = url.pathname.match(/^\/api\/models\/([^/]+)$/);
      if (req.method === 'GET' && modelMatch) { const data = await store?.getModel?.(decodeURIComponent(modelMatch[1])); return data ? json(res, 200, data) : json(res, 404, { error: 'model_not_found' }); }
      if (req.method === 'POST' && url.pathname === '/api/embed-token') {
        if (!requireAdmin(req)) return json(res, 401, { error: 'unauthorized' });
        const body = await readBody(req); return json(res, 200, { token: token(embedSecret, { scope: body.scope || 'read', origin: body.origin }, body.ttl || 300), expiresIn: body.ttl || 300 });
      }
      if (req.method === 'POST' && url.pathname === '/api/runs') {
        if (!requireAdmin(req)) return json(res, 401, { error: 'unauthorized' });
        if (!serviceRunner) return json(res, 503, { error: 'runner_unavailable' });
        const body = await readBody(req); const key = req.headers['idempotency-key']; const run = await serviceRunner.start({ ...body, idempotencyKey: key || body.idempotencyKey, fetchImpl }); return json(res, 202, run);
      }
      const runMatch = url.pathname.match(/^\/api\/runs\/([^/]+)(?:\/(cancel))?$/);
      if (runMatch) {
        if (!canRead(req)) return json(res, 401, { error: 'unauthorized' });
        const id = decodeURIComponent(runMatch[1]);
        if (runMatch[2] && req.method === 'POST') return json(res, 200, await serviceRunner.cancel(id));
        if (req.method === 'GET') { const run = await serviceRunner.get(id); return run ? json(res, 200, run) : json(res, 404, { error: 'run_not_found' }); }
      }
      if (req.method === 'POST' && url.pathname === '/api/votes') {
        if (!canRead(req)) return json(res, 401, { error: 'unauthorized' });
        const body = await readBody(req); const vote = await store?.recordVote?.(body); return json(res, 201, vote || { accepted: true });
      }
      return json(res, 404, { error: 'not_found' });
    } catch (error) { return json(res, error.status || 500, { error: error.code || 'internal_error', message: error.message }); }
  });
}

export function startServer(options = {}) { const server = createServer(options); const port = options.port || Number(process.env.PORT) || 3000; return new Promise(resolve => server.listen(port, () => resolve({ server, port }))); }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const filePath = process.env.ARENA_STORE_PATH || process.env.ARENA_STORE_FILE || './arena-store.json';
  openStore({ filePath }).then(store => startServer({ store })).then(({ port }) => console.log(`LLM Arena listening on ${port}`));
}

