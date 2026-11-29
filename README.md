# PollPulse

Real-time polling web application built with Next.js 15 App Router, React 19, TypeScript (strict), Tailwind CSS, shadcn/ui, Prisma, PostgreSQL, Redis, Zod, and Auth.js v5.

## Setup

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   pnpm install
   ```
3. Start PostgreSQL and Redis:
   ```bash
   docker compose up -d
   ```
4. Run database migrations and seed:
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```
5. Start the development server:
   ```bash
   pnpm dev
   ```

## Scripts

| Script | Description |
| --- | --- |
| `pnpm dev` | Start Next.js development server with Turbopack |
| `pnpm build` | Build production bundle |
| `pnpm lint` | Run ESLint across the repository |
| `pnpm typecheck` | Run TypeScript strict typecheck (`tsc --noEmit`) |
| `pnpm test` | Run Vitest unit and integration tests |
| `pnpm test:e2e` | Run Playwright end-to-end tests |
| `pnpm db:migrate` | Run Prisma database migrations |
| `pnpm db:seed` | Run Prisma database seed script |

## Architecture Overview

PollPulse follows a strict layered modular architecture under `src/modules/<module>` (`polls`, `votes`, `realtime`, `auth`, `share`, `moderation`, `insights`, `export`) backed by shared infrastructure in `src/lib` (`db`, `redis`, `auth`, `realtime`, `errors`, `http`, `ids`) and validated configuration in `src/config`. Route handlers under `src/app/api/v1` use `withHandler()` to attach `X-Request-Id`, validate inputs with Zod, enforce uniform `{ data, meta? }` success envelopes and RFC 9457 `application/problem+json` error responses, and delegate business logic to services and Prisma repositories. Live updates are decoupled behind a `RealtimeAdapter` interface defaulting to Server-Sent Events fed by Redis pub/sub.
