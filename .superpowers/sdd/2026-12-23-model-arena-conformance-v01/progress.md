# SDD ledger — plan: docs/superpowers/plans/2026-12-23-model-arena-conformance-v01.md

## Preflight scan

| Task | Shared file or interface | Finding | Ruling |
| --- | --- | --- | --- |
| 1 and 2 | README.md and design-system | Task 1 packages the repository while Task 2 consumes the persisted design system. No conflict. | Use the persisted design system as the prototype token source. |
| 2 and 3 | public and prototype | Task 2 creates a standalone prototype. Task 3 adds a non-breaking entry point from the existing public UI. No shared implementation file. | Keep prototype self-contained and link it from public. |
| 2 and 5 | screenshot and local server | Task 5 verifies the prototype produced by Task 2. | Save the screenshot on F and record its path. |
| 3 and 4 | README and package version | Task 4 may update README and package metadata after Task 3. | Resolve repository URL and version in Task 4 before publishing. |
| 4 and 5 | remote metadata | Task 4 publishes the repository. Task 5 verifies it. | Verify public metadata after push. |

## Rulings

Ruling: v0.1 implementation targets a static prototype plus repository packaging while preserving the existing service. This keeps the approved design reviewable and avoids claiming paired conformance execution before its backend objects exist. Cost if wrong: the next slice must expand the implementation before production use.

Ruling: Use CSS and SVG-native visuals because the built-in ImageGen tool is unavailable in this session and no raster asset is required for the evidence workspace. Cost if wrong: a later visual pass can add a generated branded asset without changing the information architecture.

## Task 1 acceptance checklist

- [x] README names the product purpose and v0.1 package status.
- [x] README identifies the prototype entry point and existing service entry point.
- [x] README links the approved design, implementation plan, and supporting design documents.
- [x] README records the local test command and planned repository name.
- [x] LICENSE uses MIT terms, the current year, and the local Git owner `sym611030`.
- [x] `docs/roadmap.md` records the v0.1 package and future implementation slices.
- [x] Repository hygiene checks are recorded in the Task 1 report.
- [x] No credentials are included in the package files.

## Implementation rulings

- Keep the existing README's service and admin route details concise while adding the conformance product identity and prototype entry point.
- Treat the static prototype as a no-credential local surface. Provider secrets stay server-side in the existing service.
- Keep the public repository name aligned with the approved design and implementation plan.

## Task 1 completion

Status: complete. See `.superpowers/sdd/2026-12-23-model-arena-conformance-v01/task-1-report.md` for commands and results.
