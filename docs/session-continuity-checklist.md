# Session continuity candidate — checklist and progress

Base: 46fcdb3045e1117f7e70de6b774cc551083dc2aa (verified staging).

- [x] Audit current provider registry, stage permissions, title and transcript persistence, freeze and accounting boundaries.
- [x] Candidate code: title contract, bound mutation, private completed observations, shared context, configurable required checkpoint gate and report title.
- [x] Add synthetic regression cases (execution not yet verified at this commit).
- [ ] Candidate lint, typecheck, unit and browser verification.
- [ ] Isolated DB integration: title persistence, cross-session rejection, replay, closure, checkpoint freeze.
- [ ] Read-only provider registration preflight; explicit staging-only registration and full 12-tool readback.
- [ ] Genuine native search evidence and natural handoff acceptance.
- [ ] Review actual Nico configuration after candidate validation; enable required checkpoint only after runtime/registration checks.
- [ ] Staging rollout and alias verification.

No production provider mutation or live config edits authorized before validation. No schema migration. Native search invocation and execution visibility are not guaranteed by a prompt. Retain old historical reports and session titles.

## Validation round 1
Candidate 6202fba: new title/context/checkpoint unit tests passed. Existing full isolated regression: 349 passed, 4 failed (three obsolete tool count/definition expectations, one malformed stage plan fail-closed regression). Corrected; retest required. New branch preview failed provisioning before build; use existing product-completion preview resources with the candidate SHA, not the live alias. Provider registration remains unapplied.
