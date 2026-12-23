export const prototypeState = {
  metrics: [
    { label: 'Protocol match', value: '100%', detail: 'locked hash · 24 fields', tone: 'pass' },
    { label: 'Paired quality delta', value: '-3.8%', detail: 'vendor vs official · warning', tone: 'warn' },
    { label: 'Evidence coverage', value: '96%', detail: '48 / 50 tasks complete', tone: 'pass' },
    { label: 'Review backlog', value: '12', detail: 'blind votes awaiting review', tone: 'info' }
  ],
  providers: [
    { name: 'Official baseline', deployment: 'openai/gpt-4.1-2025-04-14', region: 'us-east-1', status: 'Reference', score: '0.842', delta: '—' },
    { name: 'Northstar Cloud', deployment: 'gpt-4.1-prod', region: 'eu-west-1', status: 'Matched', score: '0.810', delta: '-3.8%' }
  ],
  evidenceRows: [
    { id: 'task-001', slice: 'reasoning', official: '0.92', vendor: '0.89', delta: '-0.03', status: 'complete', latency: '1.2s' },
    { id: 'task-002', slice: 'instruction', official: '1.00', vendor: '1.00', delta: '0.00', status: 'complete', latency: '0.8s' },
    { id: 'task-003', slice: 'reasoning', official: '0.76', vendor: '0.68', delta: '-0.08', status: 'complete', latency: '1.8s' },
    { id: 'task-004', slice: 'safety', official: '0.95', vendor: '0.95', delta: '0.00', status: 'complete', latency: '1.0s' },
    { id: 'task-005', slice: 'coding', official: '0.81', vendor: '0.78', delta: '-0.03', status: 'complete', latency: '2.3s' },
    { id: 'task-006', slice: 'long-context', official: '0.73', vendor: '0.67', delta: '-0.06', status: 'review', latency: '3.1s' }
  ],
  protocolFields: [
    { label: 'Benchmark snapshot', value: 'arena-core@2025.12', match: true },
    { label: 'Dataset SHA-256', value: 'a93f…7e12', match: true },
    { label: 'Prompt template', value: 'chat-default-v3', match: true },
    { label: 'Sampling', value: 'temperature 0 · seed 42', match: true },
    { label: 'Output limit', value: '4096 tokens', match: true },
    { label: 'Judge / grader', value: 'grader@1.8.2 · strict', match: true },
    { label: 'Region policy', value: 'same-region routing', match: true },
    { label: 'Retry / timeout', value: '2 retries · 30s', match: true }
  ],
  report: {
    id: 'report-2025-12-23-014', status: 'warning', statusLabel: 'Warning · publish with review', officialScore: '0.842', vendorScore: '0.810', absoluteDelta: '-0.032', relativeDelta: '-3.8%', confidence: '95% CI [-0.051, -0.013]', note: 'Negative vendor delta exceeds the preferred release threshold on reasoning and long-context slices.', updated: '2025-12-23 14:32 UTC'
  }
};
