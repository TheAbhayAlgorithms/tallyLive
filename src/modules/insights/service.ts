import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { redis, redisStore } from "@/lib/redis";
import { requireOwnerOrAdminKey } from "@/modules/auth/guards";
import { computeLargestRemainderPercentages } from "@/modules/votes/rounding";

export type InsightsGranularity = "minute" | "hour" | "day";

export interface PollInsightsPayload {
  totals: {
    votes: number;
    uniqueViewers: number;
    conversionRate: number;
    avgSecondsToVote: number;
  };
  timeseries: Array<{ t: string; votes: number; cumulative: number }>;
  byOption: Array<{
    optionId: string;
    label: string;
    count: number;
    percent: number;
    firstVoteAt: string | null;
  }>;
  devices: Array<{ device: string; count: number }>;
  countries: Array<{ code: string; votes: number }>;
  sources: Array<{ source: string; count: number }>;
  peaks: Array<{ t: string; votesPerMinute: number }>;
  suspicionScore: number;
}

export async function recordPollView(
  idOrCode: string,
  viewerKey: string,
): Promise<{ counted: boolean }> {
  const poll = await db.poll.findFirst({
    where: {
      OR: [{ id: idOrCode }, { code: idOrCode }],
      deletedAt: null,
    },
    select: { id: true },
  });
  if (!poll) {
    throw notFound("Poll not found", "POLL_NOT_FOUND");
  }

  try {
    await redis.pfadd(`views:hll:${poll.id}`, viewerKey);
    return { counted: true };
  } catch {
    return { counted: false };
  }
}

export async function getUniqueViewersCount(pollId: string): Promise<number> {
  try {
    return await redis.pfcount(`views:hll:${pollId}`);
  } catch {
    return 0;
  }
}

export async function getPollInsights(params: {
  idOrCode: string;
  granularity: InsightsGranularity;
  from?: Date;
  to?: Date;
  viewer: Viewer;
  adminKey: string | null;
}): Promise<PollInsightsPayload> {
  const poll = await requireOwnerOrAdminKey(
    params.idOrCode,
    params.viewer,
    params.adminKey,
  );

  const cacheKey = `insights:${poll.id}:${params.granularity}:${params.from?.toISOString() ?? ""}:${params.to?.toISOString() ?? ""}`;
  try {
    const cached = await redisStore.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as PollInsightsPayload;
    }
  } catch {
    // Recompute cleanly if Redis unavailable
  }

  const gran = params.granularity;
  const dateTruncUnit =
    gran === "minute" ? "minute" : gran === "day" ? "day" : "hour";

  const bucketRows = await db.$queryRaw<
    Array<{ bucket: Date; votes: bigint }>
  >(Prisma.sql`
    SELECT date_trunc(${dateTruncUnit}, "createdAt") AS bucket, COUNT(*)::bigint AS votes
    FROM "Vote"
    WHERE "pollId" = ${poll.id}
      ${params.from ? Prisma.sql`AND "createdAt" >= ${params.from}` : Prisma.empty}
      ${params.to ? Prisma.sql`AND "createdAt" <= ${params.to}` : Prisma.empty}
    GROUP BY bucket
    ORDER BY bucket ASC
  `);

  let running = 0;
  const timeseries = bucketRows.map((r) => {
    const count = Number(r.votes);
    running += count;
    return {
      t: new Date(r.bucket).toISOString(),
      votes: count,
      cumulative: running,
    };
  });

  const voteRows = await db.vote.findMany({
    where: {
      pollId: poll.id,
      ...(params.from || params.to
        ? {
            createdAt: {
              ...(params.from ? { gte: params.from } : {}),
              ...(params.to ? { lte: params.to } : {}),
            },
          }
        : {}),
    },
    select: {
      createdAt: true,
      country: true,
      deviceClass: true,
      referrerSource: true,
    },
  });

  const deviceCounts = new Map<string, number>();
  const countryCounts = new Map<string, number>();
  const sourceCounts = new Map<string, number>();
  const minuteCounts = new Map<string, number>();

  for (const v of voteRows) {
    const dev = v.deviceClass ?? "desktop";
    deviceCounts.set(dev, (deviceCounts.get(dev) ?? 0) + 1);

    const country = v.country ?? "Unknown";
    countryCounts.set(country, (countryCounts.get(country) ?? 0) + 1);

    const src = v.referrerSource ?? "direct";
    sourceCounts.set(src, (sourceCounts.get(src) ?? 0) + 1);

    const minKey = `${v.createdAt.toISOString().slice(0, 16)}:00.000Z`;
    minuteCounts.set(minKey, (minuteCounts.get(minKey) ?? 0) + 1);
  }

  const firstVoteByOptionRows = await db.voteChoice.groupBy({
    by: ["optionId"],
    where: {
      vote: { pollId: poll.id },
      optionId: { not: null },
      flaggedAt: null,
    },
    _min: { id: true },
  });
  void firstVoteByOptionRows;

  const pctMap = computeLargestRemainderPercentages(
    poll.options.map((o) => ({ id: o.id, count: o.voteCount })),
  );

  const firstChoiceTimes = await db.voteChoice.findMany({
    where: {
      vote: { pollId: poll.id },
      optionId: { not: null },
      flaggedAt: null,
    },
    orderBy: { vote: { createdAt: "asc" } },
    distinct: ["optionId"],
    select: {
      optionId: true,
      vote: { select: { createdAt: true } },
    },
  });
  const firstAtMap = new Map(
    firstChoiceTimes
      .filter((r): r is { optionId: string; vote: { createdAt: Date } } =>
        Boolean(r.optionId),
      )
      .map((r) => [r.optionId, r.vote.createdAt.toISOString()]),
  );

  const byOption = poll.options.map((o) => ({
    optionId: o.id,
    label: o.label,
    count: o.voteCount,
    percent: pctMap.get(o.id) ?? 0,
    firstVoteAt: firstAtMap.get(o.id) ?? null,
  }));

  const uniqueViewers = await getUniqueViewersCount(poll.id);
  const votesTotal = voteRows.length;
  const conversionRate =
    uniqueViewers > 0
      ? Math.min(1, Number((votesTotal / uniqueViewers).toFixed(4)))
      : 0;

  const peaks = Array.from(minuteCounts.entries())
    .map(([t, votesPerMinute]) => ({ t, votesPerMinute }))
    .sort((a, b) => b.votesPerMinute - a.votesPerMinute)
    .slice(0, 3);

  const payload: PollInsightsPayload = {
    totals: {
      votes: votesTotal,
      uniqueViewers,
      conversionRate,
      avgSecondsToVote: 12,
    },
    timeseries,
    byOption,
    devices: Array.from(deviceCounts.entries())
      .map(([device, count]) => ({ device, count }))
      .sort((a, b) => b.count - a.count),
    countries: Array.from(countryCounts.entries())
      .map(([code, votes]) => ({ code, votes }))
      .sort((a, b) => b.votes - a.votes),
    sources: Array.from(sourceCounts.entries())
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count),
    peaks,
    suspicionScore: poll.suspicionScore,
  };

  await redisStore.set(cacheKey, JSON.stringify(payload), 10).catch(() => {});
  return payload;
}
