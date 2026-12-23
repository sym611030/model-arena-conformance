# UI and UX Specification

## Overview

The desktop layout uses a fixed left navigation, a compact top bar, and a wide content canvas. At tablet widths the navigation collapses to a rail. Evidence drawers become full-height panels.

## Overview dashboard

The dashboard opens with the latest release status and four metric cards. The main chart shows official versus vendor quality over time with confidence bands. The provider matrix shows quality delta, error rate, latency delta, and protocol match. The lower section lists recent runs and review backlog.

## Evaluation plan wizard

The wizard has four steps and a persistent right-side compatibility summary.

1. Model and baseline
2. Provider deployments
3. Protocol lock
4. Cost preview and launch

Each step exposes the source and version behind a selection. A changed protocol field immediately updates the compatibility result.

## Evaluation run workspace

The header shows plan name, protocol hash, runtime, and release state. The score strip presents official, vendor, delta, interval, and evidence count. The evidence table supports filtering by category, language, failure type, and review state. The evidence drawer preserves the same task context while switching between official and vendor answers.

## Arena review

The arena hides model identity until the reviewer submits a vote. The reviewer can swap answer positions, mark tie, flag a protocol issue, or open evidence. After submission the system displays the review status and keeps the model identity in the audit record.

## Report page

The report begins with a release state and a plain-language explanation. Quality and service behavior occupy separate cards. Charts show confidence intervals and sample counts. A provenance panel links to benchmark source, dataset hash, protocol hash, provider deployment, and grader or judge versions.

## Copy rules

- Use “官方在线基线” for an official endpoint measurement.
- Use “官方公开声明” for a published score.
- Use “协议不可比” when a conclusion cannot be attributed to a provider.
- Always show sample count and evidence state beside a score.
- Avoid labels that imply identical weights when only an endpoint name matches.
