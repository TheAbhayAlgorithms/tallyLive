"use client";

import * as React from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { AlertTriangle, Check, Copy, ExternalLink, PlusCircle } from "lucide-react";

interface StoredAdminInfo {
  code: string;
  adminUrl: string;
  adminKey: string | null;
}

export function PollCreatedSheet({
  code,
  question,
  isCreated,
}: {
  code: string;
  question: string;
  isCreated: boolean;
}) {
  const [shareUrl, setShareUrl] = React.useState(`/p/${code}`);
  const [adminInfo, setAdminInfo] = React.useState<StoredAdminInfo | null>(null);
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null);
  const [copiedShare, setCopiedShare] = React.useState(false);
  const [copiedAdmin, setCopiedAdmin] = React.useState(false);

  React.useEffect(() => {
    const url = `${window.location.origin}/p/${code}`;
    setShareUrl(url);

    QRCode.toDataURL(url, { width: 220, margin: 2 })
      .then((dataUrl) => setQrDataUrl(dataUrl))
      .catch(() => setQrDataUrl(null));

    try {
      const raw = window.localStorage.getItem(`pollpulse:created:${code}`);
      if (raw) {
        setAdminInfo(JSON.parse(raw) as StoredAdminInfo);
      } else if (window.location.hash.startsWith("#key=")) {
        const key = window.location.hash.slice(5);
        setAdminInfo({
          code,
          adminUrl: `${window.location.origin}/p/${code}/admin#key=${key}`,
          adminKey: key,
        });
      }
    } catch {
      // Ignore storage errors
    }
  }, [code]);

  async function copyText(text: string, which: "share" | "admin") {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "share") {
        setCopiedShare(true);
        setTimeout(() => setCopiedShare(false), 2000);
      } else {
        setCopiedAdmin(true);
        setTimeout(() => setCopiedAdmin(false), 2000);
      }
    } catch {
      // Fallback ignored
    }
  }

  return (
    <div className="space-y-6">
      {isCreated && (
        <div
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-950"
        >
          Poll created! Share the link or QR code below to start collecting votes.
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Poll Admin & Share
          </span>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
            {question}
          </h1>
        </div>

        <div className="space-y-2">
          <label htmlFor="share-link-input" className="block text-sm font-semibold text-slate-900">
            Voter share link
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="share-link-input"
              type="text"
              readOnly
              value={shareUrl}
              className="h-10 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm text-slate-800"
            />
            <button
              type="button"
              onClick={() => void copyText(shareUrl, "share")}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800 cursor-pointer"
            >
              {copiedShare ? (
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
          </div>
        </div>

        {qrDataUrl && (
          <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrDataUrl}
              alt={`QR code for poll ${code}`}
              width={200}
              height={200}
              className="rounded-lg bg-white p-2 shadow-xs"
            />
            <p className="mt-2 text-xs font-medium text-slate-600">
              Code: <span className="font-mono font-bold text-slate-900">{code}</span>
            </p>
          </div>
        )}

        {adminInfo?.adminKey && (
          <div
            role="alert"
            className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
              <div className="space-y-1 text-sm">
                <p className="font-bold">Save your secret admin link</p>
                <p className="text-amber-900">
                  You created this poll anonymously. This admin key is shown only once—save it to
                  edit, close, or export your poll later.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                readOnly
                aria-label="Secret admin link"
                value={adminInfo.adminUrl}
                className="h-10 flex-1 rounded-lg border border-amber-300 bg-white px-3 font-mono text-xs text-slate-900"
              />
              <button
                type="button"
                onClick={() => void copyText(adminInfo.adminUrl, "admin")}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-amber-900 px-4 text-sm font-semibold text-white hover:bg-amber-950 cursor-pointer"
              >
                {copiedAdmin ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Copied admin link</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>Copy admin link</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <Link
            href={`/p/${code}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 hover:underline"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span>Open voting page</span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Create another poll</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
