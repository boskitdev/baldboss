# BaldBoss

**Get roasted before you get funded.**

Good ideas deserve more than a polite nod.

BaldBoss is an AI-powered evaluation platform for founders, entrepreneurs, and product builders who want to put their ideas to the test. Instead of typing into another chatbot, you step into a virtual boardroom, pitch your idea to an AI executive, defend your assumptions, and work through the weaknesses in your proposal.

Built with the Napster API, BaldBoss brings real-time voice conversations and expressive AI avatars together with a structured, configurable evaluation engine. The goal isn't to tell you what you want to hear. It's to help you ask better questions before committing time, money, and resources to an idea.

[Enter the Boardroom](https://baldboss.vercel.app/boardroom) · [Live Demo](https://baldboss.vercel.app) · [System Architecture](ARCHITECTURE.md)

## Choose Your Perspective

Every idea deserves a different perspective. In BaldBoss, a Boss is a configurable virtual executive with a personality, area of expertise, evaluation rubric, and meeting policy.

You might approach the same idea from the perspective of customer demand, financial viability, technical feasibility, or execution strategy. Each Boss brings a different lens to the discussion.

The Boardroom is driven by published configurations rather than a fixed set of characters. New Bosses and evaluation frameworks can be created through the Evaluation Studio without changing application source code, using valid Napster agent mappings.

## From Pitch to Verdict

A BaldBoss meeting is built around three conversational stages, with two assessment steps in between. The entire review takes place within one live meeting.

### 1. The Pitch

Present your idea in your own words. Your Boss asks questions, challenges unclear assumptions, and gathers the context needed to understand your proposal.

BaldBoss can automatically name the meeting based on the idea being discussed. Once the pitch is captured, an initial assessment establishes a baseline against the selected rubric.

### 2. Roast & Improve

This is where the conversation becomes a working session. Your Boss identifies weaknesses, challenges your decisions, and suggests practical improvements based on the discussion and initial assessment.

When research is enabled, the agent can search for relevant external information and bring findings into the review. Proposed changes can be accepted or rejected, keeping you in control of the direction of your idea.

### 3. The Verdict

The revised proposal is assessed against the same rubric, making it possible to compare the original idea with the outcome of the discussion. Your Boss explains the result, highlights unresolved risks, and recommends next steps.

The goal is not necessarily a higher score. Discovering a weak assumption or an expensive mistake early can be just as valuable.

## Beyond the Meeting

Meetings become part of your personal workspace, **My Office**. Revisit previous conversations, review transcripts, and explore the evaluation reports generated from your sessions.

Reports bring together the original and revised proposals, criterion-level assessments, score comparisons, research findings, and accepted contributions where available. You can export reports as PDFs and create revocable share links for eligible reports without exposing private conversation transcripts.

## Evaluation Studio

BaldBoss is designed to support more than one evaluation framework. Rather than embedding a fixed startup scoring model in the application, the Evaluation Studio lets administrators define how different ideas should be evaluated.

Administrators can:

- Create and version evaluation criteria, including scoring guidance, context requirements, and research instructions.
- Build weighted rubrics and publish evaluation frameworks.
- Manage the Boss Registry, including personas, specializations, provider mappings, and assigned rubrics.
- Customize stage behavior, meeting duration, research policies, and available optional actions.
- Manage users, meeting allowances, usage, budgets, and operational records through BaldBoss HQ.

Published configurations are pinned when a meeting begins, so subsequent changes do not rewrite historical evaluations. The five-stage lifecycle and server-side validation remain application-controlled.

## Powered by Napster

Napster provides the live conversational experience: AI avatars, real-time voice interaction, agent instructions, native research capabilities, and tool calling.

BaldBoss connects that experience to its own session orchestration and evaluation engine. Through authenticated provider tool calls, an agent can retrieve session context and rubric guidance, record research findings, propose changes, name a meeting, and submit structured assessments.

The application preserves accumulated conversation context and makes it available at stage transitions, validates assessment inputs, calculates weighted scores, and generates report snapshots. Missing evidence is not automatically treated as a zero score, and proposed plans are kept distinct from completed work.

Research availability, speech recognition, and conversation quality depend on the live provider. Meetings may produce partial evaluations when evidence is insufficient or a session ends early. Reported research sources are not independently verified by default.

## Technology Stack

| Layer | Technology |
| --- | --- |
| Web application | Next.js 16, React 19, TypeScript |
| User interface | Tailwind CSS 4, Lucide |
| Conversational AI | Napster Companion SDK 2.0 and REST API |
| Authentication | Clerk |
| Database | Neon PostgreSQL, Drizzle ORM |
| Scheduled deadlines | Upstash QStash |
| PDF reports | React PDF |
| Deployment | Vercel |
| Testing | Vitest |

For a closer look at the application structure, session lifecycle, and integration boundaries, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Getting Started

For the hosted experience, visit [baldboss.vercel.app](https://baldboss.vercel.app), sign in, and choose a Boss from the Boardroom. Live meetings are subject to available allowance, capacity, and provider availability.

### Local development

You'll need Node.js 22 or later, npm, a Neon PostgreSQL database, and a Clerk application. Live meetings also require Napster and QStash credentials and correctly configured authenticated callbacks.

```bash
npm ci
cp .env.example .env.local
```

Fill in the required environment variables using [.env.example](.env.example) as a reference. Keep server credentials and administrator identifiers out of client code and version control.

For a new database, configure the migration and seed environment and verify the target before running:

```bash
npm run db:check
npm run db:migrate
npm run db:verify
npm run db:seed
```

Start the development server:

```bash
npm run dev
```

Configure published rubrics and valid Napster agent mappings through the Evaluation Studio. Administrator access is controlled by a server-side Clerk identity allowlist.

### Development checks

```bash
npm run typecheck
npm test
npm run db:verify:source
npm run lint
npm run build
```

Use a dedicated, isolated database branch for integration testing. Never run test fixtures, seed operations, or migrations against a live database without verifying the target and intended operation. Follow the existing live deployment and admission policies when configuring hosted meetings.

## About the Project

BaldBoss was created for the Napster API Ignite Hackathon. It explores how conversational AI can become an active sparring partner rather than a passive assistant, combining the human feel of a live discussion with the structure of a repeatable evaluation process.

The project was developed with extensive AI assistance across architecture, implementation, debugging, testing, and documentation. See [AI_DISCLOSURE.md](AI_DISCLOSURE.md) for the development disclosure.

## License

BaldBoss's original application source code is available under the [MIT License](LICENSE). Third-party dependencies, services, avatars, and other externally licensed assets remain subject to their respective licenses and terms. The MIT license does not grant access to the hosted service or third-party API credentials.

---

**Bring an idea. Expect pushback. Build something stronger.**
