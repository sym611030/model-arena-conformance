#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = (process.env.ARENA_BASE_URL || process.argv[2] || 'http://127.0.0.1:8787').replace(/\/$/, '');
const outputDir = 'F:/CodexArtifacts/outputs/llm-arena';
const token = process.env.ARENA_EMBED_TOKEN || process.env.ARENA_ADMIN_TOKEN || '';
const checks = [
  ['health', '/health'],
  ['catalog', '/api/catalog'],
  ['leaderboards', '/api/leaderboards'],
  ['admin static UI', '/admin.html']
];

function redacted(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redacted);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => /key|token|secret|authorization|password/i.test(key) ? [key, '[REDACTED]'] : [key, redacted(item)]));
}

async function check(name, path) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const started = Date.now();
  try {
    const response = await fetch(`${base}${path}`, { headers });
    const text = await response.text();
    let body; try { body = JSON.parse(text); } catch { body = { text: text.slice(0, 200) }; }
    return { name, path, ok: response.ok, status: response.status, ms: Date.now() - started, body: redacted(body) };
  } catch (error) { return { name, path, ok: false, status: 0, ms: Date.now() - started, error: String(error.message || error) }; }
}

const results = [];
for (const [name, path] of checks) results.push(await check(name, path));
const uiCheck = { name: 'embed static UI', path: '/index.html', ok: false, status: 0 };
try { const response = await fetch(`${base}/index.html`); uiCheck.status = response.status; uiCheck.ok = response.ok; } catch (error) { uiCheck.error = String(error.message || error); }
results.push(uiCheck);
if (process.env.ARENA_ADMIN_TOKEN) {
  results.push(await check('admin benchmark registry', '/api/admin/benchmarks'));
}
const report = { generated_at: new Date().toISOString(), base_url: base, ok: results.every(item => item.ok), checks: results };
await mkdir(resolve(outputDir), { recursive: true });
await writeFile(resolve(outputDir, 'local-acceptance.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ ok: report.ok, output: resolve(outputDir, 'local-acceptance.json'), checks: results.map(({ name, ok, status }) => ({ name, ok, status })) }, null, 2));
process.exitCode = report.ok ? 0 : 1;
