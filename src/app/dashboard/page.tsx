import Link from "next/link";
import { redirect } from "next/navigation";
import { PlusCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { auth } from "@/lib/auth";
import { PollList } from "@/modules/polls/components/PollList";

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/signin");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Your Polls</h1>
          <p className="text-sm text-slate-600">
            Signed in as {session.user.name ?? session.user.email}
          </p>
        </div>
        <Link href="/polls/new">
          <Button>
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Create Poll</span>
          </Button>
        </Link>
      </div>

      <PollList />
    </div>
  );
}
