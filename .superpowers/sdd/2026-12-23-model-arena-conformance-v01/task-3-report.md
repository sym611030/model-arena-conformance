# Task 3 report: Existing service compatibility and visual entry points

## Status

Complete. The existing API-backed Arena remains the primary public surface, with a visible link to the static conformance preview.

## Implementation

- Added an accessible `Conformance preview` link in `public/index.html` using the same-origin relative URL `./conformance-preview.html`.
- Added focused link styling in `public/arena.css`, plus the preview card styles used by the new page.
- Added `public/conformance-preview.html` with evidence-workspace vocabulary, a return link to the Arena, and the required relative prototype link `../prototype/index.html`.
- Added the `CONFORMANCE_PREVIEW_PATH` export and a guarded link initialization in `public/arena.js`. Existing API calls, token parsing, bearer-header behavior, leaderboard rendering, and voting behavior remain unchanged.
- The preview contains no provider configuration, credentials, embed tokens, or network calls.

## Verification

- `node --check public/arena.js` passed.
- `git diff --check` passed.
- `npm test` passed with 42 tests and 0 failures.
- Credential-pattern review covered the modified public assets and found no API key assignments or private credential literals.
- The prototype target is a relative URL from `public/conformance-preview.html`, so a repository-root static server resolves it to `/prototype/index.html`.

## Commit

- Commit message: `feat: link conformance preview from arena`
