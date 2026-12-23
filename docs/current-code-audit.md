# Current Code Audit

The existing implementation is in F:/CodexArtifacts/work/llm-arena.

## What already works

- Tenant-scoped provider registration and preflight
- OpenAI-compatible chat calls with retries and timeout handling
- Benchmark registry entries and dataset cache SHA-256 records
- Versioned run, task, result, model snapshot, and vote records
- Deterministic graders for several task families
- Strict JSON Judge validation and answer-order swapping for pairwise judging
- Elo, Bradley-Terry, bootstrap confidence intervals, quality, arena, and efficiency views
- SQLite, PostgreSQL, and JSON persistence options
- Evaluation pause, resume, cancel, retry, publication, and withdrawal routes
- Secret redaction and static asset checks

## Current limitations for conformance testing

| Area | Current behavior | Design change |
| --- | --- | --- |
| Model identity | Snapshot uses provider, model, revision, capture time, parameters, and metadata | Add canonical model and deployment identity |
| Official baseline | No first-class baseline record | Add official baseline registry and evidence level |
| Runner | One provider/model per run | Add paired conformance orchestration |
| Request protocol | Sends messages, model, temperature, max tokens, and seed | Hash and persist the full protocol |
| Preflight | Models endpoint plus a minimal chat probe | Add capability probes and returned-model fingerprinting |
| Result provenance | Usage, latency, output, and provider request ID | Preserve returned model, finish reason, response metadata, request hash, and error type |
| Leaderboards | Average quality, vote Elo, and efficiency aggregates | Add official/vendor deltas and release gates |
| Statistics | Bootstrap CI exists for aggregate values | Add paired deltas, significance/equivalence tests, and slices |
| Judge-only suites | Some suites remain needs_judge | Add explicit judge execution and release gating |
| Code tasks | HumanEval and MBPP need an injected sandbox | Provision and record a sandbox implementation |

## Code-to-design mapping

- src/provider-registry.mjs becomes the deployment registry boundary.
- src/benchmark-registry.mjs becomes the dataset and benchmark evidence boundary.
- src/manifests.mjs becomes the protocol snapshot boundary.
- src/runner.mjs remains a reusable endpoint runner.
- src/conformance-runner.mjs will coordinate paired endpoint runs.
- src/scoring.mjs will own paired difference and gate calculations.
- src/store.mjs will own baseline, plan, evidence, and report persistence.
- src/judge.mjs will continue to own the strict judge contract.
- public/index.html, public/arena.js, and public/arena.css will become the new evidence workspace UI.

## Verification baseline

The local test suite currently passes 42 tests. This validates the existing mechanics and injected provider paths. It does not prove quality equivalence between real provider deployments.
