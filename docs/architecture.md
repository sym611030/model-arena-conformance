# Architecture

## Target architecture

    Evidence workspace UI
        -> HTTP API
        -> canonical, deployment, and benchmark registries
        -> evaluation plan service
        -> conformance runner
        -> official and vendor adapters
        -> SQLite or PostgreSQL
        -> grader and judge registry
        -> paired statistics and release gates
        -> comparison report
        -> evidence workspace UI

## Boundaries

- Provider adapters normalize transport and preserve allowed response metadata.
- Registry modules own identity, data, and protocol snapshots.
- The single-endpoint runner performs one deployment run.
- The conformance runner creates paired runs and enforces protocol identity.
- Grading and statistics operate on stored evidence records.
- The report service exposes release conclusions and provenance.

## Failure handling

- Transport failures are retryable only under the provider retry policy.
- Timeouts, rate limits, invalid responses, and truncation receive distinct error types.
- A partial run can resume from persisted task state.
- A report cannot become passed while required evidence is incomplete.
- Secret values remain in server-side configuration resolvers.
