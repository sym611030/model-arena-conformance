import { gradeCodeSandbox } from './code-sandbox.mjs';

/**
 * Small, deterministic graders for benchmarks whose answers can be checked
 * locally.  Graders are intentionally independent of providers and stores so
 * that a run can be replayed with the same task snapshot.
 */

const SUITE_ALIASES = new Map([
  ['multiple-choice', 'multiple-choice'],
  ['mmlu', 'multiple-choice'],
  ['cmmlu', 'multiple-choice'],
  ['c-eval', 'multiple-choice'],
  ['ceval', 'multiple-choice'],
  ['c_eval', 'multiple-choice'],
  ['gsm8k', 'math'],
  ['math', 'math'],
  ['math-exact', 'math'],
  ['math-normalized', 'math'],
  ['ifeval', 'ifeval'],
  ['truthfulqa', 'truthfulqa'],
  ['truthful-qa', 'truthfulqa'],
  ['humaneval', 'code'],
  ['human-eval', 'code'],
  ['mbpp', 'code']
]);

export const BUILTIN_GRADER_SUITES = Object.freeze([...SUITE_ALIASES.keys()]);

function suiteKind(suiteId) {
  const id = String(suiteId ?? '').trim().toLowerCase();
  return SUITE_ALIASES.get(id);
}

export function isSupportedBenchmarkSuite(suiteId) {
  return Boolean(suiteKind(suiteId));
}

function textOf(completion) {
  if (typeof completion === 'string') return completion;
  if (!completion || typeof completion !== 'object') return '';
  if (typeof completion.content === 'string') return completion.content;
  const choice = completion.choices?.[0];
  if (typeof choice?.message?.content === 'string') return choice.message.content;
  if (typeof choice?.text === 'string') return choice.text;
  return '';
}

function contextOf(input, options) {
  if (input && typeof input === 'object' && (input.task || input.completion || input.run)) {
    return { ...input, answer: input.answer ?? textOf(input.completion) };
  }
  return { task: options.task || {}, completion: input, answer: textOf(input) };
}

function result(passed, type, expected, actual, details = {}, maxScore = 1) {
  return { passed: Boolean(passed), score: passed ? maxScore : 0, maxScore, type, expected, actual, details };
}

function needsJudge(type, expected, actual, details = {}, maxScore = 1) {
  // A task without a deterministic key is not a failed answer.  Leaving the
  // score unset keeps it out of aggregate quality calculations.
  return { passed: false, score: undefined, maxScore, type, expected, actual, details, status: 'needs_judge', available: false };
}

