import { notFound } from "next/navigation";
import { env } from "@/config/env";
import { effectiveStatus } from "@/modules/polls/lifecycle";
import { getPollByCodeWithOptions } from "@/modules/polls/repo";
import { canSeeResults } from "@/modules/polls/visibility";
import { PresenterView } from "@/modules/presenter/components/PresenterView";
import { getPollSet } from "@/modules/sets/service";
import { buildResultsSnapshotWithIrv } from "@/modules/votes/service";

export const dynamic = "force-dynamic";

export default async function PollAudienceScreenPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ set?: string }>;
}) {
  const { code } = await params;
  const { set: setId } = await searchParams;

  const poll = await getPollByCodeWithOptions(code);
  if (!poll) {
    notFound();
  }

  const now = new Date();
  const status = effectiveStatus(poll, now);
  // Audience screen never runs as owner; CREATOR_ONLY / hidden polls never leak counts
  const visibility = canSeeResults(poll, { hasVoted: false, isOwner: false }, now);
  const pollSet = setId ? await getPollSet(setId).catch(() => null) : null;

  return (
    <PresenterView
      mode="screen"
      id={poll.id}
      code={poll.code}
      question={poll.question}
      type={poll.type}
      status={status}
      resultsVisibility={poll.resultsVisibility}
      totalVotes={visibility.allowed ? poll.totalVotes : 0}
      ownerId={poll.ownerId}
      isSessionOwner={false}
      canSeeInitialResults={visibility.allowed}
      initialSnapshot={
        visibility.allowed ? await buildResultsSnapshotWithIrv(poll) : null
      }
      appUrl={env.APP_URL}
      pollSet={pollSet}
    />
  );
}
