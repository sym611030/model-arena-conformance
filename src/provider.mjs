import crypto from 'node:crypto';

export class ProviderError extends Error {
  constructor(message, { code = 'PROVIDER_ERROR', status = 502, retryable = false, cause } = {}) {
    super(message, { cause });
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export class OpenAICompatibleProvider {
  constructor({ baseUrl, apiKey, model, fetchImpl = globalThis.fetch, timeoutMs = 60_000, retries = 2, headers = {} } = {}) {
    if (!baseUrl) throw new TypeError('baseUrl is required');
    this.baseUrl = String(baseUrl).replace(/\/$/, '');
    this.apiKey = apiKey;
    this.model = model;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.retries = retries;
    this.headers = headers;
  }

  async complete({ messages, model = this.model, temperature, max_tokens, seed, response_format, signal, ...extra } = {}) {
    if (!Array.isArray(messages) || !messages.length) throw new ProviderError('messages must be a non-empty array', { code: 'INVALID_REQUEST', status: 400 });
    const body = { model, messages, ...extra };
    if (temperature !== undefined) body.temperature = temperature;
    if (max_tokens !== undefined) body.max_tokens = max_tokens;
    if (seed !== undefined) body.seed = seed;
    if (response_format !== undefined) body.response_format = response_format;
    const headers = { 'content-type': 'application/json', ...this.headers };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    let last;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const onAbort = () => controller.abort();
        if (signal) { if (signal.aborted) controller.abort(); else signal.addEventListener('abort', onAbort, { once: true }); }
        const response = await this.fetch(`${this.baseUrl}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal });
        if (signal) signal.removeEventListener('abort', onAbort);
        const text = await response.text();
        let data;
        try { data = text ? JSON.parse(text) : {}; } catch { data = { error: { message: text } }; }
        if (!response.ok) {
          const status = response.status || 502;
          const retryable = status === 408 || status === 409 || status === 429 || status >= 500;
          last = new ProviderError(data?.error?.message || `Provider returned ${status}`, { code: data?.error?.code || `HTTP_${status}`, status, retryable });
          if (!retryable || attempt >= this.retries) throw last;
          const retryAfter = Number(response.headers?.get?.('retry-after'));
          await sleep(Number.isFinite(retryAfter) ? retryAfter * 1000 : 100 * 2 ** attempt);
          continue;
        }
        return normalizeCompletion(data, model);
      } catch (error) {
        if (error instanceof ProviderError) { last = error; if (!error.retryable || attempt >= this.retries) throw error; }
        else if (signal?.aborted) {
          throw new ProviderError('Provider request cancelled', { code: 'CANCELLED', status: 499, retryable: false, cause: error });
        }
        else {
          const timeout = error?.name === 'AbortError';
          last = new ProviderError(timeout ? 'Provider request timed out' : error?.message || 'Provider request failed', { code: timeout ? 'TIMEOUT' : 'NETWORK_ERROR', status: 504, retryable: true, cause: error });
          if (attempt >= this.retries) throw last;
        }
        await sleep(100 * 2 ** attempt);
      } finally { clearTimeout(timer); }
    }
    throw last || new ProviderError('Provider request failed');
  }
}

function normalizeCompletion(data, model) {
  const choice = data?.choices?.[0];
  const content = choice?.message?.content ?? choice?.text ?? '';
  return {
    id: data?.id || crypto.randomUUID(), model: data?.model || model,
    content, message: choice?.message || { role: 'assistant', content },
    finish_reason: choice?.finish_reason,
    usage: normalizeUsage(data?.usage), raw: data
  };
}

function normalizeUsage(usage) {
  if (!usage) return null;
  return { promptTokens: usage.promptTokens ?? usage.prompt_tokens ?? 0, completionTokens: usage.completionTokens ?? usage.completion_tokens ?? 0, totalTokens: usage.totalTokens ?? usage.total_tokens ?? 0 };
}

export function createProvider(config, deps = {}) {
  if (typeof config?.complete === 'function') return config;
  return new OpenAICompatibleProvider({ ...config, fetchImpl: deps.fetchImpl || config?.fetchImpl });
}

