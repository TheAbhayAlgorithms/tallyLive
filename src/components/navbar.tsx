"use client";

import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { BarChart3, PlusCircle, LogOut, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";

export function Navbar() {
  const { data: session, status } = useSession();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6"
      >
        <Link
          href="/"
          className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 rounded-md px-1"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-700 text-white">
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>PollPulse</span>
        </Link>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link href="/polls/new">
            <Button size="sm">
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>Create Poll</span>
            </Button>
          </Link>

          {status === "authenticated" && session?.user ? (
            <>
              <Link href="/dashboard">
                <Button variant="outline" size="sm">
                  Dashboard
                </Button>
              </Link>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void signOut({ callbackUrl: "/" })}
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </>
          ) : (
            <Link href="/signin">
              <Button variant="outline" size="sm">
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Sign in</span>
              </Button>
            </Link>
          )}
        </div>
      </nav>
    </header>
  );
}
