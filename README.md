# BaldBoss

Get roasted before you get funded.

BaldBoss is a configuration-driven AI pitch-evaluation application. The intended meeting runs through Pitch, Roast & Improve, and Verdict with a selected Napster Omniagent. The backend pins a published rubric, computes scores deterministically, and stores private meeting results.

## Current release candidate

The deployed application supports authenticated user history, administrator configuration, evaluation persistence, report export, and explicit report sharing. The evaluation workflow is tested with isolated Neon fixtures. **Real Napster voice, native research, explicit tool invocation and final billing have not yet passed end-to-end acceptance. Signed external QStash delivery has been demonstrated on non-billable probes. Public live admission is disabled.** Do not present fixture data as a genuine live evaluation.

## Development

Use Node.js 22+, configure server-only names from `.env.example`, and never commit credentials.

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
```

Use an isolated Neon branch for integration tests, with `BALDBOSS_PREVIEW_ISOLATED=1` and `BALDBOSS_RUN_DB_TESTS=1` in an explicit Vercel preview test build. Database migrations and seed are explicit operations, never part of ordinary deploys. Confirm the database target before running:

```sh
npm run db:generate
npm run db:check
npm run db:migrate
npm run db:verify
npm run db:seed
```

Seed preserves existing configuration. Do not create fake Bosses or meetings in production. Administrators are provisioned from server-only `ADMIN_USER_IDS`.

## Controlled integration

Napster credentials, callback secrets, QStash signing keys, and the independently verified worst-case reservation policy are server-only. Configure the selected Boss using its actual Omniagent identity and published rubric. Configure authenticated callbacks and independently verify delayed delivery before any billable connection. The provider hard spending boundary is unverified. Owner-authorized supervised testing is a separate policy with exact identity and Boss binding, a 60-second smoke admission (45-second ordinary stop), a USD 30 cumulative application reserve ceiling, inventory checks and verified closure. Public live admission remains closed. Setting environment variables alone never enables a test. Do not purchase credits or activate public admission in CI.

See [Architecture](ARCHITECTURE.md), [AI disclosure](AI_DISCLOSURE.md), and the application privacy and terms disclosures. A license and final release eligibility are pending owner review; no open-source license grant is implied by this README.

For judging access, confirm provider credential and credit validity through the judging period. A recording is not a substitute for an available runnable demo. Do not publish or submit until the owner approves the license, disclosure and actual live acceptance.
