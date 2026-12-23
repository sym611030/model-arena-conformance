export const i18n = {
  en: {
    nav: { overview: 'Overview', conformance: 'Conformance', arena: 'Arena', reports: 'Reports' },
    workspace: 'EVIDENCE WORKSPACE', offline: 'Offline fixture', apiConnected: 'Conformance API', apiMode: 'API mode', local: 'Local prototype', language: '中文', close: 'Close evidence drawer', openDrawer: 'Open evidence drawer',
    canonical: 'CANONICAL MODEL', pairedHealth: 'GPT-4.1 · paired health', baselineCompared: 'Official baseline compared with Northstar Cloud deployment', reviewRequired: 'Review required',
    metrics: { protocol: ['Protocol match', 'locked hash · 24 fields'], quality: ['Paired quality delta', 'vendor vs official · warning'], coverage: ['Evidence coverage', '48 / 50 tasks complete'], backlog: ['Review backlog', 'blind votes awaiting review'] },
    sections: { qualityTrend: 'Quality delta trend', qualitySub: 'Vendor relative delta across completed slices', providerMatrix: 'Provider matrix', providerSub: 'Deployment identity and protocol state', taskEvidence: 'Task evidence', taskSub: 'Paired records from the locked evaluation run', records: '6 records', recordsShort: 'records' },
    table: { task: 'TASK', slice: 'SLICE', official: 'OFFICIAL', vendor: 'VENDOR', delta: 'DELTA', state: 'STATE' },
    statuses: { complete: 'complete', review: 'review', reference: 'Reference', matched: 'Matched' },
    conformance: { eyebrow: 'PAIRED EVALUATION', title: 'Protocol compatibility', sub: 'Every field must match before quality deltas can be released', showCompatible: 'Show compatible only', allFields: 'All fields', match: '100% match', mismatch: 'Protocol mismatch', hash: 'Protocol hash', identical: 'is identical across both deployments', matched: 'MATCH', apiTitle: 'Run against the conformance API', apiSub: 'Use registered provider IDs to start a paired run. Credentials remain in this browser session.', apiConnected: 'API connected', officialProvider: 'Official provider ID', vendorProvider: 'Vendor provider ID', manifestId: 'Manifest ID', manifestVersion: 'Manifest version', start: 'Start paired run', starting: 'Starting…', runStatus: 'Run status' },
    arena: { eyebrow: 'BLIND REVIEW · TASK 003', title: 'Which answer is stronger?', sub: 'Answers are anonymized for reviewer neutrality. Swap positions before voting.', swap: 'Swap A / B', restore: 'Restore positions', reasoning: 'Reasoning · complete', anonymous: 'Identity revealed after vote', vote: 'Reviewer vote', pending: 'pending', recorded: 'recorded', a: 'A is stronger', tie: 'Tie', b: 'B is stronger' },
    reports: { eyebrow: 'COMPARISON REPORT', title: 'GPT-4.1 conformance release', updated: 'updated', warning: 'Warning · publish with review', passed: 'Passed · ready to publish', draft: 'Draft · hold release', decision: 'Release decision', confidence: 'Paired confidence interval', protocol: 'Protocol evidence', service: 'Service behavior', slices: 'Slice results', validPairs: 'Valid pairs', totalPairs: 'Total pairs', officialScore: 'Official score', vendorScore: 'Vendor score', absoluteDelta: 'Absolute delta', relativeDelta: 'Relative delta', region: 'REGION', score: 'SCORE', answer: 'ANSWER', anonymous: 'ANONYMOUS', provenance: 'Provenance', benchmarkSource: 'Benchmark source', datasetHash: 'Dataset hash', protocolHash: 'Protocol hash', deployment: 'Provider deployment', versions: 'Grader / judge versions' },
    drawer: { eyebrow: 'SELECTED EVIDENCE', title: 'Task evidence', slice: 'Slice', paired: 'Paired score', timing: 'Service timing', hashes: 'Request hashes', note: 'Evidence note', timingValue: 'Latency', finish: 'finish_reason stop', noteValue: 'Raw answers and normalized metadata are retained for reviewer audit.', official: 'Official', vendor: 'Vendor' },
    providers: { official: 'Official baseline', northstar: 'Northstar Cloud' },
    fieldLabels: { benchmark: 'Benchmark snapshot', dataset: 'Dataset SHA-256', prompt: 'Prompt template', sampling: 'Sampling', output: 'Output limit', judge: 'Judge / grader', region: 'Region policy', retry: 'Retry / timeout' },
    note: 'Negative vendor delta exceeds the preferred release threshold on reasoning and long-context slices.', answerOfficial: 'The response explains the constraint, checks the assumptions, and provides a complete solution with a short verification.', answerVendor: 'The answer identifies the constraint and proposes a concise two-step solution grounded in the provided context.', reportContent: { service: 'Latency p50 1.6s · error rate 0.4% · cost $0.003 / task', slices: 'Reasoning −8.0% · Coding −3.0% · Long-context −6.0%' }
  },
  'zh-CN': {
    nav: { overview: '概览', conformance: '一致性', arena: '竞技场', reports: '报告' }, workspace: '证据工作区', offline: '离线样例', apiConnected: '一致性 API', apiMode: 'API 模式', local: '本地原型', language: 'English', close: '关闭证据抽屉', openDrawer: '打开证据抽屉', canonical: '标准模型', pairedHealth: 'GPT-4.1 · 配对健康度', baselineCompared: '官方基线与 Northstar Cloud 部署对比', reviewRequired: '需要复核',
    metrics: { protocol: ['协议匹配', '锁定哈希 · 24 个字段'], quality: ['配对质量差值', '供应商对官方 · 警告'], coverage: ['证据覆盖率', '48 / 50 个任务完成'], backlog: ['复核待办', '等待复核的盲评投票'] },
    sections: { qualityTrend: '质量差值趋势', qualitySub: '已完成切片中的供应商相对差值', providerMatrix: '供应商矩阵', providerSub: '部署身份与协议状态', taskEvidence: '任务证据', taskSub: '锁定评测运行中的配对记录', records: '6 条记录', recordsShort: '条记录' }, table: { task: '任务', slice: '切片', official: '官方', vendor: '供应商', delta: '差值', state: '状态' }, statuses: { complete: '完成', review: '复核', reference: '参考', matched: '已匹配' },
    conformance: { eyebrow: '配对评测', title: '协议兼容性', sub: '质量差值发布前必须匹配每个字段', showCompatible: '仅显示兼容项', allFields: '全部字段', match: '100% 匹配', mismatch: '协议不匹配', hash: '协议哈希', identical: '在两个部署间一致', matched: '匹配', apiTitle: '通过一致性 API 发起评测', apiSub: '使用已注册的供应商 ID 发起配对运行。凭据仅保留在当前浏览器会话内。', apiConnected: 'API 已连接', officialProvider: '官方供应商 ID', vendorProvider: '供应商 ID', manifestId: '清单 ID', manifestVersion: '清单版本', start: '开始配对运行', starting: '启动中…', runStatus: '运行状态' },
    arena: { eyebrow: '盲评 · 任务 003', title: '哪个回答更好？', sub: '回答已匿名以保持评审中立。投票前可以交换位置。', swap: '交换 A / B', restore: '恢复位置', reasoning: '推理 · 完成', anonymous: '投票后显示身份', vote: '评审投票', pending: '待投票', recorded: '已记录', a: 'A 更好', tie: '平局', b: 'B 更好' },
    reports: { eyebrow: '对比报告', title: 'GPT-4.1 一致性发布', updated: '更新于', warning: '警告 · 复核后发布', passed: '通过 · 可发布', draft: '草稿 · 暂缓发布', decision: '发布决策', confidence: '配对置信区间', protocol: '协议证据', service: '服务行为', slices: '切片结果', validPairs: '有效配对', totalPairs: '配对总数', officialScore: '官方得分', vendorScore: '供应商得分', absoluteDelta: '绝对差值', relativeDelta: '相对差值', region: '区域', score: '得分', answer: '回答', anonymous: '匿名', provenance: '溯源信息', benchmarkSource: '基准来源', datasetHash: '数据集哈希', protocolHash: '协议哈希', deployment: '供应商部署', versions: '评分器 / 评审版本' },
    drawer: { eyebrow: '已选证据', title: '任务证据', slice: '切片', paired: '配对得分', timing: '服务时序', hashes: '请求哈希', note: '证据备注', timingValue: '延迟', finish: '完成原因 stop', noteValue: '保留原始回答和标准化元数据，供评审审计。', official: '官方', vendor: '供应商' }, providers: { official: '官方基线', northstar: 'Northstar Cloud' }, fieldLabels: { benchmark: '基准快照', dataset: '数据集 SHA-256', prompt: '提示词模板', sampling: '采样', output: '输出限制', judge: '评审 / 评分器', region: '区域策略', retry: '重试 / 超时' }, note: '供应商负差值超过推理和长上下文切片的首选发布阈值。', answerOfficial: '回答解释了约束，检查了假设，并给出带简短验证的完整解决方案。', answerVendor: '回答识别出约束，并基于给定上下文提出简洁的两步方案。', reportContent: { service: 'P50 延迟 1.6 秒 · 错误率 0.4% · 每任务成本 $0.003', slices: '推理 −8.0% · 编程 −3.0% · 长上下文 −6.0%' }
  }
};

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
