# BaldBoss

Get roasted before you get funded.

An interactive idea evaluation application. The current development foundation provides a landing page, Clerk sign-in/sign-up routes, protected dashboard and admin entry points, and a health endpoint. Live meetings remain disabled.

## Development

Use Node.js 22 or later. Configure the Clerk keys from `.env.example` before running the application.

```sh
npm install
npm run dev
npm run typecheck
npm test
npm run build
```

Deploy using the Next.js framework preset on Vercel. Admin entry is restricted to server-configured Clerk user IDs. Database provisioning and migrations are not yet enabled.
