import { readFile } from 'node:fs/promises';
import path from 'node:path';

const optionalEnv = (name) => {
  const value = process.env[name];
  return value === undefined || value === '' ? undefined : value;
};

function numberEnv(name) {
  const value = optionalEnv(name);
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new TypeError(`${name} must be a number`);
  return number;
}

function normalizeProviders(providers, defaultTenantId) {
  if (!Array.isArray(providers)) return [];
  return providers.map(provider => ({
    ...provider,
    tenantId: provider?.tenantId || provider?.tenant || defaultTenantId,
    secretRef: provider?.secretRef || (provider?.apiKeyEnv ? { type: 'env', name: provider.apiKeyEnv } : undefined)
  }));
}

/** Load the server-only runtime configuration from arena.config.json and env vars. */
export async function loadRuntimeConfig(configPath = process.env.ARENA_CONFIG_PATH || path.join(process.cwd(), 'arena.config.json')) {
  let fileConfig = {};
  try {
    fileConfig = JSON.parse(await readFile(configPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Unable to read arena config at ${configPath}: ${error.message}`);
  }
  if (!fileConfig || typeof fileConfig !== 'object' || Array.isArray(fileConfig)) throw new TypeError('arena config must be a JSON object');
  const defaultTenantId = optionalEnv('ARENA_DEFAULT_TENANT') || fileConfig.defaultTenantId || 'default';
  const config = {
    ...fileConfig,
    port: numberEnv('ARENA_PORT') ?? fileConfig.port,
    corsOrigin: optionalEnv('ARENA_CORS_ORIGIN') ?? fileConfig.corsOrigin,
    adminToken: optionalEnv('ARENA_ADMIN_TOKEN') ?? (fileConfig.adminTokenEnv ? process.env[fileConfig.adminTokenEnv] : fileConfig.adminToken),
    adminJwtSecret: optionalEnv('ARENA_ADMIN_JWT_SECRET') ?? (fileConfig.adminJwtSecretEnv ? process.env[fileConfig.adminJwtSecretEnv] : fileConfig.adminJwtSecret),
    embedSecret: optionalEnv('ARENA_EMBED_SECRET') ?? (fileConfig.embedSecretEnv ? process.env[fileConfig.embedSecretEnv] : fileConfig.embedSecret),
    maxBodyBytes: numberEnv('ARENA_MAX_BODY_BYTES') ?? fileConfig.maxBodyBytes,
    suite: optionalEnv('ARENA_SUITE') ?? fileConfig.suite,
    defaultTenantId,
    providers: normalizeProviders(fileConfig.providers, defaultTenantId)
  };
  return Object.fromEntries(Object.entries(config).filter(([, value]) => value !== undefined));
}

export default loadRuntimeConfig;
