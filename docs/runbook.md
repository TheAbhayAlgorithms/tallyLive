# PollPulse Deployment & Incident Runbook

## Deployment Targets

### 1. Vercel (Recommended Managed Deployment)
- `package.json` runs `prisma generate && pnpm build:embed && next build` during `pnpm build`, and `postinstall` ensures `@prisma/client` is generated on fresh installs.
- `vercel.json` schedules `/api/internal/sweep` daily (`0 0 * * *`) to stay compatible with Vercel Hobby (free) accounts; on Vercel Pro or with an external scheduler, you can increase it to `*/5 * * * *`.
- `src/config/env.ts` automatically falls back to `https://$VERCEL_URL` when `APP_URL` is omitted on preview/production deployments, and uses build-phase placeholders only during `next build` (`NEXT_PHASE=phase-production-build`).

Required Vercel Environment Variables:
- `DATABASE_URL` (Postgres connection string)
- `REDIS_URL` (Upstash/Redis connection string)
- `AUTH_SECRET` (minimum 16 chars)
- `VOTER_COOKIE_SECRET` (minimum 16 chars)
- `APP_URL` (optional on Vercel; falls back to `VERCEL_URL`)
- Optional feature flags: `FEATURE_ROUNDS`, `FEATURE_EMBEDS`, `FEATURE_STRICT_VOTING` (`"true"` / `"false"`)

### 2. Docker Standalone
Build and run the multi-stage non-root image:
```bash
docker build -t pollpulse:latest .
docker run -p 3000:3000 --env-file .env pollpulse:latest
```
The container runs as non-root user `nextjs` (`uid 1001`) and includes a `HEALTHCHECK` against `/api/v1/ready`.

## Launch Checklist
- [ ] Run `pnpm prisma migrate deploy` against production Postgres.
- [ ] Verify `GET /api/v1/ready` returns `200` with `migrationsApplied: true`.
- [ ] Confirm `AUTH_SECRET` and `VOTER_COOKIE_SECRET` are unique production secrets (>= 16 chars).
- [ ] Verify `/embed.js` is served with `200 OK` and `Access-Control-Allow-Origin: *`.
- [ ] Confirm Vercel Cron or external scheduler hits `/api/internal/sweep` every 5 minutes.
- [ ] Run smoke check: create poll, cast vote, verify live SSE update, close poll.

## Rollback Runbook

1. **Application Regression (Vercel)**:
   - Open Vercel Dashboard -> Deployments -> select previous healthy deployment -> **Instant Rollback**.
   - Alternatively via CLI: `vercel rollback <deployment-url>`.
2. **Application Regression (Docker)**:
   - Re-tag and deploy previous known-good image digest (`docker pull pollpulse:<previous-tag>`).
3. **Database Migration Rollback**:
   - Prefer forward-fix migrations when possible to avoid data loss.
   - If a migration must be reverted: take a snapshot first (`pg_dump`), mark or revert the schema change, and verify `/api/v1/ready` reports `migrationsApplied: true`.
4. **Feature Flag Mitigation (No Redeploy)**:
   - Disable risky subsystems via env flags:
     - `FEATURE_ROUNDS=false`
     - `FEATURE_EMBEDS=false`
     - `FEATURE_STRICT_VOTING=false`
     - `RATE_LIMIT_ENABLED=false` (emergency fallback if Redis rate-limiting malfunctions)
