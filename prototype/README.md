# Conformance console prototype

This static surface demonstrates the v0.1 evidence workspace and can connect to the v0.2 conformance API. It defaults to local fixture data and keeps provider credentials in memory for the current page session.

## Run locally

From the repository root, run `npx serve prototype` or `python -m http.server 4173 --directory prototype`, then open the printed local URL. A static server is required because the app uses ES modules.

The fixture includes one canonical model with official and vendor deployments, a matching protocol, six evidence rows, four metric cards, and a warning report with a negative vendor delta. The Conformance view is a three-step business-user flow. Choose an official reference, choose a vendor deployment, then launch either the local sample run or a live paired evaluation after connecting the API. Technical Provider IDs and manifest fields stay inside Advanced settings. Navigation, evidence drawer, bilingual toggle, and the local sample run are browser-local state.

## API mode

Open the prototype with temporary query parameters to enable API mode.

```text
http://127.0.0.1:4173/?api_base=http%3A%2F%2F127.0.0.1%3A3000&admin_token=<token>&tenant_id=default
```

The page removes these parameters from the address bar with `history.replaceState`, keeps the token in memory, and sends it through the Authorization header. On an HTTP or HTTPS page without `api_base`, the Connect API dialog is prefilled with the current origin. The page stays in fixture mode until the user connects, which avoids showing a false API status when the prototype and API are hosted separately. The Connect API dialog provides the same setup without putting credentials in the URL. The Conformance view loads registered providers, keeps Provider IDs and manifest fields under Advanced settings, supports provider registration for administrators, starts a paired run, polls its status, and uses returned evidence rows in the workspace.

Registered providers are persisted in the configured Arena store and restored after a service restart. Use a `secretRef` or `apiKeyEnv` for provider credentials so the persisted record can be restored without storing a raw key.

For a browser connection to a separately hosted API, set `ARENA_CORS_ORIGIN` to the allowed prototype origin, such as `http://127.0.0.1:4174`. The DeepSeek v4.1 Flash protocol uses `max_tokens: 512` and `outputLimit: 512` after the live 50-task comparison showed official-side truncation at 160 tokens.
