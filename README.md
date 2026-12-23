# Model Arena Conformance

Model Arena Conformance is a conformance-first model arena for comparing provider deployments with an official model baseline under a locked evaluation protocol. It preserves task-level evidence so quality differences can be separated from protocol mismatches, service failures, routing behavior, and incomplete runs.

## Repository status

The v0.1 package contains the approved design documents, the existing Node.js evaluation service, and a self-contained static evidence-workspace prototype. The public repository is [sym611030/model-arena-conformance](https://github.com/sym611030/model-arena-conformance).

## Entry points

- Prototype: open `prototype/index.html` from a static file server. The prototype runs locally without provider credentials or network calls.
- Existing service: run `node src/server.mjs`, then open `http://127.0.0.1:3000/index.html`. The service provides the API-backed arena and the Chinese admin console at `/admin.html`.

Example local service commands:

```powershell
node src/server.mjs
node scripts/local-acceptance.mjs http://127.0.0.1:3000
```

The local acceptance report is written to `F:\CodexArtifacts\outputs\llm-arena\local-acceptance.json` with credential-shaped values redacted.

## Design documents

- [Approved conformance design](docs/superpowers/specs/2026-12-23-model-arena-conformance-design.md)
- [Implementation plan](docs/superpowers/plans/2026-12-23-model-arena-conformance-v01.md)
- [Product requirements](docs/product-requirements.md)
- [Evaluation protocol](docs/evaluation-protocol.md)
- [Architecture](docs/architecture.md)
- [Roadmap](docs/roadmap.md)

## Local verification

Run the existing Node.js test suite from the repository root:

```powershell
npm test
```

The v0.1 package acceptance checklist is recorded in the implementation ledger at `.superpowers/sdd/2026-12-23-model-arena-conformance-v01/progress.md`.

## Credentials and configuration

Provider credentials remain server-side. Use environment variables or a deployment-specific configuration file based on `arena.config.example.json`. Do not place API keys, tokens, or other secrets in static assets, documentation, or commits.

For a repeatable local setup, copy `arena.config.example.json` to `arena.config.json`. The server loads that file automatically when started from the repository root. Set `apiKeyEnv` on a provider to reference its server-side API key, and set `adminTokenEnv` for the admin API token. Environment variables such as `ARENA_PORT`, `ARENA_CORS_ORIGIN`, `ARENA_ADMIN_TOKEN`, and `ARENA_DEFAULT_TENANT` override the file. The browser only receives sanitized provider metadata.

Providers registered from the console are persisted in the configured Arena store. Use `secretRef` or `apiKeyEnv` for credentials so restarts can restore a provider without storing a raw key.

- [Conformance API v0.2](docs/conformance-api.md)
