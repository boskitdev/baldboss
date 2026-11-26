# BaldBoss

Get roasted before you get funded.

## Development

Use Node.js 22+. Configure server-only environment variables according to `.env.example`. Never commit secrets or internal development documents.

```sh
npm install
npm run dev
npm run typecheck
npm test
npm run build
```

## Database

Select an isolated database branch first. Set DATABASE_URL and, for migration/seed, DATABASE_URL_UNPOOLED where available. Confirm the target before running explicit commands.

```sh
npm run db:generate
npm run db:check
npm run db:migrate
npm run db:verify
npm run db:seed
npm run db:seed
```

Commit generated SQL and metadata. Do not run migration or seed during application startup or normal Vercel builds. Seed creates the disabled global configuration and a replaceable Product Idea rubric with ten equal-weight criteria. Existing configuration is preserved; no fake Boss or meeting is seeded. Administrator access is determined by the server-only ADMIN_USER_IDS allowlist. Public live meetings remain disabled.

See ARCHITECTURE.md for the application boundaries.
