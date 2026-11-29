import { db } from "@/lib/db";
import { ok, withApiHandler } from "@/lib/http";
import { redis } from "@/lib/redis";

export const GET = withApiHandler(async (_req, { ctx }) => {
  let database: "up" | "down" = "down";
  let redisStatus: "up" | "down" = "down";

  try {
    await db.$queryRaw`SELECT 1`;
    database = "up";
  } catch {
    database = "down";
  }

  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const pong = await redis.ping();
    redisStatus = pong === "PONG" ? "up" : "down";
  } catch {
    redisStatus = "down";
  }

  const healthy = database === "up" && redisStatus === "up";

  return ok(
    {
      status: healthy ? "ok" : "degraded",
      database,
      redis: redisStatus,
      timestamp: new Date().toISOString(),
    },
    {
      status: healthy ? 200 : 503,
      requestId: ctx.requestId,
    },
  );
});
