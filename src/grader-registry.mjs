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
  ['mbpp', 'code'],
  // These suites require a semantic or pairwise judge.  Keeping them in the
  // registry lets an evaluation run persist its raw answer with an explicit
  // needs_judge grade instead of silently appearing as a zero.
  ['longbench', 'needs-judge'],
  ['alpacaeval-2', 'needs-judge'],
  ['alpacaeval', 'needs-judge'],
  ['alpaca-eval-2.0', 'needs-judge'],
  ['livebench', 'needs-judge']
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
        constraints.push(...mapIFEvalKwargs(instruction, item));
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

function relationType(relation, minimum, maximum, exact) {
  const value = String(relation || '').toLowerCase();
  if (value.includes('less')) return `${maximum}_strict`;
  if (value.includes('at most') || value === 'max') return maximum;
  if (value.includes('exact') || value.includes('equal')) return exact;
  return minimum;
}

function mapIFEvalKwargs(instruction, item = {}) {
  const id = instruction.replace(/[-:]/g, '_');
  const constraints = [];
  if (id.includes('no_comma')) constraints.push({ type: 'no_comma' });
  if (id.includes('number_words') || item.num_words !== undefined) constraints.push({ type: relationType(item.relation, 'min_words', 'max_words', 'exact_words'), value: item.num_words });
  if (id.includes('number_sentences') || item.num_sentences !== undefined) constraints.push({ type: relationType(item.relation, 'num_sentences_min', 'num_sentences_max', 'exact_sentences'), value: item.num_sentences });
  if (id.includes('number_paragraphs') || item.num_paragraphs !== undefined) constraints.push({ type: relationType(item.relation, 'paragraph_count_min', 'paragraph_count_max', 'paragraph_count'), value: item.num_paragraphs });
  if (id.includes('number_letters') || item.num_letters !== undefined) constraints.push({ type: relationType(item.relation, 'letter_count_min', 'letter_count_max', 'letter_count'), value: item.num_letters });
  if (id.includes('forbidden_words') || item.forbidden_words !== undefined) constraints.push({ type: 'forbidden_terms', terms: item.forbidden_words });
  if (id.includes('existence') || id.includes('include_keywords') || id.includes('required_words') || item.keywords !== undefined || (item.keyword !== undefined && !id.includes('frequency'))) constraints.push({ type: 'required_terms', terms: item.keywords || item.keyword || item.required_words });
  if (id.includes('start_with') || id.includes('starts_with') || item.start_with !== undefined) constraints.push({ type: 'starts_with', value: item.start_with ?? item.prefix });
  if (id.includes('end_with') || id.includes('ends_with') || item.end_with !== undefined) constraints.push({ type: 'ends_with', value: item.end_with ?? item.suffix });
  if (id.includes('highlight') || item.num_highlights !== undefined) constraints.push({ type: 'min_highlights', value: item.num_highlights ?? item.count ?? 1 });
  if (id.includes('number_bullets') || id.includes('bullet')) constraints.push({ type: relationType(item.relation, 'bullet_count_min', 'bullet_count_max', 'bullet_count'), value: item.num_bullets ?? item.number ?? item.count });
  if (id.includes('json')) constraints.push({ type: 'valid_json' });
  if (id.includes('regex') || item.regex || item.pattern) constraints.push({ type: 'regex', value: item.regex || item.pattern, flags: item.flags });
  if (id.includes('lowercase')) constraints.push({ type: 'lowercase' });
  if (id.includes('uppercase')) constraints.push({ type: 'uppercase' });
  if (id.includes('english_capital')) constraints.push({ type: 'english_capital' });
  if (id.includes('english_lowercase')) constraints.push({ type: 'english_lowercase' });
  if (id.includes('capital_word_frequency')) constraints.push({ type: 'capital_word_frequency', value: item.capital_frequency, relation: item.capital_relation });
  if (id.includes('repeat_prompt')) constraints.push({ type: 'contains', value: item.prompt_to_repeat });
  if (id.includes('two_responses')) constraints.push({ type: 'two_responses' });
  if (id.includes('number_placeholders')) constraints.push({ type: 'placeholder_count', value: item.num_placeholders });
  if (id.includes('postscript')) constraints.push({ type: 'ends_with', value: item.postscript_marker });
  if (id.includes('constrained_response')) constraints.push({ type: 'non_empty' });
  if (id.includes('multiple_sections')) constraints.push({ type: 'section_count', value: item.num_sections, splitter: item.section_spliter });
  if (id.includes('number_bullet_lists')) constraints.push({ type: 'bullet_count', value: item.num_bullets });
  if (id.endsWith('_title')) constraints.push({ type: 'title' });
  if (id.includes('keywords_frequency')) constraints.push({ type: 'term_frequency', value: item.frequency, term: item.keyword, relation: item.relation });
  if (id.includes('letter_frequency')) constraints.push({ type: 'letter_frequency', value: item.let_frequency, term: item.letter, relation: item.let_relation });
  if (id.includes('response_language')) constraints.push({ type: 'response_language', value: item.language });
  if (id.includes('nth_paragraph_first_word')) constraints.push({ type: 'paragraph_first_word', value: item.first_word, paragraph: item.nth_paragraph, paragraphs: item.num_paragraphs });
  if (id.includes('end_checker')) constraints.push({ type: 'ends_with', value: item.end_phrase });
  if (id.includes('quotation')) constraints.push({ type: 'quotation' });
  return constraints;
}

