import { computeEffectiveStatus, canSeeResults } from "@/modules/polls/visibility";
import { getPollByCodeWithOptions } from "@/modules/polls/repo";
import { renderOgImageResponse } from "@/modules/share/card";
import { computeLargestRemainderPercentages } from "@/modules/votes/rounding";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "PollPulse Poll Preview";

export default async function PollOpenGraphImage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const poll = await getPollByCodeWithOptions(code).catch(() => null);

  if (!poll) {
    return renderOgImageResponse({
      code,
      question: "Join this live poll on PollPulse",
      status: "OPEN",
      optionCount: 2,
      totalVotes: null,
      canShowResults: false,
      topOptions: [],
    });
  }

  const now = new Date();
  const status = computeEffectiveStatus(poll, now);
  // Strictly evaluate with an unvoted anonymous viewer so hidden polls never leak into link previews
  const visibility = canSeeResults(poll, { hasVoted: false, isOwner: false }, now);

  const cacheControl =
    status === "CLOSED"
      ? "public, max-age=31536000, immutable"
      : "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

  let topOptions: Array<{
    id: string;
    label: string;
    count: number | null;
    percent: number | null;
    color?: string | null;
  }> = [];

  if (visibility.allowed) {
    const lr =
      poll.type === "MULTIPLE"
        ? null
        : computeLargestRemainderPercentages(
            poll.options.map((o) => ({ id: o.id, count: o.voteCount })),
          );

    topOptions = [...poll.options]
      .sort((a, b) => b.voteCount - a.voteCount)
      .slice(0, 3)
      .map((o) => ({
        id: o.id,
        label: o.label,
        count: o.voteCount,
        percent:
          lr !== null
            ? (lr.get(o.id) ?? 0)
            : poll.totalVotes > 0
              ? Math.min(100, Math.round((o.voteCount / poll.totalVotes) * 1000) / 10)
              : 0,
        color: o.color,
      }));
  }

  return renderOgImageResponse(
    {
      code: poll.code,
      question: poll.question,
      status,
      optionCount: poll.options.length,
      totalVotes: visibility.allowed ? poll.totalVotes : null,
      canShowResults: visibility.allowed,
      topOptions,
    },
    {
      "Cache-Control": cacheControl,
      "X-Results-Scope": "viewer",
    },
  );
}
