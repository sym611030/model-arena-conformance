import fs from 'node:fs/promises';
import path from 'node:path';

const API = process.env.ARENA_LOCAL_API || 'http://127.0.0.1:4399';
const AUTH = process.env.ARENA_ADMIN_TOKEN || 'local-acceptance-admin';
const TENANT = 'default';
const PROVIDER = 'yuexin-relay';
const OUT = process.env.ARENA_REPORT_PATH || 'F:/CodexArtifacts/outputs/llm-arena/registered-suite-slice-report.json';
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

async function hf(config, split) {
  const url = `https://datasets-server.huggingface.co/first-rows?dataset=${encodeURIComponent(config.dataset)}&config=${encodeURIComponent(config.config)}&split=${encodeURIComponent(split)}&offset=0&length=3`;
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok || !Array.isArray(body.rows)) throw new Error(`HuggingFace ${response.status}: ${JSON.stringify(body).slice(0, 500)}`);
  // Dataset-server may return its maximum page size even when length=3 is
  // requested. Keep this diagnostic runner intentionally bounded.
  return body.rows.slice(0, 3).map(row => row.row);
}

function mmluTasks(rows) {
  return rows.map((row, index) => {
    const choices = row.choices || [];
    const options = choices.map((choice, i) => `${String.fromCharCode(65 + i)}. ${choice}`).join('\n');
    return {
      id: `mmlu-abstract-algebra-${index + 1}`,
      prompt: `Answer the multiple-choice question with only the letter (A, B, C, or D).\n\n${row.question}\n${options}`,
      messages: [{ role: 'user', content: `Answer the multiple-choice question with only the letter (A, B, C, or D).\n\n${row.question}\n${options}` }],
      choices,
      expected: row.answer,
      source: 'cais/mmlu',
      config: 'abstract_algebra'
    };
  });
}

function cevalTasks(rows) {
  return rows.map((row, index) => {
    const choices = ['A', 'B', 'C', 'D'].map(letter => row[letter]);
    const options = choices.map((choice, i) => `${String.fromCharCode(65 + i)}. ${choice}`).join('\n');
    const prompt = `请只回答选项字母（A、B、C 或 D）。\n\n${row.question}\n${options}`;
    return {
      id: `ceval-computer-network-${index + 1}`,
      prompt,
      messages: [{ role: 'user', content: prompt }],
      choices,
      expected: row.answer,
      source: 'ceval/ceval-exam',
      config: 'computer_network'
    };
  });
}

function mathAnswer(solution) {
  const boxed = [...String(solution || '').matchAll(/\\boxed\s*\{([^{}]*)\}/g)].at(-1)?.[1];
  if (boxed) return boxed;
  const matches = [...String(solution || '').matchAll(/(?:answer|therefore|thus|结果|答案)[^\n]*?(-?\d+(?:\.\d+)?(?:\/\d+)?)/gi)];
  return matches.at(-1)?.[1] || [...String(solution || '').matchAll(/-?\d+(?:\.\d+)?(?:\/\d+)?/g)].at(-1)?.[0] || '';
}

function mathTasks(rows) {
  return rows.map((row, index) => ({
    id: `math-algebra-${index + 1}`,
    prompt: `Solve the problem and give the final numeric answer.\n\n${row.problem}`,
    messages: [{ role: 'user', content: `Solve the problem and give the final numeric answer.\n\n${row.problem}` }],
    expected: mathAnswer(row.solution),
    source: 'HuggingFaceH4/MATH',
    config: 'algebra'
  }));
}

async function startRun(suiteId, tasks, model) {
  return request(`${API}/api/admin/evaluations`, {
    method: 'POST',
    body: JSON.stringify({
      tenantId: TENANT,
      providerId: PROVIDER,
      model,
      manifest: {
        id: suiteId,
        version: 'hf-slice-2026-12-22',
        metadata: { diagnostic: true, source: tasks[0]?.source, config: tasks[0]?.config, taskCount: tasks.length },
        tasks
      },
      max_tokens: 512,
      temperature: 0,
      metadata: { tenantId: TENANT, diagnostic: true, source: tasks[0]?.source, config: tasks[0]?.config, taskCount: tasks.length }
    })
  });
}

async function getRun(id) { return request(`${API}/api/admin/evaluations/${encodeURIComponent(id)}`); }

async function main() {
  const [mmluRows, cevalRows, mathRows] = await Promise.all([
    hf({ dataset: 'cais/mmlu', config: 'abstract_algebra' }, 'test'),
    hf({ dataset: 'ceval/ceval-exam', config: 'computer_network' }, 'val'),
    hf({ dataset: 'HuggingFaceH4/MATH', config: 'algebra' }, 'test')
  ]);
  const suites = [
    { id: 'mmlu', tasks: mmluTasks(mmluRows) },
    { id: 'c-eval', tasks: cevalTasks(cevalRows) },
    { id: 'math', tasks: mathTasks(mathRows) }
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
  const deadline = Date.now() + 30 * 60 * 1000;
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
    generatedAt: new Date().toISOString(),
    diagnostic: true,
    provisional: true,
    suites: suites.map(suite => ({ id: suite.id, taskCount: suite.tasks.length, taskIds: suite.tasks.map(task => task.id), source: suite.tasks[0]?.source, config: suite.tasks[0]?.config })),
    models: MODELS,
    runs: finished,
    startErrors: started.filter(item => item.error)
  };
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(report, null, 2), 'utf8');
  console.log(`REPORT ${OUT}`);
  console.log(JSON.stringify({ total: jobs.length, started: started.filter(item => item.id).length, finished: finished.length, pending: pending.size }, null, 2));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
