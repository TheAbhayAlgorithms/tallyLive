"use client";

import * as React from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";

export function SignInCard({
  callbackUrl,
  hasGithub,
  hasGoogle,
}: {
  callbackUrl: string;
  hasGithub: boolean;
  hasGoogle: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [name, setName] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleEmailSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/v1/auth/email-signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          ...(name.trim() ? { name: name.trim() } : {}),
        }),
      });

      if (!res.ok) {
        const problem = (await res.json().catch(() => null)) as { detail?: string } | null;
        setError(problem?.detail ?? "Could not sign in.");
        setSubmitting(false);
        return;
      }

      router.push(callbackUrl);
      router.refresh();
    } catch {
      setError("Network error while signing in.");
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8 dark:border-slate-800 dark:bg-slate-900">
      <div className="space-y-1 text-center">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
          Sign in to PollPulse
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Manage your polls or vote in login-required polls.
        </p>
      </div>

      {(hasGithub || hasGoogle) && (
        <div className="space-y-2.5">
          {hasGithub && (
            <button
              type="button"
              onClick={() => void signIn("github", { callbackUrl })}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 hover:bg-slate-50 cursor-pointer"
            >
              Continue with GitHub
            </button>
          )}
          {hasGoogle && (
            <button
              type="button"
              onClick={() => void signIn("google", { callbackUrl })}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 hover:bg-slate-50 cursor-pointer"
            >
              Continue with Google
            </button>
          )}
          <div className="relative py-2 text-center text-xs text-slate-500">
            <span className="bg-white px-2 dark:bg-slate-900">or with email</span>
          </div>
        </div>
      )}

      <form onSubmit={handleEmailSignIn} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="signin-email" className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
            Email
          </label>
          <input
            id="signin-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signin-name" className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
            Display name <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <input
            id="signin-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex"
            className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="h-11 w-full rounded-xl bg-indigo-700 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50 cursor-pointer"
        >
          {submitting ? "Signing in..." : "Continue with Email"}
        </button>
      </form>
    </div>
  );
}
