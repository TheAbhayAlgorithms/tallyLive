import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { DashboardClient } from "@/modules/polls/components/DashboardClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Creator Dashboard — PollPulse",
  description: "Manage your live, scheduled, and closed polls in real time.",
};

export default async function DashboardPage() {
  const session = await auth();
  const userId = session?.user?.id ?? null;

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
      <DashboardClient
        isAuthenticated={Boolean(userId)}
        userEmail={session?.user?.email ?? null}
        userName={session?.user?.name ?? null}
      />
    </main>
  );
}
