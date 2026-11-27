# BaldBoss architecture

Next.js App Router separates public routes, authenticated UserCP and administrator pages. Clerk provides identity; the server checks local account status and trusted administrator allowlist. Neon PostgreSQL and Drizzle store configuration and meeting data. Transactions lock the budget row, user and session for accounting. SQL migrations and seed are explicit; ordinary builds do not migrate.

## Configuration and evaluation

A Boss points to an actual Napster agent and published rubric version. Admission pins the Boss revision, rubric, policy and rate assumptions. Published rubric items total 10,000 basis points. The server validates individual results, computes weighted scores only with full coverage, compares compatible assessments and freezes accepted changes into a revised proposal. Incomplete results retain missing coverage and no invented score. Report snapshots are immutable and report-only; PDF and public share use the same allowlisted projection. Private transcript is not part of that projection.

## Provider boundaries

The server owns the Napster key and connection binding. Browser SDK receives a scoped grant once and renders media/partial captions. Browser events are not trusted official assessment writes. Explicit tool ingress authenticates provider requests, validates session tags against authenticated provider state, and validates tool arguments and scope. Provider connection creation is not retried blindly. The final history adapter only reconciles authenticated closed-session history and retains unknown stage attribution as such.

The QStash callback verifies signature, body and destination; separate stage watchdog and absolute deadline jobs are bound to the session generation. Stage work uses server deadlines, frozen proposal candidates and persisted assessment state. If no usable assessment arrives, the report remains partial. The deadline worker attempts termination and verifies closure before accounting. Retries do not guarantee a hard provider-side lifetime. Unsupported reconnect falls back to recovery/termination of the existing meeting, never a second connection.

## Security and deployment

Preview writes require an isolated branch marker. Quota uses append-only ledger entries, idempotency keys and materialized counters. Uncertain creation/closure retains reservation. Provider tools cannot grant quota or change account roles. Share links use random tokens stored only as hashes; revocation cannot recall downloaded files. Public live access remains disabled; real provider media, callbacks, isolation, billing, scheduler delivery and judging-period access are pending acceptance. Never expose internal planning documents or credentials.

Scheduler capacity is maintained in the existing locked app_config usage policy (no new tables), distinguishing unallocated capacity, observed delivery attempts, and outstanding operation exposure. The application ceiling remains 500; no automatic daily reset until the account-specific reset boundary and external usage are verified. Live provider workloads are restricted to production to avoid independent preview allocations against the shared QStash account. Stage publishes occur after transition commit; the independent absolute deadline remains the fallback if a stage publish fails. Uncertain publish results are not retried blindly. Administrator reconciliation checks authenticated provider logs and requests cancellation of obsolete jobs; only terminal evidence releases unconsumed exposure.

Provider documentation dated 2026-10-30 describes credit-exhaustion shutdown and rejection of new sessions; neither this statement nor SDK inactivity handling establishes an account-specific maximum spend. The supervised test policy requires independent billing confirmation or explicit owner approval of residual risk; public admission remains a separate closed gate.
