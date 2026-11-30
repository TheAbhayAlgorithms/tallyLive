import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-white/80 py-6 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/80 dark:text-slate-400">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6">
        <span>PollPulse — Real-time polling</span>
        <div className="flex items-center gap-4">
          <Link href="/" className="hover:underline">
            Create
          </Link>
          <Link href="/join" className="hover:underline">
            Join
          </Link>
          <Link href="/docs" className="hover:underline">
            API Docs
          </Link>
        </div>
      </div>
    </footer>
  );
}
