# LLM Arena Implementation Plan

**Goal:** Build a reusable standalone LLM Arena service with OpenAI-compatible model adapters, benchmark runs, quality/Arena/efficiency leaderboards, and an embeddable UI with local acceptance.

**Architecture:** Node.js 24 ESM with a dependency-light HTTP service, SQLite persistence, deterministic benchmark manifests, pluggable graders, and static Web Component/iframe UI. Secrets stay server-side. The host platform integrates through REST and signed embed tokens.

**Tech Stack:** Node.js 24+, native HTTP/crypto, SQLite via `node:sqlite` when available with a JSON fallback for tests, browser-native JavaScript/CSS, node:test.

## Global Constraints

- Text chat models only in V1. Image, video, translation and agent tracks are separate.
- Quality, Arena Elo, and efficiency remain separate leaderboards.
- Every run pins suite version, task snapshot, prompt template, seed, model snapshot and grader version.
- No model API key reaches the browser or public API.
- Invalid, timed-out or missing-usage calls remain explicit failed/pending results.
- Local acceptance artifacts go to `F:\CodexArtifacts\outputs\llm-arena`.

### Task 1: Core domain and scoring

Create `src/domain.mjs`, `src/store.mjs`, `src/scoring.mjs`, and tests covering model snapshots, run/task schemas, objective grading, judge JSON validation, Elo/Bradley-Terry updates, bootstrap intervals, and efficiency aggregation.

### Task 2: HTTP service and runner

Create `src/server.mjs`, `src/provider.mjs`, `src/runner.mjs`, `src/manifests.mjs`, and tests covering catalog preflight, OpenAI-compatible calls, retries, idempotency, run lifecycle, result persistence, public/admin auth, and embed tokens.

### Task 3: Embed UI and acceptance tooling

Create `public/index.html`, `public/arena.js`, `public/arena.css`, `scripts/local-acceptance.mjs`, `fixtures/benchmark-smoke.json`, and tests covering leaderboard rendering, blind voting, iframe token use, and no-secret leakage. Add README and example configuration.

### Acceptance

Run unit tests, fixture end-to-end tests, start the local server, verify health/catalog/leaderboards/embed endpoints, and run real model evaluation only after a Base URL and API key are supplied through environment variables. Produce a redacted report and screenshots under `F:\CodexArtifacts\outputs\llm-arena`.
