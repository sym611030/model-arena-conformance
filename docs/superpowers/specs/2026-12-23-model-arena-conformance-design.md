# Model Arena Conformance v0.1 Design

> **Status:** Design draft for review
>
> **Decision:** Build a conformance-first model arena for comparing provider deployments with an official model baseline under a locked evaluation protocol.

## 1. Product intent

The platform evaluates whether a provider's deployment of a model produces quality and benchmark results that are consistent with an official reference. It preserves enough evidence to distinguish model quality differences from protocol differences, service failures, routing behavior, and incomplete runs.

The initial product uses two reference types. An official online endpoint produces the strict comparison baseline. A published official score is stored as an attributed claim with its source and protocol. It can be compared directly only when the protocol matches.

Arena voting, Elo, and public leaderboards remain supported as evidence and discovery views. They do not replace the official baseline comparison.

## 2. Product principles

- Every conclusion has a visible evidence chain.
- Protocol compatibility is a gate before statistical comparison.
- Official online measurements and published score claims are separate records.
- A vendor deployment is identified by provider, endpoint, returned model, region, API version, and capture time.
- Failed, timed out, truncated, rate-limited, and judge-incomplete results remain explicit states.
- The platform preserves raw answers and request metadata while keeping secrets server-side.
- A report may say that evidence is insufficient or incomparable.

## 3. Initial scope

### Included

- Text chat model providers using OpenAI-compatible APIs or an adapter with the same normalized contract.
- Official and vendor endpoint registration.
- Benchmark registry with dataset snapshots and hashes.
- Locked evaluation protocols.
- Paired official/vendor evaluation runs.
- Deterministic grading, LLM judging, code sandbox grading, and judge review states.
- Quality, service, and cost comparison.
- Manual blind review through the arena view.
- HTML, JSON, CSV, DPO, and reward-model exports where applicable.
- Multi-tenant access and report publication controls.

### Deferred

- Image, video, audio, translation, and agent tracks as first-class tracks.
- Automatic model weight inspection for hosted providers.
- A public global ranking that combines unrelated protocols.

## 4. User roles

- **Evaluation owner** registers canonical models, creates plans, runs evaluations, and publishes reports.
- **Reviewer** inspects paired answers, votes in blind comparisons, reviews judge disagreements, and assigns error categories.
- **Tenant administrator** manages provider credentials, model catalogs, access roles, quotas, and publication status.
- **Research reader** checks published reports, protocol evidence, and permitted exports.

## 5. Information architecture

The primary navigation contains four workspaces.

1. **Overview** shows current health, recent runs, quality deltas, protocol match rate, and review backlog.
2. **Conformance** creates and monitors official/vendor paired evaluations.
3. **Arena** presents anonymous A/B reviews sourced from completed paired tasks.
4. **Evidence and reports** exposes task-level records, release history, and export actions.

Secondary areas contain providers, models, benchmarks, protocols, and tenant settings.

## 6. Core flow

    Register canonical model
        -> Register official baseline
        -> Register provider deployments
        -> Create evaluation protocol
        -> Run compatibility checks
        -> Preview cost and coverage
        -> Run paired official and vendor tasks
        -> Grade answers and service behavior
        -> Calculate paired deltas and confidence intervals
        -> Manual review and judge audit
        -> Release gate
        -> Publish, warn, or retain the report

## 7. Data model

### CanonicalModel

    id
    family
    officialModelId
    officialVersion
    releaseDate
    capabilities
    sourceUrl
    metadata

### ProviderDeployment

    id
    tenantId
    providerId
    canonicalModelId
    requestedModel
    returnedModel
    endpoint
    region
    apiVersion
    deploymentVersion
    capabilities
    preflightResult
    responseFingerprint
    capturedAt
    metadata

### OfficialBaseline

    id
    canonicalModelId
    kind
    sourceUrl
    sourceCommit
    benchmarkId
    benchmarkVersion
    datasetSha256
    protocolId
    score
    metric
    conditions
    evidenceLevel
    capturedAt

The baseline kind accepts online_endpoint, published_claim, or local_reproduction.

### EvaluationProtocol

    id
    benchmarkId
    benchmarkVersion
    datasetSha256
    taskSplit
    promptTemplate
    systemPrompt
    fewShot
    sampling
    tools
    sandbox
    judge
    graderVersion
    retryPolicy
    timeoutPolicy
    regionPolicy
    protocolHash

### EvaluationPlan

    id
    canonicalModelId
    officialBaselineId
    deploymentIds
    protocolId
    thresholds
    costEstimate
    createdBy
    createdAt

### PairedRun

    id
    evaluationPlanId
    officialRunId
    vendorRunIds
    protocolHash
    status
    startedAt
    completedAt

