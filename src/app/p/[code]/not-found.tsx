import Link from "next/link";
import { JoinCodeForm } from "@/modules/share/components/JoinCodeForm";

export default function PollNotFoundPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-4 py-12 text-center">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Poll not found</h1>
          <p className="text-sm text-slate-600">
            We could not find a poll with that code. Double-check the characters and try again.
          </p>
        </div>

        <JoinCodeForm heading="Check the code" submitLabel="Check code" />

        <Link href="/" className="inline-block text-sm font-semibold text-indigo-700 hover:underline">
          Or create a new poll
        </Link>
      </div>
    </main>
  );
}
