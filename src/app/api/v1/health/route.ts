import { db } from "@/lib/db";
import { withHandler } from "@/lib/http";
import { redisStore } from "@/lib/redis";

export const GET = withHandler(async () => {
  let dbHealthy = false;
  let redisHealthy = false;

  try {
    await db.$queryRaw`SELECT 1`;
    dbHealthy = true;
  } catch {
    dbHealthy = false;
  }

  try {
    const pong = await redisStore.ping();
    redisHealthy = pong === "PONG";
  } catch {
    redisHealthy = false;
  }

  const healthy = dbHealthy && redisHealthy;

  return {
    status: healthy ? 200 : 503,
    data: {
      status: healthy ? "ok" : "degraded",
      db: dbHealthy,
      redis: redisHealthy,
      time: new Date().toISOString(),
    },
  };
});
