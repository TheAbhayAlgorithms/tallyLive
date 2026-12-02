import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isOriginAllowedForEmbed } from "@/modules/embed/token";
import { EmbedPollView } from "@/modules/embed/components/EmbedPollView";
import { effectiveStatus } from "@/modules/polls/lifecycle";
import { getPollByCodeWithOptions } from "@/modules/polls/repo";
import { canSeeResults } from "@/modules/polls/visibility";
import { buildResultsSnapshotWithIrv } from "@/modules/votes/service";

export const dynamic = "force-dynamic";

export default async function EmbedPollPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{
    theme?: string;
    results?: string;
    compact?: string;
    accent?: string;
  }>;
}) {
  const { code } = await params;
  const query = await searchParams;
  const poll = await getPollByCodeWithOptions(code);

  if (!poll) {
    notFound();
  }

  if (!poll.embedEnabled) {
    return (
      <main className="fixed inset-0 z-50 flex items-center justify-center bg-white p-6 text-center text-slate-900">
        <p className="text-sm font-semibold">Embedding is disabled for this poll.</p>
      </main>
    );
  }

  const allowedOrigins = poll.allowedOrigins ?? [];
  if (allowedOrigins.length > 0) {
    const reqHeaders = await headers();
    const referer = reqHeaders.get("referer");
    let refererOrigin: string | null = null;
    if (referer) {
      try {
        refererOrigin = new URL(referer).origin;
      } catch {
        refererOrigin = null;
      }
    }
    if (refererOrigin && !isOriginAllowedForEmbed(refererOrigin, allowedOrigins)) {
      return (
        <main className="fixed inset-0 z-50 flex items-center justify-center bg-white p-6 text-center text-slate-900">
          <p className="text-sm font-semibold">
            Embedding from this origin is not allowed.
          </p>
        </main>
      );
    }
  }

  const now = new Date();
  const status = effectiveStatus(poll, now);
  const visibility = canSeeResults(poll, { hasVoted: false, isOwner: false }, now);

  const theme =
    query.theme === "dark" ? "dark" : query.theme === "light" ? "light" : "auto";
  const showResults = query.results !== "0";
  const compact = query.compact === "1";
  const accent =
    query.accent && /^#[0-9a-fA-F]{6}$/.test(query.accent)
      ? query.accent
      : undefined;

  return (
    <EmbedPollView
      initialPoll={{
        id: poll.id,
        code: poll.code,
        question: poll.question,
        description: poll.description,
        type: poll.type,
        maxSelections: poll.maxSelections,
        status,
        options: poll.options.map((o) => ({
          id: o.id,
          label: o.label,
          position: o.position,
          color: o.color,
        })),
        resultsVisibility: poll.resultsVisibility,
        closesAt: poll.closesAt ? poll.closesAt.toISOString() : null,
        totalVotes: visibility.allowed ? poll.totalVotes : null,
        viewer: {
          hasVoted: false,
          canSeeResults: visibility.allowed,
          votedOptionIds: [],
        },
      }}
      initialResults={
        visibility.allowed ? await buildResultsSnapshotWithIrv(poll, now) : null
      }
      theme={theme}
      showResults={showResults}
      compact={compact}
      accent={accent}
      hideBranding={Boolean(poll.hideBranding)}
    />
  );
}
