# BaldBoss

**Get roasted before you get funded.**

BaldBoss is an AI-powered pitch evaluation platform built with the Napster API. Present an idea to a virtual Boss, defend your assumptions, refine your proposal, and leave with a structured evaluation report.

[Live application](https://baldboss-boskit.vercel.app/) · [Architecture](ARCHITECTURE.md) · [AI disclosure](AI_DISCLOSURE.md)

## Why BaldBoss?

Useful feedback is not always agreeable feedback. BaldBoss brings the pressure of a review meeting to founders and anyone developing a product or business concept, combining real-time avatar and voice interaction with configurable evaluation criteria.

## How it works

| Stage | Experience |
| --- | --- |
| **The Pitch** | Present an idea, answer clarifying questions and receive an initial evaluation. |
| **Roast & Improve** | Challenge assumptions, explore evidence and explicitly accept or reject proposed changes. |
| **The Verdict** | Reassess the resulting proposal against the same rubric and review the outcome. |

Evaluation is based on versioned criteria and weighted rubrics rather than an arbitrary overall rating from a chatbot. Incomplete assessments retain their coverage and available criterion scores; missing information is not silently converted to zero.

## Product features

- **Live meetings:** Napster-powered conversational avatar, microphone controls, captions and stage-aware evaluation.
- **Evaluation Studio:** Create and version criteria, configure weighted rubrics, assign agent personas and meeting policies, and manage the Boss catalog.
- **My Office:** Review account allowance, meeting history, transcripts and evaluation reports.
- **Reports:** Compare proposals and criterion results, inspect research and accepted contributions, export PDFs and create revocable report-only share links.
- **Administration:** Manage users, sessions, quota, usage ledger, budget and audit records.

Nico Dramma is the initial Boss configuration, not a dependency of the evaluation engine. Additional Bosses and evaluation frameworks can be configured without changing application source code.

## Napster integration

Napster supplies the conversational avatar, real-time voice interaction and agent tool execution. BaldBoss supplies the meeting lifecycle, rubric context, validated assessment persistence, deterministic scoring, proposal revisions and reporting.

Live development sessions have demonstrated voice interaction, successful assessment tool calls and persisted research findings. Full assessment coverage, successful proposal revision and reliable completion are not guaranteed for every meeting. Live availability depends on the configured access policy and provider credentials.

## Technology

| Layer | Technology |
| --- | --- |
| Application | Next.js 16, React 19, TypeScript |
| UI | Tailwind CSS 4, Lucide |
| Identity | Clerk |
| Persistence | Neon PostgreSQL, Drizzle ORM |
| Conversational AI | Napster Companion SDK 2.0 |
| Background deadlines | Upstash QStash |
| Reports | React PDF |
| Hosting | Vercel |
| Testing | Vitest |

## Local development

Prerequisites: Node.js 22+, npm, a Neon database, and a Clerk application. Napster and QStash credentials are required for live integration.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Populate the environment file before starting the app. See [environment configuration](.env.example) for the supported names. Keep provider keys, database credentials, signing keys and administrator identifiers on the server.

For a newly provisioned database, explicitly configure the migration environment and verify the target before running:

```sh
npm run db:check
npm run db:migrate
npm run db:verify
npm run db:seed
```

Seed operations preserve existing configuration. Configure a valid Napster agent and published rubric through Evaluation Studio. Administrator access uses the server-side Clerk identity allowlist.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run db:verify:source
npm run check:exposure
npm run build
```

Run database integration tests against a dedicated isolated Neon branch, not the live application database. See the architecture and environment configuration for isolation requirements.

## Deployment

Deploy with Vercel using the configured environment variables. Ordinary builds do not apply database migrations. Configure authenticated provider callbacks, signed deadline delivery, and the intended live admission policy before enabling billable meetings. Verify provider closure and reconcile usage independently of browser state.

The deployed application may restrict live meetings to authorized accounts. Provider availability, credits and access during evaluation depend on the deployment configuration.

## Project disclosure

BaldBoss was developed for the Napster API Ignite Hackathon with extensive AI-assisted development. See [AI disclosure](AI_DISCLOSURE.md).

No open-source license grant is implied by this repository. See the application's privacy and terms pages for user-facing disclosures.
