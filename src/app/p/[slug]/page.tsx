import { notFound } from "next/navigation";
import { features } from "@/config/features";
import { NotFoundError } from "@/lib/errors";
import { PollRoom } from "@/modules/polls/components/PollRoom";
import { pollService } from "@/modules/polls/service";

export const dynamic = "force-dynamic";

export default async function PollPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  try {
    const poll = await pollService.getPoll(slug);
    return (
      <PollRoom
        poll={poll}
        qrEnabled={features.qrCodeSharing}
        sseEnabled={features.sseLiveUpdates}
      />
    );
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }
}