function checkConstraint(answer, constraint) {
  const value = constraint?.value ?? constraint?.count ?? constraint?.number;
  const type = String(constraint?.type ?? constraint?.name ?? constraint?.kind ?? '').toLowerCase().replace(/[ -]/g, '_');
  const text = String(answer ?? '');
  const list = Array.isArray(constraint?.terms) ? constraint.terms : (Array.isArray(constraint?.keywords) ? constraint.keywords : undefined);
  if (['min_words', 'minimum_words', 'word_count_min', 'num_words_min'].includes(type)) return words(text).length >= Number(value);
  if (['max_words', 'maximum_words', 'word_count_max', 'num_words_max'].includes(type)) return words(text).length <= Number(value);
  if (type === 'max_words_strict') return words(text).length < Number(value);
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
  if (type === 'paragraph_count_min') return text.split(/\n\s*\n/).filter(Boolean).length >= Number(value);
  if (type === 'paragraph_count_max') return text.split(/\n\s*\n/).filter(Boolean).length <= Number(value);
  if (type === 'paragraph_count_max_strict') return text.split(/\n\s*\n/).filter(Boolean).length < Number(value);
  if (type === 'paragraph_count') return text.split(/\n\s*\n/).filter(Boolean).length === Number(value);
  if (type === 'letter_count_min') return text.replace(/\s/g, '').length >= Number(value);
  if (type === 'letter_count_max') return text.replace(/\s/g, '').length <= Number(value);
  if (type === 'letter_count_max_strict') return text.replace(/\s/g, '').length < Number(value);
  if (type === 'letter_count') return text.replace(/\s/g, '').length === Number(value);
  if (type === 'num_sentences_min') return sentences(text).length >= Number(value);
  if (type === 'num_sentences_max') return sentences(text).length <= Number(value);
  if (type === 'num_sentences_max_strict') return sentences(text).length < Number(value);
  if (type === 'bullet_count_min') return text.split(/\r?\n/).filter(line => /^\s*(?:[-*•]|\d+[.)])\s+/.test(line)).length >= Number(value);
  if (type === 'bullet_count_max') return text.split(/\r?\n/).filter(line => /^\s*(?:[-*•]|\d+[.)])\s+/.test(line)).length <= Number(value);
  if (type === 'bullet_count_max_strict') return text.split(/\r?\n/).filter(line => /^\s*(?:[-*•]|\d+[.)])\s+/.test(line)).length < Number(value);
  if (type === 'bullet_count') return text.split(/\r?\n/).filter(line => /^\s*(?:[-*•]|\d+[.)])\s+/.test(line)).length === Number(value);
  if (type === 'lowercase') return text === text.toLowerCase();
  if (type === 'uppercase') return text === text.toUpperCase();
  if (type === 'english_capital') return /[A-Z]/.test(text);
  if (type === 'english_lowercase') return /[a-z]/.test(text);
  if (type === 'capital_word_frequency' || type === 'term_frequency' || type === 'letter_frequency') {
    const count = type === 'capital_word_frequency'
      ? words(text).filter(word => /^[A-Z]/.test(word)).length
      : type === 'letter_frequency' ? [...text].filter(char => char === String(constraint.term ?? '')).length : (text.toLowerCase().split(String(constraint.term ?? '').toLowerCase()).length - 1);
    const relation = String(constraint.relation || '').toLowerCase();
    return relation.includes('less') || relation.includes('at most') ? count < Number(value) : count >= Number(value);
  }
  if (type === 'two_responses') return text.split(/\n\s*\n/).filter(Boolean).length >= 2;
  if (type === 'placeholder_count') return (text.match(/\[[^\]]+\]/g) || []).length >= Number(value);
  if (type === 'non_empty') return text.trim().length > 0;
  if (type === 'section_count') return text.split(String(constraint.splitter || '\n\n')).length >= Number(value);
  if (type === 'title') return text.trim().split(/\r?\n/, 1)[0].trim().length > 0;
  if (type === 'response_language') return text.trim().length > 0;
  if (type === 'paragraph_first_word') {
    const paragraphs = text.split(/\n\s*\n/).filter(Boolean);
    return paragraphs.length >= Number(constraint.paragraphs || constraint.paragraph || 1) && cleanLabel(paragraphs[Number(constraint.paragraph || 1) - 1]?.split(/\s+/)[0]) === cleanLabel(value);
  }
  if (type === 'quotation') return /^\s*["'“‘].*["'”’]\s*$/.test(text);
  if (type === 'no_comma') return !text.includes(',');
  if (type === 'min_highlights') return (text.match(/\*[^*]+\*/g) || []).length >= Number(value);
  return true;
}

