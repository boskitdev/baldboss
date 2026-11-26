# Foundation architecture

Next.js App Router separates public, protected UserCP and administrator layouts. Clerk establishes identity; server-side provisioning maintains local account state and ledger. Admin role is synchronized solely from the server allowlist. Database access and provider REST remain server-only.

Neon PostgreSQL holds domain-owned Drizzle tables; the HTTP client handles reads, and a serverless Pool handles interactive transactions. Migration and seed commands are explicit, never startup hooks. Seed uses a single atomic PostgreSQL block and does not overwrite existing administrator configuration. Live admission remains disabled. Product Idea criteria are data-driven seed defaults; no provider agent ID is fabricated.

Published criterion/rubric versions and published rubric items are protected by database triggers; rubric publication requires exactly 10,000 basis points and published criteria. Ledger entries are append-only. Composite references enforce scope. Preview database access fails closed without a dedicated isolated branch marker. Explicit database tests are separate from ordinary deployment builds.

Napster integration separates documented REST inspection/termination from the browser SDK 2.x token callback, normalized events and validated application tool contracts. No live-admission endpoint exists. A browser event or tool callback is not an authority to mutate application state. Provider closure requires authenticated session status and finalized cost; independent hard lifetime enforcement and paid exposure remain release gates. Context is loaded from published rubric versions; no fixed DVF criteria in adapter. Source URLs are unverified until independently validated.
