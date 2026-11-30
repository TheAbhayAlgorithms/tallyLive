import { JoinCodeForm } from "@/modules/share/components/JoinCodeForm";

export default function JoinPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="space-y-1 text-center">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Enter code</h1>
          <p className="text-sm text-slate-600">
            Paste a PollPulse link or type the 7-character code.
          </p>
        </div>
        <JoinCodeForm heading="Poll code" submitLabel="Go to poll" />
      </div>
    </main>
  );
}