### EvidenceRecord

    id
    pairedRunId
    taskId
    side
    requestHash
    responseHash
    requestedModel
    returnedModel
    answer
    grade
    usage
    latencyMs
    timeToFirstTokenMs
    cost
    finishReason
    errorType
    rawMetadata

The evidence side accepts official or vendor.

### ComparisonReport

    id
    pairedRunId
    officialScore
    vendorScore
    absoluteDelta
    relativeDelta
    pairedConfidenceInterval
    significance
    protocolMatch
    sliceResults
    errorTaxonomy
    releaseStatus
    provenance

## 8. Evaluation protocol

The platform computes a protocol hash from all fields that can affect quality or comparability. The locked protocol includes the dataset and split, task order, prompt and system templates, few-shot examples, sampling parameters, seed, output limit, reasoning controls, tools, sandbox image, judge and grader versions, retry behavior, timeout behavior, and region policy.

The platform reports three evidence states.

- directly_comparable applies when official and vendor runs share the same protocol hash and complete evidence.
- claim_only applies to a published official score whose protocol is incomplete or unavailable.
- incomparable applies when a protocol field differs or evidence is missing.

## 9. Statistics and release gates

For paired deterministic tasks, the report calculates per-task score differences and a paired bootstrap confidence interval. Binary paired outcomes can additionally use a paired permutation or McNemar-style test. Continuous scores use a paired permutation or bootstrap test selected by the metric type.

The report contains absolute and relative deltas, sample counts, valid-result counts, failed-result counts, confidence intervals, and the selected test. A release gate includes a minimum valid sample count and a maximum tolerated negative delta. A report remains insufficient_evidence when the run cannot meet those conditions.

Quality and service behavior use separate conclusions. Quality covers task scores and judge outcomes. Service behavior covers error rate, truncation, latency, token usage, and cost.

## 10. UI and visual design

The interface uses a dark evidence workspace with a graphite background, pale text, cold blue as the primary accent, green for pass, amber for review, and coral for failure. Geist is used for UI copy and IBM Plex Mono is used for IDs and measurement values.

The visual language uses fine borders, restrained shadows, small status glows, sparklines, confidence bands, and a persistent evidence drawer. Motion is limited to short state transitions, live streaming, and run timelines.

### Primary screens

- Overview dashboard with health cards, quality delta trend, provider matrix, recent runs, and review backlog.
- Evaluation plan wizard with a persistent protocol compatibility panel.
- Evaluation run workspace with official and vendor result cards, delta ribbon, task evidence table, and run timeline.
- Arena review with blind A/B answers, answer swapping, evidence access, and reviewer status.
- Report page with release state, quality delta, service delta, slices, errors, and provenance.

## 11. Existing code alignment

The existing service remains the starting point.

- src/provider-registry.mjs remains the connection and preflight layer.
- src/benchmark-registry.mjs remains the dataset registry and snapshot layer.
- src/manifests.mjs becomes the protocol snapshot layer.
- src/runner.mjs remains the single-endpoint executor.
- src/scoring.mjs gains paired difference and release-gate calculations.
- src/store.mjs gains baseline, plan, evidence, and report persistence.
- src/judge.mjs remains the strict judge contract and position-bias check.
- public/ is redesigned around the five primary screens.

The first implementation unit is src/conformance-runner.mjs. It coordinates two or more single-endpoint runs, enforces the same task order and protocol hash, and stores paired evidence. The existing runner remains reusable by the conformance runner.

## 12. Public repository and versioning

The public repository is sym611030/model-arena-conformance. The first release is tagged v0.1.0-design and contains the design documents, current implementation baseline, and static UI prototype. Future changes use the same repository and keep design, protocol, implementation, and acceptance evidence together.

The repository structure is:

    docs/
      product-requirements.md
      current-code-audit.md
      reference-projects.md
      evaluation-protocol.md
      architecture.md
      design-system.md
      uiux-spec.md
      roadmap.md
      superpowers/specs/2026-12-23-model-arena-conformance-design.md
    prototype/
    src/
    public/
    tests/
    README.md
    LICENSE

## 13. Acceptance criteria for v0.1 design

- The requirements document distinguishes official online measurements from published score claims.
- The reference document lists the selected open-source projects and what each contributes.
- The code audit maps current modules to the proposed architecture and records known gaps.
- The protocol document defines the fields required for direct comparison.
- The UI/UX document specifies the primary screens, states, interactions, and responsive behavior.
- The design system defines color, typography, spacing, status, tables, charts, and motion rules.
- The repository can be cloned without credentials and contains no provider secrets.
- The local test suite remains green after the design files are added.

## 14. Material decisions made without additional guidance

- The working repository name is model-arena-conformance.
- The initial interface is desktop-first with responsive support for tablet widths.
- The design uses a dark evidence workspace because the existing service already uses a dark visual language and the product displays dense operational data.
- Official online endpoint comparison is the release-grade path. Published official scores remain attributed evidence until protocol matching is proven.
