# Foundation architecture

Next.js App Router separates public, protected UserCP and administrator layouts. Clerk establishes identity; server-side provisioning maintains local account state and ledger. Admin role is synchronized solely from the server allowlist. Database access and provider REST remain server-only.

Neon PostgreSQL holds domain-owned Drizzle tables; the HTTP client handles reads, and a serverless Pool handles interactive transactions. Migration and seed commands are explicit, never startup hooks. Seed uses a single atomic PostgreSQL block and does not overwrite existing administrator configuration. Live admission remains disabled. Product Idea criteria are data-driven seed defaults; no provider agent ID is fabricated.
