# LLM Arena

LLM Arena is a standalone text-model evaluation service with separate quality, Arena Elo, and efficiency boards. The browser client in `public/` is static and can be served by the same HTTP server or embedded in an iframe.

## Local UI

Start the service, then open `/index.html`. For an iframe, issue a short-lived embed token server-side and pass it as `?embed_token=…`; the client sends it in an `Authorization` header and never writes it to the page or local storage.

```powershell
$env:ARENA_ADMIN_TOKEN = 'set-this-server-side'
node src/server.mjs
node scripts/local-acceptance.mjs http://127.0.0.1:3000
```

The acceptance report is written to `F:\CodexArtifacts\outputs\llm-arena\local-acceptance.json` with credential-shaped values redacted.

## Example configuration

Copy `arena.config.example.json` to a deployment-specific location. Keep API keys in environment variables; do not commit them or expose them to the browser.
