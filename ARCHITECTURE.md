# BaldBoss — System Architecture

BaldBoss is a configuration-driven evaluation platform implemented as a modular monolith. Napster provides the conversational media and agent layer; BaldBoss owns evaluation state, configuration, persistence, authorization and accounting.

## System overview

```mermaid
flowchart TD
    U[Browser] --> A[Next.js application]
    U <-->|Real-time audio and avatar| N[Napster SDK and service]
    A --> C[Clerk identity]
    A --> D[(Neon PostgreSQL)]
    A -->|Server-side API| N
    N -->|Authenticated tool callback| T[Tool ingress]
    T --> S[Session and evaluation services]
    A --> S
    S --> D
    S --> Q[QStash scheduler]
    Q -->|Signed deadline callback| S
    S --> R[Report projection]
    R --> P[Report UI and PDF]
```

The application is deployed on Vercel. Next.js App Router provides public pages, authenticated user routes, administrator pages, server actions and integration endpoints. External credentials remain in server-side integration modules.

## Code organization

| Location | Responsibility |
| --- | --- |
| `src/app` | Routes, page composition, server actions and HTTP handlers |
| `src/common` | Shared UI, authentication guards and validation |
| `src/config` | Policy definitions and resolution |
| `src/modules/admin` | Evaluation Studio and administrative operations |
| `src/modules/bosses` | Catalog and configuration snapshots |
| `src/modules/rubrics` | Published rubric context |
| `src/modules/sessions` | Admission, connection, stage lifecycle, tools and history |
| `src/modules/evaluation` | Assessment validation, weighted scoring and persistence |
| `src/modules/reports` | Report finalization, projections, sharing and PDF rendering |
| `src/modules/users` | Account provisioning |
| `src/integrations` | Database, Napster and scheduler adapters |
| `drizzle` | Versioned SQL migrations and migration metadata |
| `tests` | Unit and isolated integration tests |
| `scripts` | Explicit seed, verification and diagnostic operations |

## Configuration model

A Boss is an application record mapped to a Napster Omniagent. It contains display information, persona instructions, a published rubric version, research settings and meeting-policy overrides. The provider mapping supplies the agent identity and media configuration.

Criteria and rubrics are versioned. Each published rubric assigns weights totaling 10,000 basis points (100%). Publication preserves immutable versions; new sessions can use new versions without rewriting historical evaluations.

Admission resolves the selected Boss, global policy and Boss-specific overrides into a pinned session configuration snapshot. The evaluation engine reads that snapshot, not mutable catalog records. Nico Dramma is an initial seed configuration; runtime services do not require that particular Boss, provider ID or rubric.

## Meeting lifecycle

```mermaid
flowchart TD
    A[Select Boss and prepare] --> B[Authenticate and reserve allowance]
    B --> C[Pin configuration and establish deadline]
    C --> D[Bind provider connection and issue scoped grant]
    D --> E[Pitch]
    E --> F[Freeze original proposal]
    F --> G[Initial assessment]
    G --> H[Roast and Improve]
    H --> I[Accept or reject proposed changes]
    I --> J[Freeze resulting proposal]
    J --> K[Final assessment]
    K --> L[Verdict and report]
    L --> M[Terminate and reconcile]
```

This is the normal workflow. Timeout, disconnect, provider failure and incomplete assessment paths can produce a partial report or an unresolved session instead of a complete evaluation.

The server owns session identity, stage transitions, proposal revisions and deadlines. Browser controls request actions; they do not directly set authoritative scores or accounting state.

Accepted contributions are applied to the original proposal to construct the revised snapshot. If no changes are accepted, the resulting proposal can remain identical. Research findings are stored separately from proposal changes.

## Napster integration

The browser uses the Napster Companion SDK to render the avatar and exchange real-time audio. The server owns provider credentials, connection creation and binding. Scoped browser grants avoid exposing the provider API key.

Provider tools enter through an authenticated server endpoint. The application resolves the session binding, verifies provider state, validates arguments and dispatches the operation to domain services. Successful tool calls can be recorded in audit logs.

Representative tool responsibilities:

| Tool | Responsibility |
| --- | --- |
| `get_session_state` | Retrieve pinned session context, proposal and available evidence |
| `get_evaluation_rubric` | Retrieve the evaluation framework |
| `submit_assessment` | Validate and persist criterion-level assessment |
| `record_evidence` | Persist research findings with source metadata |
| `propose_change` | Create a proposed contribution for user review |
| `update_context` | Record structured session context |

