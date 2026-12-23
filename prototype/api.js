/** Small browser client for the tenant-scoped conformance API.
 * Credentials are held by the caller in memory. They are never written to
 * localStorage, sessionStorage, request URLs, or rendered into the page.
 */
export function readApiConfig(locationLike = globalThis.location) {
  const search = locationLike?.search || '';
  const params = new URLSearchParams(search);
  const explicitBase = params.get('api_base') || params.get('apiBase') || '';
  const sameOrigin = /^https?:$/i.test(locationLike?.protocol || '') ? locationLike.origin : '';
  const base = explicitBase || sameOrigin || '';
  const token = params.get('admin_token') || params.get('adminToken') || '';
  const tenant = params.get('tenant_id') || params.get('tenant') || 'default';
  const officialProviderId = params.get('official_provider_id') || params.get('officialProviderId') || '';
  const vendorProviderId = params.get('vendor_provider_id') || params.get('vendorProviderId') || '';
  if ((base || token || tenant || officialProviderId || vendorProviderId) && locationLike?.history?.replaceState) {
    const clean = new URL(locationLike.href || `${locationLike.origin || ''}${locationLike.pathname || ''}`);
    ['api_base', 'apiBase', 'admin_token', 'adminToken', 'tenant_id', 'tenant', 'official_provider_id', 'officialProviderId', 'vendor_provider_id', 'vendorProviderId']
      .forEach(key => clean.searchParams.delete(key));
    locationLike.history.replaceState(null, '', `${clean.pathname}${clean.search}${clean.hash}`);
  }
  return { enabled: Boolean(explicitBase || (sameOrigin && token)), base, token, tenant, officialProviderId, vendorProviderId, sameOrigin: !explicitBase && Boolean(sameOrigin) };
}

function endpoint(base, path, tenant) {
  const url = new URL(path, base.endsWith('/') ? base : `${base}/`);
  if (tenant) url.searchParams.set('tenant_id', tenant);
  return url.toString();
}

export function createConformanceApi({ base, token, tenant = '', fetchImpl = globalThis.fetch } = {}) {
  if (!base) throw new TypeError('api base is required');
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch is required');
  const request = async (path, options = {}) => {
    const headers = new Headers(options.headers || {});
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (tenant) headers.set('X-Tenant-Id', tenant);
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await fetchImpl(endpoint(base, path, tenant), { ...options, headers });
    let payload;
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response.ok) {
      const message = payload?.error || payload?.message || `Request failed (${response.status})`;
      const error = new Error(message);
      error.status = response.status;
      error.payload = payload;
      throw error;
    }
    return payload;
  };
  return {
    listProviders() { return request('/api/admin/providers'); },
    listBenchmarks() { return request('/api/admin/benchmarks'); },
    registerProvider(provider) { return request('/api/admin/providers', { method: 'POST', body: JSON.stringify(provider) }); },
    preflightProvider(id, options = {}) {
      return request(`/api/admin/providers/${encodeURIComponent(id)}/preflight`, {
        method: 'POST',
        body: JSON.stringify({ model: options.model, checkChat: options.checkChat !== false })
      });
    },
    start(spec) { return request('/api/admin/conformance', { method: 'POST', body: JSON.stringify(spec) }); },
    get(id) { return request(`/api/admin/conformance/${encodeURIComponent(id)}`); }
  };
}
