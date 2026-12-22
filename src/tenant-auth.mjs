import crypto from 'node:crypto';

const asArray = value => Array.isArray(value) ? value.flatMap(item => String(item).split(/[\s,]+/)).filter(Boolean) : String(value || '').split(/[\s,]+/).filter(Boolean);
const decodePart = value => JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));

export function decodeJwt(token) {
  const [encodedHeader, encodedPayload, signature] = String(token || '').split('.');
  if (!encodedHeader || !encodedPayload || !signature) throw new Error('invalid JWT');
  return { header: decodePart(encodedHeader), claims: decodePart(encodedPayload), signingInput: `${encodedHeader}.${encodedPayload}`, signature };
}

export function verifyJwt(token, options = {}) {
  const decoded = decodeJwt(token);
  const algorithm = decoded.header.alg;
  if (algorithm !== 'HS256') throw new Error(`unsupported JWT algorithm: ${algorithm}`);
  if (!options.secret) throw new Error('JWT secret is required');
  const expected = crypto.createHmac('sha256', options.secret).update(decoded.signingInput).digest();
  const actual = Buffer.from(decoded.signature, 'base64url');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new Error('invalid JWT signature');
  const now = Math.floor(Date.now() / 1000);
  const skew = Number(options.clockSkewSec ?? 30);
  if (decoded.claims.exp !== undefined && Number(decoded.claims.exp) + skew < now) throw new Error('JWT expired');
  if (decoded.claims.nbf !== undefined && Number(decoded.claims.nbf) - skew > now) throw new Error('JWT not active');
  if (options.issuer && decoded.claims.iss !== options.issuer) throw new Error('JWT issuer mismatch');
  if (options.audience) {
    const audiences = asArray(decoded.claims.aud);
    if (!audiences.includes(options.audience)) throw new Error('JWT audience mismatch');
  }
  return decoded.claims;
}

export function claimsFromJwt(token, options = {}) { return verifyJwt(token, options); }

export function tenantIdFromClaims(claims = {}) {
  return claims.tenant_id || claims.tenantId || claims.tid || claims.org_id || claims.organization_id || claims.organization?.id || claims['https://yuexinhub.com/tenant_id'] || null;
}

export function userIdFromClaims(claims = {}) {
  return claims.sub || claims.user_id || claims.userId || claims.uid || claims.email || null;
}

export function rolesFromClaims(claims = {}) {
  const resourceRoles = claims.resource_access && typeof claims.resource_access === 'object' ? Object.values(claims.resource_access).flatMap(value => asArray(value?.roles)) : [];
  return [...new Set([
    ...asArray(claims.roles), ...asArray(claims.role), ...asArray(claims.scope),
    ...asArray(claims.groups), ...asArray(claims.realm_access?.roles), ...resourceRoles
  ])];
}

export function identityFromClaims(claims = {}) {
  return { tenantId: tenantIdFromClaims(claims), userId: userIdFromClaims(claims), roles: rolesFromClaims(claims), claims };
}

export function authorizeTenant(claims, options = {}) {
  const identity = identityFromClaims(claims || {});
  const expectedTenant = options.tenantId ?? options.tenant;
  const requiredRoles = asArray(options.roles || options.requiredRoles || (options.role ? [options.role] : []));
  const roles = identity.roles;
  const roleOk = !requiredRoles.length || requiredRoles.some(role => roles.includes('*') || roles.includes(role));
  const result = {
    authorized: Boolean(identity.tenantId && identity.userId && (!expectedTenant || identity.tenantId === expectedTenant) && roleOk),
    tenantId: identity.tenantId, userId: identity.userId, roles
  };
  if (!result.authorized && options.throw === true) {
    const error = new Error(!identity.tenantId || !identity.userId ? 'tenant identity is incomplete' : 'tenant authorization denied');
    error.code = !identity.tenantId || !identity.userId ? 'invalid_identity' : 'forbidden';
    error.status = error.code === 'forbidden' ? 403 : 401;
    throw error;
  }
  return result;
}

export function requireTenantAccess(claims, options = {}) { return authorizeTenant(claims, { ...options, throw: true }); }

export function validateLocalAdminSession(session, options = {}) {
  if (!session || typeof session !== 'object') throw new Error('local admin session is required');
  const now = Date.now();
  const expiresAt = session.expiresAt ?? session.expires_at ?? session.exp;
  if (expiresAt !== undefined) {
    const ms = Number(expiresAt) < 10_000_000_000 ? Number(expiresAt) * 1000 : Date.parse(expiresAt) || Number(expiresAt);
    if (!Number.isFinite(ms) || ms <= now) throw new Error('local admin session expired');
  }
  if (options.sessionId && session.id !== options.sessionId && session.sessionId !== options.sessionId) throw new Error('local admin session mismatch');
  const identity = identityFromClaims({ ...session, sub: session.userId || session.user_id || session.sub, tenant_id: session.tenantId || session.tenant_id || session.tid });
  return requireTenantAccess(identity.claims, { tenantId: options.tenantId ?? options.tenant, roles: options.roles || options.requiredRoles || ['admin', 'tenant_admin'] });
}

export const validateAdminSession = validateLocalAdminSession;
export const tenantFromClaims = tenantIdFromClaims;
export const userFromClaims = userIdFromClaims;
export const tenantContextFromClaims = identityFromClaims;
export const authorizeTenantRequest = authorizeTenant;
