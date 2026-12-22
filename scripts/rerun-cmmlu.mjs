import fs from 'node:fs/promises';

const API = process.env.ARENA_LOCAL_API || 'http://127.0.0.1:4399';
const AUTH = process.env.ARENA_ADMIN_TOKEN || 'local-acceptance-admin';
const MODELS = ['gpt-6.2-astra','gpt-6.2-sol','gpt-6.3-astra','gpt-6.3','claude-opus-5-5','claude-sonnet-5-5','claude-haiku-5-5','deepseek-v4.1-flash','deepseek-v4-flash','deepseek-v4-pro','kimi-k3'];
const OUT = 'F:/CodexArtifacts/outputs/llm-arena/cmmlu-rerun-report.json';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { authorization: `Bearer ${AUTH}`, 'content-type': 'application/json' } });
  const text = await res.text(); let body; try { body = JSON.parse(text); } catch { body = { raw: text }; }
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body).slice(0, 500)}`); return body;
}
function answerLetter(value) {
  const match = String(value || '').match(/^\s*\(([A-D])\)/i) || String(value || '').match(/^\s*([A-D])(?:[.)\s]|$)/i);
  return match?.[1]?.toUpperCase() || '';
}
async function main() {
  const response = await fetch('https://datasets-server.huggingface.co/first-rows?dataset=SeaEval%2Fcmmlu&config=default&split=test&offset=0&length=3');
  const body = await response.json();
  const tasks = body.rows.slice(0, 3).map(({ row }, index) => {
    const choices = row.choices || [];
    const options = choices.map((choice, i) => `${String.fromCharCode(65 + i)}. ${choice}`).join('\n');
    const prompt = `请只回答选项字母（A、B、C 或 D）。\n\n${row.question}\n${options}`;
    return { id: `cmmlu-rerun-${row.id || index + 1}`, prompt, messages: [{ role: 'user', content: prompt }], choices, expected: answerLetter(row.answer), source: 'SeaEval/cmmlu', config: 'default' };
  });
  const queue = [...MODELS]; const started = [];
  async function worker() {
    while (queue.length) {
      const model = queue.shift();
      try {
        const run = await api(`${API}/api/admin/evaluations`, { method: 'POST', body: JSON.stringify({ tenantId: 'default', providerId: 'yuexin-relay', model, manifest: { id: 'cmmlu', version: 'rerun-fixed-answer-letter-2026-12-22', tasks }, max_tokens: 128, temperature: 0, metadata: { tenantId: 'default', diagnostic: true, correctedExpectedLabels: true, source: 'SeaEval/cmmlu' } }) });
        started.push({ model, id: run.id }); console.log(`START ${model} ${run.id}`);
      } catch (error) { started.push({ model, error: error.message }); console.error(`START_FAILED ${model} ${error.message}`); }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  const pending = new Map(started.filter(x => x.id).map(x => [x.id, x])); const runs = []; const deadline = Date.now() + 20 * 60 * 1000;
  while (pending.size && Date.now() < deadline) {
    for (const [id, item] of [...pending]) {
      const run = await api(`${API}/api/admin/evaluations/${id}`);
      if (['completed','failed','cancelled'].includes(run.status)) { runs.push({ ...item, status: run.status, run }); pending.delete(id); console.log(`DONE ${item.model} ${run.status}`); }
    }
    if (pending.size) await sleep(4000);
  }
  for (const item of pending.values()) runs.push({ ...item, status: 'timeout' });
  await fs.writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), correctedExpectedLabels: true, tasks, models: MODELS, runs }, null, 2));
  console.log(`REPORT ${OUT}`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
