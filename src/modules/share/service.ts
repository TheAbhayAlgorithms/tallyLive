import type { PollStatus } from "@prisma/client";
import { AppError, notFound } from "@/lib/errors";
import { getPollByIdOrCodeWithOptions } from "@/modules/polls/repo";
import { canSeeResults, computeEffectiveStatus } from "@/modules/polls/visibility";
import { computeLargestRemainderPercentages } from "@/modules/votes/rounding";
import type { CardPollInput } from "./card";

export interface PublicCardData {
  card: CardPollInput;
  status: PollStatus;
  cacheControl: string;
}

/**
 * Loads public result card payload after enforcing Feature 7/12 visibility policy:
 * Cards are public only when ALWAYS visible, or CLOSED with AFTER_CLOSE / AFTER_VOTE.
 */
export async function getPublicResultCardData(
  idOrCode: string,
  now: Date = new Date(),
): Promise<PublicCardData> {
  const poll = await getPollByIdOrCodeWithOptions(idOrCode);
  if (!poll) {
    throw notFound("Poll not found", "POLL_NOT_FOUND");
  }

  const status = computeEffectiveStatus(poll, now);
  const visibility = canSeeResults(
    poll,
    { hasVoted: status === "CLOSED", isOwner: false },
    now,
  );

  if (!visibility.allowed) {
    throw new AppError({
      code: "RESULTS_HIDDEN",
      status: 403,
      title: "Results Hidden",
      detail: `Result cards are unavailable while results are hidden (${visibility.reason ?? "RESTRICTED"})`,
    });
  }

  const lr =
    poll.type === "MULTIPLE"
      ? null
      : computeLargestRemainderPercentages(
          poll.options.map((o) => ({ id: o.id, count: o.voteCount })),
        );

  const sortedOptions = [...poll.options]
    .sort((a, b) => b.voteCount - a.voteCount)
    .map((o) => ({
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

  const cacheControl =
    status === "CLOSED"
      ? "public, max-age=31536000, immutable"
      : "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

  return {
    status,
    cacheControl,
    card: {
      code: poll.code,
      question: poll.question,
      status,
      totalVotes: poll.totalVotes,
      dateIso: (poll.closedAt ?? poll.updatedAt).toISOString(),
      options: sortedOptions,
    },
  };
}
