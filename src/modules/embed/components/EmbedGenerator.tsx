"use client";

import * as React from "react";
import { Check, Code2, Copy } from "lucide-react";

export interface EmbedGeneratorProps {
  code: string;
  initialEmbedEnabled: boolean;
  initialAllowedOrigins: string[];
  initialHideBranding: boolean;
  isSessionOwner: boolean;
  adminHeaders: () => Record<string, string>;
}

export function EmbedGenerator({
  code,
  initialEmbedEnabled,
  initialAllowedOrigins,
  initialHideBranding,
  isSessionOwner,
  adminHeaders,
}: EmbedGeneratorProps) {
  const [embedEnabled, setEmbedEnabled] = React.useState(initialEmbedEnabled);
  const [originsText, setOriginsText] = React.useState(
    initialAllowedOrigins.join(", "),
  );
  const [hideBranding, setHideBranding] = React.useState(initialHideBranding);
  const [theme, setTheme] = React.useState<"auto" | "light" | "dark">("auto");
  const [accent, setAccent] = React.useState("#4338ca");
  const [showResults, setShowResults] = React.useState(true);
  const [compact, setCompact] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [savedMsg, setSavedMsg] = React.useState<string | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://pollpulse.app";

  const params = new URLSearchParams({
    theme,
    results: showResults ? "1" : "0",
    ...(compact ? { compact: "1" } : {}),
    ...(accent !== "#4338ca" ? { accent } : {}),
  });
  const embedSrc = `${origin}/embed/${code}?${params.toString()}`;

  const snippets = [
    {
      id: "iframe",
      label: "Iframe",
      code: `<iframe src="${embedSrc}" title="PollPulse Poll" style="width:100%;min-height:280px;border:0;" loading="lazy"></iframe>`,
    },
    {
      id: "script",
      label: "Script tag",
      code: `<script async src="${origin}/embed.js" data-poll="${code}" data-theme="${theme}" data-results="${showResults ? "1" : "0"}"${compact ? ' data-compact="1"' : ""}></script>`,
    },
    {
      id: "wordpress",
      label: "WordPress shortcode",
      code: `[pollpulse code="${code}" theme="${theme}" results="${showResults ? "1" : "0"}"]`,
    },
    {
      id: "react",
      label: "React component",
      code: `<iframe src="${embedSrc}" title="PollPulse Poll" style={{ width: "100%", minHeight: 280, border: 0 }} loading="lazy" />`,
    },
  ];

  async function saveEmbedSettings() {
    setSaving(true);
    setSavedMsg(null);
    const parsedOrigins = originsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const res = await fetch(`/api/v1/polls/${code}`, {
        method: "PATCH",
        headers: adminHeaders(),
        body: JSON.stringify({
          embedEnabled,
          allowedOrigins: parsedOrigins,
          ...(isSessionOwner ? { hideBranding } : {}),
        }),
      });
      if (res.ok) {
        setSavedMsg("Embed settings saved.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function copySnippet(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Code2 className="h-4 w-4 text-indigo-700 dark:text-indigo-400" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Embed Widget
          </h2>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void saveEmbedSettings()}
          className="rounded-lg bg-indigo-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50 cursor-pointer"
        >
          {saving ? "Saving..." : "Save embed settings"}
        </button>
      </div>

      {savedMsg && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {savedMsg}
        </p>
      )}

      <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <label className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 cursor-pointer">
          <input
            type="checkbox"
            checked={embedEnabled}
            onChange={(e) => setEmbedEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-indigo-700"
          />
          <span>Enable embedding on external websites</span>
        </label>

        <div className="space-y-1">
          <label htmlFor="allowed-origins" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Allowed origins (comma-separated, leave blank to allow all)
          </label>
          <input
            id="allowed-origins"
            type="text"
            value={originsText}
            onChange={(e) => setOriginsText(e.target.value)}
            placeholder="https://example.com, https://docs.example.com"
            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        {isSessionOwner && (
          <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={hideBranding}
              onChange={(e) => setHideBranding(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-700"
            />
            <span>Hide &ldquo;Powered by PollPulse&rdquo; link</span>
          </label>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="space-y-1">
          <label htmlFor="embed-theme" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Theme
          </label>
          <select
            id="embed-theme"
            value={theme}
            onChange={(e) => setTheme(e.target.value as "auto" | "light" | "dark")}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="auto">Auto</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="embed-accent" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Accent colour
          </label>
          <input
            id="embed-accent"
            type="color"
            value={accent}
            onChange={(e) => setAccent(e.target.value)}
            className="h-9 w-full cursor-pointer rounded-lg border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-950"
          />
        </div>

        <label className="flex items-center gap-2 pt-5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={showResults}
            onChange={(e) => setShowResults(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-indigo-700"
          />
          <span>Show results</span>
        </label>

        <label className="flex items-center gap-2 pt-5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={compact}
            onChange={(e) => setCompact(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-indigo-700"
          />
          <span>Compact mode</span>
        </label>
      </div>

      <div className="space-y-3">
        {snippets.map((s) => (
          <div
            key={s.id}
            className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {s.label}
              </span>
              <button
                type="button"
                onClick={() => void copySnippet(s.id, s.code)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {copiedId === s.id ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] text-slate-800 dark:text-slate-200">
              {s.code}
            </pre>
          </div>
        ))}
      </div>
    </section>
  );
}
