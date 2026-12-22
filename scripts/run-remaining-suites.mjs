import fs from 'node:fs/promises';
import path from 'node:path';

const API = process.env.ARENA_LOCAL_API || 'http://127.0.0.1:4399';
const AUTH = process.env.ARENA_ADMIN_TOKEN || 'local-acceptance-admin';
const TENANT = 'default';
const PROVIDER = 'yuexin-relay';
const OUT = process.env.ARENA_REMAINING_REPORT || 'F:/CodexArtifacts/outputs/llm-arena/remaining-suite-slice-report.json';
const MODELS = [
  'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6.3',
  'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5',
  'deepseek-v4.1-flash', 'deepseek-v4-flash', 'deepseek-v4-pro', 'kimi-k3'
];

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function request(url, options = {}, retries = 3) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        headers: { authorization: `Bearer ${AUTH}`, 'content-type': 'application/json', ...(options.headers || {}) }
      });
      const text = await response.text();
      let body;
      try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
      if (!response.ok) throw new Error(`${response.status} ${JSON.stringify(body).slice(0, 500)}`);
      return body;
    } catch (error) {
      last = error;
      if (attempt < retries) await sleep(1000 * (attempt + 1));
    }
  }
  throw last;
}

async function firstRows(dataset, config, split = 'test', limit = 3) {
  const url = `https://datasets-server.huggingface.co/first-rows?dataset=${encodeURIComponent(dataset)}&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}&offset=0&length=${limit}`;
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok || !Array.isArray(body.rows)) throw new Error(`HuggingFace ${response.status}: ${JSON.stringify(body).slice(0, 500)}`);
  return body.rows.slice(0, limit).map(row => row.row);
}

function choicesPrompt(question, choices, language = 'en') {
  const options = choices.map((choice, index) => `${String.fromCharCode(65 + index)}. ${choice}`).join('\n');
  const prefix = language === 'zh' ? '请只回答选项字母（A、B、C 或 D）。' : 'Answer with only the option letter (A, B, C, or D).';
  return `${prefix}\n\n${question}\n${options}`;
}

function cmmluTasks(rows) {
  return rows.map((row, index) => {
    const choices = row.choices || [];
    const prompt = choicesPrompt(row.question, choices, 'zh');
    return { id: `cmmlu-${row.id || index + 1}`, prompt, messages: [{ role: 'user', content: prompt }], choices, expected: row.answer, source: 'SeaEval/cmmlu', config: 'default' };
  });
}

function longBenchTasks(rows) {
  return rows.map((row, index) => {
    const choices = ['A', 'B', 'C', 'D'].map(letter => row[`choice_${letter}`]);
    const prompt = choicesPrompt(`${row.context}\n\n${row.question}`, choices);
    return { id: `longbench-v2-${row._id || index + 1}`, prompt, messages: [{ role: 'user', content: prompt }], choices, expected: row.answer, source: 'zai-org/LongBench-v2', config: 'default', difficulty: row.difficulty, length: row.length };
  });
}

function alpacaTasks(rows) {
  return rows.map((row, index) => ({
    id: `alpacaeval-2-${index + 1}`,
    prompt: `${row.instruction}\n\nProvide the best helpful answer to the user.`,
    messages: [{ role: 'user', content: `${row.instruction}\n\nProvide the best helpful answer to the user.` }],
    reference: row.output,
    source: 'tatsu-lab/alpaca_eval',
    config: 'alpaca_eval'
  }));
}

function liveBenchTasks(rows) {
  return rows.map((row, index) => {
    const turns = Array.isArray(row.turns) ? row.turns : [String(row.turns || '')];
    return {
      id: `livebench-reasoning-${row.question_id || index + 1}`,
      prompt: turns.join('\n\n'),
      messages: turns.map((content, turn) => ({ role: turn % 2 === 0 ? 'user' : 'assistant', content })),
      reference: row.ground_truth,
      source: 'livebench/reasoning',
      config: 'default',
      category: row.category,
      task: row.task
    };
  });
}

