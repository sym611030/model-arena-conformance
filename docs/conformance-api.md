# Conformance API v0.2

The conformance API runs the same benchmark tasks against an official endpoint and a vendor endpoint. It is available to tenant administrators under the existing admin authentication contract.

## Start a paired run

POST /api/admin/conformance

The JSON body contains `manifest`, `protocol`, `official`, `vendor`, and optional `thresholds` objects. The manifest supplies the immutable task list. The protocol supplies benchmark version, dataset hash, prompt template, sampling, grader, retry, timeout, and region fields. The official and vendor objects use the existing Provider contract.

The response is `202 Accepted` with a run object. Provider credentials should be supplied through registered provider IDs and server-side secret references in deployed environments.

## Read a paired run

GET /api/admin/conformance/:runId

The response includes paired task records and a `comparison` object with official score, vendor score, absolute and relative deltas, paired bootstrap interval, evidence completeness, protocol match, and release status.

Release statuses are `passed`, `warning`, `failed`, `incomparable`, and `insufficient_evidence`.

## Evidence retained per side

Each official or vendor task stores the requested and returned model, request and response hashes, usage, latency, finish reason, grade, error type, protocol hash, and manifest hash. Secrets are removed before metadata is persisted.

## Current scope

The v0.2 endpoint uses the existing manifest loader and Provider contract. The next iteration will add first-class API routes for canonical model, deployment, official baseline, protocol, and evaluation plan registration, then connect the report object to the UI.
