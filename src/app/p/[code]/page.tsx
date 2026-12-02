import { cache } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { env } from "@/config/env";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import {
  verifySignedVoterCookie,
  VOTER_COOKIE_NAME,
  type Viewer,
} from "@/lib/http";
import { getPollByCodeWithOptions } from "@/modules/polls/repo";
import { canSeeResults, computeEffectiveStatus } from "@/modules/polls/visibility";
import { sanitizeImageText } from "@/modules/share/image-text";
import { PollVoteView } from "@/modules/votes/components/PollVoteView";
import { voteService } from "@/modules/votes/service";

export const dynamic = "force-dynamic";

const getCachedPollByCode = cache(async (code: string) => {
  return getPollByCodeWithOptions(code);
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const poll = await getCachedPollByCode(code);

  if (!poll) {
    return {
      title: "Poll not found — PollPulse",
    };
  }

  const now = new Date();
  const status = computeEffectiveStatus(poll, now);
  const visibility = canSeeResults(poll, { hasVoted: false, isOwner: false }, now);

  const safeTitle = sanitizeImageText(poll.question, 90, "PollPulse Poll");
  const canonicalUrl = `${env.APP_URL}/p/${poll.code}`;
  const ogImageUrl = `${env.APP_URL}/p/${poll.code}/opengraph-image?v=${poll.version}`;

  const statusText = status === "CLOSED" ? "Closed" : "Vote now";
  const safeDesc = poll.description
    ? sanitizeImageText(poll.description, 160, "Vote in real time on PollPulse.")
    : visibility.allowed
      ? `${poll.totalVotes} ${poll.totalVotes === 1 ? "vote" : "votes"} · ${statusText} on PollPulse.`
      : `${poll.options.length} options · ${statusText} on PollPulse.`;

  return {
    title: `${safeTitle} — PollPulse`,
    description: safeDesc,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: safeTitle,
      description: safeDesc,
      url: canonicalUrl,
      type: "website",
      siteName: "PollPulse",
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: safeTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: safeTitle,
      description: safeDesc,
      images: [ogImageUrl],
    },
  };
}

export default async function PollVotePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const [pollRecord, session, cookieStore] = await Promise.all([
    getCachedPollByCode(code),
    auth(),
    cookies(),
  ]);

  if (!pollRecord) {
    notFound();
  }

  if (pollRecord.isBlocked) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 text-center">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          This poll is unavailable
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          This poll has been removed for violating community guidelines.
        </p>
      </main>
    );
  }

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
