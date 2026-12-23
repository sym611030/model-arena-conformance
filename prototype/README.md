# Conformance console prototype

This self-contained static surface demonstrates the v0.1 evidence workspace. It uses only `data.js`, `app.js`, and `styles.css`, with no backend requests or provider credentials.

## Run locally

From the repository root, run `npx serve prototype` or `python -m http.server 4173 --directory prototype`, then open the printed local URL. A static server is required because the app uses an ES module import.

The fixture includes one canonical model with official and vendor deployments, a matching protocol, six evidence rows, four metric cards, and a warning report with a negative vendor delta. Navigation, protocol filtering, evidence drawer, blind answer swapping, local voting, and report status are browser-local state only.
