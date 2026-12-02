import Link from "next/link";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { AdminReportsClient } from "@/modules/moderation/components/AdminReportsClient";
import { listAdminReports } from "@/modules/moderation/service";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  const session = await auth();
  const userId = session?.user?.id;

  if (!userId) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 text-center">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Administrator Sign-In Required
        </h1>
        <Link
          href="/sign-in?callbackUrl=/admin/reports"
          className="mt-4 inline-block rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white"
        >
          Sign in
        </Link>
      </main>
    );
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });

  if (user?.role !== "ADMIN") {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 text-center">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Forbidden
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Administrator permissions are required to view moderation reports.
        </p>
      </main>
    );
  }

  const reports = await listAdminReports({ kind: "user", userId });

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-4 py-8 sm:px-6">
      <AdminReportsClient initialReports={reports} />
    </main>
  );
}
