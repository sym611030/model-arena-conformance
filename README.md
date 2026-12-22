# LLM Arena

LLM Arena is a standalone multi-tenant text-model evaluation service with separate quality, Arena Elo, and efficiency boards. The browser client in `public/` is static and can be served by the same HTTP server or embedded in an iframe. The Chinese admin console is available at `/admin.html`.

## Local UI

Start the service, then open `/index.html`. For an iframe, issue a short-lived embed token server-side and pass it as `?embed_token=…`; the client sends it in an `Authorization` header and never writes it to the page or local storage.

```powershell
$env:ARENA_ADMIN_TOKEN = 'set-this-server-side'
node src/server.mjs
node scripts/local-acceptance.mjs http://127.0.0.1:3000
```

The acceptance report is written to `F:\CodexArtifacts\outputs\llm-arena\local-acceptance.json` with credential-shaped values redacted.

## Admin capabilities

The admin API supports tenant-scoped provider discovery and preflight, model catalogs, evaluation lifecycle controls, benchmark registry inspection, feedback review, agreement metrics, JSONL/CSV/DPO/Reward Model exports, and leaderboard publication or withdrawal.

Provider credentials stay server-side. Configure a provider with a `secretRef` such as `{ "type": "env", "name": "ARENA_PROVIDER_KEY" }`, then call the preflight route with an explicit model to verify `/models` and `chat/completions`.

```text
GET  /api/admin/providers
POST /api/admin/providers
POST /api/admin/providers/:id/preflight
GET  /api/admin/models
GET  /api/admin/benchmarks
POST /api/admin/evaluations
GET  /api/admin/evaluations/:id
POST /api/admin/evaluations/:id/{pause|resume|cancel|retry-failed}
GET  /api/admin/feedback/export?format=dpo
POST /api/admin/publications
POST /api/admin/publications/:id/retract
```

The service accepts OIDC/JWT tenant claims when `ARENA_ADMIN_JWT_SECRET` is configured and supports a local `ARENA_ADMIN_TOKEN` for standalone deployments. The PostgreSQL backend is selected with `ARENA_DATABASE_URL` or `backend: "postgres"`. SQLite remains the default local backend and JSON is available with `ARENA_STORE_JSON=true`.

## Example configuration

Copy `arena.config.example.json` to a deployment-specific location. Keep API keys in environment variables; do not commit them or expose them to the browser.
