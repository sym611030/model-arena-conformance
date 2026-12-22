/**
 * Deterministic LLM judge service.
 *
 * The service deliberately accepts an already configured OpenAI-compatible
 * provider.  Provider credentials and transport concerns therefore stay in
 * the provider layer, while this module owns the judge prompt, JSON contract,
 * and position-bias check.
 */

export const JUDGE_VERSION = 'llm-judge-v1';

const DEFAULT_POINTWISE_RUBRIC = Object.freeze({
  type: 'pointwise',
  score: { min: 0, max: 1 },
  criteria: []
});

const DEFAULT_PAIRWISE_RUBRIC = Object.freeze({
  type: 'pairwise',
  winners: ['left', 'right', 'tie'],
  criteria: []
});

export class JudgeError extends Error {
  constructor(message, { code = 'JUDGE_ERROR', cause, response } = {}) {
    super(message, { cause });
    this.name = 'JudgeError';
    this.code = code;
    this.response = response;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function completionText(completion) {
  if (typeof completion === 'string') return completion;
  if (!completion || typeof completion !== 'object') return '';
  if (typeof completion.content === 'string') return completion.content;
  if (typeof completion.message?.content === 'string') return completion.message.content;
  const choice = completion.choices?.[0];
  if (typeof choice?.message?.content === 'string') return choice.message.content;
  if (typeof choice?.text === 'string') return choice.text;
  return '';
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function json(value) {
  return JSON.stringify(value, null, 2);
}

function requiredString(value, name) {
  if (typeof value !== 'string' || value.trim() === '') throw new TypeError(`${name} must be a non-empty string`);
  return value;
}

function normalizeRubric(rubric, type) {
  if (rubric === undefined) return clone(type === 'pairwise' ? DEFAULT_PAIRWISE_RUBRIC : DEFAULT_POINTWISE_RUBRIC);
  if (!isRecord(rubric)) throw new TypeError('rubric must be an object');
  return { ...(type === 'pairwise' ? DEFAULT_PAIRWISE_RUBRIC : DEFAULT_POINTWISE_RUBRIC), ...clone(rubric), type };
}

function parseStrictJson(input, type) {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new JudgeError('judge response must be a JSON object', { code: 'INVALID_JSON' });
  }
  let value;
  try {
    value = JSON.parse(input);
  } catch (error) {
    throw new JudgeError('judge response is not valid JSON', { code: 'INVALID_JSON', cause: error });
  }
  if (!isRecord(value)) throw new JudgeError('judge response must be a JSON object', { code: 'INVALID_JSON' });
  return validateJudgeResult(value, type);
}

function unknownFields(value, allowed) {
  return Object.keys(value).filter(key => !allowed.includes(key));
}

/** Validate the fixed JSON contract returned by the judge model. */
export function validateJudgeResult(value, type) {
  if (!isRecord(value)) throw new JudgeError('judge response must be a JSON object', { code: 'INVALID_JSON' });
  const allowed = type === 'pairwise'
    ? ['winner', 'rationale', 'confidence', 'criteria']
    : ['score', 'rationale', 'confidence', 'criteria'];
  const unknown = unknownFields(value, allowed);
  if (unknown.length) throw new JudgeError(`judge response contains unknown fields: ${unknown.join(', ')}`, { code: 'INVALID_SCHEMA' });
  if (typeof value.rationale !== 'string' || value.rationale.trim() === '') {
    throw new JudgeError('judge response rationale must be a non-empty string', { code: 'INVALID_SCHEMA' });
  }
  if (value.confidence !== undefined && (!finiteNumber(value.confidence) || value.confidence < 0 || value.confidence > 1)) {
    throw new JudgeError('judge response confidence must be between 0 and 1', { code: 'INVALID_SCHEMA' });
  }
  if (value.criteria !== undefined && !isRecord(value.criteria) && !Array.isArray(value.criteria)) {
    throw new JudgeError('judge response criteria must be an object or array', { code: 'INVALID_SCHEMA' });
  }
  if (type === 'pairwise') {
    if (!['left', 'right', 'A', 'B', 'tie'].includes(value.winner)) {
      throw new JudgeError('judge response winner must be left, right, A, B or tie', { code: 'INVALID_SCHEMA' });
    }
  } else if (!finiteNumber(value.score) || value.score < 0 || value.score > 1) {
    throw new JudgeError('judge response score must be between 0 and 1', { code: 'INVALID_SCHEMA' });
  }
  return clone(value);
}

function promptFor(type, input, rubric, swapped = false) {
  const payload = type === 'pairwise'
    ? {
        task: input.task ?? input.prompt ?? '',
        left: swapped ? input.right : input.left,
        right: swapped ? input.left : input.right,
        rubric
      }
    : { task: input.task ?? input.prompt ?? '', answer: input.answer, rubric };
  const contract = type === 'pairwise'
    ? '{"winner":"left|right|tie","rationale":"...","confidence":0.0,"criteria":{}}'
    : '{"score":0.0,"rationale":"...","confidence":0.0,"criteria":{}}';
  return [
    {
      role: 'system',
      content: [
        'You are a deterministic evaluation judge.',
        'Evaluate only the supplied task and candidate text using the supplied rubric.',
        'Return exactly one JSON object and no markdown, prose, or code fences.',
        `The JSON object must match this contract: ${contract}`,
        'Do not add fields that are not in the contract.'
      ].join('\n')
    },
    { role: 'user', content: json(payload) }
  ];
}

function canonicalWinner(winner, swapped) {
  if (winner === 'A') winner = 'left';
  if (winner === 'B') winner = 'right';
  if (!swapped || winner === 'tie') return winner;
  return winner === 'left' ? 'right' : 'left';
}

function modelFrom(completion, configuredModel) {
  return completion?.model || configuredModel || 'unknown';
}

export class LLMJudge {
  constructor({ provider, model, version = JUDGE_VERSION, rubric, maxTokens, responseFormat = { type: 'json_object' } } = {}) {
    if (!provider || typeof provider.complete !== 'function') throw new TypeError('provider.complete is required');
    this.provider = provider;
    this.model = model;
    this.version = requiredString(version, 'judge version');
    this.rubric = rubric;
    this.maxTokens = maxTokens;
    this.responseFormat = responseFormat;
  }

  async complete(type, input, rubric, swapped = false, signal) {
    const completion = await this.provider.complete({
      messages: promptFor(type, input, rubric, swapped),
      model: this.model,
      temperature: 0,
      ...(this.maxTokens === undefined ? {} : { max_tokens: this.maxTokens }),
      response_format: this.responseFormat,
      signal
    });
    const parsed = parseStrictJson(completionText(completion), type);
    return { parsed, completion, model: modelFrom(completion, this.model) };
  }

  async pointwise(input = {}, options = {}) {
    if (!isRecord(input)) throw new TypeError('pointwise input must be an object');
    const rubric = normalizeRubric(options.rubric ?? input.rubric ?? this.rubric, 'pointwise');
    const { parsed, completion, model } = await this.complete('pointwise', input, rubric, false, options.signal);
    return {
      type: 'pointwise',
      score: parsed.score,
      rationale: parsed.rationale,
      ...(parsed.confidence === undefined ? {} : { confidence: parsed.confidence }),
      ...(parsed.criteria === undefined ? {} : { criteria: parsed.criteria }),
      judge: { model, version: this.version },
      judgeModel: model,
      judgeVersion: this.version,
      needs_review: false,
      completionId: completion?.id
    };
  }

  async pairwise(input = {}, options = {}) {
    if (!isRecord(input)) throw new TypeError('pairwise input must be an object');
    if (input.left === undefined || input.right === undefined) throw new TypeError('pairwise input requires left and right');
    const rubric = normalizeRubric(options.rubric ?? input.rubric ?? this.rubric, 'pairwise');
    const first = await this.complete('pairwise', input, rubric, false, options.signal);
    const shouldSwap = options.swap !== false;
    const second = shouldSwap ? await this.complete('pairwise', input, rubric, true, options.signal) : null;
    const firstWinner = canonicalWinner(first.parsed.winner, false);
    const secondWinner = second ? canonicalWinner(second.parsed.winner, true) : firstWinner;
    const consistent = !second || firstWinner === secondWinner;
    const model = modelFrom(first.completion, this.model);
    return {
      type: 'pairwise',
      winner: consistent ? firstWinner : 'tie',
      rationale: consistent ? first.parsed.rationale : `${first.parsed.rationale} | swapped review: ${second.parsed.rationale}`,
      ...(first.parsed.confidence === undefined ? {} : { confidence: first.parsed.confidence }),
      ...(first.parsed.criteria === undefined ? {} : { criteria: first.parsed.criteria }),
      judge: { model, version: this.version },
      judgeModel: model,
      judgeVersion: this.version,
      needs_review: !consistent,
      evaluations: [
        { presentation: 'left-right', winner: firstWinner, response: first.parsed },
        ...(second ? [{ presentation: 'right-left', winner: secondWinner, response: second.parsed }] : [])
      ]
    };
  }

  judgePointwise(input, options) { return this.pointwise(input, options); }
  judgePairwise(input, options) { return this.pairwise(input, options); }
}

export function createJudge(options) { return new LLMJudge(options); }
export const createLLMJudge = createJudge;

export async function judgePointwise(provider, input, options = {}) {
  return createJudge({ ...options, provider }).pointwise(input, options);
}

export async function judgePairwise(provider, input, options = {}) {
  return createJudge({ ...options, provider }).pairwise(input, options);
}

export default LLMJudge;
