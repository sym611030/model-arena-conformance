# Model Arena Conformance v0.1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Deliver a versioned v0.1 design package with a working static conformance-console prototype, preserved existing service baseline, and a public GitHub repository ready for continued implementation.

**Architecture:** Keep the existing Node.js service as the compatible backend baseline. Add a static prototype under prototype/ that demonstrates the approved evidence-workspace UI with local state, paired official/vendor results, compatibility checks, evidence drawer, and report view. Organize the repository and documentation so the next implementation slice can add canonical models, deployments, paired runs, and comparison reports without changing the product vocabulary.

**Tech Stack:** Node.js 24 ESM, existing native HTTP service, HTML, CSS, browser JavaScript, SVG/CSS charts, node:test, GitHub CLI.

**Spec:** docs/superpowers/specs/2026-12-23-model-arena-conformance-design.md

## Global Constraints

- Text chat models are the v0.1 product scope.
- Official online endpoint comparison is the release-grade path.
- Published official scores remain attributed evidence until protocol matching is proven.
- Provider credentials stay server-side and no secrets enter static assets or public responses.
- The UI uses a dark evidence workspace with graphite surfaces, pale text, cold blue primary accent, green pass, amber review, coral failure, Geist/Inter UI typography, and IBM Plex Mono for IDs and measurements.
- The prototype must be usable without network calls or provider credentials.
- The existing test suite must remain green.
- All generated files, screenshots, logs, scratch scripts, downloads, and build artifacts stay on F:.

---

### Task 1: Repository package and implementation ledger

Files to create or modify:

- Create .superpowers/sdd/2026-12-23-model-arena-conformance-v01/progress.md
- Create README.md
- Create LICENSE
- Modify docs/roadmap.md

Interfaces:

- Consumes the approved design spec and current code audit.
- Produces repository-level onboarding, version identity, run instructions, and the task ledger used by the implementation workflow.

- [ ] Write the repository acceptance checklist. Name the v0.1 product purpose, prototype entry point, existing service entry point, design document links, local test command, and planned GitHub repository name.
- [ ] Add the public license. Use MIT with the current year and the account owner name from local Git configuration.
- [ ] Add the implementation ledger. Use the plan identity as the first line and record the preflight task table and implementation rulings.
- [ ] Verify package hygiene with git diff --check and a credential-pattern search across README.md, docs, prototype, public, and src after the prototype exists.
- [ ] Commit with message docs: package v0.1 design repository.

### Task 2: Static evidence-workspace prototype

Files to create:

- prototype/index.html
- prototype/styles.css
- prototype/app.js
- prototype/data.js
- prototype/README.md

Interfaces:

- The prototype is a self-contained browser surface and does not call the backend.
- prototype/data.js exports prototypeState with metrics, providers, evidenceRows, protocolFields, and report.
- prototype/app.js renders Overview, Conformance, Arena, and Reports views, handles navigation, compatibility toggles, evidence drawer, blind answer swap, and report status.

- [ ] Add a browser smoke fixture with two deployments for one canonical model, a matching protocol, four metric cards, six evidence rows, and a warning report with a negative vendor delta.
- [ ] Build the application shell with a fixed navigation rail, top environment bar, view root, evidence drawer, and accessible button labels.
- [ ] Implement the visual system using the persisted design-system tokens, desktop, tablet, and mobile layouts, visible keyboard focus, reduced-motion support, accessible status colors, table overflow handling, and CSS/SVG charts.
- [ ] Implement local state transitions for navigation, compatibility controls, evidence drawer, blind A/B swap, local vote, and report status.
- [ ] Verify the prototype with a local static server and browser tooling. Save a screenshot under F:/CodexArtifacts/outputs/llm-arena/prototype-overview.png.
- [ ] Commit with message feat: add conformance console prototype.

### Task 3: Existing service compatibility and visual entry points

Files to create or modify:

- Modify public/index.html
- Modify public/arena.css
- Modify public/arena.js
- Create public/conformance-preview.html

Interfaces:

- Preserve existing /index.html API-backed arena behavior and all existing tests.
- Add a visible link from the existing public surface to the conformance preview without exposing secrets.
- public/conformance-preview.html must work from a local static server.

- [ ] Add a non-breaking product entry while keeping the current Arena tab and API calls intact.
- [ ] Add a standalone preview route with same-origin relative links and no provider configuration or token values.
- [ ] Run npm test. Expected result is 42 or more passing tests with zero failures.
- [ ] Commit with message feat: link conformance preview from arena.

### Task 4: Public repository creation and version tag

Files to create or modify:

- Modify README.md if the remote URL needs to be inserted
- Modify package.json if the package version needs to become 0.1.0-design

Interfaces:

- Uses the authenticated GitHub CLI account configured on this machine.
- Publishes the current branch contents to https://github.com/sym611030/model-arena-conformance.

- [ ] Verify repository name availability with gh repo view sym611030/model-arena-conformance.
- [ ] Set package version identity to 0.1.0-design if the existing package is still 0.1.0, and add the public repository URL to README.
- [ ] Create the public repository with gh repo create sym611030/model-arena-conformance --public --description "Conformance-first model arena for comparing provider deployments with official baselines" --source . --remote origin --push.
- [ ] Tag the design release with v0.1.0-design and push the tag.
- [ ] Verify the public repository metadata and clean worktree.

### Task 5: Whole-branch verification and handoff

Files to create:

- docs/superpowers/reports/2026-12-23-model-arena-conformance-v01-verification.md

Interfaces:

- Consumes the completed prototype, existing tests, repository metadata, and screenshot.
- Produces a concise verification report with test results, local paths, public URL, screenshot path, and known v0.1 boundaries.

- [ ] Run npm test, git diff --check, credential-pattern search, and prototype asset verification.
- [ ] Verify the local UI at the 1440px desktop viewport and inspect all four primary views plus the drawer, swap, protocol toggle, and report status interactions.
- [ ] Write the verification report with exact commands, test counts, screenshot path, public repository URL, and intentional v0.1 boundaries.
- [ ] Commit with message docs: record v0.1 verification.
