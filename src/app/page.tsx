import { CreatePollForm } from "@/modules/polls/components/CreatePollForm";

export default function HomePage() {
  return (
    <main className="mx-auto min-h-screen max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="mx-auto mb-8 max-w-2xl space-y-1">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">PollPulse</h1>
        <p className="text-sm text-slate-600">
          Create a live poll in seconds and share it with a short link or QR code.
        </p>
      </header>

      <CreatePollForm />
    </main>
  );
}
