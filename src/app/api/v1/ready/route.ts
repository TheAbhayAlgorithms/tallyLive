import { db } from "@/lib/db";
import { withHandler } from "@/lib/http";
import { metrics } from "@/lib/metrics";
import { redisStore } from "@/lib/redis";

interface MigrationRow {
  count: number;
}

export const GET = withHandler(async () => {
  let dbHealthy = false;
  let redisHealthy = false;
  let migrationsApplied = false;
  let appliedMigrationsCount = 0;

  try {
    await db.$queryRaw`SELECT 1`;
    dbHealthy = true;

    const rows = await db.$queryRaw<MigrationRow[]>`
      SELECT COUNT(*)::int AS count
      FROM "_prisma_migrations"
      WHERE "finished_at" IS NOT NULL
    `;
    appliedMigrationsCount = rows[0]?.count ?? 0;
    migrationsApplied = appliedMigrationsCount > 0;
  } catch {
    dbHealthy = false;
    migrationsApplied = false;
  }

  try {
    const pong = await redisStore.ping();
    redisHealthy = pong === "PONG";
  } catch {
    redisHealthy = false;
  }

  const ready = dbHealthy && redisHealthy && migrationsApplied;

  return {
    status: ready ? 200 : 503,
    data: {
      status: ready ? "ready" : "not_ready",
      db: dbHealthy,
      redis: redisHealthy,
      migrationsApplied,
      appliedMigrationsCount,
      metrics: metrics.snapshot(),
      time: new Date().toISOString(),
    },
  };
});
