"use client";

import * as React from "react";
import { Check, Copy, Download, Maximize2, QrCode, Share2, X } from "lucide-react";

export interface ShareSheetPoll {
  code: string;
  question: string;
}

export function ShareSheet({ poll }: { poll: ShareSheetPoll }) {
  const [origin, setOrigin] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  const [canNativeShare, setCanNativeShare] = React.useState(false);
  const [qrOpen, setQrOpen] = React.useState(false);
  const qrContainerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setOrigin(window.location.origin);
    setCanNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  const baseShareUrl = origin ? `${origin}/p/${poll.code}` : `/p/${poll.code}`;

  function trackShare(
    target: "copy" | "native" | "whatsapp" | "telegram" | "x" | "linkedin" | "email",
  ) {
    void fetch(`/api/v1/polls/${poll.code}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target }),
    }).catch(() => {});
  }

  async function handleCopy() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(baseShareUrl);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      try {
        const input = document.createElement("textarea");
        input.value = baseShareUrl;
        input.setAttribute("readonly", "");
        input.style.position = "absolute";
        input.style.left = "-9999px";
        document.body.appendChild(input);
        input.select();
        ok = document.execCommand("copy");
        document.body.removeChild(input);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopied(true);
      trackShare("copy");
      setTimeout(() => setCopied(false), 2000);
    }
  }

  async function handleNativeShare() {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: poll.question,
        text: `Vote on: ${poll.question}`,
        url: `${baseShareUrl}?s=native`,
      });
      trackShare("native");
    } catch {
      // User cancelled share
    }
  }

  function handleFullscreen() {
    const el = qrContainerRef.current;
    if (el && typeof el.requestFullscreen === "function") {
      void el.requestFullscreen().catch(() => {});
    }
  }

  const encodedQuestion = encodeURIComponent(poll.question);
  const shareTargets = [
    {
      id: "whatsapp" as const,
      label: "WhatsApp",
      href: `https://wa.me/?text=${encodeURIComponent(`${poll.question} ${baseShareUrl}?s=whatsapp`)}`,
    },
    {
      id: "telegram" as const,
      label: "Telegram",
      href: `https://t.me/share/url?url=${encodeURIComponent(`${baseShareUrl}?s=telegram`)}&text=${encodedQuestion}`,
    },
    {
      id: "x" as const,
      label: "X",
      href: `https://twitter.com/intent/tweet?text=${encodedQuestion}&url=${encodeURIComponent(`${baseShareUrl}?s=x`)}`,
    },
    {
      id: "linkedin" as const,
      label: "LinkedIn",
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(`${baseShareUrl}?s=linkedin`)}`,
    },
    {
      id: "email" as const,
      label: "Email",
      href: `mailto:?subject=${encodeURIComponent(`Vote: ${poll.question}`)}&body=${encodeURIComponent(`Cast your vote here: ${baseShareUrl}?s=email`)}`,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label htmlFor="share-link-input" className="block text-sm font-semibold text-slate-900">
          Voter share link
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="share-link-input"
            type="text"
            readOnly
            value={baseShareUrl}
            className="h-10 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm text-slate-800"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </button>

            {canNativeShare && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
                <span>Share</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>QR Code</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {shareTargets.map((target) => (
          <a
            key={target.id}
            href={target.href}
            target={target.id === "email" ? undefined : "_blank"}
            rel={target.id === "email" ? undefined : "noopener noreferrer"}
            onClick={() => trackShare(target.id)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            {target.label}
          </a>
        ))}
      </div>

      {/* Inline QR preview + dialog */}
      <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/v1/polls/${poll.code}/qr?size=220&format=svg`}
          alt={`QR code for poll ${poll.code}`}
          width={200}
          height={200}
          className="rounded-lg bg-white p-2 shadow-xs"
        />
        <p className="mt-2 text-xs font-medium text-slate-600">
          Code: <span className="font-mono font-bold text-slate-900">{poll.code}</span>
        </p>
      </div>

      {qrOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Poll QR Code"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div
            ref={qrContainerRef}
            className="w-full max-w-md space-y-5 rounded-2xl bg-white p-6 text-center shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Scan to vote</h2>
              <button
                type="button"
                onClick={() => setQrOpen(false)}
                aria-label="Close QR dialog"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/v1/polls/${poll.code}/qr?size=512&format=svg`}
              alt={`Large QR code for poll ${poll.code}`}
              width={280}
              height={280}
              className="mx-auto rounded-xl border border-slate-200 bg-white p-3"
            />

            <p className="font-mono text-sm font-bold text-slate-900">{baseShareUrl}</p>

            <div className="flex flex-wrap justify-center gap-2">
              <a
                href={`/api/v1/polls/${poll.code}/qr?size=512&format=svg`}
                download={`poll-${poll.code}.svg`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download SVG</span>
              </a>
              <a
                href={`/api/v1/polls/${poll.code}/qr?size=512&format=png`}
                download={`poll-${poll.code}.png`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download PNG</span>
              </a>
              <button
                type="button"
                onClick={handleFullscreen}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Fullscreen</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