async function loadAlpaca() {
  const url = 'https://huggingface.co/datasets/tatsu-lab/alpaca_eval/resolve/main/alpaca_eval.json?download=true';
  const response = await fetch(url);
  if (!response.ok) throw new Error(`AlpacaEval download failed with HTTP ${response.status}`);
  const rows = await response.json();
  return rows.slice(0, 3);
}

async function startRun(suiteId, tasks, model) {
  return request(`${API}/api/admin/evaluations`, {
    method: 'POST',
    body: JSON.stringify({
      tenantId: TENANT,
      providerId: PROVIDER,
      model,
      manifest: { id: suiteId, version: 'hf-slice-2026-12-22', metadata: { diagnostic: true, source: tasks[0]?.source, config: tasks[0]?.config, taskCount: tasks.length }, tasks },
      max_tokens: 512,
      temperature: 0,
      metadata: { tenantId: TENANT, diagnostic: true, source: tasks[0]?.source, config: tasks[0]?.config, taskCount: tasks.length }
    })
  });
}

async function getRun(id) { return request(`${API}/api/admin/evaluations/${encodeURIComponent(id)}`); }

async function main() {
  const [cmmluRows, longBenchRows, alpacaRows, liveRows] = await Promise.all([
    firstRows('SeaEval/cmmlu', 'default', 'test'),
    firstRows('zai-org/LongBench-v2', 'default', 'train'),
    loadAlpaca(),
    firstRows('livebench/reasoning', 'default', 'test')
  ]);
  const suites = [
    { id: 'cmmlu', tasks: cmmluTasks(cmmluRows) },
    { id: 'longbench', tasks: longBenchTasks(longBenchRows) },
    { id: 'alpacaeval-2', tasks: alpacaTasks(alpacaRows) },
    { id: 'livebench', tasks: liveBenchTasks(liveRows) }
  ];
  const jobs = suites.flatMap(suite => MODELS.map(model => ({ ...suite, model })));
  const started = [];
  const queue = [...jobs];
  const worker = async () => {
    while (queue.length) {
      const job = queue.shift();
      try {
        const run = await startRun(job.id, job.tasks, job.model);
        started.push({ suite: job.id, model: job.model, id: run.id, status: run.status });
        console.log(`START ${job.id} ${job.model} ${run.id}`);
      } catch (error) {
        started.push({ suite: job.id, model: job.model, error: error.message });
        console.error(`START_FAILED ${job.id} ${job.model} ${error.message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  const pending = new Map(started.filter(item => item.id).map(item => [item.id, item]));
  const finished = [];
  const deadline = Date.now() + 45 * 60 * 1000;
  while (pending.size && Date.now() < deadline) {
    for (const [id, item] of [...pending]) {
      try {
        const run = await getRun(id);
        if (['completed', 'failed', 'cancelled'].includes(run.status)) {
          finished.push({ ...item, status: run.status, run: { id: run.id, suite: run.suite, model: run.model, status: run.status, results: run.results, error: run.error, createdAt: run.createdAt, finishedAt: run.finishedAt } });
          pending.delete(id);
          console.log(`DONE ${item.suite} ${item.model} ${run.status}`);
        }
      } catch (error) { console.error(`POLL_FAILED ${id} ${error.message}`); }
    }
    if (pending.size) await sleep(5000);
  }
  for (const [id, item] of pending) finished.push({ ...item, status: 'timeout' });
  const report = {
    generatedAt: new Date().toISOString(), diagnostic: true, provisional: true,
    suites: suites.map(suite => ({ id: suite.id, taskCount: suite.tasks.length, taskIds: suite.tasks.map(task => task.id), source: suite.tasks[0]?.source, config: suite.tasks[0]?.config })),
    models: MODELS, runs: finished, startErrors: started.filter(item => item.error)
  };
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(report, null, 2), 'utf8');
  console.log(`REPORT ${OUT}`);
  console.log(JSON.stringify({ total: jobs.length, started: started.filter(item => item.id).length, finished: finished.length, pending: pending.size }, null, 2));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