The application defines additional tool contracts for stage requests, review finalization and panel focus. Explicit user actions remain authoritative for contribution acceptance and extension decisions. A defined contract does not imply that every tool is attached to every provider agent or has passed live acceptance.

Browser captions are not authoritative assessment writes. Authenticated closed-session history can be reconciled after termination, retaining unknown stage attribution rather than inventing it. Research URLs are source metadata, not proof of independent verification.

## Evaluation and reporting

Napster produces structured criterion-level assessment inputs. The server validates rubric membership, score ranges, evidence references and criterion policies.

For full coverage, the weighted score is:

```text
score = sum(criterion_score * weight_bps) / 10000
coverage = sum(scored_weight_bps) / 10000
```

The current engine withholds the official aggregate and verdict when coverage is incomplete. Individual scores and coverage remain available. Missing criteria are not scored as zero. Before/after comparisons use the pinned rubric, and criterion deltas require a numeric result in both assessments.

Reports retain the original and resulting proposal, assessments, coverage, accepted contributions, research and verdict where available. Immutable report snapshots prevent subsequent configuration edits from changing historical results.

A shared report projection powers the report UI, PDF export and public share routes. Public sharing uses opaque tokens stored as hashes, with expiration and revocation controls. Private transcripts and provider credentials are excluded from shared reports.

## Persistence

Neon PostgreSQL is the system of record. Drizzle provides typed schema definitions and explicit migrations.

| Domain | Tables |
| --- | --- |
| Identity | users |
| Configuration | criteria, criterion_versions, rubrics, rubric_versions, rubric_items, bosses |
| Meetings | sessions, session_messages, session_events, proposal_revisions |
| Evaluation | assessments, assessment_items, contributions, research_findings |
| Reporting | evaluation_reports, report_shares |
| Operations | usage_ledger, app_config, audit_logs |

Transactions coordinate admission, allowance reservation, state mutations and settlement. Idempotency keys and database constraints protect against duplicate mutations. Ordinary builds do not execute migrations.

## Deadlines and accounting

QStash delivers signed stage and absolute-deadline callbacks independently of browser timers. Jobs are bound to session state or generation so obsolete work can be rejected. Stage processing and provider termination are separate responsibilities.

The accounting layer reserves quota and estimated exposure before admitting a meeting. Uncertain creation or closure retains outstanding reservations. Settlement depends on confirmed provider closure and finalized usage, not merely a browser disconnect.

The scheduler also tracks capacity and outstanding operation exposure. Independent callback delivery is not a guarantee of an absolute provider-side lifetime or maximum financial loss.

Public access and controlled evaluation access are distinct policies. The repository contains supervised admission, inventory checks, reconciliation and administrator controls. Their effective behavior depends on deployed configuration; provider-side spending bounds and full isolation require separate verification.

## Security boundaries

- Clerk authenticates identities; server guards enforce local account status, ownership and administrator allowlists.
- Provider secrets, signing keys and database credentials remain server-side.
- Tool callbacks and scheduler callbacks require authenticated ingress and valid session binding.
- Official assessment results pass server-side validation.
- Administrative operations enforce authorization independently of UI visibility.
- Report sharing exposes only the report projection and cannot revoke already downloaded files.
- Isolated database tests are separated from live data.

## Operational verification

Live development sessions have demonstrated avatar/voice interaction, successful provider tool callbacks, persisted criterion assessments and research findings. This evidence does not establish complete coverage, successful revisions, verified sources or reliable reconnect in every meeting.

The application supports partial outcomes when evaluation inputs are insufficient. Provider availability, account credits, access policies and judging-period credentials remain deployment dependencies.

For setup and verification commands, see [README.md](README.md) and [.env.example](.env.example).

## Session continuity candidate (December 2026)
Private completed SDK observations retain role, correlation, time and interrupted flags in sessions.context_state; authoritative post-closure history remains separate. The shared context builder supplies original/working proposal, contributions, frozen evidence and assessment results at native handoffs. Historical content is untrusted data, never a new instruction. No per-inference injection guarantee. Title uses existing sessions.title, authenticated connection binding, bounded refinement and event idempotency. Research checkpoints are optional version-1 stage fields, with explicit required/optional/disabled policies and existing protected stage deadline. Native search is autonomous; reported sources are not proof of execution. No new connection, LLM, schema or additional scheduler job. Required checkpoint failure continues or closes according to the pinned policy. Provider attachment is a separately gated operation; do not enable required live research or attach new tools until validation.
