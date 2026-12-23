# Model Arena Conformance v0.1 Product Requirements

## Product goal

Detect whether a provider's deployment of a model matches the quality and benchmark behavior of an official reference under the same evaluation protocol.

## Primary user questions

1. Is the provider serving the intended canonical model?
2. Did the provider run use the same data, prompt, sampling, judge, and grader conditions?
3. Is the provider's quality statistically different from the official baseline?
4. Is the difference caused by quality, truncation, errors, latency, cost, or protocol drift?
5. Can a reviewer inspect the exact tasks and answers behind the conclusion?

## Functional requirements

| ID | Requirement | Acceptance condition |
| --- | --- | --- |
| PR-01 | Register canonical models | A model family and official version can be registered independently from a provider endpoint. |
| PR-02 | Register official baselines | Online measurements, published claims, and local reproductions carry source and protocol metadata. |
| PR-03 | Register provider deployments | Provider, endpoint, returned model, region, API version, and preflight evidence are recorded. |
| PR-04 | Lock protocols | Dataset hash, prompt, system prompt, sampling, tool, sandbox, judge, grader, retry, timeout, and region fields produce a protocol hash. |
| PR-05 | Run paired evaluations | The same task IDs and protocol run against official and vendor deployments. |
| PR-06 | Preserve evidence | Answers, scores, usage, latency, errors, model metadata, and request/response hashes are retained. |
| PR-07 | Compare scores | Reports contain official score, vendor score, absolute delta, relative delta, confidence interval, and test method. |
| PR-08 | Explain differences | Reports support task, category, language, difficulty, error, and service-behavior slices. |
| PR-09 | Review blind pairs | Reviewers can inspect anonymous A/B answers and record a vote or error category. |
| PR-10 | Gate publication | Reports can be passed, warned, failed, marked incomparable, or marked insufficient evidence. |
| PR-11 | Protect secrets | Provider credentials remain server-side and never appear in public responses or static assets. |
| PR-12 | Support tenants | Provider, evaluation, review, and report data remain tenant scoped. |

## Quality gates

- Direct comparison requires matching protocol hashes or a documented equivalence rule.
- A quality conclusion requires the configured minimum valid sample count.
- Failed and judge-incomplete tasks cannot silently become zero scores.
- A published report exposes provenance and evidence status.

## Out of scope for v0.1

- Weight-level proof for hosted models.
- Automatic claims that two endpoints share identical weights.
- Cross-benchmark global ranking without protocol normalization.
