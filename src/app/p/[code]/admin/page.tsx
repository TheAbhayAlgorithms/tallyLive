import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { PollAdminClient } from "@/modules/polls/components/PollAdminClient";
import { effectiveStatus } from "@/modules/polls/lifecycle";
import { getPollByCodeWithOptions } from "@/modules/polls/repo";
import { buildResultsSnapshotWithIrv } from "@/modules/votes/service";

export const dynamic = "force-dynamic";

export default async function PollAdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { code } = await params;
  const { created } = await searchParams;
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

  // Only include counts from SSR if the viewer is authenticated as the owner
  // (or results are public ALWAYS). Anonymous admin links unlock counts after verifying #key.
  const canPassInitialSnapshot =
    isSessionOwner || poll.resultsVisibility === "ALWAYS" || (poll.ownerId === null && poll.totalVotes === 0);

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <PollAdminClient
        id={poll.id}
        code={poll.code}
        question={poll.question}
        description={poll.description}
        type={poll.type}
        maxSelections={poll.maxSelections}
        roundsMode={poll.roundsMode}
        quizMode={poll.quizMode}
        embedEnabled={poll.embedEnabled}
        allowedOrigins={poll.allowedOrigins}
        hideBranding={poll.hideBranding}
        suspicionScore={poll.suspicionScore}
        flaggedVotesCount={poll.flaggedVotesCount}
        status={status}
        resultsVisibility={poll.resultsVisibility}
        requireLogin={poll.requireLogin}
        allowAnonymousName={poll.allowAnonymousName}
        closesAt={poll.closesAt ? poll.closesAt.toISOString() : null}
        totalVotes={poll.totalVotes}
        version={poll.version}
        ownerId={poll.ownerId}
        createdAt={poll.createdAt.toISOString()}
        options={poll.options.map((o) => ({
          id: o.id,
          label: o.label,
          position: o.position,
          color: o.color,
        }))}
        isCreated={created === "1"}
        isSessionOwner={isSessionOwner}
        initialSnapshot={canPassInitialSnapshot ? await buildResultsSnapshotWithIrv(poll) : null}
      />
    </main>
  );
}
