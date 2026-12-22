import { ProviderError } from './provider.mjs';

const SECRET_HEADER_NAMES = new Set(['authorization', 'proxy-authorization', 'x-api-key', 'api-key']);

function cleanBaseUrl(value) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('baseUrl is required');
  return value.trim().replace(/\/$/, '');
}

function requiredTenant(value) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('tenantId is required');
  return value.trim();
}

function requiredId(value, name = 'provider id') {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} is required`);
  return value.trim();
}

function safeHeaders(headers = {}) {
  return Object.fromEntries(Object.entries(headers || {})
    .filter(([key]) => !SECRET_HEADER_NAMES.has(key.toLowerCase()) && !/(?:token|secret|password|api[-_]?key)/i.test(key)));
}

function redactValue(value) {
  if (Array.isArray(value)) return value.map(redactValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key === 'secretRef' || !/(?:secret|password|authorization|api[-_]?key|token)/i.test(key))
    .map(([key, item]) => [key, redactValue(item)]));
}

function secretResolverFromEnvironment(secretRef) {
  if (!secretRef) return undefined;
  if (typeof secretRef === 'object' && secretRef !== null) {
    if (secretRef.type === 'env') return process.env[secretRef.name];
    if (secretRef.ref) return secretResolverFromEnvironment(secretRef.ref);
    return undefined;
  }
  if (typeof secretRef !== 'string') return undefined;
  const name = secretRef.startsWith('env:') ? secretRef.slice(4) : secretRef;
  return process.env[name];
}

function resolveSecret(config, resolver) {
  if (typeof resolver === 'function') return resolver(config.secretRef, config);
  return secretResolverFromEnvironment(config.secretRef) ?? config.apiKey;
}

function normalizeModel(model) {
  if (typeof model === 'string') return { id: model };
  if (!model || typeof model !== 'object') return null;
  const id = model.id ?? model.name ?? model.model;
  if (typeof id !== 'string' || !id) return null;
  return {
    id,
    object: model.object,
    ownedBy: model.owned_by ?? model.ownedBy,
    created: model.created,
    capabilities: model.capabilities ?? model.permission?.capabilities
  };
}

export function normalizeModels(payload) {
  const source = Array.isArray(payload) ? payload : (payload?.data ?? payload?.models ?? []);
  if (!Array.isArray(source)) return [];
  const seen = new Set();
  return source.map(normalizeModel).filter(model => model && !seen.has(model.id) && seen.add(model.id));
}

function responseError(response, payload, fallback = 'Provider request failed') {
  return {
    code: payload?.error?.code || `HTTP_${response.status}`,
    message: payload?.error?.message || payload?.message || fallback,
    status: response.status || 502
  };
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch { return { message: text }; }
}

/** Run a read-only models check and a one-token chat probe against an
 * OpenAI-compatible endpoint. The returned record is safe for catalog APIs. */
export async function preflightProvider(config, {
  fetchImpl = globalThis.fetch,
  secretResolver,
  checkChat = true,
  model,
  timeoutMs = 15_000,
  signal
} = {}) {
  const baseUrl = cleanBaseUrl(config?.baseUrl);
  const selectedModel = model || config?.model;
  const apiKey = await resolveSecret(config || {}, secretResolver);
  const headers = { accept: 'application/json', ...safeHeaders(config?.headers), ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const result = {
    ok: false,
    baseUrl,
    model: selectedModel,
    models: [],
    modelAvailable: undefined,
    chat: { checked: false, ok: undefined }
  };
  try {
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
    const modelsResponse = await fetchImpl(`${baseUrl}/models`, { method: 'GET', headers, signal: controller.signal });
    const modelsPayload = await readJson(modelsResponse);
    if (!modelsResponse.ok) {
      result.error = responseError(modelsResponse, modelsPayload, 'Models preflight failed');
      return result;
    }
    result.models = normalizeModels(modelsPayload);
    result.modelAvailable = selectedModel ? result.models.some(item => item.id === selectedModel) : undefined;
    if (checkChat) {
      result.chat.checked = true;
      if (!selectedModel) {
        result.chat = { checked: true, ok: false, error: { code: 'MODEL_REQUIRED', message: 'model is required for chat preflight', status: 400 } };
      } else if (result.modelAvailable === false) {
        result.chat = { checked: true, ok: false, error: { code: 'MODEL_NOT_FOUND', message: `model ${selectedModel} was not returned by /models`, status: 404 } };
      } else {
        const chatResponse = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({ model: selectedModel, messages: [{ role: 'user', content: 'Reply with OK.' }], max_tokens: 1, stream: false }),
          signal: controller.signal
        });
        const chatPayload = await readJson(chatResponse);
        result.chat.ok = chatResponse.ok;
        if (!chatResponse.ok) result.chat.error = responseError(chatResponse, chatPayload, 'Chat capability check failed');
      }
    }
    result.ok = Boolean(result.models.length) && (result.chat.checked ? result.chat.ok === true : true);
    return result;
  } catch (error) {
    result.error = { code: error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR', message: error?.message || 'Provider request failed', status: error?.name === 'AbortError' ? 504 : 502 };
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export function sanitizeProviderConfig(config) {
  const safe = {
    tenantId: config.tenantId,
    id: config.id,
    name: config.name,
    baseUrl: config.baseUrl,
    model: config.model,
    models: config.models,
    headers: safeHeaders(config.headers),
    secretRef: config.secretRef,
    metadata: redactValue(config.metadata)
  };
  return redactValue(Object.fromEntries(Object.entries(safe).filter(([, value]) => value !== undefined)));
}

export class ProviderRegistry {
  constructor({ providers = [], fetchImpl = globalThis.fetch, secretResolver } = {}) {
    this.providers = new Map();
    this.fetch = fetchImpl;
    this.secretResolver = secretResolver;
    for (const provider of providers) this.register(provider);
  }

  register(input) {
    const tenantId = requiredTenant(input?.tenantId ?? input?.tenant);
    const id = requiredId(input?.id ?? input?.providerId);
    const config = {
      ...input,
      tenantId,
      id,
      baseUrl: cleanBaseUrl(input.baseUrl),
      headers: safeHeaders(input.headers)
    };
    this.providers.set(`${tenantId}:${id}`, config);
    return sanitizeProviderConfig(config);
  }

  remove(tenantId, id) { return this.providers.delete(`${requiredTenant(tenantId)}:${requiredId(id)}`); }

  get(tenantId, id) {
    const config = this.providers.get(`${requiredTenant(tenantId)}:${requiredId(id)}`);
    return config ? sanitizeProviderConfig(config) : undefined;
  }

  async runtime(tenantId, id) {
    const config = this.providers.get(`${requiredTenant(tenantId)}:${requiredId(id)}`);
    if (!config) throw new ProviderError('Provider not found', { code: 'PROVIDER_NOT_FOUND', status: 404 });
    const apiKey = await resolveSecret(config, this.secretResolver);
    return { ...config, ...(apiKey ? { apiKey } : {}) };
  }

  list(tenantId) {
    const tenant = requiredTenant(tenantId);
    return [...this.providers.values()].filter(item => item.tenantId === tenant).map(sanitizeProviderConfig);
  }

  async preflight(tenantId, id, options = {}) {
    const config = this.providers.get(`${requiredTenant(tenantId)}:${requiredId(id)}`);
    if (!config) throw new ProviderError('Provider not found', { code: 'PROVIDER_NOT_FOUND', status: 404 });
    const result = await preflightProvider(config, { ...options, fetchImpl: options.fetchImpl || this.fetch, secretResolver: options.secretResolver || this.secretResolver });
    return { ...result, tenantId: config.tenantId, providerId: config.id, provider: sanitizeProviderConfig(config) };
  }
}

export default ProviderRegistry;

export const createProviderRegistry = options => new ProviderRegistry(options);
export const preflightOpenAICompatible = preflightProvider;
