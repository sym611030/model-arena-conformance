# Evaluation Protocol

## Evidence levels

### Online reference

An official endpoint is queried by the platform using the locked protocol. The endpoint configuration, returned model, response metadata, and results are preserved.

### Published claim

A vendor or model owner published a score. The record includes the source, date, metric, benchmark version, dataset, prompt details, and any known conditions. The platform does not treat the claim as a ground-truth measurement.

### Local reproduction

The benchmark is reproduced locally using a specified checkpoint, runtime, hardware, and scoring script. The environment and source commit are preserved.

## Protocol fields

| Group | Required fields |
| --- | --- |
| Identity | canonical model, official version, provider, endpoint, region, API version, returned model |
| Data | benchmark ID, version, split, task order, dataset SHA-256, source commit |
| Prompt | prompt template, system prompt, few-shot examples, language, formatting |
| Sampling | temperature, top_p, max tokens, seed, reasoning controls, stop sequences |
| Tools | tool definitions, tool policy, sandbox image, execution limits |
| Evaluation | grader version, judge model/version, rubric, answer parser, tie policy |
| Service | timeout, retries, rate limit behavior, streaming mode, allowed request headers |
| Accounting | token prices, cost source, latency clock, TTFT measurement policy |

## Comparison rules

- A protocol hash mismatch produces incomparable until an explicit equivalence rule is recorded.
- Missing usage or incomplete judge results remain visible and count toward evidence completeness.
- A provider response that advertises a different model than requested is recorded as a deployment mismatch.
- A published official score can appear beside an online measurement with a visible evidence-level label.
- Reports show quality and service behavior separately.

## Report metrics

    official_score
    vendor_score
    absolute_delta = vendor_score - official_score
    relative_delta = absolute_delta / official_score
    paired_95_ci
    valid_pairs
    failed_pairs
    quality_test
    protocol_match
    error_rate_delta
    latency_delta
    token_delta
    cost_delta

## Release gates

The plan defines a minimum valid pair count, maximum negative quality delta, maximum error-rate increase, and an evidence completeness threshold. The platform records the rule version with the report.
