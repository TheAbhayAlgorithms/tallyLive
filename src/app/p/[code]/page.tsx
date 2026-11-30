import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import {
  verifySignedVoterCookie,
  VOTER_COOKIE_NAME,
  type Viewer,
} from "@/lib/http";
import { PollVoteView } from "@/modules/votes/components/PollVoteView";
import { voteService } from "@/modules/votes/service";

export const dynamic = "force-dynamic";

export default async function PollVotePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const session = await auth();
  const cookieStore = await cookies();

  let viewer: Viewer = { kind: "anonymous", voterId: "ssr-anonymous" };
  if (session?.user?.id) {
    viewer = { kind: "user", userId: session.user.id };
  } else {
    const rawCookie = cookieStore.get(VOTER_COOKIE_NAME)?.value;
    const verified = rawCookie ? verifySignedVoterCookie(rawCookie) : null;
    if (verified) {
      viewer = { kind: "anonymous", voterId: verified };
    }
  }

  try {
    const { poll } = await voteService.getPollForViewer(code, viewer, null);
    let initialResults = null;
    if (poll.viewer.canSeeResults) {
      const res = await voteService.getPollResults(code, viewer, null);
      initialResults = res.snapshot;
    }

    return (
      <main className="mx-auto min-h-screen max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <PollVoteView
          initialPoll={poll}
          initialResults={initialResults}
          isAuthenticated={Boolean(session?.user?.id)}
          serverNow={new Date().toISOString()}
        />
      </main>
    );
  } catch (err) {
    if (err instanceof AppError && err.status === 404) {
      notFound();
    }
    if (err instanceof AppError && err.status === 410) {
      return (
        <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-6 text-center">
          <h1 className="text-2xl font-bold text-slate-900">This poll is unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">It may have been deleted by its creator.</p>
        </main>
      );
    }
    throw err;
  }
}
