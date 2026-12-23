# PollPulse (`tallyLive`)

Real-time polling web application built with Next.js 15, React 19, TypeScript, Prisma, PostgreSQL, Redis, and Auth.js v5.

## Key Features

- **Real-Time Polling**: Live poll updates supporting `sse`, `supabase`, or `pusher` realtime drivers.
- **Embeddable Widget**: Bundled embed script (`pnpm build:embed` -> `public/embed.js`).
- **QR Code Sharing & Drag-and-Drop**: Built-in `qrcode` generation and `@dnd-kit` poll option ordering.
- **Security & Rate Limiting**: Redis-backed rate limiting (`ioredis`), optional Turnstile verification, and signed voter cookies (`VOTER_COOKIE_SECRET`).

## Tech Stack

- **Framework**: Next.js 15.2 (App Router), React 19, TypeScript 5.7, Tailwind CSS v4
- **Database & Cache**: PostgreSQL, Prisma 6, Redis (`ioredis`)
- **Auth & API**: Auth.js v5 (`next-auth`), Zod v3, `@asteasolutions/zod-to-openapi`, Pino
- **Testing**: Vitest, Testing Library, Playwright, `@axe-core/playwright`

## Prerequisites

- Node.js 20+ and `pnpm`
- Docker (for PostgreSQL and Redis via `docker-compose.yml`)

## Installation & Running

```bash
git clone https://github.com/TheAbhayAlgorithms/tallyLive.git
cd tallyLive
cp .env.example .env
pnpm install
docker compose up -d
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Available scripts in `package.json`:

- `pnpm dev` — Start development server (`next dev --turbopack`)
- `pnpm build` — Generate Prisma client, build `public/embed.js`, and build Next.js
- `pnpm build:embed` — Bundle embeddable widget (`src/embed/embed.ts`)
- `pnpm start` — Start production server
- `pnpm lint` / `pnpm typecheck` / `pnpm format:check` — Quality checks
- `pnpm test` / `pnpm test:e2e` — Vitest unit/integration tests and Playwright E2E tests
- `pnpm db:generate` / `pnpm db:push` / `pnpm db:migrate` / `pnpm db:seed` — Prisma commands

## Environment Variables

See `.env.example` (`DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `VOTER_COOKIE_SECRET`, `VOTER_COOKIE_SECRET_PREVIOUS`, `APP_URL`, `REALTIME_DRIVER`, `RATE_LIMIT_ENABLED`, `TRUSTED_PROXY_COUNT`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `MIN_FORM_SUBMIT_MS`, plus optional `CRON_SECRET`).

## Tests

```bash
pnpm test
pnpm test:e2e
```

## Folder Structure

```text
.
├── docs/               # Project documentation
├── prisma/             # Prisma schema and seed
├── public/             # Static assets and compiled embed.js
├── scripts/            # Utility scripts
├── src/                # Next.js app, API routes, and embed source
├── tests/              # Vitest unit & integration tests
├── docker-compose.yml  # Local PostgreSQL & Redis services
└── .env.example        # Environment variable template
```

## Contributing

1. Fork the repository and create a feature branch.
2. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` before opening a pull request.