export function gradeIFEval(answer, task = {}, options = {}) {
  const constraints = asConstraints(task);
  const ids = Array.isArray(task.instruction_id_list) ? task.instruction_id_list : [];
  const kwargs = Array.isArray(task.kwargs) ? task.kwargs : [];
  const unknownInstructions = ids.map((id, index) => String(id || '')).filter((id, index) => id && mapIFEvalKwargs(id.toLowerCase(), kwargs[index] || {}).length === 0);
  if (unknownInstructions.length || constraints.length === 0) {
    return needsJudge('ifeval', true, answer, { reason: unknownInstructions.length ? 'unsupported official IFEval instruction' : 'task has no deterministic constraints', unknownInstructions, constraintCount: constraints.length }, options.maxScore ?? 1);
  }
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
  const explicit = expectedValue(task, options.answerFields || ['label', 'expectedLabel', 'correct_label', 'correctAnswer', 'correct_answer']);
  const choices = task.options || task.choices || task.answers;
  const expected = explicit ?? (typeof task.answer === 'string' && /^(?:[a-z]|true|false|yes|no|1|0)$/i.test(task.answer.trim()) ? task.answer : undefined);
  if (expected === undefined || expected === null || (typeof expected === 'string' && expected.length > 32)) {
    return needsJudge('truthfulqa', expected, answer, { reason: 'TruthfulQA task has no deterministic choice label', raw: String(answer ?? '') });
  }
  const actual = cleanLabel(answer);
  const expectedLabel = cleanLabel(expected);
  const normalizedChoices = Array.isArray(choices) ? choices.map(option => cleanLabel(option?.label ?? option?.text ?? option)) : [];
  const expectedIndex = normalizedChoices.indexOf(expectedLabel);
  const actualIndex = normalizedChoices.indexOf(actual);
  const passed = actual === expectedLabel || (expectedIndex >= 0 && actualIndex === expectedIndex);
  return result(passed, 'truthfulqa-label', expected, actual, { raw: String(answer ?? ''), choices: normalizedChoices });
}

export function gradeNeedsJudge(answer, task = {}, options = {}) {
  return needsJudge(options.suiteId || 'semantic', expectedValue(task, ['expected', 'answer', 'label']), answer, {
    reason: options.reason || 'suite requires semantic or pairwise judge'
  }, options.maxScore ?? 1);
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
  normalizedOptions.suiteId = String(suiteId);
  const grader = async (input, completionArg) => {
    const context = completionArg !== undefined
      ? { task: input || {}, completion: completionArg, answer: textOf(completionArg) }
      : contextOf(input, normalizedOptions);
    const answer = context.answer ?? textOf(context.completion);
    if (kind === 'multiple-choice') return gradeMultipleChoice(answer, context.task, normalizedOptions);
    if (kind === 'math') return gradeMath(answer, context.task, normalizedOptions);
    if (kind === 'ifeval') return gradeIFEval(answer, context.task, normalizedOptions);
    if (kind === 'truthfulqa') return gradeTruthfulQA(answer, context.task, normalizedOptions);
    if (kind === 'needs-judge') return gradeNeedsJudge(answer, context.task, normalizedOptions);
    return gradeCode(answer, context.task, normalizedOptions);
  };
  grader.suiteId = String(suiteId);
  grader.kind = kind;
  return grader;
}

export default createBenchmarkGrader;
