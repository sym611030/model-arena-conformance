# Model Arena Conformance v0.2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Add the first real conformance-evaluation core that pairs an official endpoint with a provider endpoint under one locked protocol and returns auditable score differences.

**Architecture:** Extend the existing domain and store with conformance records. Keep the current single-endpoint runner reusable and add a paired runner that executes both sides against the same manifest. Add paired statistics and release gates as pure functions, then wire the core through focused tests before connecting the full UI.

**Tech Stack:** Node.js 24 ESM, existing Provider, Runner, Benchmark Registry, Store, Scoring modules, node:test.

**Spec:** docs/superpowers/specs/2026-12-23-model-arena-conformance-design.md

## Global Constraints

- Official online endpoint comparison is the release-grade path.
- Protocol hash mismatch produces incomparable until an explicit equivalence rule is recorded.
- Failed and judge-incomplete tasks remain explicit evidence states.
- Provider credentials stay server-side.
- Existing Arena APIs and 42-test baseline must remain green.

---

### Task 1: Conformance domain and persistence

- Create conformance record factories and validators for canonical models, provider deployments, official baselines, protocols, plans, paired runs, and reports.
- Extend JSON, SQLite, and Postgres-compatible state collections without changing existing callers.
- Add domain and persistence tests.

### Task 2: Paired conformance runner

- Add src/conformance-runner.mjs.
- Execute official and vendor sides against the same manifest and protocol.
- Persist side-specific evidence, usage, latency, errors, returned model, and protocol metadata.
- Add injected-provider tests for successful pairs and explicit failures.

### Task 3: Paired statistics and release gates

- Add pure statistics functions for task deltas, paired bootstrap intervals, evidence completeness, and release states.
- Cover passed, warning, failed, incomparable, and insufficient evidence states.
- Add deterministic tests.

### Task 4: API and verification

- Add a minimal admin API route to create a conformance plan and retrieve its report.
- Preserve current routes and tests.
- Run the full test suite and a fixture-based conformance run.
- Document the v0.2 API contract and known provider requirements.
