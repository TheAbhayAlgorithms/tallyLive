import { notFound } from "next/navigation";
import { env } from "@/config/env";
import { auth } from "@/lib/auth";
import { effectiveStatus } from "@/modules/polls/lifecycle";
import { getPollByCodeWithOptions } from "@/modules/polls/repo";
import { PresenterView } from "@/modules/presenter/components/PresenterView";
import { getPollSet } from "@/modules/sets/service";
import { buildResultsSnapshotWithIrv } from "@/modules/votes/service";

export const dynamic = "force-dynamic";

export default async function PollPresenterPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ set?: string }>;
}) {
  const { code } = await params;
  const { set: setId } = await searchParams;

  const [poll, session] = await Promise.all([
    getPollByCodeWithOptions(code),
    auth(),
  ]);

  if (!poll) {
    notFound();
  }

  const viewerUserId = session?.user?.id ?? null;
  const isSessionOwner = Boolean(viewerUserId && poll.ownerId === viewerUserId);
  const status = effectiveStatus(poll);

  const canPassInitialSnapshot =
    isSessionOwner ||
    poll.resultsVisibility === "ALWAYS" ||
    (poll.ownerId === null && poll.totalVotes === 0);

  const pollSet = setId ? await getPollSet(setId).catch(() => null) : null;

  return (
    <PresenterView
      mode="presenter"
      id={poll.id}
      code={poll.code}
      question={poll.question}
      type={poll.type}
      status={status}
      resultsVisibility={poll.resultsVisibility}
      totalVotes={poll.totalVotes}
      ownerId={poll.ownerId}
      isSessionOwner={isSessionOwner}
      canSeeInitialResults={true}
      initialSnapshot={
        canPassInitialSnapshot ? await buildResultsSnapshotWithIrv(poll) : null
      }
      appUrl={env.APP_URL}
      pollSet={pollSet}
    />
  );
}
