import { notFound } from "next/navigation";
import { effectiveStatus } from "@/modules/polls/lifecycle";
import { PollCreatedSheet } from "@/modules/polls/components/PollCreatedSheet";
import { getPollByCodeWithOptions } from "@/modules/polls/repo";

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
  const poll = await getPollByCodeWithOptions(code);

  if (!poll) {
    notFound();
  }

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <PollCreatedSheet
        code={poll.code}
        question={poll.question}
        isCreated={created === "1"}
        initialStatus={effectiveStatus(poll)}
        initialClosesAt={poll.closesAt ? poll.closesAt.toISOString() : null}
      />
    </main>
  );
}
