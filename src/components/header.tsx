"use client";

import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { BarChart3, Hash, LayoutDashboard, LogIn, LogOut } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";

export function Header() {
  const { data: session, status } = useSession();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-950/95">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4 sm:px-6"
      >
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md px-1 text-base font-extrabold tracking-tight text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:text-slate-100"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-700 text-white">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          </span>
          <span>PollPulse</span>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="/join"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Hash className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Join with code</span>
          </Link>

          <Link
            href="/dashboard"
            aria-label="My polls"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">My polls</span>
          </Link>

          <ThemeToggle />

          {status === "authenticated" && session?.user ? (
            <button
              type="button"
              aria-label="Sign out"
              onClick={() => void signOut({ callbackUrl: "/" })}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          ) : (
            <Link
              href="/sign-in"
              aria-label="Sign in"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-700 px-3 text-xs font-semibold text-white hover:bg-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign in</span>
            </Link>
          )}
        </div>
      </nav>
    </header>
  );
}
