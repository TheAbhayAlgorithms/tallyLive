"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { PollCodeSchema } from "@/contracts";

export function extractPollCode(raw: string): string {
  const collapsed = raw.replace(/\s+/g, "");
  try {
    if (collapsed.startsWith("http://") || collapsed.startsWith("https://")) {
      const url = new URL(collapsed);
      const segments = url.pathname.split("/").filter(Boolean);
      const candidate = segments[segments[0] === "p" ? 1 : 0] ?? "";
      return candidate;
    }
  } catch {
    // Not a full URL; treat as raw code
  }
  return collapsed.replace(/^\/?(p\/)?/, "");
}

export function JoinCodeForm({
  heading = "Join a poll",
  submitLabel = "Join poll",
}: {
  heading?: string;
  submitLabel?: string;
}) {
  const router = useRouter();
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const code = extractPollCode(value);
    const parsed = PollCodeSchema.safeParse(code);
    if (!parsed.success) {
      setError("Enter a valid 7-character poll code or link.");
      return;
    }
    router.push(`/p/${parsed.data}`);
  }

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-md space-y-4">
      <div className="space-y-2">
        <label htmlFor="join-code-input" className="block text-sm font-semibold text-slate-900">
          {heading}
        </label>
        <input
          id="join-code-input"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Enter code (e.g. 7Kp9mQx)"
          autoFocus
          className="h-14 w-full rounded-xl border border-slate-300 bg-white px-4 text-center font-mono text-xl font-bold tracking-wider text-slate-900 placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        />
      </div>

      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}

      <button
        type="submit"
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-5 text-base font-semibold text-white hover:bg-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer"
      >
        <span>{submitLabel}</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </form>
  );
}