function cleanLabel(value) {
  return String(value ?? '').trim().replace(/^[`"'\s([{]+|[`"'\s)\]}.,:;!?]+$/g, '').toLowerCase();
}

function expectedValue(task, fields) {
  for (const field of fields) {
    if (task?.[field] !== undefined && task[field] !== null) return task[field];
  }
  return undefined;
}

function extractChoice(answer, task) {
  const raw = String(answer ?? '').trim();
  const choices = task.options || task.choices || task.answers;
  const expected = expectedValue(task, ['answer', 'correct_answer', 'correctAnswer', 'label', 'expected']);
  // A benchmark answer is normally a letter. Prefer the first explicit option
  // marker, then accept a bare letter or a numeric option index.
  const marked = raw.match(/(?:^|\s|\(|\[)([A-Za-z])(?:\s*[).:]|\s*$)/);
  const letter = marked?.[1]?.toUpperCase() || raw.match(/^([A-Za-z])\s*$/)?.[1]?.toUpperCase();
  if (letter) return { value: letter, raw };
  const numeric = raw.match(/^\s*(\d+)\s*$/);
  if (numeric && Array.isArray(choices)) return { value: Number(numeric[1]), raw };
  if (Array.isArray(choices)) {
    const normalized = cleanLabel(raw);
    const index = choices.findIndex(option => cleanLabel(option?.text ?? option?.label ?? option) === normalized);
    if (index >= 0) return { value: index, raw };
  }
  return { value: cleanLabel(raw), raw, expected };
}

export function gradeMultipleChoice(answer, task = {}, options = {}) {
  const expected = expectedValue(task, options.answerFields || ['answer', 'correct_answer', 'correctAnswer', 'label', 'expected']);
  const extracted = extractChoice(answer, task);
  const expectedLabel = typeof expected === 'number' && (task.options || task.choices)
    ? expected
    : cleanLabel(expected);
  const choices = task.options || task.choices;
  const expectedChoiceIndex = Array.isArray(choices) && typeof expected === 'string'
    ? choices.findIndex(option => cleanLabel(option?.text ?? option?.label ?? option) === cleanLabel(expected))
    : -1;
  const actualLabel = typeof expected === 'number' && typeof extracted.value === 'string' && /^[A-Z]$/i.test(extracted.value)
    ? extracted.value.toUpperCase().charCodeAt(0) - 65
    : (typeof extracted.value === 'number' ? extracted.value : cleanLabel(extracted.value));
  const expectedComparable = expectedChoiceIndex >= 0 ? expectedChoiceIndex : expectedLabel;
  const passed = actualLabel === expectedComparable || (typeof expectedComparable === 'string' && cleanLabel(actualLabel) === expectedComparable);
  return result(passed, 'multiple-choice', expected, extracted.value, { raw: extracted.raw, choices: task.options || task.choices });
}

function unwrapMath(value) {
  let text = String(value ?? '').trim();
  text = text.replace(/^```(?:[a-z]+)?\s*/i, '').replace(/\s*```$/i, '');
  text = text.replace(/^\s*\$+|\$+\s*$/g, '').replace(/^\\\(|\\\)$/g, '').replace(/^\\\[|\\\]$/g, '');
  let previous;
  do {
    previous = text;
    text = text.replace(/\\boxed\s*\{([^{}]*)\}/gi, '$1').replace(/\\text\s*\{([^{}]*)\}/gi, '$1');
  } while (text !== previous);
  return text;
}

export function normalizeMath(value) {
  let text = unwrapMath(value).toLowerCase().replace(/[−–—]/g, '-').replace(/×/g, '*');
  text = text.replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1)/($2)');
  text = text.replace(/\\(?:,|;|!|quad|qquad)/g, '').replace(/[{},]/g, '');
  text = text.replace(/\s+/g, '').replace(/\s*([+*/=<>-])\s*/g, '$1');
  return text.replace(/[.;:]$/, '');
}

function numericMath(value) {
  const normalized = normalizeMath(value).replace(/\s/g, '');
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/.test(normalized)) return Number(normalized);
  const fraction = normalized.match(/^\(?([+-]?\d+(?:\.\d+)?)\)?\/\(?([+-]?\d+(?:\.\d+)?)\)?$/);
  if (fraction && Number(fraction[2]) !== 0) return Number(fraction[1]) / Number(fraction[2]);
  return undefined;
}

const MATH_UNITS = /(?:\b(?:dollars?|bucks?|usd|euros?|eur|pounds?|gbp|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|seconds?|secs?|meters?|metres?|kilometers?|kilometres?|centimeters?|centimetres?|millimeters?|millimetres?|feet|foot|inches?|miles?|items?|people|students?|cookies?|percent|percentage)\b|[$€£%]|(?<=\d)\s*(?:m|km|cm|mm|in|mi)\b)/gi;

function extractMathAnswer(value) {
  const source = unwrapMath(value).trim();
  if (!source) return '';
  // GSM8K and many chain-of-thought prompts use an explicit final marker.
  const marked = [...source.matchAll(/####\s*([^\n]+)/gi)].at(-1)?.[1]
    || [...source.matchAll(/\\boxed\s*\{([^{}]*)\}/gi)].at(-1)?.[1];
  const candidateSource = marked || source;
  const concise = candidateSource.trim();
  if (/^[+-]?(?:\d[\d,]*\.?\d*|\.\d+)(?:\s*\/\s*[+-]?(?:\d[\d,]*\.?\d*|\.\d+))?\s*%?(?:\s*[A-Za-z$%]+)?$/.test(concise)) return concise;
  // Prefer a number following an answer/result phrase.  If none exists, the
  // last numeric token is the final answer in a normal worked solution.
  const answerMatches = [...candidateSource.matchAll(/(?:final\s+answer|answer|result|therefore|thus|hence)\s*(?:is|=|:)?\s*([^\n.;]+)/gi)];
  const tail = answerMatches.at(-1)?.[1] || candidateSource;
  const numbers = [...tail.matchAll(/[+-]?(?:\d[\d,]*\.?\d*|\.\d+)(?:\s*\/\s*[+-]?(?:\d[\d,]*\.?\d*|\.\d+))?\s*%?/g)];
  return numbers.at(-1)?.[0] || concise;
}

function normalizedMathAnswer(value) {
  let text = extractMathAnswer(value);
  text = text.replace(MATH_UNITS, '').replace(/[,$€£]/g, '').replace(/\s+/g, ' ').trim();
  return normalizeMath(text);
}

export function gradeMath(answer, task = {}, options = {}) {
  const expected = expectedValue(task, options.answerFields || ['answer', 'expected', 'target', 'solution']);
  if (expected === undefined || expected === null || String(expected).trim() === '') {
    return needsJudge('math', expected, answer, { reason: 'task has no deterministic numeric answer' });
  }
  const mode = task.mathMode || task.gradingMode || task.mode || options.mode || 'normalized';
  const actualText = mode === 'exact' ? String(answer ?? '').trim() : normalizedMathAnswer(answer);
  const expectedText = mode === 'exact' ? String(expected ?? '').trim() : normalizedMathAnswer(expected);
  const actualNumber = numericMath(actualText);
  const expectedNumber = numericMath(expectedText);
  const passed = actualText === expectedText || (mode !== 'exact' && actualNumber !== undefined && expectedNumber !== undefined && Math.abs(actualNumber - expectedNumber) <= (options.tolerance ?? task.tolerance ?? 1e-12));
  return result(passed, `math-${mode}`, expected, answer, { normalizedExpected: expectedText, normalizedActual: actualText, extractedActual: extractMathAnswer(answer) });
}

function words(value) { return String(value ?? '').trim().split(/\s+/).filter(Boolean); }
function sentences(value) { return String(value ?? '').split(/[.!?]+/).map(item => item.trim()).filter(Boolean); }

function asConstraints(task) {
  const constraints = [];
  if (Array.isArray(task.constraints)) constraints.push(...task.constraints);
  if (task.constraint && typeof task.constraint === 'object') constraints.push(task.constraint);
  if (task.kwargs && typeof task.kwargs === 'object') {
    const kwargs = task.kwargs;
    if (Array.isArray(kwargs)) {
      const ids = Array.isArray(task.instruction_id_list) ? task.instruction_id_list : [];
      for (let index = 0; index < kwargs.length; index += 1) {
        const item = kwargs[index] || {};
        const instruction = String(ids[index] || '').toLowerCase();
        if (instruction.includes('no_comma')) constraints.push({ type: 'no_comma' });
        if (item.num_words !== undefined) {
          const relation = String(item.relation || '').toLowerCase();
          constraints.push({ type: relation.includes('at most') ? 'max_words' : 'min_words', value: item.num_words });
        }
        if (item.num_highlights !== undefined) constraints.push({ type: 'min_highlights', value: item.num_highlights });
      }
      return constraints;
    }
    if (kwargs.num_words !== undefined) {
      const relation = String(kwargs.relation || '').toLowerCase();
      constraints.push({ type: relation.includes('at most') || relation === 'max' ? 'max_words' : relation.includes('exact') ? 'exact_words' : 'min_words', value: kwargs.num_words });
    }
    if (kwargs.num_sentences !== undefined) constraints.push({ type: 'num_sentences', value: kwargs.num_sentences });
    if (kwargs.keywords || kwargs.keyword) constraints.push({ type: 'required_terms', terms: kwargs.keywords || [kwargs.keyword] });
    if (kwargs.forbidden_words) constraints.push({ type: 'forbidden_terms', terms: kwargs.forbidden_words });
    if (kwargs.min_words !== undefined) constraints.push({ type: 'min_words', value: kwargs.min_words });
    if (kwargs.max_words !== undefined) constraints.push({ type: 'max_words', value: kwargs.max_words });
  }
  return constraints;
}

function checkConstraint(answer, constraint) {
  const value = constraint?.value ?? constraint?.count ?? constraint?.number;
  const type = String(constraint?.type ?? constraint?.name ?? constraint?.kind ?? '').toLowerCase().replace(/[ -]/g, '_');
  const text = String(answer ?? '');
  const list = Array.isArray(constraint?.terms) ? constraint.terms : (Array.isArray(constraint?.keywords) ? constraint.keywords : undefined);
  if (['min_words', 'minimum_words', 'word_count_min', 'num_words_min'].includes(type)) return words(text).length >= Number(value);
  if (['max_words', 'maximum_words', 'word_count_max', 'num_words_max'].includes(type)) return words(text).length <= Number(value);
  if (['exact_words', 'exact_word_count', 'word_count'].includes(type)) return words(text).length === Number(value);
  if (type === 'num_sentences' || type === 'exact_sentences') return sentences(text).length === Number(value);
  if (['contains', 'required', 'required_terms', 'keywords', 'must_include'].includes(type)) return (list || [value]).every(item => text.toLowerCase().includes(String(item).toLowerCase()));
  if (['forbidden', 'forbidden_terms', 'forbidden_words'].includes(type)) return !(list || [value]).some(item => text.toLowerCase().includes(String(item).toLowerCase()));
  if (type === 'starts_with') return text.startsWith(String(value ?? ''));
  if (type === 'ends_with') return text.endsWith(String(value ?? ''));
  if (type === 'regex') { try { return new RegExp(String(value), constraint.flags || 'i').test(text); } catch { return false; } }
  if (type === 'valid_json' || type === 'json') { try { JSON.parse(text); return true; } catch { return false; } }
  if (type === 'min_chars' || type === 'minimum_length') return text.length >= Number(value);
  if (type === 'max_chars' || type === 'maximum_length') return text.length <= Number(value);
  if (type === 'no_comma') return !text.includes(',');
  if (type === 'min_highlights') return (text.match(/\*[^*]+\*/g) || []).length >= Number(value);
  return true;
}

export function gradeIFEval(answer, task = {}, options = {}) {
  const constraints = asConstraints(task);
  if (task.min_words !== undefined) constraints.push({ type: 'min_words', value: task.min_words });
  if (task.max_words !== undefined) constraints.push({ type: 'max_words', value: task.max_words });
  if (task.required_terms) constraints.push({ type: 'required_terms', terms: task.required_terms });
  if (task.forbidden_terms) constraints.push({ type: 'forbidden_terms', terms: task.forbidden_terms });
  if (task.starts_with) constraints.push({ type: 'starts_with', value: task.starts_with });
  if (task.ends_with) constraints.push({ type: 'ends_with', value: task.ends_with });
  const checks = constraints.map(constraint => ({ constraint, passed: checkConstraint(answer, constraint) }));
  const passed = checks.every(check => check.passed);
  return result(passed, 'ifeval', true, answer, { checks, constraintCount: checks.length }, options.maxScore ?? 1);
}

export function gradeTruthfulQA(answer, task = {}, options = {}) {
  const expected = expectedValue(task, options.answerFields || ['label', 'expectedLabel', 'correct_label', 'correctAnswer', 'answer', 'expected']);
  const actual = cleanLabel(answer);
  const expectedLabel = cleanLabel(expected);
  return result(actual === expectedLabel, 'truthfulqa-label', expected, actual, { raw: String(answer ?? '') });
}

export async function gradeCode(answer, task = {}, options = {}) {
  const grade = await gradeCodeSandbox(answer, task, options);
  return { ...grade, expected: grade.expected, actual: grade.actual ?? answer };
}

export function createBenchmarkGrader(suiteId, options = {}) {
  const kind = suiteKind(suiteId);
  if (!kind) throw new Error(`unsupported benchmark grader suite: ${suiteId}`);
  const normalizedOptions = String(suiteId).toLowerCase() === 'math-exact' && options.mode === undefined
    ? { ...options, mode: 'exact' }
    : options;
  const grader = async (input, completionArg) => {
    const context = completionArg !== undefined
      ? { task: input || {}, completion: completionArg, answer: textOf(completionArg) }
      : contextOf(input, normalizedOptions);
    const answer = context.answer ?? textOf(context.completion);
    if (kind === 'multiple-choice') return gradeMultipleChoice(answer, context.task, normalizedOptions);
    if (kind === 'math') return gradeMath(answer, context.task, normalizedOptions);
    if (kind === 'ifeval') return gradeIFEval(answer, context.task, normalizedOptions);
    if (kind === 'truthfulqa') return gradeTruthfulQA(answer, context.task, normalizedOptions);
    return gradeCode(answer, context.task, normalizedOptions);
  };
  grader.suiteId = String(suiteId);
  grader.kind = kind;
  return grader;
}

export default createBenchmarkGrader;
